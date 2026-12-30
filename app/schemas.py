"""What the browser may send, and how a trade is sent back."""
import datetime as dt
import re
import uuid
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from .config import MAX_IMAGES_PER_TRADE
from .models import Trade

Price = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=6, allow_inf_nan=False)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)]
Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
Password = Annotated[str, Field(min_length=12, max_length=200)]

PRICES = ("entry", "stop", "target", "exit", "lots", "size")
TEXTS = ("time", "pair", "dir", "session", "plan", "emotion", "rating", "reason", "mistakes", "lesson", "url")


class TradeFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    date: dt.date
    time: str = Field("", pattern=r"^$|^([01]\d|2[0-3]):[0-5]\d$")
    pair: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=20, pattern=r"^[A-Za-z0-9./_-]+$")]
    dir: Literal["BUY", "SELL", ""] = ""
    entry: Price
    stop: Price | None = None
    target: Price | None = None
    exit: Price | None = None
    lots: Price | None = None
    size: Price | None = None
    session: Literal["Asian", "London", "London/NY Overlap", "New York", ""] = ""
    plan: Literal["Yes", "Partially", "No", ""] = ""
    emotion: Literal["Calm", "Confident", "Anxious", "FOMO", "Revenge", "Bored", ""] = ""
    rating: Literal["A+", "A", "B", "C", "D", ""] = ""
    confluence: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]] = Field(default_factory=list, max_length=20)
    reason: Note = ""
    mistakes: Note = ""
    lesson: Note = ""
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""

    @field_validator("confluence")
    @classmethod
    def _no_repeats(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("url")
    @classmethod
    def _web_link_only(cls, value: str) -> str:
        if value and not re.match(r"^https?://", value, re.IGNORECASE):
            raise ValueError("The link must start with https://")
        return value


class TradeIn(TradeFields):
    images: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_IMAGES_PER_TRADE)
    version: int | None = None


class LoginIn(BaseModel):
    email: Email
    password: str = Field(max_length=200)


class SetupIn(BaseModel):
    code: str = Field(max_length=200)
    email: Email
    password: Password


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: Password


def trade_fields(trade: Trade) -> dict[str, Any]:
    out: dict[str, Any] = {"date": trade.date.isoformat(), "confluence": list(trade.confluence)}
    out.update({k: getattr(trade, k) for k in TEXTS})
    for key in PRICES:
        value = getattr(trade, key)
        out[key] = None if value is None else float(value)
    return out


def trade_out(trade: Trade) -> dict[str, Any]:
    return trade_fields(trade) | {
        "id": str(trade.id),
        "version": trade.version,
        "images": [str(s.id) for s in trade.screenshots],
    }
