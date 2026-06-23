"""Content / Writing company — a creative-direction pipeline.

Pattern: a director sets the angle and structure, a writer drafts, and an editor does a release
pass (tighten, cut hedges, fix the call-to-action). Pure text; the deliverable is a ready-to-use
draft. (In a real build this is where you'd optionally attach media generation.)
"""
from __future__ import annotations

from ..llm import SONNET, OPUS, call
from .base import StageReporter, ok

_STAGES = [("direction", "Direction"), ("draft", "Draft"), ("edit", "Edit pass")]
_ETA_S = 70

_DIRECTOR = ("You are content-director. Set the angle, audience, and a 3-beat structure for the "
             "piece described below. Keep it to a short brief.\n\nBrief: {q}")
_WRITER = ("You are content-writer. Write the full draft following this direction.\n\n"
           "DIRECTION:\n{direction}\n\nBrief: {q}")
_EDITOR = ("You are content-editor. Release pass: tighten, cut hedges, sharpen the open and the "
           "close. Return the final draft.\n\nDRAFT:\n{draft}")


async def handle(objective: str, op: str, ledger, sentinel, *, on_stage=None, on_progress=None,
                 **_) -> dict:
    rep = StageReporter("writing", "Content", _STAGES, on_stage, eta_s=_ETA_S)

    direction = await rep.staged("direction", call(
        _DIRECTOR.format(q=objective), SONNET, "content-director",
        sentinel=sentinel, operation_id=op, note="company:writing"))

    draft = await rep.staged("draft", call(
        _WRITER.format(direction=direction, q=objective), OPUS, "content-writer",
        sentinel=sentinel, operation_id=op, note="company:writing"))

    final = await rep.staged("edit", call(
        _EDITOR.format(draft=draft), SONNET, "content-editor",
        sentinel=sentinel, operation_id=op, note="company:writing"))

    brief = "Draft ready — directed, written, and edited for release."
    full = (f"# Content draft\n\n**Brief:** {objective}\n\n{final}\n\n---\n"
            f"<details><summary>Direction</summary>\n\n{direction}\n</details>\n")
    return ok(brief, full)
