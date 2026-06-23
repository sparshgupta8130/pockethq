"""In-memory per-turn event broadcaster.

A turn runs as a durable background job (`server.run_turn`); its events (text / progress / stage /
report / done) are published here, and any number of SSE subscribers can attach and detach freely
without affecting the job. Each op gets a `_Channel` with a bounded backlog (so a subscriber that
attaches slightly late still replays what it missed) plus a set of subscriber queues.

This is a *delivery* optimization, not durability — durability is the `turns` table. If the
process restarts mid-turn, clients fall back to the persisted transcript.
"""
from __future__ import annotations

import asyncio
from collections import deque


class _Channel:
    __slots__ = ("buffer", "subs", "done")

    def __init__(self, maxlen: int) -> None:
        self.buffer: deque = deque(maxlen=maxlen)
        self.subs: set[asyncio.Queue] = set()
        self.done = False

    def publish(self, ev: dict) -> None:
        self.buffer.append(ev)
        for q in tuple(self.subs):
            q.put_nowait(ev)  # unbounded queue → never blocks/raises

    def subscribe(self) -> asyncio.Queue:
        """Attach a subscriber; it first replays the backlog, then receives live events."""
        q: asyncio.Queue = asyncio.Queue()
        for ev in tuple(self.buffer):
            q.put_nowait(ev)
        self.subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self.subs.discard(q)


class Broadcaster:
    def __init__(self, maxlen: int = 4000) -> None:
        self._maxlen = maxlen
        self._channels: dict[str, _Channel] = {}

    def create(self, op_id: str) -> _Channel:
        ch = self._channels.get(op_id)
        if ch is None:
            ch = _Channel(self._maxlen)
            self._channels[op_id] = ch
        return ch

    def publish(self, op_id: str, ev: dict) -> None:
        ch = self._channels.get(op_id)
        if ch is not None:
            ch.publish(ev)

    def get(self, op_id: str) -> _Channel | None:
        return self._channels.get(op_id)

    def subscriber_count(self, op_id: str) -> int:
        ch = self._channels.get(op_id)
        return len(ch.subs) if ch is not None else 0

    def close(self, op_id: str) -> None:
        ch = self._channels.pop(op_id, None)
        if ch is not None:
            ch.done = True
