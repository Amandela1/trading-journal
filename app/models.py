import datetime as dt
import uuid
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, LargeBinary, Numeric, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

Price = Numeric(18, 6)
Moment = DateTime(timezone=True)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # always lower case
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())


class LoginSession(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[dt.datetime] = mapped_column(Moment)
    user: Mapped[User] = relationship()


class FailedAttempt(Base):
    """One row for each wrong password or setup code, so guessing can be slowed down."""

    __tablename__ = "failed_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(300))
    at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())

    __table_args__ = (Index("ix_failed_attempts_key_at", "key", "at"),)


class Trade(Base):
    __tablename__ = "trades"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[dt.date]
    time: Mapped[str] = mapped_column(String(5), default="")
    pair: Mapped[str] = mapped_column(String(20))
    dir: Mapped[str] = mapped_column(String(4), default="")
    entry: Mapped[Decimal] = mapped_column(Price)
    stop: Mapped[Decimal | None] = mapped_column(Price)
    target: Mapped[Decimal | None] = mapped_column(Price)
    exit: Mapped[Decimal | None] = mapped_column(Price)
    lots: Mapped[Decimal | None] = mapped_column(Price)
    size: Mapped[Decimal | None] = mapped_column(Price)  # dollars per 1.00 move, for one lot
    session: Mapped[str] = mapped_column(String(40), default="")
    plan: Mapped[str] = mapped_column(String(20), default="")
    emotion: Mapped[str] = mapped_column(String(20), default="")
    rating: Mapped[str] = mapped_column(String(2), default="")
    confluence: Mapped[list[str]] = mapped_column(ARRAY(String(40)), default=list)
    reason: Mapped[str] = mapped_column(Text, default="")
    mistakes: Mapped[str] = mapped_column(Text, default="")
    lesson: Mapped[str] = mapped_column(Text, default="")
    url: Mapped[str] = mapped_column(String(500), default="")
    version: Mapped[int] = mapped_column(default=1)  # stops two devices overwriting each other
    created_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())
    updated_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now(), onupdate=func.now())
    deleted_at: Mapped[dt.datetime | None] = mapped_column(Moment)

    screenshots: Mapped[list["Screenshot"]] = relationship(order_by="Screenshot.position", back_populates="trade")

    __table_args__ = (
        CheckConstraint("dir in ('BUY', 'SELL', '')", name="ck_trades_dir"),
        Index("ix_trades_user_date", "user_id", "date"),
    )


class Screenshot(Base):
    """Kept in the database because hosting services wipe files saved next to the app."""

    __tablename__ = "screenshots"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    trade_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("trades.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(default=0)
    content_type: Mapped[str] = mapped_column(String(20))
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, deferred=True)
    created_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())
    trade: Mapped[Trade | None] = relationship(back_populates="screenshots")
