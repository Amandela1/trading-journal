import datetime as dt
import uuid
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from .config import MAX_STORAGE_BYTES
from .db import get_db
from .images import image_type
from .models import Screenshot, Trade, User
from .schemas import BACKTEST, ImportIn, TradeIn, trade_out
from .security import current_user, now

router = APIRouter(prefix="/api")
KEEP_DELETED = dt.timedelta(days=30)
KEEP_UNUSED_IMAGES = dt.timedelta(days=1)


def _find(db: Session, user: User, trade_id: uuid.UUID, *, deleted: bool = False) -> Trade:
    trade = db.scalar(select(Trade).where(Trade.id == trade_id, Trade.user_id == user.id).with_for_update())
    if trade is None or (trade.deleted_at is not None) != deleted:
        raise HTTPException(404, "That trade is no longer here.")
    return trade


def _set_images(db: Session, user: User, trade: Trade, ids: list[uuid.UUID]) -> None:
    ids = list(dict.fromkeys(ids))
    found = {s.id: s for s in db.scalars(select(Screenshot).where(Screenshot.id.in_(ids), Screenshot.user_id == user.id))}
    if any(i not in found or found[i].trade_id not in (None, trade.id) for i in ids):
        raise HTTPException(422, "One of the screenshots is missing. Remove it, add it again, then save.")
    for shot in list(trade.screenshots):
        if shot.id not in found:
            db.delete(shot)
    for position, i in enumerate(ids):
        found[i].trade_id, found[i].position = trade.id, position


def _save(db: Session, user: User, trade: Trade, body: TradeIn) -> dict:
    for key, value in body.model_dump(exclude={"images", "version"}).items():
        setattr(trade, key, value)
    if trade.backtest:
        trade.account = BACKTEST  # it can be edited, but never moved into the real results
    _set_images(db, user, trade, body.images)
    db.commit()
    db.refresh(trade)
    return trade_out(trade)


@router.get("/trades")
def list_trades(deleted: bool = False, user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[dict]:
    query = select(Trade).where(Trade.user_id == user.id).options(selectinload(Trade.screenshots))
    if deleted:
        query = query.where(Trade.deleted_at > now() - KEEP_DELETED).order_by(Trade.deleted_at.desc())
    else:
        query = query.where(Trade.deleted_at.is_(None)).order_by(Trade.date, Trade.time, Trade.created_at)
    return [trade_out(t) for t in db.scalars(query)]


@router.post("/trades", status_code=201)
def create_trade(body: TradeIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    trade = Trade(id=uuid.uuid4(), user_id=user.id, **body.model_dump(exclude={"images", "version"}))
    db.add(trade)
    db.flush()
    return _save(db, user, trade, body)


@router.post("/trades/import")
def import_trades(body: ImportIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Adds trades from a broker's file. The same trade always gets the same id, so loading a file twice adds nothing."""
    wanted: dict[uuid.UUID, dict] = {}
    seen: Counter[str] = Counter()
    for item in body.trades:
        fields = item.model_dump(exclude={"ref"})
        name = item.ref
        if not name:
            name = "|".join([fields["date"].isoformat(), fields["time"], fields["pair"], fields["dir"], f"{fields['entry']:f}", f"{fields['lots'] or 0:f}"])
            seen[name] += 1
            name += f"#{seen[name]}"
        wanted.setdefault(uuid.uuid5(user.id, f"import:{item.account}:{name}"), fields)
    # Trades deleted on purpose are found here too, so they do not come back.
    have = {t.id: t for t in db.scalars(select(Trade).where(Trade.id.in_(wanted), Trade.user_id == user.id).with_for_update())}
    added, closed = [], []
    for trade_id, fields in wanted.items():
        old = have.get(trade_id)
        if old is None:
            added.append(Trade(id=trade_id, user_id=user.id, **fields))
        elif old.deleted_at is None and old.exit is None and fields["exit"] is not None:
            old.exit, old.money, old.ended = fields["exit"], fields["money"], old.ended or fields["ended"]
            old.stop, old.target = old.stop or fields["stop"], old.target or fields["target"]
            old.version += 1
            closed.append(old)
    db.add_all(added)
    db.commit()
    return {"added": len(added), "closed": len(closed), "skipped": len(body.trades) - len(added) - len(closed), "trades": [trade_out(t) for t in added + closed]}


@router.put("/trades/{trade_id}")
def update_trade(trade_id: uuid.UUID, body: TradeIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    trade = _find(db, user, trade_id)
    if body.version != trade.version:
        raise HTTPException(409, "This trade was changed on another device after you opened it.")
    trade.version += 1
    return _save(db, user, trade, body)


@router.delete("/trades/{trade_id}", status_code=204)
def delete_trade(trade_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    _find(db, user, trade_id).deleted_at = now()
    db.execute(delete(Trade).where(Trade.user_id == user.id, Trade.deleted_at < now() - KEEP_DELETED))
    db.commit()


@router.post("/trades/{trade_id}/restore")
def restore_trade(trade_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    trade = _find(db, user, trade_id, deleted=True)
    trade.deleted_at = None
    db.commit()
    return trade_out(trade)


def _store_screenshot(db: Session, user: User, data: bytes) -> str:
    kind = image_type(data)
    if kind is None:
        raise HTTPException(415, "Use a PNG, JPG or WebP picture.")
    # Pictures added to a trade that was never saved.
    db.execute(delete(Screenshot).where(
        Screenshot.user_id == user.id, Screenshot.trade_id.is_(None), Screenshot.created_at < now() - KEEP_UNUSED_IMAGES
    ))
    used = db.scalar(select(func.coalesce(func.sum(func.length(Screenshot.data)), 0)).where(Screenshot.user_id == user.id))
    if used + len(data) > MAX_STORAGE_BYTES:
        raise HTTPException(413, "Your screenshot space is full. Remove some old screenshots first.")
    shot = Screenshot(id=uuid.uuid4(), user_id=user.id, content_type=kind, data=data)
    db.add(shot)
    db.commit()
    return str(shot.id)


@router.post("/screenshots", status_code=201)
async def upload_screenshot(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return {"id": await run_in_threadpool(_store_screenshot, db, user, await request.body())}


@router.get("/screenshots/{shot_id}")
def get_screenshot(shot_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    row = db.execute(
        select(Screenshot.content_type, Screenshot.data).where(Screenshot.id == shot_id, Screenshot.user_id == user.id)
    ).first()
    if row is None:
        raise HTTPException(404, "That screenshot is no longer here.")
    return Response(row.data, media_type=row.content_type, headers={"Cache-Control": "private, max-age=31536000, immutable"})


