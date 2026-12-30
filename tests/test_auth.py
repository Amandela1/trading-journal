import datetime as dt

import pytest
from sqlalchemy import text

from app.db import engine
from tests.conftest import PASSWORD, new_client

CODE = "a-long-test-setup-code"


def test_nothing_is_readable_without_logging_in(anon):
    some_id = "00000000-0000-0000-0000-000000000000"
    for method, path in [
        ("GET", "/api/trades"), ("POST", "/api/trades"), ("PUT", f"/api/trades/{some_id}"), ("DELETE", f"/api/trades/{some_id}"),
        ("POST", f"/api/trades/{some_id}/restore"), ("POST", "/api/screenshots"), ("GET", f"/api/screenshots/{some_id}"),
        ("GET", "/api/backup"), ("POST", "/api/backup"), ("POST", "/api/password"),
    ]:
        assert anon.request(method, path).status_code == 401, (method, path)


def test_setup_then_login(anon):
    assert anon.get("/api/me").json()["needs_setup"] is True
    body = {"code": CODE, "email": "me@example.com", "password": PASSWORD}
    assert anon.post("/api/setup", json=body | {"code": "wrong"}).status_code == 403
    assert anon.post("/api/setup", json=body | {"password": "short"}).json()["detail"].startswith("Use a password of 12")
    r = anon.post("/api/setup", json=body)
    assert r.json() == {"email": "me@example.com"}
    cookie = r.headers["set-cookie"]
    assert cookie.startswith("__Host-journal=") and all(x in cookie for x in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"))
    assert anon.get("/api/me").json() == {"email": "me@example.com", "needs_setup": False, "timezone": "Africa/Addis_Ababa"}

    other = new_client()
    assert other.get("/api/me").json()["needs_setup"] is False
    assert other.post("/api/login", json={"email": "me@example.com", "password": "not the password"}).status_code == 401
    assert other.post("/api/login", json={"email": " ME@example.com", "password": PASSWORD}).status_code == 200
    assert other.get("/api/trades").status_code == 200


def test_logout_ends_only_this_device(client):
    other = new_client()
    other.post("/api/login", json={"email": "me@example.com", "password": PASSWORD})
    token = other.cookies.get("__Host-journal")
    assert other.post("/api/logout").status_code == 204
    other.cookies.set("__Host-journal", token)
    assert other.get("/api/trades").status_code == 401
    assert client.get("/api/trades").status_code == 200


def test_setup_code_resets_a_lost_password_and_logs_out_everywhere(client):
    other = new_client()
    body = {"code": CODE, "email": "me@example.com", "password": "a brand new password"}
    assert other.post("/api/setup", json=body | {"email": "someone@example.com"}).status_code == 409
    assert other.post("/api/setup", json=body).status_code == 200
    assert client.get("/api/trades").status_code == 401
    assert client.post("/api/login", json={"email": "me@example.com", "password": PASSWORD}).status_code == 401
    assert client.post("/api/login", json={"email": "me@example.com", "password": "a brand new password"}).status_code == 200


def test_change_password(client):
    other = new_client()
    other.post("/api/login", json={"email": "me@example.com", "password": PASSWORD})
    assert client.post("/api/password", json={"current": "wrong", "new": "a brand new password"}).status_code == 403
    assert client.post("/api/password", json={"current": PASSWORD, "new": "a brand new password"}).status_code == 204
    assert client.get("/api/trades").status_code == 200
    assert other.get("/api/trades").status_code == 401


@pytest.mark.parametrize("path,body", [
    ("/api/login", {"email": "me@example.com", "password": "wrong"}),
    ("/api/setup", {"code": "wrong", "email": "me@example.com", "password": PASSWORD}),
])
def test_guessing_is_blocked_after_ten_tries(client, path, body):
    guesser = new_client()
    assert [guesser.post(path, json=body).status_code for _ in range(11)] == [401 if "login" in path else 403] * 10 + [429]
    right = {"password": PASSWORD} if "login" in path else {"code": CODE}
    assert guesser.post(path, json=body | right).status_code == 429
    with engine.begin() as c:
        c.execute(text("UPDATE failed_attempts SET at = at - interval '16 minutes'"))
    assert guesser.post(path, json=body | right).status_code == 200


def test_login_expires_but_stays_alive_while_used(client):
    def shift(days):
        with engine.begin() as c:
            c.execute(text("UPDATE sessions SET expires_at = expires_at - make_interval(days => :d)"), {"d": days})

    shift(20)
    assert "set-cookie" in client.get("/api/trades").headers
    with engine.begin() as c:
        assert c.scalar(text("SELECT expires_at FROM sessions")) > dt.datetime.now(dt.UTC) + dt.timedelta(days=29)
    shift(31)
    assert client.get("/api/trades").status_code == 401


def test_passwords_and_login_tokens_are_not_stored_readable(client):
    with engine.begin() as c:
        assert c.scalar(text("SELECT password_hash FROM users")).startswith("$argon2id$")
        assert c.scalar(text("SELECT token_hash FROM sessions")) != client.cookies.get("__Host-journal")


def test_other_websites_cannot_send_requests(client, trade):
    for headers in ({"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}):
        assert client.post("/api/trades", json=trade, headers=headers).status_code == 403
    for headers in ({"Origin": "https://journal.example"}, {"Sec-Fetch-Site": "same-origin"}):
        assert client.post("/api/trades", json=trade, headers=headers).status_code == 201
