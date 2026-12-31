import pytest
from sqlalchemy import text

from app.db import engine
from tests.conftest import PNG, new_client


def second_user():
    """The database keeps every row tied to a user. Prove one user can't reach another's."""
    from app.db import SessionLocal
    from app.models import User
    from app.security import hash_password
    with SessionLocal() as db:
        db.add(User(email="other@example.com", password_hash=hash_password("another password")))
        db.commit()
    c = new_client()
    assert c.post("/api/login", json={"email": "other@example.com", "password": "another password"}).status_code == 200
    return c


def test_save_edit_delete_restore(client, trade):
    saved = client.post("/api/trades", json=trade).json()
    assert saved["pair"] == "XAUUSD" and saved["entry"] == 3596.439 and saved["confluence"] == ["EMA", "Trend"] and saved["version"] == 1
    edited = client.put(f"/api/trades/{saved['id']}", json=saved | {"exit": None, "lesson": "  Wait  "}).json()
    assert edited["exit"] is None and edited["lesson"] == "Wait" and edited["version"] == 2
    assert client.get("/api/trades").json() == [edited]
    assert client.delete(f"/api/trades/{saved['id']}").status_code == 204
    assert client.get("/api/trades").json() == []
    assert [t["id"] for t in client.get("/api/trades?deleted=true").json()] == [saved["id"]]
    assert client.put(f"/api/trades/{saved['id']}", json=edited).status_code == 404
    assert client.post(f"/api/trades/{saved['id']}/restore").json() == edited
    assert client.get("/api/trades").json() == [edited]


def test_two_devices_cannot_overwrite_each_other(client, trade):
    saved = client.post("/api/trades", json=trade).json()
    assert client.put(f"/api/trades/{saved['id']}", json=saved | {"lesson": "phone"}).status_code == 200
    r = client.put(f"/api/trades/{saved['id']}", json=saved | {"lesson": "laptop"})
    assert r.status_code == 409
    assert client.get("/api/trades").json()[0]["lesson"] == "phone"


@pytest.mark.parametrize("change", [
    {"entry": None}, {"entry": 0}, {"entry": -5}, {"entry": "abc"}, {"entry": "NaN"}, {"stop": "Infinity"}, {"date": ""}, {"date": "2026-02-30"},
    {"time": "25:00"}, {"pair": ""}, {"pair": "<script>"}, {"dir": "LONG"}, {"plan": "maybe"}, {"rating": "Z"}, {"url": "javascript:alert(1)"},
    {"confluence": ["x"] * 21}, {"lesson": "x" * 10_001}, {"images": ["not-an-id"]}, {"best": -1}, {"stop_move": "Up"}, {"hit_later": "Maybe"}, {"tags": ["x" * 61]},
])
def test_bad_values_are_refused(client, trade, change):
    r = client.post("/api/trades", json=trade | change)
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert client.get("/api/trades").json() == []


def test_screenshots(client, trade):
    ids = [client.post("/api/screenshots", content=PNG + bytes([i])).json()["id"] for i in range(2)]
    saved = client.post("/api/trades", json=trade | {"images": ids[::-1]}).json()
    assert saved["images"] == ids[::-1]
    r = client.get(f"/api/screenshots/{ids[1]}")
    assert r.content == PNG + b"\x01" and r.headers["content-type"] == "image/png" and "private" in r.headers["cache-control"]
    saved = client.put(f"/api/trades/{saved['id']}", json=saved | {"images": [ids[0]]}).json()
    assert saved["images"] == [ids[0]]
    assert client.get(f"/api/screenshots/{ids[1]}").status_code == 404
    other = client.post("/api/trades", json=trade).json()
    assert client.put(f"/api/trades/{other['id']}", json=other | {"images": [ids[0]]}).status_code == 422
    for bad in (b"", b"<svg onload=alert(1)>", b"MZ" + b"0" * 50):
        assert client.post("/api/screenshots", content=bad, headers={"Content-Type": "image/png"}).status_code == 415


def test_unsaved_screenshots_are_cleared_after_a_day(client, trade):
    unused, used = (client.post("/api/screenshots", content=PNG).json()["id"] for _ in range(2))
    client.post("/api/trades", json=trade | {"images": [used]})
    with engine.begin() as c:
        c.execute(text("UPDATE screenshots SET created_at = created_at - interval '2 days'"))
    client.post("/api/screenshots", content=PNG)
    assert client.get(f"/api/screenshots/{unused}").status_code == 404
    assert client.get(f"/api/screenshots/{used}").status_code == 200


def test_users_cannot_reach_each_other(client, trade):
    shot = client.post("/api/screenshots", content=PNG).json()["id"]
    mine = client.post("/api/trades", json=trade | {"images": [shot]}).json()
    other = second_user()
    assert other.get("/api/trades").json() == []
    assert other.put(f"/api/trades/{mine['id']}", json=mine).status_code == 404
    assert other.delete(f"/api/trades/{mine['id']}").status_code == 404
    assert other.get(f"/api/screenshots/{shot}").status_code == 404
    assert other.post("/api/trades", json=trade | {"images": [shot]}).status_code == 422
    # Loading my backup gives them their own copy and leaves mine alone.
    assert other.post("/api/backup", content=client.get("/api/backup").content).json() == {"added": 1, "skipped": 0, "notes": 0}
    assert other.get("/api/trades").json()[0]["id"] != mine["id"]
    assert client.get("/api/trades").json() == [mine]


def test_size_limits(client):
    assert client.post("/api/screenshots", content=PNG + b"0" * (8 * 1024 * 1024)).status_code == 413
    assert client.post("/api/screenshots", content=(PNG * 1000 for _ in range(200))).status_code == 413  # no length given
    assert client.post("/api/trades", content=b"[" + b"0," * 200_000, headers={"Content-Type": "application/json"}).status_code == 413


def test_security_headers_and_static_files(anon):
    r = anon.get("/")
    rules = r.headers["content-security-policy"]
    assert r.status_code == 200 and "default-src 'none'" in rules and "script-src 'self';" in rules
    assert "frame-src https://www.tradingview-widget.com;" in rules  # the live chart may be shown, but none of its code runs in the journal
    assert r.headers["strict-transport-security"] and r.headers["x-frame-options"] == "DENY"
    assert anon.get("/healthz").json() == {"ok": True}
    assert anon.get("/api/me").headers["cache-control"] == "no-store"
    for path in ("/app/config.py", "/../app/config.py", "/.env", "/openapi.json", "/docs"):
        assert anon.get(path).status_code == 404


def test_older_trades_and_backups_get_the_name_mss(client, trade):
    from alembic import command
    from alembic.config import Config
    first = client.post("/api/trades", json=trade | {"confluence": ["EMA", "Change of Character", "MSS"]}).json()
    assert first["confluence"] == ["EMA", "MSS"]
    config = Config("alembic.ini")
    command.downgrade(config, "0005")
    assert client.get("/api/trades").json() == [first | {"confluence": ["EMA", "Change of Character"]}]
    command.upgrade(config, "head")
    assert client.get("/api/trades").json() == [first]
