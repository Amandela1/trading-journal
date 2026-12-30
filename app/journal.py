"""Everything the pages need in one request, plus daily plans and reviews and weekly reviews."""
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import Day, User, Week
from .schemas import DayIn, WeekIn, day_out, settings_out, week_out
from .security import current_user, now
from .trades import list_trades

router = APIRouter(prefix="/api")
CHANGED = "This was changed on another device after you opened it."


@router.get("/journal")
def journal(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return {
        "email": user.email, "name": user.name, "role": user.role, "has_recovery": user.recovery_hash is not None,
        "settings": settings_out(user),
        "trades": list_trades(False, user, db),
        "days": [day_out(d) for d in db.scalars(select(Day).where(Day.user_id == user.id).order_by(Day.date))],
        "weeks": [week_out(w) for w in db.scalars(select(Week).where(Week.user_id == user.id).order_by(Week.monday))],
    }


def _save(db: Session, item: Day | Week, version: int | None) -> None:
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
