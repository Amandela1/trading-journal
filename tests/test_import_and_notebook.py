import io
import json
import zipfile

from test_accounts import member


def imported(ref="", **changes):
    return {"date": "2026-11-10", "time": "10:15", "pair": "XAUUSD", "dir": "SELL", "entry": 4120, "exit": 4085.5, "lots": 0.03, "size": 100, "money": 102.87, "ref": ref} | changes


def send(client, *trades):
    return client.post("/api/trades/import", json={"trades": list(trades)})


def test_import_adds_each_trade_once(client):
    first = send(client, imported("77"), imported("78", money=-31.5, exit=4130)).json()
    assert (first["added"], first["skipped"]) == (2, 0)
    assert sorted(t["money"] for t in first["trades"]) == [-31.5, 102.87]
    again = send(client, imported("77"), imported("79"), imported("79")).json()
    assert (again["added"], again["skipped"]) == (1, 2)
    assert len(client.get("/api/journal").json()["trades"]) == 3


def test_import_without_a_number_compares_the_trade_itself(client):
    assert send(client, imported(), imported(time="11:00")).json()["added"] == 2
    assert send(client, imported()).json()["added"] == 0
    assert send(client, imported(), imported()).json()["added"] == 1  # two equal fills are two trades
    assert send(client, imported(account="test-1")).json()["added"] == 1  # another account


def test_deleted_trades_do_not_come_back(client):
    trade = send(client, imported("77")).json()["trades"][0]
    client.delete(f"/api/trades/{trade['id']}")
    assert send(client, imported("77")).json() == {"added": 0, "closed": 0, "skipped": 1, "trades": []}


def test_editing_an_imported_trade_survives_the_next_import(client):
    trade = send(client, imported("77")).json()["trades"][0]
    assert client.put(f"/api/trades/{trade['id']}", json=trade | {"lesson": "Patience"}).status_code == 200
    send(client, imported("77"))
    assert client.get("/api/journal").json()["trades"][0]["lesson"] == "Patience"


def test_an_open_trade_gets_its_exit_later(client):
    opened = send(client, imported("77", exit=None, money=None, stop=4132)).json()["trades"][0]
    client.put(f"/api/trades/{opened['id']}", json=opened | {"emotion": "Calm"})
    result = send(client, imported("77", stop=4120)).json()
    assert (result["added"], result["closed"]) == (0, 1)
    trade = client.get("/api/journal").json()["trades"][0]
    assert (trade["exit"], trade["money"], trade["stop"], trade["emotion"], trade["version"]) == (4085.5, 102.87, 4132, "Calm", 3)


def test_two_people_can_import_the_same_file(client):
    other, _ = member(client)
    assert send(client, imported("77")).json()["added"] == send(other, imported("77")).json()["added"] == 1
    assert len(client.get("/api/journal").json()["trades"]) == 1


def test_bad_imports(client, anon):
    assert send(anon, imported()).status_code == 401
    assert send(client).status_code == 422
    assert send(client, imported(), imported(entry=0)).status_code == 422
    assert send(client, imported(account="Not Allowed")).status_code == 422
    assert client.get("/api/journal").json()["trades"] == []


def test_accounts_and_dashboard_settings(client):
    s = client.get("/api/journal").json()["settings"]
    assert [(a["id"], a["kind"], a["balance"]) for a in s["accounts"]] == [("main", "real", None)]
    assert s["dashboard"]["unit"] == "usd" and "net" in s["dashboard"]["cards"]
    s["accounts"].append({"id": "prop", "name": "Prop 10k", "kind": "challenge", "balance": 10_000, "target": 8, "daily_loss": 5, "total_loss": 10, "min_days": 4})
    s["dashboard"] = {"unit": "r", "cards": ["net"], "panels": []}
    assert client.put("/api/settings", json=s).json() == s
    for bad in ({"accounts": []}, {"accounts": [s["accounts"][0]] * 2}, {"accounts": [s["accounts"][0] | {"kind": "other"}]},
                {"accounts": [s["accounts"][0] | {"balance": -5}]}, {"dashboard": {"unit": "eur"}}):
        assert client.put("/api/settings", json=s | bad).status_code == 422, bad


def test_notebook(client):
    page = client.post("/api/notebook", json={"title": " Gold ", "body": "Line one\n  indented"}).json()
    assert page["title"] == "Gold" and page["body"] == "Line one\n  indented"
    url = f"/api/notebook/{page['id']}"
    saved = client.put(url, json=page | {"body": "Changed", "pinned": True}).json()
    assert saved["pinned"] and saved["version"] == 2
    assert client.put(url, json=page).status_code == 409
    assert client.post("/api/notebook", json={"title": " "}).status_code == 422
    other, _ = member(client)
    assert other.put(url, json=saved).status_code == other.delete(url).status_code == 404
    assert other.get("/api/journal").json()["notebook"] == []
    assert client.delete(url).status_code == 204
    assert client.get("/api/journal").json()["notebook"] == []


def test_new_things_travel_in_the_backup(client):
    send(client, imported("77", account="prop"))
    client.post("/api/notebook", json={"title": "Gold", "body": "Slow on Mondays"})
    backup = client.get("/api/backup").content
    content = json.loads(zipfile.ZipFile(io.BytesIO(backup)).read("trades.json"))
    assert content["trades"][0]["money"] == 102.87 and content["notebook"][0]["title"] == "Gold"
    assert client.post("/api/backup", content=backup).json() == {"added": 0, "skipped": 1, "notes": 0}
    other, _ = member(client)
    for expected in ({"added": 1, "skipped": 0, "notes": 1}, {"added": 0, "skipped": 1, "notes": 0}):
        assert other.post("/api/backup", content=backup).json() == expected
    journal = other.get("/api/journal").json()
    assert journal["trades"][0]["account"] == "prop" and journal["notebook"][0]["body"] == "Slow on Mondays"


def test_csv_uses_the_real_result(client):
    send(client, imported("77"), imported("78", money=None, stop=4132))
    table = zipfile.ZipFile(io.BytesIO(client.get("/api/backup").content)).read("trades.csv").decode("utf-8-sig").splitlines()
    assert sorted(line.split(",")[-1] for line in table[1:]) == ["102.87", "103.5"]
