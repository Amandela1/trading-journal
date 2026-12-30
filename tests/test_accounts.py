import pytest
from sqlalchemy import text

from app.db import engine
from tests.conftest import PASSWORD, PNG, new_client

NEW = {"name": "Sara", "email": "sara@example.com", "password": "another password"}


def invite(client):
    return client.get("/api/site").json()["invite_code"]


def member(client, **changes):
    c = new_client()
    r = c.post("/api/signup", json=NEW | {"invite": invite(client)} | changes)
    assert r.status_code == 201, r.text
    return c, r.json()["recovery_code"]


def test_sign_up_needs_the_invite_code(client, trade):
    c = new_client()
    assert c.get("/api/me").json()["signup"] == "invite"
    assert c.post("/api/signup", json=NEW).status_code == 403
    assert c.post("/api/signup", json=NEW | {"invite": "WRONG-CODES"}).status_code == 403
    c, _ = member(client, invite=invite(client).lower().replace("-", " "))
    client.post("/api/trades", json=trade)
    journal = c.get("/api/journal").json()
    assert journal["name"] == "Sara" and journal["role"] == "member" and journal["trades"] == []
    assert new_client().post("/api/signup", json=NEW | {"invite": invite(client)}).status_code == 409


def test_owner_can_open_or_close_sign_up(client):
    old = invite(client)
    assert client.put("/api/site", json={"signup": "invite", "new_code": True}).json()["invite_code"] != old
    assert new_client().post("/api/signup", json=NEW | {"invite": old}).status_code == 403
    client.put("/api/site", json={"signup": "closed"})
    assert new_client().post("/api/signup", json=NEW | {"invite": invite(client)}).status_code == 403
    client.put("/api/site", json={"signup": "open"})
    c = new_client()
    assert c.post("/api/signup", json=NEW).status_code == 201
    assert client.get("/api/site").json()["users"] == 2
    assert c.get("/api/site").status_code == 403 and c.put("/api/site", json={"signup": "open"}).status_code == 403


def test_nobody_can_sign_up_before_the_owner(anon):
    assert anon.post("/api/signup", json=NEW).status_code == 403


def test_sign_ups_are_limited(client):
    client.put("/api/site", json={"signup": "open"})
    with engine.begin() as c:
        c.execute(text("INSERT INTO users (id, email, password_hash) SELECT gen_random_uuid(), 'u' || n || '@example.com', 'x' FROM generate_series(1, 20) n"))
    assert new_client().post("/api/signup", json=NEW).status_code == 429


def test_recovery_code_works_once(client):
    c, code = member(client)
    other = new_client()
    body = {"email": NEW["email"], "code": code, "password": "a third password"}
    assert other.post("/api/recover", json=body | {"code": "AAAAA-AAAAA-AAAAA-AAAAA"}).status_code == 403
    assert other.post("/api/recover", json=body | {"email": "nobody@example.com"}).status_code == 403
    r = other.post("/api/recover", json=body)
    assert r.status_code == 200 and r.json()["recovery_code"] != code
    assert c.get("/api/journal").status_code == 401
    assert other.get("/api/journal").status_code == 200
    assert new_client().post("/api/recover", json=body).status_code == 403


def test_an_account_without_a_recovery_code_cannot_be_recovered(client):
    assert client.get("/api/journal").json()["has_recovery"] is False
    for code in ("", " ", "-"):
        assert new_client().post("/api/recover", json={"email": "me@example.com", "code": code, "password": "a third password"}).status_code == 403
    assert client.post("/api/recovery-code", json={"password": "wrong"}).status_code == 403
    code = client.post("/api/recovery-code", json={"password": PASSWORD}).json()["recovery_code"]
    assert new_client().post("/api/recover", json={"email": "me@example.com", "code": code, "password": "a third password"}).status_code == 200


def test_setup_code_cannot_reset_a_member(client):
    member(client)
    body = {"code": "a-long-test-setup-code", "email": NEW["email"], "password": "stolen password"}
    assert new_client().post("/api/setup", json=body).status_code == 409


def test_settings(client):
    s = client.get("/api/journal").json()["settings"]
    assert s["rules"]["max_risk"] is None and s["welcomed"] is False and len(s["checklist"]) == 5
    s["rules"] |= {"max_risk": 75, "stop_wins": 1, "plan_from": "2026-12-30"}
    s["setups"] = [{"name": "FVG", "notes": "", "steps": ["Sweep first"]}]
    assert client.put("/api/settings", json=s).json() == s
    assert client.get("/api/journal").json()["settings"] == s
    for bad in ({"timezone": "Mars/Base"}, {"theme": "pink"}, {"rules": {"max_risk": -1}}, {"rules": {"stop_wins": 0}}, {"checklist": ["x"] * 21}):
        assert client.put("/api/settings", json=s | bad).status_code == 422, bad


def test_deleting_an_account_removes_everything(client, trade):
    c, _ = member(client)
    shot = c.post("/api/screenshots", content=PNG).json()["id"]
    c.post("/api/trades", json=trade | {"images": [shot]})
    c.put("/api/days/2026-12-30", json={"bias": "Bullish"})
    assert c.post("/api/account/delete", json={"password": "wrong"}).status_code == 403
    assert c.post("/api/account/delete", json={"password": NEW["password"]}).status_code == 204
    assert c.get("/api/journal").status_code == 401
    with engine.begin() as db:
        assert [db.scalar(text(f"SELECT count(*) FROM {t}")) for t in ("users", "trades", "screenshots", "days")] == [1, 0, 0, 0]
    assert client.post("/api/account/delete", json={"password": PASSWORD}).status_code == 409


def test_screenshot_space_is_limited(client, monkeypatch):
    monkeypatch.setattr("app.trades.MAX_STORAGE_BYTES", len(PNG) * 2)
    assert [client.post("/api/screenshots", content=PNG).status_code for _ in range(3)] == [201, 201, 413]


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/journal"), ("PUT", "/api/settings"), ("PUT", "/api/name"), ("PUT", "/api/days/2026-12-30"), ("PUT", "/api/weeks/2026-12-28"),
    ("GET", "/api/site"), ("PUT", "/api/site"), ("POST", "/api/recovery-code"), ("POST", "/api/account/delete"),
])
def test_login_is_needed(anon, method, path):
    assert anon.request(method, path, json={}).status_code == 401
