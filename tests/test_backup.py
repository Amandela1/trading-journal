import csv
import io
import json
import zipfile

from tests.conftest import PNG


def make_zip(trades, files=()):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("trades.json", json.dumps({"format": "trading-journal-backup", "version": 1, "trades": trades}))
        for name, data in files:
            z.writestr(name, data)
    return out.getvalue()


def test_backup_round_trip(client, trade):
    shot = client.post("/api/screenshots", content=PNG).json()["id"]
    first = client.post("/api/trades", json=trade | {"images": [shot]}).json()
    client.post("/api/trades", json=trade | {"dir": "", "stop": None, "exit": None, "time": ""})
    r = client.get("/api/backup")
    assert r.headers["content-disposition"].endswith('.zip"') and int(r.headers["content-length"]) == len(r.content)
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.testzip() is None and z.read(f"screenshots/{shot}.png") == PNG
        rows = list(csv.DictReader(io.StringIO(z.read("trades.csv").decode("utf-8-sig"), newline="")))
    assert [(x["result_R"], x["pnl_usd"]) for x in rows] == [("", ""), ("2.78", "85.56")]
    assert rows[1]["lesson"] == "'=Trust it, always"

    assert client.post("/api/backup", content=r.content).json() == {"added": 0, "skipped": 2, "notes": 0}
    client.delete(f"/api/trades/{first['id']}")
    assert client.post("/api/backup", content=r.content).json() == {"added": 1, "skipped": 1, "notes": 0}
    assert first in client.get("/api/trades").json()


def test_load_into_an_empty_journal(client, trade):
    shot = client.post("/api/screenshots", content=PNG).json()["id"]
    before = client.post("/api/trades", json=trade | {"images": [shot]}).json()
    backup = client.get("/api/backup").content
    from sqlalchemy import text
    from app.db import engine
    with engine.begin() as c:
        c.execute(text("DELETE FROM trades"))
    assert client.post("/api/backup", content=backup).json() == {"added": 1, "skipped": 0, "notes": 0}
    after = client.get("/api/trades").json()[0]
    assert {k: v for k, v in after.items() if k != "images"} == {k: v for k, v in before.items() if k != "images"}
    assert client.get(f"/api/screenshots/{after['images'][0]}").content == PNG


def test_load_csv_from_the_old_dashboard(client, trade):
    keys = ["date", "time", "pair", "dir", "entry", "stop", "target", "exit", "lots", "size", "session", "plan", "emotion", "rating",
            "confluence", "reason", "mistakes", "lesson", "url", "noted", "result_R", "pnl_usd"]
    row = {**trade, "pair": "XAUUSD", "confluence": "EMA, Trend", "lesson": "'=Trust it, \"always\"\nand wait", "noted": "WIN"}
    out = io.StringIO(newline="")
    w = csv.DictWriter(out, keys, quoting=csv.QUOTE_ALL)
    w.writeheader()
    w.writerows([row, row | {"date": "2026-12-30", "time": "", "exit": "", "target": ""}])
    data = ("\ufeff" + out.getvalue()).encode()
    assert client.post("/api/backup", content=data).json() == {"added": 2, "skipped": 0, "notes": 0}
    assert client.post("/api/backup", content=data).json() == {"added": 0, "skipped": 2, "notes": 0}
    a, b = client.get("/api/trades").json()
    assert a["confluence"] == ["EMA", "Trend"] and a["lesson"] == '=Trust it, "always"\nand wait' and a["entry"] == 3596.439
    assert b["exit"] is None and b["target"] is None


def test_a_bad_backup_changes_nothing(client, trade):
    good = trade | {"id": "11111111-1111-1111-1111-111111111111", "pair": "XAUUSD"}
    for data in (
        b"", b"hello", b"\xff\xfe\x00", b"PK\x03\x04 broken",
        make_zip([good, good | {"id": None, "entry": -1}]),
        make_zip([good | {"screenshots": ["screenshots/missing.png"]}]),
        make_zip([good | {"screenshots": ["x.png"]}], [("x.png", b"<html>")]),
        make_zip([good | {"screenshots": ["x.png"]}], [("x.png", PNG + b"0" * (8 * 1024 * 1024))]),
        make_zip([good | {"screenshots": "x.png"}]), make_zip(["nope"]), make_zip("nope"), make_zip(None),
    ):
        r = client.post("/api/backup", content=data)
        assert r.status_code == 422 and isinstance(r.json()["detail"], str), data[:20]
    assert client.get("/api/trades").json() == []
