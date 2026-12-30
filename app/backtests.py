"""Practice runs over old candles. The browser plays the candles. This keeps how far each run got, and its trades."""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .db import get_db
from .journal import CHANGED
from .models import Backtest, Trade, User
from .schemas import BACKTEST, BacktestFields, BacktestStep, backtest_out, floats, trade_out
from .security import current_user

router = APIRouter(prefix="/api/backtests")
MAX_BACKTESTS = 100


def _find(db: Session, user: User, test_id: uuid.UUID) -> Backtest:
    test = db.scalar(select(Backtest).where(Backtest.id == test_id, Backtest.user_id == user.id).with_for_update())
    if test is None:
        raise HTTPException(404, "That backtest is no longer here.")
    return test


@router.post("", status_code=201)
def start(body: BacktestFields, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    if db.scalar(select(func.count()).select_from(Backtest).where(Backtest.user_id == user.id)) >= MAX_BACKTESTS:
        raise HTTPException(409, f"You have {MAX_BACKTESTS} backtests. Delete one you no longer need.")
    test = Backtest(user_id=user.id, **body.model_dump(exclude={"state"}), state=floats(body.state.model_dump()))
    db.add(test)
    db.commit()
    return backtest_out(test)


@router.put("/{test_id}")
def save(test_id: uuid.UUID, body: BacktestStep, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    test, trade = _find(db, user, test_id), None
    if body.version != test.version:
        raise HTTPException(409, CHANGED)
    test.name, test.at, test.risk, test.state = body.name, body.at, body.risk, floats(body.state.model_dump())
    test.version += 1
    if body.trade:
        trade = Trade(user_id=user.id, backtest=str(test.id), **body.trade.model_dump() | {"account": BACKTEST})
        db.add(trade)
    db.commit()
    return {"backtest": backtest_out(test), "trade": trade_out(trade) if trade else None}


@router.delete("/{test_id}", status_code=204)
def remove(test_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    test = _find(db, user, test_id)
    db.execute(delete(Trade).where(Trade.user_id == user.id, Trade.backtest == str(test.id)))
    db.delete(test)
    db.commit()
