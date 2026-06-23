"""Web command center — a thin FastAPI layer over the orchestrator + ledger.

  • Durable turn jobs (POST /api/turn) + SSE reattach (GET /api/turn/{op}/stream).
  • Session sidebar (list / new / resume / rename / delete).
  • Thinking-level dial; cost dashboard across both pools; escalation (gate) list + resolve.
  • Native-app push registration; produced-report serving.

Security: binds to LOCALHOST by default (reach it from your phone over a tailnet — no public
inbound) and gates every /api/* call with a bearer token.

Run:  python -m backend.server      (or: uvicorn backend.server:app)
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import secrets
import uuid
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
import uvicorn

from .broadcast import Broadcaster
from .budget_sentinel import BudgetSentinel
from .config import settings, ROOT
from .ledger import GENUINE_GATE_KINDS, LEVELS, Ledger
from .orchestrator import stream_turn
from .push import notify, push_fcm
from . import companies
from .companies import workspace as ws

log = logging.getLogger("pockethq.web")
STATIC = Path(__file__).resolve().parent / "static"
OUTPUTS = (ROOT / "outputs").resolve()

LEVELS_AVAILABLE = list(LEVELS)
LEVEL_ENGINE = {
    "instant": "Claude Haiku", "low": "Claude Sonnet", "medium": "Claude Opus + web",
    "high": "Gemini 3.1 Pro", "xhigh": "Gemini 3.1 Pro (Deep Think)",
}

TOKEN = settings.web_token or secrets.token_urlsafe(18)

app = FastAPI(title=f"PocketHQ — {settings.assistant_name} Command Center")
_ledger = Ledger(settings.db_path)
_sentinel = BudgetSentinel(
    _ledger, settings.op_ceiling_usd, settings.day_ceiling_usd,
    alert=notify, google_day_ceiling_usd=settings.google_day_ceiling_usd)
CHAT = settings.web_user_id

_BROADCAST = Broadcaster()
_RUNNING: dict[str, asyncio.Task] = {}


def auth(authorization: str = Header(default="")) -> None:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    if not secrets.compare_digest(authorization[7:].strip(), TOKEN):
        raise HTTPException(status_code=401, detail="bad token")


_LEAD = re.compile(r"^(please\s+|can you\s+|could you\s+|i'?d like (you )?to\s+|help me\s+)", re.I)


def _title_from(text: str, limit: int = 52) -> str:
    raw = " ".join((text or "").strip().split())
    if not raw:
        return "(untitled)"
    t = " ".join(_LEAD.sub("", raw).split()) or raw
    t = t[0].upper() + t[1:]
    if len(t) > limit:
        t = t[:limit].rsplit(" ", 1)[0].rstrip(",;:·-") + "…"
    return t or "(untitled)"


# ── static SPA ────────────────────────────────────────────────────────────────
@app.get("/")
async def index():
    return FileResponse(STATIC / "index.html")


@app.get("/api/health")
async def health():
    return {"ok": True, "assistant": settings.assistant_name}


# ── state / sessions / level ──────────────────────────────────────────────────
@app.get("/api/state", dependencies=[Depends(auth)])
async def state():
    return {"assistant": settings.assistant_name,
            "session_id": _ledger.get_current_session(CHAT),
            "level": _ledger.get_level(CHAT), "levels": LEVELS_AVAILABLE,
            "level_engines": LEVEL_ENGINE, "google_ready": bool(settings.google_api_key)}


@app.get("/api/sessions", dependencies=[Depends(auth)])
async def sessions():
    rows = _ledger.list_sessions(CHAT, limit=30)
    return [{"id": r["session_id"], "title": r["title"],
             "status": "active" if r["status"] == "active" else "archived",
             "created": r["ts_created"], "last_active": r["ts_last_active"]} for r in rows]


@app.post("/api/session/new", dependencies=[Depends(auth)])
async def session_new():
    _ledger.clear_current_session(CHAT)
    return {"ok": True}


@app.post("/api/session/resume", dependencies=[Depends(auth)])
async def session_resume(body: dict):
    return {"ok": _ledger.resume_session(CHAT, (body or {}).get("session_id", ""))}


@app.get("/api/session/{sid}/messages", dependencies=[Depends(auth)])
async def session_messages(sid: str):
    if _ledger.session_owner(sid) != CHAT:
        raise HTTPException(status_code=404, detail="no such session")
    return [{"role": m["role"], "content": m["content"], "ts": m["ts"],
             "op_id": m["op_id"], "cost": m["cost_usd"]} for m in _ledger.get_messages(sid)]


@app.post("/api/session/rename", dependencies=[Depends(auth)])
async def session_rename(body: dict):
    sid = (body or {}).get("session_id", "")
    title = (body or {}).get("title", "").strip()
    if _ledger.session_owner(sid) != CHAT:
        raise HTTPException(status_code=404, detail="no such session")
    if title:
        _ledger.rename_session(sid, title)
    return {"ok": bool(title)}


@app.post("/api/session/delete", dependencies=[Depends(auth)])
async def session_delete(body: dict):
    sid = (body or {}).get("session_id", "")
    if _ledger.session_owner(sid) != CHAT:
        raise HTTPException(status_code=404, detail="no such session")
    _ledger.delete_session(sid)
    return {"ok": True}


@app.post("/api/level", dependencies=[Depends(auth)])
async def set_level(body: dict):
    lvl = (body or {}).get("level", "")
    if lvl not in LEVELS_AVAILABLE:
        raise HTTPException(status_code=400, detail="bad level")
    _ledger.set_level(CHAT, lvl)
    return {"ok": True, "level": lvl}


@app.get("/api/cost", dependencies=[Depends(auth)])
async def cost():
    return {"p1_spend": round(_ledger.day_spend(provider="anthropic"), 4),
            "p1_ceiling": settings.day_ceiling_usd,
            "p2_spend": round(_ledger.day_spend(provider="google"), 4),
            "p2_ceiling": settings.google_day_ceiling_usd,
            "op_ceiling": settings.op_ceiling_usd}


@app.get("/api/escalations", dependencies=[Depends(auth)])
async def escalations():
    out = []
    for e in _ledger.open_escalations():
        if e["kind"] in GENUINE_GATE_KINDS:
            out.append({"id": str(e["id"]), "kind": e["kind"], "message": e["message"],
                        "ts": e["ts"], "source": e["op_source"] or "co",
                        "operation_id": e["operation_id"]})
    return out


@app.post("/api/escalation/resolve", dependencies=[Depends(auth)])
async def escalation_resolve(body: dict):
    eid = (body or {}).get("id")
    decision = (body or {}).get("decision")
    if decision not in (None, "approve", "dismiss"):
        decision = None
    note = (body or {}).get("note")
    note = (str(note).strip() or None) if note else None
    if eid is not None:
        _ledger.resolve_escalation(int(eid), decision=decision, note=note)
    return {"ok": True}


# ── the turn (durable job + SSE attach) ───────────────────────────────────────
_SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
_FLUSH_EVERY = 240


async def run_turn(op: str, text: str, session_id: str | None, level: str) -> None:
    """The durable turn job — runs to completion whether or not a client is listening."""
    chunks: list[str] = []
    report_items: list[dict] = []
    flushed = 0

    async def emit(ev: dict) -> None:
        nonlocal flushed
        t = ev.get("type")
        if t == "text":
            chunks.append(ev["text"])
            total = sum(len(c) for c in chunks)
            if total - flushed >= _FLUSH_EVERY:
                flushed = total
                _ledger.set_turn_text(op, "".join(chunks))
        elif t == "report":
            report_items.extend(ev.get("items") or [])
        _BROADCAST.publish(op, ev)

    try:
        await emit({"type": "progress",
                    "text": f"On it — {level} level. If this needs a company it can take a "
                            "minute; I'll ping you when it's done."})
        sid = await stream_turn(text, CHAT, op, session_id, _ledger, _sentinel,
                                level=level, emit=emit)
        assistant = _with_reports("".join(chunks).strip(), report_items)
        cost = _ledger.turn_spend(op)
        _ledger.complete_turn(op, CHAT, sid, title=_title_from(text), user_text=text,
                              assistant_text=assistant, write_user=(session_id is None), cost=cost)
        log.info("turn %s done level=%s session=%s cost=%.4f", op, level, sid, cost or 0.0)
        if _BROADCAST.subscriber_count(op) == 0:
            _notify_turn_done(op, sid, assistant)
    except Exception as e:  # noqa: BLE001
        log.exception("run_turn %s crashed", op)
        _ledger.finish_turn(op, "failed", error=f"{type(e).__name__}: {e}")
        _ledger.update_operation_status(op, "failed", note=f"{type(e).__name__}: {e}")
        _BROADCAST.publish(op, {"type": "error", "text": f"{settings.assistant_name}: snag."})
    finally:
        _BROADCAST.publish(op, {"type": "_end"})
        _BROADCAST.close(op)


def _notify_turn_done(op: str, sid: str, assistant: str) -> None:
    preview = " ".join((assistant or "").split())[:140] or "Your reply is ready."
    push_fcm(_ledger, title=f"{settings.assistant_name} replied", body=preview,
             data={"type": "turn_done", "session_id": sid, "op_id": op})


def _with_reports(text: str, items: list[dict]) -> str:
    if not items:
        return text
    block = "```report\n" + json.dumps(items) + "\n```"
    return (text + "\n\n" + block) if text else block


def _sse(ch) -> StreamingResponse:
    async def gen():
        q = ch.subscribe()
        try:
            while True:
                ev = await q.get()
                if ev.get("type") == "_end":
                    break
                yield f"data: {json.dumps(ev)}\n\n"
        finally:
            ch.unsubscribe(q)
    return StreamingResponse(gen(), media_type="text/event-stream", headers=_SSE_HEADERS)


def _sse_finished(turn) -> StreamingResponse:
    async def gen():
        if turn["status"] == "failed":
            yield f"data: {json.dumps({'type': 'error', 'text': turn['error'] or 'failed'})}\n\n"
        elif turn["assistant_text"]:
            yield f"data: {json.dumps({'type': 'text', 'text': turn['assistant_text']})}\n\n"
        yield f"data: {json.dumps({'type': 'done', 'session_id': turn['session_id']})}\n\n"
    return StreamingResponse(gen(), media_type="text/event-stream", headers=_SSE_HEADERS)


@app.post("/api/turn", dependencies=[Depends(auth)])
async def turn(body: dict):
    text = ((body or {}).get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="empty message")
    busy = _ledger.running_turn_for(CHAT)
    if busy and busy in _RUNNING:
        raise HTTPException(status_code=409, detail="a turn is already running")

    session_id = _ledger.get_current_session(CHAT)
    level = _ledger.get_level(CHAT)
    op = "op-web-" + uuid.uuid4().hex[:12]
    _ledger.create_operation(op, source="web", request=text)
    _ledger.create_turn(op, CHAT, level, user_text=text, session_id=session_id)
    if session_id:
        _ledger.add_message(session_id, "user", text, op_id=op)

    ch = _BROADCAST.create(op)
    task = asyncio.create_task(run_turn(op, text, session_id, level))
    _RUNNING[op] = task
    task.add_done_callback(lambda _t: _RUNNING.pop(op, None))

    if (body or {}).get("mode") == "async":
        return {"op_id": op, "session_id": session_id}
    return _sse(ch)


@app.get("/api/turn/{op}/stream", dependencies=[Depends(auth)])
async def turn_stream(op: str):
    t = _ledger.get_turn(op)
    if not t or t["chat_id"] != CHAT:
        raise HTTPException(status_code=404, detail="no such turn")
    ch = _BROADCAST.get(op)
    return _sse(ch) if ch is not None else _sse_finished(t)


@app.get("/api/turn/{op}", dependencies=[Depends(auth)])
async def turn_snapshot(op: str):
    t = _ledger.get_turn(op)
    if not t or t["chat_id"] != CHAT:
        raise HTTPException(status_code=404, detail="no such turn")
    return {"op_id": op, "status": t["status"], "session_id": t["session_id"],
            "assistant_text": t["assistant_text"], "cost": t["cost_usd"], "error": t["error"]}


@app.get("/api/turns/recent", dependencies=[Depends(auth)])
async def turns_recent(since: str | None = None):
    return [{"op_id": r["op_id"], "session_id": r["session_id"], "status": r["status"],
             "assistant_text": r["assistant_text"], "ts": r["ts_updated"]}
            for r in _ledger.recent_turns(CHAT, since)]


@app.post("/api/turn/{op}/feedback", dependencies=[Depends(auth)])
async def turn_feedback(op: str, body: dict):
    t = _ledger.get_turn(op)
    if not t or t["chat_id"] != CHAT:
        raise HTTPException(status_code=404, detail="no such turn")
    rating = (body or {}).get("rating")
    if rating not in ("up", "down"):
        raise HTTPException(status_code=400, detail="rating must be 'up' or 'down'")
    _ledger.set_turn_feedback(op, rating)
    return {"ok": True, "rating": rating}


@app.post("/api/push/register", dependencies=[Depends(auth)])
async def push_register(body: dict):
    token = ((body or {}).get("token") or "").strip()
    if not token:
        raise HTTPException(status_code=400, detail="missing token")
    _ledger.register_push_token(token, (body or {}).get("platform", "android"))
    return {"ok": True}


@app.get("/api/report/{op_id}", dependencies=[Depends(auth)])
async def report(op_id: str):
    row = _ledger.conn.execute(
        "SELECT report_path FROM operations WHERE id = ?", (op_id,)).fetchone()
    if not row or not row["report_path"]:
        raise HTTPException(status_code=404, detail="no such report")
    target = (OUTPUTS.parent / row["report_path"]).resolve()
    try:
        target.relative_to(OUTPUTS)
    except ValueError:
        raise HTTPException(status_code=404, detail="no such report")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="no such report")
    return FileResponse(target, media_type="text/markdown")


# ── Builder: launch an interactive build session (documented host stub) ───────
# In production this runs `claude remote-control` in the staged workspace with ANTHROPIC_API_KEY
# UNSET (so it bills the interactive subscription pool, not the metered API), wrapped in tmux +
# caffeinate so it survives sleep/disconnect — it then appears in the Claude app to steer. That's
# host-specific, so the public repo ships it as a clear stub that returns the steer instructions.
@app.post("/api/build/launch", dependencies=[Depends(auth)])
async def build_launch(body: dict):
    proj = None
    if (body or {}).get("op_id"):
        proj = ws.get_project_by_op(str(body["op_id"]))
    if not proj and (body or {}).get("slug"):
        proj = ws.get_project(str(body["slug"]))
    if not proj:
        raise HTTPException(status_code=404, detail="no such build project")
    path = Path(settings.builder_root).expanduser() / proj["path"]
    return {"ok": True, "active": True, "session": proj["slug"],
            "message": f"Stub: in production this starts `claude remote-control` in {path} "
                       "(subscription pool) and it appears in the Claude app to steer.",
            "hint": "Open the Claude app → Code tab → tap the session."}


@app.get("/api/build/status", dependencies=[Depends(auth)])
async def build_status():
    return {"active": False, "session": ""}


@app.post("/api/build/stop", dependencies=[Depends(auth)])
async def build_stop():
    return {"ok": True, "stopped": False}


def main() -> int:
    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")
    swept = _ledger.sweep_orphaned_turns()
    if swept:
        log.info("swept %d orphaned turn(s) from a prior run", swept)
    settings.guard_auth_mode()
    if settings.web_host != "127.0.0.1":
        log.warning("HQ_WEB_HOST=%s — binding off localhost drops the tailnet perimeter. "
                    "Use 127.0.0.1 and a tailnet (e.g. tailscale serve).", settings.web_host)
    from .llm import claude_available, gemini_available
    engine = "Claude" + (" + Gemini" if gemini_available() else "") if claude_available() \
        else "OFFLINE (deterministic stub — set up a provider for real models)"
    print(f"\n=== PocketHQ · {settings.assistant_name} Command Center ===")
    print(f"  Engine:        {engine}")
    print(f"  URL (local):   http://{settings.web_host}:{settings.web_port}/")
    if settings.web_token:
        print("  Access token:  set via HQ_WEB_TOKEN")
    else:
        print(f"  Access token:  {TOKEN}   (generated — set HQ_WEB_TOKEN in .env to keep it stable)")
    print(f"  Phone access:  tailscale serve {settings.web_port}   (then open the tailnet URL)")
    print(f"  Phone push:    {'FCM ' if settings.fcm_credentials else ''}"
          f"{'ntfy' if settings.ntfy_topic else '(unset — set HQ_FCM_CREDENTIALS / HQ_NTFY_TOPIC)'}\n")
    uvicorn.run(app, host=settings.web_host, port=settings.web_port, log_level="warning")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
