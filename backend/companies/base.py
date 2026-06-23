"""Shared company scaffolding.

A *company* is a small, deterministic pipeline of model calls — typically `lead → operators →
critic` — wrapped so it streams a live checklist to the phone and bills every call to its own
child operation. Companies are hand-rolled (not model-spawned subagents) so their cost and
behavior are predictable and easy to test.

`StageReporter` turns a pipeline into a sequence of idempotent `stage` snapshots the client
renders as a checklist (pending → running → done) with elapsed time, running cost, and an ETA.
"""
from __future__ import annotations

from typing import Awaitable, Callable


class StageReporter:
    def __init__(self, company: str, title: str, stages: list[tuple[str, str]],
                 on_stage: Callable[[dict], Awaitable[None]] | None, eta_s: int | None = None) -> None:
        self.company = company
        self.title = title
        self.stages = stages                       # ordered [(key, label), …]
        self.state = {k: "pending" for k, _ in stages}
        self.on_stage = on_stage
        self.eta_s = eta_s

    def _snapshot(self) -> dict:
        return {
            "type": "stage",
            "company": self.company,
            "title": self.title,
            "stages": [{"key": k, "label": lbl, "state": self.state[k]} for k, lbl in self.stages],
            "eta_s": self.eta_s,
        }

    async def _emit(self) -> None:
        if self.on_stage:
            await self.on_stage(self._snapshot())

    async def running(self, *keys: str) -> None:
        for k in keys:
            self.state[k] = "running"
        await self._emit()

    async def done(self, *keys: str) -> None:
        for k in keys:
            self.state[k] = "done"
        await self._emit()

    async def fail(self, *keys: str) -> None:
        for k in keys:
            self.state[k] = "failed"
        await self._emit()

    async def staged(self, key: str, coro):
        """Mark a stage running, await its coroutine, mark it done, return the result."""
        await self.running(key)
        result = await coro
        await self.done(key)
        return result


def ok(brief: str, full: str, **extra) -> dict:
    return {"ok": True, "brief": brief, "full": full, **extra}


def err(message: str) -> dict:
    return {"ok": False, "error": message, "brief": message, "full": message}
