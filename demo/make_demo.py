"""Writes demo/demo-trades.zip: made-up trades with drawn charts, ready for "Load a backup".
Also writes demo/demo-candles.csv: a month of made-up candles that starts around one of those trades, for the Replay and Backtest pages.

Run from the project folder: python demo/make_demo.py
"""
import datetime as dt
import io
import json
import random
import uuid
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).with_name("demo-trades.zip")
CANDLES_OUT = Path(__file__).with_name("demo-candles.csv")
WIDTH, HEIGHT, CANDLES = 1000, 500, 70
PAIRS = {  # start price, typical stop distance, dollars per point for one lot, decimals
    "XAUUSD": (3400.0, 12.0, 100, 2),
    "XAGUSD": (40.0, 0.35, 5000, 3),
    "NAS100": (22000.0, 90.0, 1, 1),
}
REASONS = {
    "Yes": ["Liquidity swept above the range, then a clean break of structure. Entered on the pullback.",
            "Higher time frame trend agreed. Waited for the candle to close before entering.",
            "Price returned to the fair value gap and rejected it."],
    "Partially": ["Good level, but entered before the candle closed.", "Right direction, but the stop was tighter than planned."],
    "No": ["Chased the move after missing the first entry.", "Took it during news without a setup."],
}
LESSONS = {
    "Yes": ["Waiting for the close gave a better entry.", "The plan works when I leave the trade alone.", "Clean setups do not need forcing."],
    "Partially": ["Wait for the candle to close, every time.", "Give the stop the room the plan calls for."],
    "No": ["If the entry is gone, the trade is gone.", "No setup, no trade."],
}
SETUPS = [
    {"name": "Sweep and reversal", "notes": "Works best at the London and New York opens.", "steps": ["Liquidity taken above or below the range", "Break of structure on the 15M", "Entry on the pullback"]},
    {"name": "Gap fill", "notes": "With the higher time frame trend.", "steps": ["Fair value gap on the 1H", "Candle closes away from the gap"]},
]
SETTINGS = {
    "timezone": "Africa/Addis_Ababa", "pair": "XAUUSD", "lots": 0.04, "setups": SETUPS, "welcomed": True,
    "rules": {"max_risk": 75, "max_daily_loss": 75, "stop_wins": 1, "stop_losses": 1, "stop_breakevens": 2, "goal_days": 60},
    "own_rules": ["If the entry is gone, let it go.", "No trade ten minutes either side of big news."],
    "warnings": ["It almost looks like my setup.", "Just one more to win it back."],
    "accounts": [{"id": "main", "name": "Main account", "kind": "real", "balance": 5000}, {"id": "test", "name": "Backtest, gap fill", "kind": "backtest", "balance": 5000}],
    "reminders": ["One good trade is a good day.", "Boring is what it feels like when it works."],
}
MISTAKES = {"Partially": ["Entered before confirmation", "Break-even too early"], "No": ["Chased a missed entry", "Traded the news", "Traded to win it back"]}
CONFLUENCE = ["Liquidity Sweep", "Break of Structure", "Change of Character", "Fair Value Gap", "Order Block", "Support/Resistance", "EMA", "Trend"]


def chart(rng: random.Random, sign: int, entry: float, stop: float, target: float, exit_: float) -> bytes:
    """A drawn candlestick chart with the entry, stop, target and exit marked. Not real market data."""
    risk = abs(entry - stop)
    turn = CANDLES * 2 // 3
    path = [entry - sign * risk * 2.2]
    for i in range(1, CANDLES + 1):
        aim, left = (entry, turn - i) if i <= turn else (exit_, CANDLES - i)
        path.append(path[-1] + (aim - path[-1]) / (left + 1) + rng.gauss(0, risk * 0.22) * (left > 0))
    low = min(*path, stop, target) - risk * 0.4
    high = max(*path, stop, target) + risk * 0.4

    def y(price: float) -> float:
        return HEIGHT - (price - low) / (high - low) * HEIGHT

    image = Image.new("RGB", (WIDTH, HEIGHT), "#101215")
    draw = ImageDraw.Draw(image)
    step = (WIDTH - 40) / CANDLES
    start = 20 + turn * step
    for a, b, colour in ((entry, target, "#12301f"), (entry, stop, "#351a1b")):
        top, bottom = sorted((y(a), y(b)))
        draw.rectangle((start, top, WIDTH - 20, bottom), fill=colour)
    for i in range(CANDLES):
        x, a, b = 20 + i * step + step / 2, path[i], path[i + 1]
        colour = "#4cc38a" if b >= a else "#ff8078"
        wick = abs(rng.gauss(0, risk * 0.12))
        draw.line((x, y(max(a, b) + wick), x, y(min(a, b) - wick)), fill=colour, width=2)
        top, bottom = sorted((y(a), y(b)))
        draw.rectangle((x - step * 0.32, top, x + step * 0.32, max(bottom, top + 2)), fill=colour)
    draw.line((start, y(entry), WIDTH - 20, y(entry)), fill="#eeeeec", width=2)
    out = io.BytesIO()
    image.quantize(64).save(out, "PNG", optimize=True)
    return out.getvalue()


def management(rng: random.Random, sign: int, entry: float, risk: float, planned: float, result: float, digits: int) -> dict:
    """How far the trade went before it closed, and what was done with the stop."""
    if result > 0:
        return {"best": round(entry + sign * risk * result, digits), "stop_move": "Not moved", "hit_later": ""}
    reached = rng.choice((0.2, 0.6, 1.1, 1.4)) if result < 0 else rng.choice((0.9, 1.3, 1.7))
    return {"best": round(entry + sign * risk * reached, digits), "stop_move": "To break-even" if result == 0 else "Not moved", "hit_later": rng.choice(("Yes", "No"))}


def candles(rng: random.Random, trade: dict) -> str:
    """A month of five-minute candles. They pass through the trade's entry, reach its target and then wander on."""
    entry, target, risk = trade["entry"], trade["target"], abs(trade["entry"] - trade["stop"])
    sign = 1 if trade["dir"] == "BUY" else -1
    opened = dt.datetime.fromisoformat(f"{trade['date']}T{trade['time']}+03:00").astimezone(dt.UTC)
    hour = dt.timedelta(hours=1)
    points = [(opened - 72 * hour, entry - sign * risk * 5), (opened - 30 * hour, entry + sign * risk * 3), (opened - 5 * hour, entry - sign * risk * 1.6), (opened, entry),
              (opened + 1.5 * hour, entry - sign * risk * 0.5), (opened + 3 * hour, entry + sign * risk), (opened + 5 * hour, target), (opened + 72 * hour, target + sign * risk * 2)]
    lines, price, moment, step = ["time,open,high,low,close"], points[0][1], points[0][0], dt.timedelta(minutes=5)
    for end, aim in points[1:]:
        while moment < end:
            left = (end - moment) // step
            close = aim if left <= 1 else price + (aim - price) / left + rng.gauss(0, risk * 0.07)
            if opened <= moment < opened + 5 * hour:  # the stop is never touched while the trade is open
                close = max(close, entry - risk * 0.8) if sign > 0 else min(close, entry + risk * 0.8)
            high, low = max(price, close) + abs(rng.gauss(0, risk * 0.03)), min(price, close) - abs(rng.gauss(0, risk * 0.03))
            if moment.weekday() < 5:
                lines.append(f"{int(moment.timestamp())},{price:.2f},{high:.2f},{low:.2f},{close:.2f}")
            price, moment = close, moment + step
    wander, home, drift = random.Random(23), price, 0.0
    for i in range(24 * 288):
        if i % 60 == 0:  # a new push every five hours, pulled gently back to where it started
            drift = wander.gauss(0, risk * 0.03) - (price - home) * 0.0015
        close = price + drift + wander.gauss(0, risk * 0.09)
        high, low = max(price, close) + abs(wander.gauss(0, risk * 0.05)), min(price, close) - abs(wander.gauss(0, risk * 0.05))
        if moment.weekday() < 5:
            lines.append(f"{int(moment.timestamp())},{price:.2f},{high:.2f},{low:.2f},{close:.2f}")
            price = close
        moment += step
    return "\n".join(lines) + "\n"


def main() -> None:
    rng = random.Random(7)
    day, trades, days, extra = dt.date(2026, 1, 12), [], [], random.Random(11)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as archive:
        for number in range(36):
            day += dt.timedelta(days=rng.choice((2, 3, 4, 5, 7)))
            while day.weekday() > 4:
                day += dt.timedelta(days=1)
            pair = rng.choices(list(PAIRS), (6, 2, 2))[0]
            base, distance, size, digits = PAIRS[pair]
            plan = rng.choices(("Yes", "Partially", "No"), (6, 2, 2))[0]
            emotion = rng.choice(("Calm", "Confident")) if plan == "Yes" else rng.choice(("Anxious", "FOMO", "Bored", "Calm"))
            sign = rng.choice((1, -1))
            planned = rng.choice((2.0, 2.5, 3.0)) if plan == "Yes" else rng.choice((1.2, 1.5, 2.0))
            result = rng.choices((planned, 0.0, -1.0), {"Yes": (52, 13, 35), "Partially": (30, 20, 50), "No": (15, 15, 70)}[plan])[0]
            entry = base * rng.uniform(0.94, 1.06)
            risk = distance * rng.uniform(0.7, 1.3)
            entry, stop, target, exit_ = (round(v, digits) for v in (entry, entry - sign * risk, entry + sign * risk * planned, entry + sign * risk * result))
            lots = max(0.01, round(50 / (risk * size), 2))
            trade_id = uuid.uuid5(uuid.NAMESPACE_URL, f"demo-trade-{number}")
            names = []
            if number % 3 != 1 or number >= 28:
                names = [f"screenshots/{uuid.uuid5(trade_id, 'chart')}.png"]
                archive.writestr(names[0], chart(rng, sign, entry, stop, target, exit_))
            trades.append({
                "id": str(trade_id), "date": day.isoformat(), "time": f"{rng.randint(9, 20):02d}:{rng.choice((5, 15, 30, 45)):02d}",
                "pair": pair, "dir": "BUY" if sign > 0 else "SELL", "entry": entry, "stop": stop, "target": target, "exit": exit_,
                "lots": lots, "size": size, "session": rng.choice(("London", "New York", "London/NY Overlap", "Asian")), "plan": plan,
                "emotion": emotion, "rating": rng.choice({"Yes": ("A+", "A", "B"), "Partially": ("B", "C"), "No": ("C", "D")}[plan]),
                "confluence": rng.sample(CONFLUENCE, rng.randint(3, 5) if plan == "Yes" else rng.randint(0, 2)),
                "reason": rng.choice(REASONS[plan]), "mistakes": "" if plan == "Yes" else "Did not wait for the full setup.",
                "lesson": rng.choice(LESSONS[plan]), "url": "", "screenshots": names,
                **management(extra, sign, entry, risk, planned, result, digits),
                "setup": extra.choice(SETUPS)["name"] if plan != "No" else "", "tags": extra.sample(MISTAKES[plan], 1) if plan != "Yes" else [],
            })
            if plan != "No":
                days.append({
                    "date": day.isoformat(), "bias": "Bullish" if sign > 0 else "Bearish", "levels": f"Daily high and low, and {round(entry)}", "planned": True,
                    "scenarios": [{"title": "Sweep, then a close back inside", "then": "Take the pullback, stop beyond the sweep"}], "reviewed": extra.random() < 0.7,
                    "perfect": "One planned trade, then away from the screen.", "actual": "One trade, as planned." if plan == "Yes" else "Got in too early.", "gap": "" if plan == "Yes" else "Patience.",
                })
        content = {"format": "trading-journal-backup", "version": 2, "saved_at": "2026-12-30T00:00:00+00:00", "trades": trades, "settings": SETTINGS,
                   "notebook": [{"id": str(uuid.UUID(int=99)), "title": "What moves gold", "body": "London open sets the direction more often than not.\n\nQuiet before big US news. Stay out ten minutes either side.", "pinned": True}],
                   "days": list({d["date"]: d for d in days}.values()), "weeks": [{"monday": "2026-07-06", "worked": "Waiting for the close.", "change": "Stop moving to break-even out of fear.", "focus": "One planned trade a day"}]}
        archive.writestr("trades.json", json.dumps(content, indent=1))
    played = [t for t in trades if t["pair"] == "XAUUSD" and t["exit"] == t["target"]][-1]
    CANDLES_OUT.write_text(candles(random.Random(5), played))
    print(f"{CANDLES_OUT.name}: made-up candles for the {played['pair']} trade of {played['date']}")
    print(f"{OUT.name}: {len(trades)} made-up trades, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
