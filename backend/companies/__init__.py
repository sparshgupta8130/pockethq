"""The company roster. Add your own by writing a `handle()` and registering it here.

Each company is `async def handle(objective, op, ledger, sentinel, *, on_stage=None,
on_progress=None, **kwargs) -> dict` returning `{ok, brief, full, needs_human?}`.
"""
from __future__ import annotations

from . import builder, research, writing

COMPANIES: dict[str, dict] = {
    "research": {
        "name": "Research",
        "mandate": "read-only research and synthesis with a calibration pass (advisory).",
    },
    "writing": {
        "name": "Content",
        "mandate": "creative direction — directs, drafts, and edits a ready-to-use piece.",
    },
    "builder": {
        "name": "AI Builder",
        "mandate": "turns an idea into a staged spec + isolated repo, then hands off to you.",
    },
    "general": {
        "name": "Jarvis (direct)",
        "mandate": "simple requests Jarvis answers directly, with no specialist company.",
    },
}

_IMPL = {
    "research": research.handle,
    "writing": writing.handle,
    "builder": builder.handle,
}


async def run(key: str, objective: str, op: str, ledger, sentinel, **kwargs) -> dict:
    """Execute a company by key. Returns its result dict ({ok, brief, full, …})."""
    handle = _IMPL[key]
    return await handle(objective, op, ledger, sentinel, **kwargs)
