"""Append-only ledger storage.

SQLite locally, PostgreSQL on Render (when DATABASE_URL is set).
Every table is LOCKED by database triggers: rows can be added, never updated or deleted.
Every event row is chained with SHA-256 (hash = sha256(previous hash + row content)).
"""
import hashlib, json, os, sqlite3, threading, datetime

URL = os.environ.get("DATABASE_URL", "")
PG = URL.startswith("postgres")
_lock = threading.Lock()

if PG:
    import psycopg


def _connect():
    if PG:
        return psycopg.connect(URL.replace("postgres://", "postgresql://", 1), autocommit=True)
    path = os.environ.get("SQLITE_PATH", os.path.join(os.path.dirname(__file__), "satyaledger.db"))
    c = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
    return c


_conn = None


def conn():
    global _conn
    if _conn is None or (PG and (_conn.closed or _conn.broken)):
        _conn = _connect()
    elif PG:
        try:  # cheap liveness check: hosted databases drop idle connections
            _conn.execute("SELECT 1")
        except Exception:
            _conn = _connect()
    return _conn


def q(sql):
    return sql.replace("?", "%s") if PG else sql


def run(sql, args=(), fetch=False):
    with _lock:
        cur = conn().cursor()
        try:
            cur.execute(q(sql), (args or None) if PG else args)
            return cur.fetchall() if fetch else cur.rowcount
        finally:
            cur.close()


SCHEMA_SQLITE = [
    """CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, campus TEXT NOT NULL, kind TEXT NOT NULL,
       payload TEXT NOT NULL, created_at TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY AUTOINCREMENT, campus TEXT NOT NULL, kind TEXT NOT NULL,
       filename TEXT NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)""",
] + [
    f"""CREATE TRIGGER IF NOT EXISTS lock_{t}_{op} BEFORE {op.upper()} ON {t}
        BEGIN SELECT RAISE(ABORT, 'LOCKED: {t} rows cannot be {"changed" if op=="update" else "deleted"}'); END"""
    for t in ("events", "files") for op in ("update", "delete")
]

SCHEMA_PG = [
    """CREATE TABLE IF NOT EXISTS events (id SERIAL PRIMARY KEY, campus TEXT NOT NULL, kind TEXT NOT NULL,
       payload TEXT NOT NULL, created_at TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS files (id SERIAL PRIMARY KEY, campus TEXT NOT NULL, kind TEXT NOT NULL,
       filename TEXT NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)""",
    """CREATE OR REPLACE FUNCTION satya_locked() RETURNS trigger AS $$
       BEGIN RAISE EXCEPTION 'LOCKED: % rows cannot be %', TG_TABLE_NAME, CASE WHEN TG_OP='UPDATE' THEN 'changed' ELSE 'deleted' END; END;
       $$ LANGUAGE plpgsql""",
    "DROP TRIGGER IF EXISTS lock_events ON events",
    "CREATE TRIGGER lock_events BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION satya_locked()",
    "DROP TRIGGER IF EXISTS lock_files ON files",
    "CREATE TRIGGER lock_files BEFORE UPDATE OR DELETE ON files FOR EACH ROW EXECUTE FUNCTION satya_locked()",
]


def init():
    for s in (SCHEMA_PG if PG else SCHEMA_SQLITE):
        run(s)


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def row_hash(prev, campus, kind, payload, created_at):
    return hashlib.sha256("|".join([prev, campus, kind, payload, created_at]).encode()).hexdigest()


def append_event(campus, kind, payload: dict):
    body = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    with _lock:
        cur = conn().cursor()
        try:
            cur.execute("SELECT hash FROM events ORDER BY id DESC LIMIT 1")
            r = cur.fetchone()
            prev = r[0] if r else "GENESIS"
            at = now()
            h = row_hash(prev, campus, kind, body, at)
            cur.execute(q("INSERT INTO events (campus, kind, payload, created_at, prev_hash, hash) VALUES (?,?,?,?,?,?)"),
                        (campus, kind, body, at, prev, h))
            cur.execute("SELECT id FROM events ORDER BY id DESC LIMIT 1")
            eid = cur.fetchone()[0]
        finally:
            cur.close()
    return {"id": eid, "campus": campus, "kind": kind, "payload": payload, "created_at": at, "prev_hash": prev, "hash": h}


def list_events(campus=None, kind=None, limit=2000):
    sql, args = "SELECT id, campus, kind, payload, created_at, prev_hash, hash FROM events WHERE 1=1", []
    if campus:
        sql += " AND campus = ?"; args.append(campus)
    if kind:
        sql += " AND kind = ?"; args.append(kind)
    sql += " ORDER BY id LIMIT ?"; args.append(limit)
    return [{"id": r[0], "campus": r[1], "kind": r[2], "payload": json.loads(r[3]), "created_at": r[4], "prev_hash": r[5], "hash": r[6]}
            for r in run(sql, tuple(args), fetch=True)]


def verify_chain():
    prev, n = "GENESIS", 0
    for r in run("SELECT id, campus, kind, payload, created_at, prev_hash, hash FROM events ORDER BY id", fetch=True):
        n += 1
        if r[5] != prev or row_hash(prev, r[1], r[2], r[3], r[4]) != r[6]:
            return {"ok": False, "broken_at": r[0], "checked": n}
        prev = r[6]
    return {"ok": True, "broken_at": None, "checked": n, "last_hash": prev}


def add_file(campus, kind, filename, content):
    sha = hashlib.sha256(content.encode()).hexdigest()
    run("INSERT INTO files (campus, kind, filename, sha256, content, created_at) VALUES (?,?,?,?,?,?)",
        (campus, kind, filename, sha, content, now()))
    fid = run("SELECT id FROM files WHERE sha256 = ? ORDER BY id DESC LIMIT 1", (sha,), fetch=True)[0][0]
    return fid, sha


def get_file(fid):
    r = run("SELECT id, campus, kind, filename, sha256, content, created_at FROM files WHERE id = ?", (fid,), fetch=True)
    return None if not r else dict(zip(["id", "campus", "kind", "filename", "sha256", "content", "created_at"], r[0]))


def try_edit(eid):
    """Demonstration: try to change a stored row. The database itself must refuse."""
    try:
        run("UPDATE events SET payload = ? WHERE id = ?", ('{"tampered":true}', eid))
        return {"blocked": False, "message": "UPDATE was allowed (this should never happen)"}
    except Exception as e:  # trigger fires
        if PG:
            pass
        return {"blocked": True, "message": str(e).splitlines()[0]}


def counts():
    e = run("SELECT COUNT(*) FROM events", fetch=True)[0][0]
    f = run("SELECT COUNT(*) FROM files", fetch=True)[0][0]
    return e, f
