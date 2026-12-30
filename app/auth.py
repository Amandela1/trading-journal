from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from . import security
from .accounts import get_site
from .db import get_db
from .models import User
from .schemas import LoginIn, PasswordIn, SetupIn

router = APIRouter(prefix="/api")


@router.get("/me")
def me(request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    try:
        email = security.current_user(request, response, db).email
    except HTTPException:
        email = None
    needs_setup = email is None and not db.scalar(select(func.count()).select_from(User))
    return {"email": email, "needs_setup": needs_setup, "signup": "closed" if needs_setup else get_site(db).signup}


@router.post("/setup")
def setup(body: SetupIn, response: Response, db: Session = Depends(get_db)) -> dict:
    """Creates the owner's account. Later, the same code sets a new password if the old one is lost."""
    security.check_not_blocked(db, "setup")
    if not security.code_matches(body.code):
        security.record_failure(db, "setup")
        raise HTTPException(403, "That setup code is not right.")

    password_hash = security.hash_password(body.password)
    db.execute(text("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE"))  # two devices setting up at once
    user = db.scalar(select(User).where(User.role == "owner"))
    if user is None:
        user = User(email=body.email, password_hash=password_hash, role="owner", settings={})
        db.add(user)
        db.flush()
    elif user.email != body.email:
        raise HTTPException(409, "The owner’s account uses a different email.")
    else:
        user.password_hash = password_hash
        security.end_all_sessions(db, user)
    security.clear_failures(db, "setup")
    security.clear_failures(db, f"login:{user.email}")
    security.start_session(db, response, user)
    return {"email": user.email}


@router.post("/login")
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)) -> dict:
    key = f"login:{body.email}"
    security.check_not_blocked(db, key)
    user = db.scalar(select(User).where(User.email == body.email))
    if not security.verify_password(body.password, user.password_hash if user else None):
        security.record_failure(db, key)
        raise HTTPException(401, "That email and password don’t match.")
    security.clear_failures(db, key)
    security.start_session(db, response, user)
    return {"email": user.email}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> None:
    security.end_session(db, request, response)


@router.post("/password", status_code=204)
def change_password(
    body: PasswordIn, response: Response, user: User = Depends(security.current_user), db: Session = Depends(get_db)
) -> None:
    """Also logs out every other device."""
    key = f"login:{user.email}"
    security.check_not_blocked(db, key)
    if not security.verify_password(body.current, user.password_hash):
        security.record_failure(db, key)
        raise HTTPException(403, "Your current password is not right.")
    user.password_hash = security.hash_password(body.new)
    security.end_all_sessions(db, user)
    security.start_session(db, response, user)
