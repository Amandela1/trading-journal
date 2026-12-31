"""What the browser may send, and how a trade is sent back."""
import datetime as dt
import re
import uuid
from decimal import Decimal
from typing import Annotated, Any, Literal
from zoneinfo import available_timezones

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from .config import MAX_IMAGES_PER_TRADE, settings
from .models import Backtest, Day, Notebook, Trade, User, Week

Price = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=6, allow_inf_nan=False)]
Result = Annotated[Decimal, Field(max_digits=18, decimal_places=6, allow_inf_nan=False)]  # can be a loss
AccountId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,20}$")]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)]
Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Tag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Password = Annotated[str, Field(min_length=12, max_length=200)]

PRICES = ("entry", "stop", "target", "exit", "lots", "size", "best", "money")
TEXTS = ("time", "pair", "dir", "session", "plan", "emotion", "rating", "reason", "mistakes", "lesson", "url",
         "setup", "scenario", "stop_move", "hit_later", "account", "ended", "backtest")
BACKTEST = "backtest"  # the account every backtest trade belongs to. It is never one of the accounts in the settings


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
    setup: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    scenario: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    tags: list[Tag] = Field(default_factory=list, max_length=20)
    best: Price | None = None
    stop_move: Literal["Not moved", "To break-even", "Into profit", "Further away", ""] = ""
    hit_later: Literal["Yes", "No", ""] = ""
    account: AccountId = "main"
    money: Result | None = None
    ended: str = Field("", pattern=r"^$|^\d{4}-(0\d|1[0-2])-([0-2]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$")

    @field_validator("confluence")
    @classmethod
    def _todays_name(cls, value: list[str]) -> list[str]:
        """Backups made before the name changed still say Change of Character."""
        return ["MSS" if name == "Change of Character" else name for name in value]

    @field_validator("confluence", "tags")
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


class ImportedTrade(TradeFields):
    ref: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""  # the broker's own number for the trade


class ImportIn(BaseModel):
    trades: list[ImportedTrade] = Field(min_length=1, max_length=300)


class NotebookFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    body: Annotated[str, StringConstraints(max_length=50_000)] = ""
    pinned: bool = False


class NotebookIn(NotebookFields):
    version: int | None = None


PairName = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=20, pattern=r"^[A-Za-z0-9._-]+$")]


class CandlesIn(BaseModel):
    pair: PairName
    step: Literal[1, 2, 3, 5, 10, 15, 30, 60]
    digits: Annotated[int, Field(ge=0, le=6)]
    days: dict[dt.date, Annotated[str, Field(max_length=40_000)]] = Field(min_length=1, max_length=400)


class CandleRange(BaseModel):
    pair: PairName
    start: dt.date
    end: dt.date
    fine: dt.date


class FeedKeyIn(BaseModel):
    key: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100, pattern=r"^[A-Za-z0-9]*$")]


Minute = Annotated[int, Field(ge=0, le=100_000_000)]  # since 1970, UTC
Side = Literal["BUY", "SELL"]


class Order(BaseModel):
    """Waits until price reaches the entry. A limit is reached from the good side, a stop from the bad side."""

    dir: Side
    kind: Literal["limit", "stop"]
    entry: Price
    stop: Price
    target: Price | None = None
    lots: Price
    placed: Minute


class Position(BaseModel):
    dir: Side
    entry: Price
    stop: Price  # as it was at the start, which is what R is measured from
    guard: Price  # where the stop is now
    target: Price | None = None
    lots: Price
    opened: Minute
    best: Price
    widened: bool = False  # the stop was moved further away


class ChartView(BaseModel):
    size: Literal[1, 5, 15, 60, 240, 1440] = 15
    emas: list[Annotated[int, Field(ge=2, le=500)]] = Field(default_factory=lambda: [50, 200], max_length=3)
    levels: bool = True  # the high and low of the day and the week before
    lines: list[Price] = Field(default_factory=list, max_length=20)


class BacktestState(BaseModel):
    order: Order | None = None
    position: Position | None = None
    view: ChartView = Field(default_factory=ChartView)

    @field_validator("position")
    @classmethod
    def _one_at_a_time(cls, value: Position | None, info: Any) -> Position | None:
        if value and info.data.get("order"):
            raise ValueError("A waiting order and an open trade can’t exist together")
        return value


class BacktestFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: Name
    pair: PairName
    started: Minute
    at: Minute
    balance: Price
    risk: Price
    size: Price
    spread: Price | None = None
    state: BacktestState = Field(default_factory=BacktestState)


class BacktestStep(BaseModel):
    """How far the backtest got and, if a trade closed on the way, that trade. Both are saved together or not at all."""

    name: Name
    at: Minute
    risk: Price
    state: BacktestState
    version: int
    trade: TradeFields | None = None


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


class SignupIn(BaseModel):
    name: Name
    email: Email
    password: Password
    invite: str = Field("", max_length=100)


class RecoverIn(BaseModel):
    email: Email
    code: str = Field(max_length=100)
    password: Password


class ConfirmIn(BaseModel):
    password: str = Field(max_length=200)


class SiteIn(BaseModel):
    signup: Literal["closed", "invite", "open"]
    new_code: bool = False


Limit = Annotated[int, Field(ge=1, le=50)]
Money = Annotated[float, Field(gt=0, le=10_000_000, allow_inf_nan=False)]


class Rules(BaseModel):
    """The limits the journal can check by itself. None means the rule is off."""

    max_risk: Money | None = None
    max_daily_loss: Money | None = None
    stop_wins: Limit | None = None
    stop_losses: Limit | None = None
    stop_breakevens: Limit | None = None
    min_rr: Annotated[float, Field(gt=0, le=100, allow_inf_nan=False)] | None = None
    plan_from: dt.date | None = None  # from this date, trading without a written plan breaks a rule
    goal_days: Annotated[int, Field(ge=7, le=120)] = 60


class Setup(BaseModel):
    name: Tag
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    steps: list[Line] = Field(default_factory=list, max_length=15)


Percent = Annotated[float, Field(gt=0, le=100, allow_inf_nan=False)]


class Account(BaseModel):
    """Trades are kept apart by account. A backtest never counts towards the real numbers or the daily rules."""

    id: AccountId
    name: Tag
    kind: Literal["real", "demo", "challenge", "backtest"] = "real"
    balance: Money | None = None  # before the first trade
    target: Percent | None = None  # these four are for prop firm challenges
    daily_loss: Percent | None = None
    total_loss: Percent | None = None
    min_days: Limit | None = None


CardId = Annotated[str, StringConstraints(pattern=r"^[a-z]{1,20}$")]


class Dashboard(BaseModel):
    unit: Literal["usd", "pct", "r", "pips"] = "usd"
    cards: list[CardId] = Field(max_length=20, default_factory=lambda: ["net", "winrate", "factor", "winloss", "streak"])
    panels: list[CardId] = Field(max_length=20, default_factory=lambda: ["calendar", "score", "recent", "curve", "rules", "daily", "times"])


class UserSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    timezone: str = settings.timezone
    theme: Literal["system", "light", "dark"] = "system"
    pair: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)] = "XAUUSD"
    lots: Money | None = 0.01
    rules: Rules = Field(default_factory=Rules)
    own_rules: list[Line] = Field(default_factory=list, max_length=40)
    warnings: list[Line] = Field(default_factory=list, max_length=40)
    reminders: list[Line] = Field(default_factory=list, max_length=40)
    checklist: list[Line] = Field(max_length=20, default_factory=lambda: [
        "The higher time frames agree with this trade", "The entry is confirmed by a candle close",
        "My stop and target are set before I enter", "The risk is within my limit", "I feel calm, and I am not chasing",
    ])
    tags: list[Tag] = Field(max_length=40, default_factory=lambda: [
        "Entered before confirmation", "Chased a missed entry", "Not really my setup", "Traded the news",
        "Traded to win it back", "Added to a loser", "Break-even too early", "Did not protect profit", "Closed too early",
    ])
    setups: list[Setup] = Field(default_factory=list, max_length=30)
    welcomed: bool = False
    accounts: list[Account] = Field(min_length=1, max_length=20, default_factory=lambda: [Account(id="main", name="My account")])
    dashboard: Dashboard = Field(default_factory=Dashboard)

    @field_validator("accounts")
    @classmethod
    def _separate_accounts(cls, value: list[Account]) -> list[Account]:
        if len({a.id for a in value}) != len(value):
            raise ValueError("Two accounts have the same id")
        if any(a.id == BACKTEST for a in value):
            raise ValueError("That id belongs to the backtests")
        return value

    @field_validator("timezone")
    @classmethod
    def _real_timezone(cls, value: str) -> str:
        if value not in available_timezones():
            raise ValueError("Unknown time zone")
        return value


class Scenario(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    then: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""


class DayFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    bias: Literal["Bullish", "Bearish", "Neutral", ""] = ""
    levels: Note = ""
    news: Note = ""
    scenarios: list[Scenario] = Field(default_factory=list, max_length=8)
    perfect: Note = ""
    actual: Note = ""
    gap: Note = ""
    stayed_out: bool = False


class DayIn(DayFields):
    version: int | None = None


class WeekFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    worked: Note = ""
    change: Note = ""
    focus: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


class WeekIn(WeekFields):
    version: int | None = None


def trade_fields(trade: Trade) -> dict[str, Any]:
    out: dict[str, Any] = {"date": trade.date.isoformat(), "confluence": list(trade.confluence), "tags": list(trade.tags)}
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


def settings_out(user: User) -> dict[str, Any]:
    return UserSettings.model_validate(user.settings or {}).model_dump(mode="json")


def day_out(day: Day) -> dict[str, Any]:
    return {key: getattr(day, key) for key in DayFields.model_fields} | {
        "date": day.date.isoformat(), "version": day.version, "planned": day.planned_at is not None, "reviewed": day.reviewed_at is not None,
    }


def week_out(week: Week) -> dict[str, Any]:
    return {key: getattr(week, key) for key in WeekFields.model_fields} | {"monday": week.monday.isoformat(), "version": week.version}


def notebook_out(page: Notebook) -> dict[str, Any]:
    return {"id": str(page.id), "title": page.title, "body": page.body, "pinned": page.pinned, "version": page.version,
            "updated_at": page.updated_at.isoformat()}


def backtest_out(test: Backtest) -> dict[str, Any]:
    return {"id": str(test.id), "name": test.name, "pair": test.pair, "started": test.started, "at": test.at, "balance": float(test.balance), "risk": float(test.risk),
            "size": float(test.size), "spread": None if test.spread is None else float(test.spread), "version": test.version, "updated_at": test.updated_at.isoformat(),
            "state": floats(BacktestState.model_validate(test.state).model_dump())}


def floats(value: Any) -> Any:
    """Decimals as plain numbers, all the way down, so they can be stored and sent as JSON."""
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {k: floats(v) for k, v in value.items()}
    return [floats(v) for v in value] if isinstance(value, list) else value
