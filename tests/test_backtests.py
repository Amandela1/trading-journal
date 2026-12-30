import io
import json
import zipfile

import pytest

from test_accounts import member

START = {"name": "Gold, May", "pair": "xauusd", "started": 29630000, "at": 29630000, "balance": 1000, "risk": 60, "size": 100}
VIEW = {"size": 15, "emas": [50, 200], "levels": True, "lines": [4500.5]}
OPEN = {"dir": "SELL", "entry": 4510.25, "stop": 4520, "guard": 4520, "target": 4480, "lots": 0.06, "opened": 29630100, "best": 4508}


def start(client, **changes):
    r = client.post("/api/backtests", json=START | changes)
    assert r.status_code == 201, r.text
    return r.json()


def step(client, test, **changes):
    return client.put(f"/api/backtests/{test['id']}", json={"name": test["name"], "at": test["at"], "risk": test["risk"], "state": test["state"], "version": test["version"]} | changes)


def journal(client):
    return client.get("/api/journal").json()


def test_a_run_is_kept_where_it_stopped(client):
    test = start(client)
    assert test["pair"] == "XAUUSD" and test["state"] == {"order": None, "position": None, "view": {"size": 15, "emas": [50, 200], "levels": True, "lines": []}}
    moved = step(client, test, at=29630100, state={"position": OPEN, "view": VIEW}).json()["backtest"]
    assert moved["at"] == 29630100 and moved["version"] == 2 and moved["state"]["position"] == OPEN | {"widened": False} and moved["state"]["view"] == VIEW
    assert journal(client)["backtests"] == [moved]
    assert step(client, test).status_code == 409  # an older tab


def test_a_closed_trade_is_saved_with_the_step(client, trade):
    client.post("/api/trades", json=trade)
    test = start(client)
    done = step(client, test, trade=trade | {"account": "main"}).json()
    assert done["trade"]["backtest"] == test["id"] and done["trade"]["account"] == "backtest"
    assert step(client, test, trade=trade).status_code == 409  # sent twice, saved once
    assert sorted(t["account"] for t in journal(client)["trades"]) == ["backtest", "main"]
    # Editing it later can't move it into the real results.
    path = f"/api/trades/{done['trade']['id']}"
    edited = client.put(path, json=done["trade"] | {"account": "main", "backtest": "", "lesson": "Wait"}).json()
    assert edited["account"] == "backtest" and edited["backtest"] == test["id"] and edited["lesson"] == "Wait"
    # An ordinary trade can't claim to be one either.
    assert client.post("/api/trades", json=trade | {"time": "09:00", "backtest": test["id"]}).json()["backtest"] == ""


def test_deleting_a_run_takes_its_trades_only(client, trade):
    client.post("/api/trades", json=trade)
    first, second = start(client), start(client, name="Two")
    step(client, first, trade=trade)
    step(client, second, trade=trade)
    assert client.delete(f"/api/backtests/{first['id']}").status_code == 204
    left = journal(client)
    assert [b["name"] for b in left["backtests"]] == ["Two"] and sorted(t["backtest"] for t in left["trades"]) == ["", second["id"]]


def test_runs_are_private(client, anon, trade):
    test = start(client)
    other, _ = member(client)
    assert step(other, test, trade=trade).status_code == 404 and other.delete(f"/api/backtests/{test['id']}").status_code == 404
    assert journal(other)["backtests"] == [] and journal(other)["trades"] == []
    assert step(anon, test).status_code == anon.post("/api/backtests", json=START).status_code == 401


@pytest.mark.parametrize("bad", [
    {"state": {"order": {"dir": "BUY", "kind": "limit", "entry": 1, "stop": 0.5, "lots": 1, "placed": 1}, "position": OPEN}},
    {"state": {"position": OPEN | {"lots": 0}}}, {"state": {"view": VIEW | {"size": 7}}}, {"at": -1}, {"risk": 0}, {"name": " "},
])
def test_bad_steps(client, bad):
    test = start(client)
    assert step(client, test, **bad).status_code == 422
    assert journal(client)["backtests"][0]["version"] == 1


def test_the_id_of_the_backtests_is_taken(client):
    settings = journal(client)["settings"]
    settings["accounts"].append({"id": "backtest", "name": "Mine", "kind": "real"})
    assert client.put("/api/settings", json=settings).status_code == 422


@pytest.mark.parametrize("name", ["trades.json", "trades.csv"])
def test_backup_keeps_practice_apart(client, trade, name):
    client.post("/api/trades", json=trade)
    test = start(client)
    step(client, test, trade=trade | {"time": "10:00"}, state={"view": VIEW})
    saved = client.get("/api/backup").content
    assert client.post("/api/backup", content=saved).json() == {"added": 0, "skipped": 2, "notes": 0}
    file = saved if name == "trades.json" else zipfile.ZipFile(io.BytesIO(saved)).read(name)
    other, _ = member(client)
    assert other.post("/api/backup", content=file).status_code == 200
    copy = journal(other)
    practice = next(t for t in copy["trades"] if t["time"] == "10:00")
    assert practice["account"] == "backtest" and practice["backtest"] not in ("", test["id"])
    assert next(t for t in copy["trades"] if t["time"] != "10:00")["backtest"] == ""
    if name == "trades.json":
        assert [b["id"] for b in copy["backtests"]] == [practice["backtest"]] and copy["backtests"][0]["state"]["view"] == VIEW
        assert other.post("/api/backup", content=file).json() == {"added": 0, "skipped": 2, "notes": 0}
        assert json.loads(zipfile.ZipFile(io.BytesIO(saved)).read(name))["backtests"][0]["name"] == "Gold, May"
