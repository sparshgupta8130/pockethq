"""Builder workspace separation — one isolated git repo per project.

The Builder keeps every project in its OWN directory + git repo under a single root, indexed by a
`PROJECTS.json` manifest. A request is matched against the index (extend an existing project) or a
new workspace is scaffolded (a fresh repo with a README, a STATE.md decision log, and a build
charter). All filesystem/git side effects happen in trusted Python here — never in a model-held
tool.
"""
from __future__ import annotations

import json
import re
import subprocess
import time
from pathlib import Path

from ..config import settings

ATTRIBUTION = (
    "> 🤖 Built by **Jarvis** — a self-hosted AI engineering tool powered by **Claude** (Anthropic) "
    "and **Gemini** (Google), via PocketHQ's Builder company.\n"
)


def _root() -> Path:
    p = Path(settings.builder_root).expanduser()
    p.mkdir(parents=True, exist_ok=True)
    return p


def index_path() -> Path:
    return _root() / "PROJECTS.json"


def load_index() -> dict:
    p = index_path()
    if not p.exists():
        return {"projects": []}
    try:
        data = json.loads(p.read_text())
    except (json.JSONDecodeError, OSError):
        return {"projects": []}
    data.setdefault("projects", [])
    return data


def save_index(data: dict) -> None:
    index_path().write_text(json.dumps(data, indent=2))


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "project"


def match_project(text: str) -> dict | None:
    """Deterministic lookup: exact slug, then exact alias, then whole-word name/alias hit.
    (Fuzzy/semantic matching is the orchestrator's job.)"""
    text_l = (text or "").lower()
    projects = load_index()["projects"]
    for p in projects:
        if p["slug"] == text_l:
            return p
    for p in projects:
        for alias in p.get("aliases", []):
            if alias.lower() == text_l:
                return p
    for p in projects:
        names = [p["name"].lower()] + [a.lower() for a in p.get("aliases", [])]
        for n in names:
            if n and re.search(rf"\b{re.escape(n)}\b", text_l):
                return p
    return None


def get_project_by_op(op_id: str) -> dict | None:
    for p in load_index()["projects"]:
        if op_id in p.get("op_ids", []):
            return p
    return None


def get_project(slug: str) -> dict | None:
    for p in load_index()["projects"]:
        if p["slug"] == slug:
            return p
    return None


def _git(workspace: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(workspace), *args], capture_output=True, text=True)


def create_project(name: str, *, one_line: str = "", tags: list | None = None,
                   op_id: str | None = None, create_remote: bool = False) -> dict:
    """Create a brand-new project repo and register it. Trusted Python — no model touches disk."""
    slug = slugify(name)
    workspace = _root() / slug
    workspace.mkdir(parents=True, exist_ok=True)

    (workspace / "README.md").write_text(
        f"# {name}\n\n{ATTRIBUTION}\n{one_line}\n")
    (workspace / "STATE.md").write_text(
        "# Build state (decision log)\n\n"
        "The interactive build session reads this before acting and appends after each phase: "
        "current phase, decisions made and why, open questions, what each change did.\n\n"
        f"- Created: {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}\n")
    (workspace / "CLAUDE.md").write_text(
        f"# Build charter — {name}\n\n{one_line}\n\n"
        "Steered interactively from the phone on the Claude subscription (interactive) pool. "
        "Keep changes small and reversible; update STATE.md after each phase.\n")

    _git(workspace, "init", "-q")
    _git(workspace, "add", "-A")
    _git(workspace, "commit", "-q", "-m", f"scaffold {slug}")

    if create_remote:
        _create_github_repo(workspace, slug, one_line)

    proj = {
        "slug": slug,
        "name": name,
        "one_line": one_line,
        "path": slug,
        "aliases": [],
        "tags": tags or [],
        "status": "active",
        "last_touched": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "op_ids": [op_id] if op_id else [],
    }
    data = load_index()
    data["projects"] = [p for p in data["projects"] if p["slug"] != slug] + [proj]
    save_index(data)
    return proj


def attach_op(slug: str, op_id: str) -> None:
    data = load_index()
    for p in data["projects"]:
        if p["slug"] == slug and op_id not in p.get("op_ids", []):
            p.setdefault("op_ids", []).append(op_id)
            p["last_touched"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    save_index(data)


def _create_github_repo(workspace: Path, slug: str, one_line: str) -> str | None:
    """Best-effort: create a PRIVATE GitHub repo via `gh` and push. No-op if gh is absent."""
    try:
        cp = subprocess.run(
            ["gh", "repo", "create", f"pockethq-builder-{slug}", "--private", "--source",
             str(workspace), "--remote", "origin", "--push", "--description",
             (one_line or f"Built by Jarvis — {slug}")[:300]],
            capture_output=True, text=True)
        return cp.stdout.strip() or None
    except FileNotFoundError:
        return None
