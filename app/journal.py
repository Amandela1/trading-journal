"""Everything the pages need in one request, plus daily plans and reviews and weekly reviews."""
import datetime as dt
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import Backtest, Day, Notebook, User, Week
from .schemas import DayIn, NotebookIn, WeekIn, backtest_out, day_out, notebook_out, settings_out, week_out
from .security import current_user, now
from .trades import list_trades

router = APIRouter(prefix="/api")
MAX_PAGES = 300
CHANGED = "This was changed on another device after you opened it."


@router.get("/journal")
def journal(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return {
        "email": user.email, "name": user.name, "role": user.role, "has_recovery": user.recovery_hash is not None, "has_feed": bool(user.feed_key),
        "settings": settings_out(user),
        "trades": list_trades(False, user, db),
        "days": [day_out(d) for d in db.scalars(select(Day).where(Day.user_id == user.id).order_by(Day.date))],
        "weeks": [week_out(w) for w in db.scalars(select(Week).where(Week.user_id == user.id).order_by(Week.monday))],
        "notebook": [notebook_out(n) for n in db.scalars(select(Notebook).where(Notebook.user_id == user.id).order_by(Notebook.updated_at.desc()))],
        "backtests": [backtest_out(b) for b in db.scalars(select(Backtest).where(Backtest.user_id == user.id).order_by(Backtest.updated_at.desc()))],
    }


def _save(db: Session, item: Day | Week | Notebook, version: int | None) -> None:
    if item.id is not None:
        if version != item.version:
            raise HTTPException(409, CHANGED)
        item.version += 1
    else:
        db.add(item)
    try:
        db.commit()
    except IntegrityError:  # two devices created the same day at once
        db.rollback()
        raise HTTPException(409, CHANGED) from None
    db.refresh(item)


@router.put("/days/{date}")
def save_day(date: dt.date, body: DayIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    day = db.scalar(select(Day).where(Day.user_id == user.id, Day.date == date).with_for_update()) or Day(user_id=user.id, date=date)
    fields = body.model_dump(exclude={"version"})
    if day.planned_at is None and (fields["bias"] or fields["levels"] or fields["scenarios"]):
        day.planned_at = now()
    if day.reviewed_at is None and (fields["perfect"] or fields["actual"] or fields["gap"] or fields["stayed_out"]):
        day.reviewed_at = now()
    for key, value in fields.items():
        setattr(day, key, value)
    _save(db, day, body.version)
    return day_out(day)


@router.put("/weeks/{monday}")
def save_week(monday: dt.date, body: WeekIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    if monday.weekday() != 0:
        raise HTTPException(422, "A week starts on a Monday.")
    week = db.scalar(select(Week).where(Week.user_id == user.id, Week.monday == monday).with_for_update()) or Week(user_id=user.id, monday=monday)
    for key, value in body.model_dump(exclude={"version"}).items():
        setattr(week, key, value)
    _save(db, week, body.version)
    return week_out(week)


def _page(db: Session, user: User, page_id: uuid.UUID) -> Notebook:
    page = db.scalar(select(Notebook).where(Notebook.id == page_id, Notebook.user_id == user.id).with_for_update())
    if page is None:
        raise HTTPException(404, "That page is no longer here.")
    return page


@router.post("/notebook", status_code=201)
def add_page(body: NotebookIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    if db.scalar(select(func.count()).select_from(Notebook).where(Notebook.user_id == user.id)) >= MAX_PAGES:
        raise HTTPException(409, f"The notebook holds {MAX_PAGES} pages. Delete one you no longer need.")
    page = Notebook(user_id=user.id, **body.model_dump(exclude={"version"}))
    _save(db, page, None)
    return notebook_out(page)


@router.put("/notebook/{page_id}")
def save_page(page_id: uuid.UUID, body: NotebookIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    page = _page(db, user, page_id)
    for key, value in body.model_dump(exclude={"version"}).items():
        setattr(page, key, value)
    _save(db, page, body.version)
    return notebook_out(page)


@router.delete("/notebook/{page_id}", status_code=204)
def delete_page(page_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    db.delete(_page(db, user, page_id))
    db.commit()
