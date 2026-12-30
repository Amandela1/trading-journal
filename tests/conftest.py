import os

os.environ.setdefault("DATABASE_URL", "postgresql://journal@127.0.0.1:5432/journal_test")
os.environ["SETUP_CODE"] = "a-long-test-setup-code"
os.environ["APP_ENV"] = "production"

if not os.environ["DATABASE_URL"].rstrip("/").endswith("_test"):
    raise SystemExit("Tests erase the database they use. Point DATABASE_URL at one whose name ends in _test.")

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import engine
from app.main import app

PASSWORD = "correct horse battery"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


@pytest.fixture(scope="session", autouse=True)
def tables():
    config = Config("alembic.ini")
    command.downgrade(config, "base")
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
def empty():
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE users, failed_attempts, site RESTART IDENTITY CASCADE"))


def new_client() -> TestClient:
    return TestClient(app, base_url="https://journal.example")


@pytest.fixture
def anon():
    return new_client()


@pytest.fixture
def client():
    c = new_client()
    r = c.post("/api/setup", json={"code": os.environ["SETUP_CODE"], "email": "Me@Example.com ", "password": PASSWORD})
    assert r.status_code == 200, r.text
    return c


@pytest.fixture
def trade():
    return {
        "date": "2026-12-29", "time": "14:05", "pair": "xauusd", "dir": "SELL", "entry": 3596.439, "stop": 3606.694,
        "target": 3567.919, "exit": 3567.919, "lots": 0.03, "size": 100, "plan": "Yes", "emotion": "Confident",
        "session": "London", "confluence": ["EMA", "Trend", "EMA"], "reason": "Pullback", "lesson": "=Trust it, always",
    }
