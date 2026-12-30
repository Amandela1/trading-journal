import datetime as dt
import hashlib
import hmac
import secrets
import threading

from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error, InvalidHashError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .config import SESSION_DAYS, settings
from .db import get_db
from .models import FailedAttempt, LoginSession, User

# The OWASP minimum for Argon2id, so it also runs on small free servers.
_hasher = PasswordHasher(time_cost=2, memory_cost=19_456, parallelism=1)
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))
# Each check uses about 20 MB, so many logins at once must not fill the server's memory.
_hash_slots = threading.BoundedSemaphore(4)

COOKIE = "__Host-journal" if settings.production else "journal"
MAX_FAILURES = 10
WINDOW = dt.timedelta(minutes=15)


def now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def hash_password(password: str) -> str:
    with _hash_slots:
        return _hasher.hash(password)


def verify_password(password: str, stored: str | None) -> bool:
    """With no stored hash it still does the work, so timing does not reveal which emails exist."""
    try:
        with _hash_slots:
            return _hasher.verify(stored or _DUMMY_HASH, password) and stored is not None
    except (Argon2Error, InvalidHashError):
        return False


def code_matches(code: str) -> bool:
    return hmac.compare_digest(code.strip().encode(), settings.setup_code.encode())


def check_not_blocked(db: Session, key: str, limit: int = MAX_FAILURES) -> None:
    failures = db.scalar(select(func.count()).where(FailedAttempt.key == key, FailedAttempt.at > now() - WINDOW))
    if failures >= limit:
        raise HTTPException(429, "Too many wrong tries. Wait 15 minutes, then try again.")


def record_failure(db: Session, key: str) -> None:
    db.execute(delete(FailedAttempt).where(FailedAttempt.at < now() - WINDOW))
    db.add(FailedAttempt(key=key))
    db.commit()


def clear_failures(db: Session, key: str) -> None:
    db.execute(delete(FailedAttempt).where(FailedAttempt.key == key))


def digest(token: str) -> str:
    """For long random codes only. Passwords use hash_password."""
    return hashlib.sha256(token.encode()).hexdigest()


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE, token, max_age=SESSION_DAYS * 86_400, path="/", httponly=True, secure=settings.production, samesite="lax"
    )


def clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/", httponly=True, secure=settings.production, samesite="lax")


def start_session(db: Session, response: Response, user: User) -> None:
    token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now()))
    db.add(LoginSession(token_hash=digest(token), user_id=user.id, expires_at=now() + dt.timedelta(days=SESSION_DAYS)))
    db.commit()
    _set_cookie(response, token)


def end_session(db: Session, request: Request, response: Response) -> None:
    if token := request.cookies.get(COOKIE):
        db.execute(delete(LoginSession).where(LoginSession.token_hash == digest(token)))
        db.commit()
    clear_cookie(response)


def end_all_sessions(db: Session, user: User) -> None:
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))


def current_user(request: Request, response: Response, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE)
    session = db.get(LoginSession, digest(token)) if token else None
    if session is None or session.expires_at < now():
        raise HTTPException(401, "Please log in.")
    # Stay logged in while the journal is being used.
    if session.expires_at < now() + dt.timedelta(days=SESSION_DAYS - 1):
        session.expires_at = now() + dt.timedelta(days=SESSION_DAYS)
        db.commit()
        _set_cookie(response, token)
    return session.user
