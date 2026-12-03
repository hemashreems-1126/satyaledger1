"""SatyaLedger API — append-only, hash-chained campus carbon ledger storage."""
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import json
import db

app = FastAPI(title="SatyaLedger API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST"], allow_headers=["*"])
db.init()

KINDS = {"seal", "decision", "upload", "override", "note"}


class EventIn(BaseModel):
    campus: str = Field(min_length=1, max_length=40)
    kind: str
    payload: dict


class FileIn(BaseModel):
    campus: str = Field(min_length=1, max_length=40)
    kind: str = Field(pattern="^(solar|grid|diesel)$")
    filename: str = Field(max_length=200)
    content: str
    batch: str = Field(default="", max_length=64)


@app.get("/api/health")
def health():
    e, f = db.counts()
    return {"ok": True, "database": "postgres" if db.PG else "sqlite", "events": e, "files": f, "locked": True, "chain": db.verify_chain()}


@app.get("/api/events")
def events(campus: str | None = None, kind: str | None = None):
    return db.list_events(campus, kind)


@app.post("/api/events")
def add_event(ev: EventIn):
    if ev.kind not in KINDS:
        raise HTTPException(400, f"kind must be one of {sorted(KINDS)}")
    if len(json.dumps(ev.payload)) > 200_000:
        raise HTTPException(413, "payload too large")
    return db.append_event(ev.campus, ev.kind, ev.payload)


@app.post("/api/files")
def add_file(f: FileIn):
    if len(f.content) > 12_000_000:
        raise HTTPException(413, "file too large (max 12 MB)")
    fid, sha = db.add_file(f.campus, f.kind, f.filename, f.content)
    ev = db.append_event(f.campus, "upload", {"file_id": fid, "kind": f.kind, "filename": f.filename, "sha256": sha, "bytes": len(f.content), "batch": f.batch})
    return {"file_id": fid, "sha256": sha, "event": ev}


@app.get("/api/files/{fid}")
def get_file(fid: int):
    r = db.get_file(fid)
    if not r:
        raise HTTPException(404, "not found")
    return r


@app.get("/api/verify")
def verify():
    return db.verify_chain()


@app.post("/api/try-edit/{eid}")
def try_edit(eid: int):
    """Demo for judges: attempt to change a stored row — the database refuses."""
    return db.try_edit(eid)
