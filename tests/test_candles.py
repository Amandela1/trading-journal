import base64
import datetime as dt
import struct

import pytest

from app import candles
from test_accounts import member


def packed(*rows):
    return base64.b64encode(b"".join(struct.pack("<5i", *row) for row in rows)).decode()


def upload(client, days, pair="xauusd", step=1):
    return client.post("/api/candles", json={"pair": pair, "step": step, "digits": 2, "days": days})


def read(client, start="2026-11-09", end="2026-11-12", fine="2026-11-10", pair="XAUUSD"):
    return client.post("/api/candles/read", json={"pair": pair, "start": start, "end": end, "fine": fine})


def rows(day):
    return list(struct.iter_unpack("<5i", base64.b64decode(day["data"])))


MORNING = packed((600, 100, 120, 90, 110), (601, 110, 130, 105, 108), (665, 108, 109, 80, 85))


def test_candles_come_back_and_old_days_are_hourly(client):
    assert upload(client, {"2026-11-09": MORNING, "2026-11-10": MORNING}).json() == {"saved": 2}
    days = read(client).json()["days"]
    assert days["2026-11-10"]["step"] == 1 and len(rows(days["2026-11-10"])) == 3
    assert days["2026-11-09"]["step"] == 60 and rows(days["2026-11-09"]) == [(600, 100, 130, 90, 108), (660, 108, 109, 80, 85)]
    assert client.get("/api/candles").json() == [{"pair": "XAUUSD", "days": 2, "first": "2026-11-09", "last": "2026-11-10", "step": 1}]
    assert client.delete("/api/candles/XAUUSD").status_code == 204
    assert read(client).json() == {"days": {}}


def test_finer_candles_win(client):
    five = packed((600, 1, 2, 1, 2))
    upload(client, {"2026-11-10": five}, step=5)
    upload(client, {"2026-11-10": MORNING})
    upload(client, {"2026-11-10": five}, step=5)
    assert read(client).json()["days"]["2026-11-10"]["step"] == 1


def test_candles_are_private(client, anon):
    upload(client, {"2026-11-10": MORNING})
    other, _ = member(client)
    assert read(other).json() == {"days": {}} and other.get("/api/candles").json() == []
    assert other.delete("/api/candles/XAUUSD").status_code == 204
    assert read(client).json()["days"]
    assert read(anon).status_code == upload(anon, {"2026-11-10": MORNING}).status_code == 401


@pytest.mark.parametrize("bad", ["", "####", "QUJD", packed((600, 100, 90, 80, 85)), packed((600, 100, 120, 101, 110)), packed((601, 1, 1, 1, 1), (600, 1, 1, 1, 1)), packed((1440, 1, 1, 1, 1)), packed((5, 0, 1, 0, 1))])
def test_bad_candles(client, bad):
    assert upload(client, {"2026-11-10": MORNING, "2026-11-11": bad}).status_code == 422
    assert client.get("/api/candles").json() == []


def test_limits(client, monkeypatch):
    assert read(client, start="2026-01-01").status_code == 422
    monkeypatch.setattr(candles, "MAX_CANDLE_DAYS", 2)
    assert upload(client, {"2026-11-09": MORNING, "2026-11-10": MORNING, "2026-11-11": MORNING}).status_code == 413
    assert client.get("/api/candles").json() == []


class Feed:
    """Stands in for Twelve Data."""

    def __init__(self):
        self.asked, self.error = [], None

    def __call__(self, url, key):
        query = dict(part.split("=") for part in url.partition("?")[2].split("&"))
        self.asked.append((query["interval"], query.get("start_date", "")[:10], query.get("end_date", "")[:10], key))
        if self.error:
            return {"status": "error", "code": self.error, "message": "?"}
        first = dt.date.fromisoformat(query.get("start_date", "2026-11-10")[:10])
        last = dt.date.fromisoformat(query.get("end_date", "2026-11-10")[:10])
        return {"status": "ok", "values": [{"datetime": f"{first + dt.timedelta(days=i)} 10:00:00", "open": "4100.50", "high": "4110.25", "low": "4099.00", "close": "4101.10"} for i in range((last - first).days + 1)]}


@pytest.fixture
def feed(monkeypatch):
    fake = Feed()
    monkeypatch.setattr(candles, "_open", fake)
    return fake


def fetch(client, **changes):
    return client.post("/api/candles/fetch", json={"pair": "XAUUSD", "start": "2026-11-02", "end": "2026-11-13", "fine": "2026-11-09"} | changes)


def test_the_feed_fills_only_what_is_missing(client, feed):
    assert fetch(client).status_code == 409
    assert client.put("/api/candles/key", json={"key": "abc123"}).status_code == 204
    journal = client.get("/api/journal")
    assert journal.json()["has_feed"] is True and "abc123" not in journal.text
    feed.asked.clear()
    days = fetch(client).json()["days"]
    assert feed.asked == [("1h", "2026-11-02", "2026-11-08", "abc123"), ("1min", "2026-11-09", "2026-11-11", "abc123"), ("1min", "2026-11-12", "2026-11-13", "abc123")]
    assert days["2026-11-10"]["step"] == 1 and rows(days["2026-11-10"]) == [(600, 410050, 411025, 409900, 410110)] and days["2026-11-10"]["digits"] == 2
    feed.asked.clear()
    assert fetch(client).json()["days"] == days and feed.asked == []
    client.put("/api/candles/key", json={"key": ""})
    assert client.get("/api/journal").json()["has_feed"] is False


def test_feed_problems_are_explained(client, feed):
    feed.error = 401
    answer = client.put("/api/candles/key", json={"key": "wrong"})
    assert answer.status_code == 422 and "accept that key" in answer.json()["detail"]
    assert client.get("/api/journal").json()["has_feed"] is False
    feed.error = None
    client.put("/api/candles/key", json={"key": "abc123"})
    assert fetch(client, pair="NAS100").status_code == 422
    for code, status in ((403, 422), (429, 429), (500, 502)):
        feed.error = code
        assert fetch(client).status_code == status


def test_the_key_and_candles_stay_out_of_the_backup(client, feed):
    client.put("/api/candles/key", json={"key": "secretkey"})
    upload(client, {"2026-11-10": MORNING})
    assert b"secretkey" not in client.get("/api/backup").content


def test_closing_time(client, trade):
    saved = client.post("/api/trades", json=trade | {"ended": "2026-12-29T18:40"}).json()
    assert saved["ended"] == "2026-12-29T18:40"
    assert client.post("/api/trades", json=trade | {"ended": "yesterday"}).status_code == 422
