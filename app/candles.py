"""Candles for trade replay: stored for each user, loaded from a file or from the user's own Twelve Data key."""
import base64
import binascii
import datetime as dt
import json
import re
import struct
import urllib.error
import urllib.parse
import urllib.request
import zlib
from collections.abc import Iterable

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .config import MAX_CANDLE_DAYS
from .db import get_db
from .models import CandleDay, User
from .schemas import CandleRange, CandlesIn, FeedKeyIn, PairName
from .security import current_user, now

router = APIRouter(prefix="/api/candles")
ROW = struct.Struct("<5i")  # minute of the day, open, high, low, close
Rows = list[tuple[int, int, int, int, int]]
MAX_RANGE = dt.timedelta(days=100)
FEED = "https://api.twelvedata.com/time_series"
DAY = dt.timedelta(days=1)


def _check(raw: bytes, step: int) -> Rows:
    rows = list(ROW.iter_unpack(raw)) if raw and len(raw) % ROW.size == 0 else []
    last = -1
    for minute, open_, high, low, close in rows:
        if not last < minute < 1440 or minute % step or not 0 < low <= min(open_, close) or high < max(open_, close):
            rows = []
            break
        last = minute
    if not rows:
        raise HTTPException(422, "Those candles can’t be read. Nothing was loaded for that part of the file.")
    return rows


def _pack(rows: Rows) -> bytes:
    return zlib.compress(b"".join(ROW.pack(*row) for row in rows), 9)


def _hourly(rows: Rows) -> Rows:
    hours: dict[int, list[int]] = {}
    for minute, open_, high, low, close in rows:
        start = minute // 60 * 60
        hour = hours.setdefault(start, [open_, high, low, close])
        hour[1], hour[2], hour[3] = max(hour[1], high), min(hour[2], low), close
    return [(start, *prices) for start, prices in hours.items()]


def _store(db: Session, user: User, pair: str, step: int, digits: int, days: dict[dt.date, Rows], source: str) -> None:
    """Keeps the finer candles when a day is already there, unless that day was still running."""
    if not days:
        return
    today = now().date()
    query = insert(CandleDay).values([{
        "user_id": user.id, "pair": pair, "day": day, "step": step, "digits": digits, "data": _pack(rows), "hours": _pack(_hourly(rows)),
        "source": source, "complete": day < today,
    } for day, rows in days.items()])
    new = query.excluded
    query = query.on_conflict_do_update(
        index_elements=["user_id", "pair", "day"],
        set_={k: getattr(new, k) for k in ("step", "digits", "data", "hours", "source", "complete")},
        where=(new.step < CandleDay.step) | ((new.step == CandleDay.step) & (new.complete | ~CandleDay.complete)),
    )
    db.execute(query)
    if db.scalar(select(func.count()).select_from(CandleDay).where(CandleDay.user_id == user.id)) > MAX_CANDLE_DAYS:
        db.rollback()
        raise HTTPException(413, f"Your chart space holds {MAX_CANDLE_DAYS} days. Remove a pair you no longer need, then try again.")
    db.commit()


def _out(db: Session, user: User, body: CandleRange) -> dict:
    """Days before `fine` come as hourly candles, to keep the answer small."""
    if not dt.timedelta(0) <= body.end - body.start <= MAX_RANGE:
        raise HTTPException(422, "Ask for at most 100 days of candles.")
    found = db.scalars(select(CandleDay).where(CandleDay.user_id == user.id, CandleDay.pair == body.pair, CandleDay.day.between(body.start, body.end)))
    days = {}
    for d in found:
        coarse = d.day < body.fine and d.step < 60
        days[d.day.isoformat()] = {"step": 60 if coarse else d.step, "digits": d.digits, "data": base64.b64encode(zlib.decompress(d.hours if coarse else d.data)).decode()}
    return {"days": days}


@router.get("")
def coverage(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[dict]:
    query = select(CandleDay.pair, func.count(), func.min(CandleDay.day), func.max(CandleDay.day), func.min(CandleDay.step)).where(CandleDay.user_id == user.id).group_by(CandleDay.pair)
    return [{"pair": pair, "days": days, "first": first.isoformat(), "last": last.isoformat(), "step": step} for pair, days, first, last, step in db.execute(query.order_by(CandleDay.pair))]


@router.post("")
def upload(body: CandlesIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    days = {}
    for day, text in body.days.items():
        try:
            days[day] = _check(base64.b64decode(text, validate=True), body.step)
        except binascii.Error:
            _check(b"", 1)
    _store(db, user, body.pair, body.step, body.digits, days, "file")
    return {"saved": len(days)}


@router.post("/read")
def read(body: CandleRange, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return _out(db, user, body)


@router.put("/key", status_code=204)
def save_key(body: FeedKeyIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    if body.key:
        _ask(body.key, {"symbol": "EUR/USD", "interval": "1h", "outputsize": 1})  # refuses a mistyped key at once
    user.feed_key = body.key or None
    db.commit()


def _open(url: str, key: str) -> dict:
    request = urllib.request.Request(url, headers={"Authorization": f"apikey {key}", "User-Agent": "trading-journal"})
    try:
        with urllib.request.urlopen(request, timeout=25) as response:  # noqa: S310, the address is fixed above
            return json.load(response)
    except urllib.error.HTTPError as error:
        try:
            return json.load(error)
        except ValueError:
            return {"status": "error", "code": error.code}
    except (OSError, ValueError):
        return {"status": "error", "code": 503}


def _ask(key: str, params: dict) -> list[dict]:
    answer = _open(f"{FEED}?{urllib.parse.urlencode({**params, 'timezone': 'UTC', 'order': 'ASC'})}", key)
    if answer.get("status") != "error":
        return answer.get("values") or []
    code, message = answer.get("code"), str(answer.get("message", ""))
    if "no data" in message.lower():
        return []
    raise HTTPException(*{
        401: (422, "Twelve Data doesn’t accept that key. Copy it again from your Twelve Data page."),
        403: (422, "Your Twelve Data plan doesn’t include this pair. Load a file instead."),
        404: (422, "Twelve Data doesn’t have this pair. Load a file instead."),
        429: (429, "Twelve Data’s free plan allows 8 requests a minute and 800 a day. Wait a minute, then try again."),
    }.get(code, (502, "Twelve Data isn’t answering properly. Try again in a few minutes.")))


def _symbol(pair: str) -> str:
    match = re.fullmatch(r"([A-Z]{3})[._-]?([A-Z]{3})", pair)
    if not match:
        raise HTTPException(422, f"Twelve Data’s free plan has no {pair}. Load a file instead.")
    return "/".join(match.groups())


def _read_values(values: Iterable[dict]) -> tuple[int, dict[dt.date, Rows]]:
    """Groups the feed's rows by day. Prices become whole numbers with a fixed number of decimals."""
    values = list(values)
    digits = min(5, max((len(v[k].rstrip("0").partition(".")[2]) for v in values for k in ("open", "high", "low", "close")), default=0))
    if values and float(values[0]["close"]) > 5000:
        digits = min(digits, 3)
    days: dict[dt.date, Rows] = {}
    for v in values:
        moment = dt.datetime.fromisoformat(v["datetime"])
        open_, high, low, close = (round(float(v[k]) * 10**digits) for k in ("open", "high", "low", "close"))
        days.setdefault(moment.date(), []).append((moment.hour * 60 + moment.minute, open_, max(high, open_, close), min(low, open_, close), close))
    return digits, days


@router.post("/fetch")
def fetch(body: CandleRange, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Gets the missing days with the user's own key: one-minute candles from `fine` on, hourly ones before it."""
    if not user.feed_key:
        raise HTTPException(409, "Add your Twelve Data key first.")
    if body.end - body.start > MAX_RANGE:
        raise HTTPException(422, "Ask for at most 100 days of candles.")
    key, symbol, today = user.feed_key, _symbol(body.pair), now().date()
    end = min(body.end, today)
    have = {day: (step, complete) for day, step, complete in db.execute(select(CandleDay.day, CandleDay.step, CandleDay.complete).where(
        CandleDay.user_id == user.id, CandleDay.pair == body.pair, CandleDay.day.between(body.start, end)))}
    db.commit()  # no transaction is held open while the feed answers

    def missing(day: dt.date, step: int) -> bool:
        return day.weekday() != 5 and (day not in have or have[day][0] > step or not have[day][1])

    every = [body.start + i * DAY for i in range((end - body.start).days + 1)]
    for step, interval, span in ((60, "1h", 100), (1, "1min", 3)):  # one request holds 5000 candles
        days = [day for day in every if (day >= body.fine) == (step == 1) and missing(day, step)]
        while days:
            first = days[0]
            last = max(d for d in days if d - first < span * DAY)
            days = [d for d in days if d > last]
            values = _ask(key, {"symbol": symbol, "interval": interval, "outputsize": 5000, "start_date": f"{first} 00:00:00", "end_date": f"{last} 23:59:59"})
            digits, found = _read_values(values)
            _store(db, user, body.pair, step, digits, found, "twelvedata")
    return _out(db, user, body)


@router.delete("/{pair}", status_code=204)
def remove(pair: PairName, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    db.execute(delete(CandleDay).where(CandleDay.user_id == user.id, CandleDay.pair == pair))
    db.commit()
