"""Sign-up, lost passwords, personal settings and closing an account."""
import datetime as dt
import hmac
import secrets

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from . import security
from .config import MAX_SIGNUPS_PER_HOUR, MAX_USERS
from .db import get_db
from .models import Site, User
from .schemas import ConfirmIn, RecoverIn, SignupIn, SiteIn, UserSettings, settings_out

router = APIRouter(prefix="/api")
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no letters that look like numbers


def make_code(groups: int = 4) -> str:
    return "-".join("".join(secrets.choice(ALPHABET) for _ in range(5)) for _ in range(groups))


def get_site(db: Session) -> Site:
    site = db.get(Site, 1)
    if site is None:
        db.execute(text("INSERT INTO site (id, signup, invite_code) VALUES (1, 'invite', :c) ON CONFLICT DO NOTHING"), {"c": make_code(2)})
        db.commit()
        site = db.get(Site, 1)
    return site


def _tidy(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def new_recovery_code(user: User) -> str:
    code = make_code()
    user.recovery_hash = security.digest(_tidy(code))
    return code


def owner(user: User = Depends(security.current_user)) -> User:
    if user.role != "owner":
        raise HTTPException(403, "Only the owner of this site can do that.")
    return user


def _check_password(db: Session, user: User, password: str) -> None:
    key = f"login:{user.email}"
    security.check_not_blocked(db, key)
    if not security.verify_password(password, user.password_hash):
        security.record_failure(db, key)
        raise HTTPException(403, "That password is not right.")


@router.post("/signup", status_code=201)
def signup(body: SignupIn, response: Response, db: Session = Depends(get_db)) -> dict:
    site = get_site(db)
    if site.signup == "closed" or not db.scalar(select(func.count()).select_from(User)):
        raise HTTPException(403, "Sign-up is closed.")
    if site.signup == "invite":
        security.check_not_blocked(db, "signup", limit=50)
        if not hmac.compare_digest(_tidy(body.invite).encode(), _tidy(site.invite_code).encode()):
            security.record_failure(db, "signup")
            raise HTTPException(403, "That invite code is not right.")
    hour_ago = security.now() - dt.timedelta(hours=1)
    if (
        db.scalar(select(func.count()).select_from(User)) >= MAX_USERS
        or db.scalar(select(func.count()).where(User.created_at > hour_ago)) >= MAX_SIGNUPS_PER_HOUR
    ):
        raise HTTPException(429, "No more accounts can be made right now. Try again later.")
    password_hash = security.hash_password(body.password)
    db.execute(text("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE"))
    if db.scalar(select(User.id).where(User.email == body.email)):
        raise HTTPException(409, "That email already has an account. Log in instead.")
    user = User(email=body.email, name=body.name, password_hash=password_hash, settings={})
    db.add(user)
    code = new_recovery_code(user)
    db.flush()
    security.start_session(db, response, user)
    return {"email": user.email, "recovery_code": code}


@router.post("/recover")
def recover(body: RecoverIn, response: Response, db: Session = Depends(get_db)) -> dict:
    """Sets a new password with the recovery code. The code works once and is replaced."""
    key = f"recover:{body.email}"
    security.check_not_blocked(db, key)
    user = db.scalar(select(User).where(User.email == body.email).with_for_update())
    stored = (user.recovery_hash if user else None) or ""
    if not hmac.compare_digest(security.digest(_tidy(body.code)), stored):
        security.record_failure(db, key)
        raise HTTPException(403, "That email and recovery code don’t match.")
    user.password_hash = security.hash_password(body.password)
    code = new_recovery_code(user)
    security.end_all_sessions(db, user)
    security.clear_failures(db, key)
    security.clear_failures(db, f"login:{user.email}")
    security.start_session(db, response, user)
    return {"email": user.email, "recovery_code": code}


@router.post("/recovery-code")
def replace_recovery_code(body: ConfirmIn, user: User = Depends(security.current_user), db: Session = Depends(get_db)) -> dict:
    _check_password(db, user, body.password)
    code = new_recovery_code(user)
    db.commit()
    return {"recovery_code": code}


@router.put("/settings")
def save_settings(body: UserSettings, user: User = Depends(security.current_user), db: Session = Depends(get_db)) -> dict:
    user.settings = body.model_dump(mode="json")
    db.commit()
    return settings_out(user)


@router.put("/name", status_code=204)
def save_name(body: dict[str, str], user: User = Depends(security.current_user), db: Session = Depends(get_db)) -> None:
    name = body.get("name", "").strip()
    if len(name) > 60:
        raise HTTPException(422, "Use a name of 60 characters or fewer.")
    user.name = name
    db.commit()


@router.post("/account/delete", status_code=204)
def delete_account(body: ConfirmIn, response: Response, user: User = Depends(security.current_user), db: Session = Depends(get_db)) -> None:
    """Removes the account with every trade, plan, review and screenshot."""
    _check_password(db, user, body.password)
    if user.role == "owner":
        raise HTTPException(409, "The owner’s account can’t be deleted here.")
    db.delete(user)
    db.commit()
    security.clear_cookie(response)


def _site_out(db: Session, site: Site) -> dict:
    return {"signup": site.signup, "invite_code": site.invite_code, "users": db.scalar(select(func.count()).select_from(User))}


@router.get("/site")
def read_site(_: User = Depends(owner), db: Session = Depends(get_db)) -> dict:
    return _site_out(db, get_site(db))


@router.put("/site")
def save_site(body: SiteIn, _: User = Depends(owner), db: Session = Depends(get_db)) -> dict:
    site = get_site(db)
    site.signup = body.signup
    if body.new_code:
        site.invite_code = make_code(2)
    db.commit()
    return _site_out(db, site)
