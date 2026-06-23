"""Research company — a sandboxed, read-only research pipeline.

Pattern: two operators fan out in parallel (one web-read, one analytical), a lead synthesizes,
and a critic does a calibration pass that hunts for over-claims and unverified figures. The
web-read operator is the ONLY one given tools, and only `WebSearch`/`WebFetch` — it can read the
web but reaches nothing dangerous (the prompt-injection containment pattern).
"""
from __future__ import annotations

import asyncio

from ..llm import SONNET, OPUS, call
from .base import StageReporter, ok

WEB_TOOLS = ["WebSearch", "WebFetch"]

_STAGES = [("web", "Web research"), ("analysis", "Analysis"),
           ("lead", "Synthesis"), ("critic", "Calibration")]
_ETA_S = 90

_WEB = ("You are research-web. Gather what's publicly known about the objective below. Cite "
        "sources. Be factual and note confidence.\n\nObjective: {q}")
_ANALYSIS = ("You are research-analysis. Reason about the objective below from first principles — "
             "drivers, comparables, risks — independent of live data.\n\nObjective: {q}")
_LEAD = ("You are research-lead. Synthesize the web findings and the analysis into a tight brief "
         "with a recommendation and named uncertainties.\n\nObjective: {q}\n\n"
         "WEB:\n{web}\n\nANALYSIS:\n{analysis}")
_CRITIC = ("You are research-critic. Calibration pass: flag any over-claim, unverified figure, or "
           "missing caveat. Return the corrected brief.\n\nDRAFT:\n{draft}")


async def handle(objective: str, op: str, ledger, sentinel, *, on_stage=None, on_progress=None,
                 **_) -> dict:
    rep = StageReporter("research", "Research", _STAGES, on_stage, eta_s=_ETA_S)

    await rep.running("web", "analysis")
    web, analysis = await asyncio.gather(
        rep.staged("web", call(_WEB.format(q=objective), SONNET, "research-web",
                               sentinel=sentinel, operation_id=op, tools=WEB_TOOLS,
                               note="company:research", est=0.15)),
        rep.staged("analysis", call(_ANALYSIS.format(q=objective), SONNET, "research-analysis",
                                    sentinel=sentinel, operation_id=op, note="company:research")),
    )

    draft = await rep.staged("lead", call(
        _LEAD.format(q=objective, web=web, analysis=analysis), SONNET, "research-lead",
        sentinel=sentinel, operation_id=op, note="company:research"))

    final = await rep.staged("critic", call(
        _CRITIC.format(draft=draft), OPUS, "research-critic",
        sentinel=sentinel, operation_id=op, note="company:research"))

    brief = "Research complete — synthesized findings with a recommendation and named uncertainties."
    full = (f"# Research brief\n\n**Objective:** {objective}\n\n{final}\n\n---\n"
            f"<details><summary>Web research</summary>\n\n{web}\n</details>\n\n"
            f"<details><summary>Analysis</summary>\n\n{analysis}\n</details>\n")
    return ok(brief, full)
