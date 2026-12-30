import datetime as dt
import uuid
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, LargeBinary, Numeric, String, Text, UniqueConstraint, Uuid, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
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
    name: Mapped[str] = mapped_column(String(60), default="", server_default="")
    role: Mapped[str] = mapped_column(String(10), default="member", server_default="member")  # or "owner"
    recovery_hash: Mapped[str | None] = mapped_column(String(64))
    settings: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    feed_key: Mapped[str | None] = mapped_column(String(100))  # the user's own Twelve Data key, never sent back
    created_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())


class Site(Base):
    """One row: who may sign up."""

    __tablename__ = "site"

    id: Mapped[int] = mapped_column(primary_key=True)
    signup: Mapped[str] = mapped_column(String(10), default="invite")  # closed, invite or open
    invite_code: Mapped[str] = mapped_column(String(40))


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
    setup: Mapped[str] = mapped_column(String(60), default="", server_default="")
    scenario: Mapped[str] = mapped_column(String(120), default="", server_default="")  # from that day's plan
    tags: Mapped[list[str]] = mapped_column(ARRAY(String(60)), default=list, server_default="{}")  # mistakes
    best: Mapped[Decimal | None] = mapped_column(Price)  # best price reached while the trade was open
    stop_move: Mapped[str] = mapped_column(String(20), default="", server_default="")
    hit_later: Mapped[str] = mapped_column(String(3), default="", server_default="")  # did the target hit after the exit?
    account: Mapped[str] = mapped_column(String(20), default="main", server_default="main")  # an account id from the settings
    money: Mapped[Decimal | None] = mapped_column(Price)  # the broker's real result, after costs
    ended: Mapped[str] = mapped_column(String(16), default="", server_default="")  # when it closed, on the user's clock
    backtest: Mapped[str] = mapped_column(String(36), default="", server_default="")  # the id of the backtest it was taken in
    version: Mapped[int] = mapped_column(default=1)  # stops two devices overwriting each other
    created_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now())
    updated_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now(), onupdate=func.now())
    deleted_at: Mapped[dt.datetime | None] = mapped_column(Moment)

    screenshots: Mapped[list["Screenshot"]] = relationship(order_by="Screenshot.position", back_populates="trade")

    __table_args__ = (
        CheckConstraint("dir in ('BUY', 'SELL', '')", name="ck_trades_dir"),
        Index("ix_trades_user_date", "user_id", "date"),
    )


class Day(Base):
    """The plan before trading and the review after it."""

    __tablename__ = "days"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[dt.date]
    bias: Mapped[str] = mapped_column(String(10), default="")
    levels: Mapped[str] = mapped_column(Text, default="")
    news: Mapped[str] = mapped_column(Text, default="")
    scenarios: Mapped[list] = mapped_column(JSONB, default=list)
    perfect: Mapped[str] = mapped_column(Text, default="")
    actual: Mapped[str] = mapped_column(Text, default="")
    gap: Mapped[str] = mapped_column(Text, default="")
    stayed_out: Mapped[bool] = mapped_column(default=False)
    planned_at: Mapped[dt.datetime | None] = mapped_column(Moment)  # set once, when the plan is first written
    reviewed_at: Mapped[dt.datetime | None] = mapped_column(Moment)
    version: Mapped[int] = mapped_column(default=1)

    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_days_user_date"),)


class Week(Base):
    __tablename__ = "weeks"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    monday: Mapped[dt.date]
    worked: Mapped[str] = mapped_column(Text, default="")
    change: Mapped[str] = mapped_column(Text, default="")
    focus: Mapped[str] = mapped_column(String(300), default="")
    version: Mapped[int] = mapped_column(default=1)

    __table_args__ = (UniqueConstraint("user_id", "monday", name="uq_weeks_user_monday"),)


class CandleDay(Base):
    """One day (UTC) of candles for one pair, packed small. Belongs to one user, as market data may not be shared."""

    __tablename__ = "candle_days"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    pair: Mapped[str] = mapped_column(String(20), primary_key=True)
    day: Mapped[dt.date] = mapped_column(primary_key=True)
    step: Mapped[int]  # minutes in one candle
    digits: Mapped[int]
    data: Mapped[bytes] = mapped_column(LargeBinary)
    hours: Mapped[bytes] = mapped_column(LargeBinary)  # the same day as hourly candles, for the bigger picture
    source: Mapped[str] = mapped_column(String(20))
    complete: Mapped[bool] = mapped_column(default=True)


class Backtest(Base):
    """A practice run over old candles. The trades taken in it are ordinary trades that carry its id."""

    __tablename__ = "backtests"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    pair: Mapped[str] = mapped_column(String(20))
    started: Mapped[int]  # both in minutes since 1970, UTC
    at: Mapped[int]
    balance: Mapped[Decimal] = mapped_column(Price)
    risk: Mapped[Decimal] = mapped_column(Price)  # dollars for each trade
    size: Mapped[Decimal] = mapped_column(Price)  # dollars per 1.00 move, for one lot
    spread: Mapped[Decimal | None] = mapped_column(Price)
    state: Mapped[dict] = mapped_column(JSONB, default=dict)  # the waiting order, the open trade and how the chart looks
    version: Mapped[int] = mapped_column(default=1)
    updated_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now(), onupdate=func.now())


class Notebook(Base):
    """A page of free writing."""

    __tablename__ = "notebook"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text, default="")
    pinned: Mapped[bool] = mapped_column(default=False)
    updated_at: Mapped[dt.datetime] = mapped_column(Moment, server_default=func.now(), onupdate=func.now())
    version: Mapped[int] = mapped_column(default=1)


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
