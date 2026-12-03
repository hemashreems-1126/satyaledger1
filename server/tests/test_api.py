import os, sys, tempfile
os.environ["SQLITE_PATH"] = os.path.join(tempfile.mkdtemp(), "t.db")
os.environ.pop("DATABASE_URL", None)
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from fastapi.testclient import TestClient
import app as A
import db

c = TestClient(A.app)


def test_health():
    r = c.get("/api/health").json()
    assert r["ok"] and r["locked"] and r["database"] == "sqlite"


def test_append_and_chain():
    a = c.post("/api/events", json={"campus": "vvce", "kind": "decision", "payload": {"i": 1763, "action": "approve", "value": 41.2}}).json()
    b = c.post("/api/events", json={"campus": "vvce", "kind": "seal", "payload": {"key": "demo", "seals": [{"label": "Jan", "hash": "abc"}]}}).json()
    assert b["prev_hash"] == a["hash"]
    assert c.get("/api/verify").json()["ok"]
    assert len(c.get("/api/events", params={"campus": "vvce", "kind": "decision"}).json()) == 1


def test_rows_are_locked():
    e = c.post("/api/events", json={"campus": "vvce", "kind": "note", "payload": {"x": 1}}).json()
    r = c.post(f"/api/try-edit/{e['id']}").json()
    assert r["blocked"] and "LOCKED" in r["message"]
    import pytest, sqlite3
    with pytest.raises(sqlite3.DatabaseError):
        db.run("DELETE FROM events WHERE id = ?", (e["id"],))
    assert c.get("/api/verify").json()["ok"]


def test_raw_tamper_is_detected():
    # Even if someone bypassed the triggers (e.g. dropped them), the hash chain exposes the change.
    db.run("DROP TRIGGER lock_events_update")
    first = c.get("/api/events").json()[0]["id"]
    db.run("UPDATE events SET payload = ? WHERE id = ?", ('{"i":1763,"action":"approve","value":99}', first))
    v = c.get("/api/verify").json()
    assert not v["ok"] and v["broken_at"] == first


def test_files_and_bad_kind():
    r = c.post("/api/files", json={"campus": "vvce", "kind": "grid", "filename": "bill.csv", "content": "t,kwh\n2026-03-01 00:00,10\n"}).json()
    assert len(r["sha256"]) == 64
    assert c.get(f"/api/files/{r['file_id']}").json()["filename"] == "bill.csv"
    assert c.post("/api/events", json={"campus": "vvce", "kind": "hack", "payload": {}}).status_code == 400
