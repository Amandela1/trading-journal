from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import accounts, auth, backtests, backup, candles, journal, trades
from .middleware import Guard

app = FastAPI(title="Trading journal", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(Guard)

FIELD_NAMES = {
    "pair": "pair", "date": "date", "time": "time", "entry": "entry", "stop": "stop loss", "target": "take profit",
    "exit": "exit", "lots": "lots", "size": "$ per point", "url": "TradingView link", "reason": "reason", "email": "email", "name": "name",
    "best": "best price", "max_risk": "risk per trade", "max_daily_loss": "loss per day", "timezone": "time zone", "title": "title",
    "money": "real result", "balance": "starting balance", "account": "account",
    "ended": "closing time", "key": "key", "risk": "risk per trade", "spread": "spread",
}


@app.exception_handler(RequestValidationError)
async def explain_invalid_input(_: Request, error: RequestValidationError) -> JSONResponse:
    loc = [str(part) for part in error.errors()[0]["loc"]]
    field = next((part for part in reversed(loc) if not part.isdigit()), "")
    if field in ("password", "new"):
        message = "Use a password of 12 to 200 characters."
    elif field == "url":
        message = "The TradingView link must start with https://"
    elif field in FIELD_NAMES:
        message = f"Check the {FIELD_NAMES[field]}."
    else:
        message = "Something in that form isn’t right. Check it and try again."
    return JSONResponse({"detail": message}, 422)


@app.get("/healthz")
def healthz() -> dict:
    """For the hosting service. Leaves the database alone so it can sleep when nobody is using it."""
    return {"ok": True}


app.include_router(auth.router)
app.include_router(accounts.router)
app.include_router(journal.router)
app.include_router(trades.router)
app.include_router(backup.router)
app.include_router(candles.router)
app.include_router(backtests.router)
app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent.parent / "web", html=True))
