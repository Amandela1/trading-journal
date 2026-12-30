from tests.test_accounts import member

PLAN = {"bias": "Bearish", "levels": "PDL 3581", "scenarios": [{"title": "Sweep of PDH then sell", "then": "Wait for the 15M close"}]}


def test_plan_then_review(client):
    day = client.put("/api/days/2026-12-30", json=PLAN).json()
    assert day["planned"] and not day["reviewed"] and day["version"] == 1
    day = client.put("/api/days/2026-12-30", json=day | {"perfect": "One trade", "gap": "None"}).json()
    assert day["reviewed"] and day["version"] == 2 and day["scenarios"] == PLAN["scenarios"]
    assert client.put("/api/days/2026-12-30", json=PLAN | {"version": 1}).status_code == 409
    assert client.put("/api/days/2026-12-30", json=PLAN).status_code == 409
    assert client.get("/api/journal").json()["days"] == [day]


def test_staying_out_counts_as_a_review_not_a_plan(client):
    day = client.put("/api/days/2026-12-29", json={"stayed_out": True}).json()
    assert day["reviewed"] and not day["planned"]


def test_weeks(client):
    week = client.put("/api/weeks/2026-12-28", json={"focus": "Wait for the close"}).json()
    assert client.get("/api/journal").json()["weeks"] == [week]
    assert client.put("/api/weeks/2026-12-29", json={"focus": "x"}).status_code == 422
    assert client.put("/api/weeks/2026-12-28", json={"focus": "x"}).status_code == 409


def test_bad_values(client):
    for bad in ({"bias": "Up"}, {"scenarios": [{"title": ""}]}, {"scenarios": [{"title": "x"}] * 9}, {"levels": "x" * 10_001}):
        assert client.put("/api/days/2026-12-30", json=bad).status_code == 422
    assert client.put("/api/days/not-a-date", json={}).status_code == 422


def test_plans_reviews_and_rules_travel_in_the_backup(client, trade):
    client.post("/api/trades", json=trade | {"best": 3560.5, "stop_move": "Not moved", "tags": ["Closed too early"], "setup": "Sweep"})
    client.put("/api/days/2026-12-30", json=PLAN)
    client.put("/api/weeks/2026-12-28", json={"focus": "Wait"})
    settings = client.get("/api/journal").json()["settings"]
    settings["rules"]["max_risk"] = 75
    client.put("/api/settings", json=settings)
    backup = client.get("/api/backup").content

    other, _ = member(client)
    assert other.post("/api/backup", content=backup).json() == {"added": 1, "skipped": 0, "notes": 2}
    a, b = client.get("/api/journal").json(), other.get("/api/journal").json()
    assert b["days"] == a["days"] and b["weeks"] == a["weeks"] and b["settings"] == a["settings"]
    assert {**b["trades"][0], "id": 0} == {**a["trades"][0], "id": 0}
    assert other.post("/api/backup", content=backup).json() == {"added": 0, "skipped": 1, "notes": 0}


def test_users_cannot_see_each_others_days(client):
    client.put("/api/days/2026-12-30", json=PLAN)
    other, _ = member(client)
    assert other.get("/api/journal").json()["days"] == []
    assert other.put("/api/days/2026-12-30", json={"bias": "Bullish"}).json()["version"] == 1
    assert client.get("/api/journal").json()["days"][0]["bias"] == "Bearish"
