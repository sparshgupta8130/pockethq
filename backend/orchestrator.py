"""Jarvis — the orchestrator (the "chief of staff").

One conversational turn: Jarvis either answers directly or routes the request to a company, then
streams the result back. The thinking *level* selects the answer engine:

    instant → Haiku   low → Sonnet   medium → Opus + web   high/xhigh → Gemini (deep_reason)

Streaming contract (SSE frames the phone/web client renders):
    {"type":"progress"}  coarse status      {"type":"stage"}   live company checklist
    {"type":"text"}      answer deltas       {"type":"report"}  a saved full deliverable
    {"type":"done","session_id":…,"cost":…}

NOTE ON ROUTING: the production system lets the model choose companies via its own tool-use loop.
This reference uses an explicit, deterministic intent router (`_route`) so the whole pipeline runs
OFFLINE and is easy to test — the architecture (durable turns, streaming, child-op cost roll-up,
handoff gates) is identical either way.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import uuid
from pathlib import Path

from . import companies
from .companies import research
from .config import settings, ROOT
from .llm import MODEL_FOR_LEVEL, call, deep_reason

log = logging.getLogger("pockethq.orchestrator")
WEB_LEVELS = {"instant", "low", "medium"}
OUTPUTS = ROOT / "outputs"

_PERSONA = (
    f"You are {settings.assistant_name}, a sharp, concise chief of staff. Answer directly and "
    "usefully. If a request needs specialist work you'd route it to a company; otherwise you "
    "answer well yourself.")

# Deterministic intent router (offline stand-in for the model's native tool-use loop).
_ROUTES: list[tuple[str, str]] = [
    ("builder", r"\b(build|prototype|app|website|implement|ship|scaffold|code\s+up)\b"),
    ("research", r"\b(research|investigate|look\s+up|find\s+out|analy[sz]e|compare|market|sources?)\b"),
    ("writing", r"\b(write|draft|post|article|blog|email|copy|content|script|caption)\b"),
]


def _route(text: str) -> str | None:
    t = text.lower()
    for key, pattern in _ROUTES:
        if re.search(pattern, t):
            return key
    return None


def _mint_session() -> str:
    return "sess-" + uuid.uuid4().hex[:12]


def _save_report(child_op: str, company: str, full: str) -> Path:
    d = OUTPUTS / company
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"{child_op}.md"
    path.write_text(full)
    return path


async def stream_turn(text: str, chat_id: int, op: str, session_id: str | None, ledger,
                      sentinel, *, level: str = "low", emit=None) -> str:
    """Run one turn, emitting SSE frames via `emit`. Returns the session id to persist."""
    sid = session_id or _mint_session()
    start = time.monotonic()

    async def on_progress(msg: str) -> None:
        if emit:
            await emit({"type": "progress", "text": msg})

    async def on_stage(snapshot: dict) -> None:
        # Enrich each company snapshot with turn-level fields (elapsed + running TRUE cost).
        if emit:
            snap = dict(snapshot)
            snap["elapsed_s"] = round(time.monotonic() - start, 1)
            snap["cost_usd"] = round(ledger.turn_spend(op), 4)
            await emit(snap)

    async def stream_text(answer: str) -> None:
        # Chunk the answer into deltas so the client renders it progressively.
        if not emit:
            return
        for piece in re.findall(r"\S+\s*", answer):
            await emit({"type": "text", "text": piece})
            await asyncio.sleep(0.005)

    company = _route(text)

    if company:
        name = companies.COMPANIES[company]["name"]
        await on_progress(f"Routing to the {name} company…")
        child = ledger.create_child_operation(op, source="co", request=text, company=company)
        result = await companies.run(company, text, child, ledger, sentinel,
                                     on_stage=on_stage, on_progress=on_progress)

        if not result.get("ok"):
            ledger.update_operation_status(child, "failed", note=str(result.get("error"))[:300])
            await stream_text(f"{name}: {result.get('error')}")
            await emit({"type": "done", "session_id": sid, "cost": ledger.turn_spend(op)})
            return sid

        # Save the full deliverable and surface a "view report" affordance.
        path = _save_report(child, company, result["full"])
        ledger.set_report_path(child, str(path.relative_to(ROOT)))
        handoff = bool(result.get("needs_human"))
        ledger.update_operation_status(child, "needs_human" if handoff else "done")
        if emit:
            await emit({"type": "report",
                        "items": [{"op_id": child, "company": company, "title": text[:60]}]})
        if handoff:
            ledger.add_escalation(
                "handoff", f"{name} staged '{text[:60]}' — awaiting your interactive build.", child)
        await stream_text(result["brief"])
    else:
        # Jarvis answers directly — Gemini at high/xhigh, else a Claude tier (with web at low/med).
        if level in ("high", "xhigh"):
            answer = await deep_reason(text, level=level, sentinel=sentinel, operation_id=op,
                                       on_progress=on_progress)
        else:
            model = MODEL_FOR_LEVEL.get(level, MODEL_FOR_LEVEL["low"])
            tools = research.WEB_TOOLS if level in WEB_LEVELS else None
            answer = await call(text, model, "co-orchestrator", sentinel=sentinel,
                                operation_id=op, tools=tools, system=_PERSONA, note=f"turn:{level}")
        await stream_text(answer)

    if emit:
        await emit({"type": "done", "session_id": sid, "cost": ledger.turn_spend(op)})
    return sid
