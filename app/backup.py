"""Download everything as one ZIP, and load a ZIP or the CSV from the old dashboard."""
import csv
import datetime as dt
import io
import json
import tempfile
import uuid
import zipfile
from collections import Counter
from collections.abc import Iterator
from decimal import Decimal
from typing import IO, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .config import MAX_IMAGE_BYTES, MAX_IMAGES_PER_TRADE
from .db import get_db
from .images import EXTENSIONS, image_type
from .models import Screenshot, Trade, User
from .schemas import TradeFields, trade_fields
from .security import current_user

router = APIRouter(prefix="/api/backup")
FORMAT = "trading-journal-backup"
MAX_TRADES_FILE = 20 * 1024 * 1024
COLUMNS = ["date", "time", "pair", "dir", "entry", "stop", "target", "exit", "lots", "size", "session", "plan",
           "emotion", "rating", "confluence", "reason", "mistakes", "lesson", "url"]
FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def _csv_cell(value: Any) -> Any:
    if isinstance(value, list):
        value = ", ".join(value)
    # Stops Excel running text as a formula.
    return "'" + value if isinstance(value, str) and value.startswith(FORMULA_START) else value


def _results(t: Trade) -> list[float | str]:
    if not t.dir or t.exit is None or t.stop is None or t.stop == t.entry:
        return ["", ""]
    move = (t.exit - t.entry) * (1 if t.dir == "BUY" else -1)
    pnl = "" if not t.lots or not t.size else float(round(move * t.lots * t.size, 2))
    return [float(round(move / abs(t.entry - t.stop), 2)), pnl]


def _write_backup(db: Session, user: User, out: IO[bytes]) -> None:
    trades = db.scalars(
        select(Trade).where(Trade.user_id == user.id, Trade.deleted_at.is_(None))
        .order_by(Trade.date, Trade.time, Trade.created_at).options(selectinload(Trade.screenshots))
    ).all()
    rows, table = [], io.StringIO(newline="")
    sheet = csv.writer(table)
    sheet.writerow([*COLUMNS, "result_R", "pnl_usd"])
    with zipfile.ZipFile(out, "w") as archive:
        for t in trades:
            fields, names = trade_fields(t), []
            for shot in t.screenshots:
                names.append(f"screenshots/{shot.id}.{EXTENSIONS[shot.content_type]}")
                archive.writestr(names[-1], shot.data)
                db.expire(shot, ["data"])  # one picture in memory at a time
            rows.append({"id": str(t.id), **fields, "screenshots": names})
            sheet.writerow([_csv_cell(fields[c]) for c in COLUMNS] + _results(t))
        content = {"format": FORMAT, "version": 1, "saved_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"), "trades": rows}
        archive.writestr("trades.json", json.dumps(content, ensure_ascii=False, indent=1), zipfile.ZIP_DEFLATED)
        archive.writestr("trades.csv", "\ufeff" + table.getvalue(), zipfile.ZIP_DEFLATED)


@router.get("")
def download(user: User = Depends(current_user), db: Session = Depends(get_db)) -> StreamingResponse:
    file = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    _write_backup(db, user, file)
    size = file.tell()
    file.seek(0)

    def chunks() -> Iterator[bytes]:
        with file:
            while part := file.read(256 * 1024):
                yield part

    name = f"trading-journal-{dt.date.today().isoformat()}.zip"
    headers = {"Content-Disposition": f'attachment; filename="{name}"', "Content-Length": str(size)}
    return StreamingResponse(chunks(), media_type="application/zip", headers=headers)


def _bad(message: str) -> HTTPException:
    return HTTPException(422, message)


def _check(raw: Any, number: int) -> TradeFields:
    try:
        return TradeFields.model_validate(raw)
    except ValidationError as error:
        first = error.errors()[0]
        field = ".".join(map(str, first["loc"])) or "trade"
        raise _bad(f"Trade {number} in the file has a problem with “{field}”. Nothing was loaded.") from None


def _in_order(number: int) -> dt.datetime:
    """Keeps trades from the same day in the order the file lists them."""
    return dt.datetime.now(dt.UTC) + dt.timedelta(milliseconds=number)


def _read_member(archive: zipfile.ZipFile, name: str, limit: int) -> bytes:
    try:
        with archive.open(name) as member:
            data = member.read(limit + 1)
    except (KeyError, zipfile.BadZipFile, NotImplementedError, RuntimeError):
        raise _bad(f"The backup is damaged: {name[:80]} can’t be read. Nothing was loaded.") from None
    if len(data) > limit:
        raise _bad(f"{name[:80]} is too large. Nothing was loaded.")
    return data


def _load_zip(db: Session, user: User, file: IO[bytes]) -> dict[str, int]:
    with zipfile.ZipFile(file) as archive:
        try:
            content = json.loads(_read_member(archive, "trades.json", MAX_TRADES_FILE))
            rows = content["trades"] if content["format"] == FORMAT else None
        except (ValueError, KeyError, TypeError):
            rows = None
        if not isinstance(rows, list):
            raise _bad("That isn’t a backup from this journal.")

        added = skipped = 0
        for number, raw in enumerate(rows, 1):
            fields = _check(raw, number)
            try:
                trade_id = uuid.UUID(str(raw.get("id")))
            except ValueError:
                trade_id = uuid.uuid4()
            existing = db.get(Trade, trade_id)
            if existing and existing.user_id == user.id:
                if existing.deleted_at is None:
                    skipped += 1
                else:
                    existing.deleted_at = None
                    added += 1
                continue
            trade = Trade(
                id=uuid.uuid4() if existing else trade_id, user_id=user.id, created_at=_in_order(number), **fields.model_dump()
            )
            db.add(trade)
            db.flush()
            names = raw.get("screenshots") or []
            if not isinstance(names, list) or len(names) > MAX_IMAGES_PER_TRADE:
                raise _bad(f"Trade {number} in the file has a problem with its screenshots. Nothing was loaded.")
            for position, name in enumerate(names):
                data = _read_member(archive, str(name), MAX_IMAGE_BYTES)
                kind = image_type(data)
                if kind is None:
                    raise _bad(f"{str(name)[:80]} isn’t a picture. Nothing was loaded.")
                shot = Screenshot(user_id=user.id, trade_id=trade.id, position=position, content_type=kind, data=data)
                db.add(shot)
                db.flush()
                db.expunge(shot)
            added += 1
    return {"added": added, "skipped": skipped}


def _key(t: Any) -> tuple:
    return (t.date, t.time, t.pair, t.dir, Decimal(t.entry).normalize())


def _load_csv(db: Session, user: User, file: IO[bytes]) -> dict[str, int]:
    try:
        text = file.read(MAX_TRADES_FILE).decode("utf-8-sig")
    except UnicodeDecodeError:
        raise _bad("That isn’t a backup from this journal.") from None
    reader = csv.DictReader(io.StringIO(text, newline=""))
    if not {"date", "pair", "entry"} <= set(reader.fieldnames or []):
        raise _bad("That isn’t a backup from this journal.")

    # The CSV has no ids, so a trade with the same date, time, pair, side and entry counts as the same trade.
    have = Counter(_key(t) for t in db.scalars(select(Trade).where(Trade.user_id == user.id, Trade.deleted_at.is_(None))))
    added = skipped = 0
    for number, line in enumerate(reader, 1):
        raw: dict[str, Any] = {}
        for column in COLUMNS:
            value = line.get(column) or ""
            if value.startswith("'") and value[1:].startswith(FORMULA_START):
                value = value[1:]
            raw[column] = value
        raw["confluence"] = [part.strip() for part in raw["confluence"].split(",") if part.strip()]
        for column in ("stop", "target", "exit", "lots", "size"):
            raw[column] = raw[column] or None
        fields = _check(raw, number)
        if have[_key(fields)] > 0:
            have[_key(fields)] -= 1
            skipped += 1
            continue
        db.add(Trade(user_id=user.id, created_at=_in_order(number), **fields.model_dump()))
        added += 1
    return {"added": added, "skipped": skipped}


def _load(db: Session, user: User, file: IO[bytes]) -> dict[str, int]:
    is_zip = zipfile.is_zipfile(file)
    file.seek(0)
    result = _load_zip(db, user, file) if is_zip else _load_csv(db, user, file)
    db.commit()  # all or nothing: an error above leaves the journal as it was
    return result


@router.post("")
async def load(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, int]:
    with tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024) as file:
        async for chunk in request.stream():
            file.write(chunk)
        file.seek(0)
        return await run_in_threadpool(_load, db, user, file)
