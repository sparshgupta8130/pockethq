"""Builder company — human-in-the-loop by design (the handoff seam).

Unlike Research and Writing, the Builder does NOT autonomously produce a finished app. A thin
`builder-architect` turns the request into a build SPEC, then trusted Python (`workspace.py`)
stages an isolated git repo for the project and the operation is marked `needs_human`. You then
build it interactively in a Claude Code session steered from your phone — on the subscription
(interactive) pool, not the metered API. The architect reasons in TEXT ONLY; it holds no tools.
"""
from __future__ import annotations

from ..llm import OPUS, call
from . import workspace as ws
from .base import StageReporter, ok

_STAGES = [("dispatch", "Route to project"), ("architect", "Architect spec")]
_ETA_S = 60

_ARCHITECT = (
    "You are builder-architect. Turn the request below into a short, concrete build SPEC: the "
    "stack, a 3-phase plan (scaffold → core → polish), and the first task. No code — a spec.\n\n"
    "Request: {q}")


async def handle(objective: str, op: str, ledger, sentinel, *, on_stage=None, on_progress=None,
                 **_) -> dict:
    rep = StageReporter("builder", "AI Builder", _STAGES, on_stage, eta_s=_ETA_S)

    # Dispatch: extend an existing project, or create a new isolated workspace.
    await rep.running("dispatch")
    existing = ws.match_project(objective)
    if existing:
        ws.attach_op(existing["slug"], op)
        project = existing
        routed = f"Extending existing project **{project['name']}**."
    else:
        # Name the project from the first few words of the objective (deterministic).
        name = " ".join(objective.split()[:5]).title() or "New Project"
        project = ws.create_project(name, one_line=objective[:140], op_id=op)
        routed = f"Created a new isolated workspace **{project['name']}** (`{project['slug']}`)."
    await rep.done("dispatch")

    spec = await rep.staged("architect", call(
        _ARCHITECT.format(q=objective), OPUS, "builder-architect",
        sentinel=sentinel, operation_id=op, note="company:builder"))

    brief = (f"{routed} Staged the spec and a clean repo. Tap **▶ BUILD** to open an interactive "
             "Claude Code session and steer it from your phone.")
    full = (f"# Build spec — {project['name']}\n\n**Request:** {objective}\n\n"
            f"**Workspace:** `{project['path']}` (isolated git repo)\n\n{spec}\n\n"
            "---\n_Marked `needs_human`: build it interactively on the subscription pool._")
    # needs_human ⇒ the orchestrator raises a `handoff` gate the phone shows as an approval card.
    return ok(brief, full, needs_human=True, slug=project["slug"])
