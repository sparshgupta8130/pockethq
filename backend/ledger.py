"""The ledger — all durable state, in one SQLite file.

This is what makes a turn *durable*: the user's message is written on receipt, the session
pointer + transcript are written at completion, and a process restart sweeps any half-finished
turn to `failed` instead of leaving it wedged. Sessions, turns, messages, operations, the cost
ledger, push tokens, and escalations all live here.

SQLite in WAL mode + a process-wide lock serialize access; that's plenty for a single-commander
home system and keeps the dependency surface at zero.
"""
from __future__ import annotations

import sqlite3
import threading
import time
import uuid
from pathlib import Path

# Escalation kinds that are genuine human gates (surfaced to the phone as approval cards).
GENUINE_GATE_KINDS = {"budget_breach", "handoff", "risk"}

LEVELS = ("instant", "low", "medium", "high", "xhigh")


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _day() -> str:
    return time.strftime("%Y-%m-%d")  # local calendar day — the budget-day boundary


class Ledger:
    def __init__(self, db_path: str) -> None:
        Path(db_path).expanduser().parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(Path(db_path).expanduser()), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self._lock = threading.RLock()
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id    TEXT PRIMARY KEY,
                    chat_id       INTEGER NOT NULL,
                    title         TEXT,
                    status        TEXT DEFAULT 'active',
                    ts_created    TEXT,
                    ts_last_active TEXT
                );
                CREATE TABLE IF NOT EXISTS chat_state (
                    chat_id             INTEGER PRIMARY KEY,
                    current_session_id  TEXT,
                    level               TEXT DEFAULT 'low'
                );
                CREATE TABLE IF NOT EXISTS messages (
                    id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    role       TEXT NOT NULL,
                    content    TEXT NOT NULL,
                    ts         TEXT,
                    op_id      TEXT,
                    cost_usd   REAL
                );
                CREATE TABLE IF NOT EXISTS turns (
                    op_id          TEXT PRIMARY KEY,
                    chat_id        INTEGER NOT NULL,
                    session_id     TEXT,
                    level          TEXT,
                    user_text      TEXT,
                    assistant_text TEXT,
                    status         TEXT DEFAULT 'running',
                    error          TEXT,
                    cost_usd       REAL,
                    feedback       TEXT,
                    ts_created     TEXT,
                    ts_updated     TEXT
                );
                CREATE TABLE IF NOT EXISTS operations (
                    id          TEXT PRIMARY KEY,
                    parent_id   TEXT,
                    source      TEXT,
                    request     TEXT,
                    company     TEXT,
                    status      TEXT DEFAULT 'running',
                    note        TEXT,
                    report_path TEXT,
                    ts_created  TEXT,
                    ts_updated  TEXT
                );
                CREATE TABLE IF NOT EXISTS cost_ledger (
                    id            INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts            TEXT,
                    day           TEXT,
                    agent         TEXT,
                    operation_id  TEXT,
                    model         TEXT,
                    input_tokens  INTEGER,
                    output_tokens INTEGER,
                    cost_usd      REAL,
                    note          TEXT,
                    provider      TEXT DEFAULT 'anthropic'
                );
                CREATE TABLE IF NOT EXISTS push_tokens (
                    token    TEXT PRIMARY KEY,
                    platform TEXT,
                    ts_seen  TEXT
                );
                CREATE TABLE IF NOT EXISTS escalations (
                    id           INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind         TEXT,
                    message      TEXT,
                    operation_id TEXT,
                    status       TEXT DEFAULT 'open',
                    ts           TEXT,
                    resolved_ts  TEXT,
                    decision     TEXT,
                    note         TEXT
                );
                """
            )
            self.conn.commit()

    # ── chat pointer / level ──────────────────────────────────────────────────
    def _ensure_chat(self, chat_id: int) -> None:
        self.conn.execute(
            "INSERT OR IGNORE INTO chat_state(chat_id, level) VALUES (?, 'low')", (chat_id,))

    def get_current_session(self, chat_id: int) -> str | None:
        with self._lock:
            self._ensure_chat(chat_id)
            row = self.conn.execute(
                "SELECT current_session_id FROM chat_state WHERE chat_id=?", (chat_id,)).fetchone()
            return row["current_session_id"] if row else None

    def set_current_session(self, chat_id: int, session_id: str) -> None:
        with self._lock:
            self._ensure_chat(chat_id)
            self.conn.execute(
                "UPDATE chat_state SET current_session_id=? WHERE chat_id=?", (session_id, chat_id))
            self.conn.commit()

    def clear_current_session(self, chat_id: int) -> None:
        with self._lock:
            self._ensure_chat(chat_id)
            self.conn.execute(
                "UPDATE chat_state SET current_session_id=NULL WHERE chat_id=?", (chat_id,))
            self.conn.commit()

    def resume_session(self, chat_id: int, session_id: str) -> bool:
        with self._lock:
            if self.session_owner(session_id) != chat_id:
                return False
            self.set_current_session(chat_id, session_id)
            return True

    def get_level(self, chat_id: int) -> str:
        with self._lock:
            self._ensure_chat(chat_id)
            row = self.conn.execute(
                "SELECT level FROM chat_state WHERE chat_id=?", (chat_id,)).fetchone()
            return (row["level"] if row else "low") or "low"

    def set_level(self, chat_id: int, level: str) -> None:
        with self._lock:
            self._ensure_chat(chat_id)
            self.conn.execute("UPDATE chat_state SET level=? WHERE chat_id=?", (level, chat_id))
            self.conn.commit()

    # ── sessions ──────────────────────────────────────────────────────────────
    def session_owner(self, session_id: str) -> int | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT chat_id FROM sessions WHERE session_id=?", (session_id,)).fetchone()
            return row["chat_id"] if row else None

    def ensure_session(self, session_id: str, chat_id: int, title: str = "") -> None:
        with self._lock:
            self.conn.execute(
                "INSERT OR IGNORE INTO sessions(session_id, chat_id, title, status, ts_created, "
                "ts_last_active) VALUES (?,?,?,'active',?,?)",
                (session_id, chat_id, title or "(untitled)", _now(), _now()))
            self.conn.commit()

    def touch_session(self, session_id: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE sessions SET ts_last_active=? WHERE session_id=?", (_now(), session_id))
            self.conn.commit()

    def list_sessions(self, chat_id: int, limit: int = 30) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(
                "SELECT * FROM sessions WHERE chat_id=? AND status!='deleted' "
                "ORDER BY ts_last_active DESC LIMIT ?", (chat_id, limit)).fetchall()

    def rename_session(self, session_id: str, title: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE sessions SET title=? WHERE session_id=?", (title, session_id))
            self.conn.commit()

    def delete_session(self, session_id: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE sessions SET status='deleted' WHERE session_id=?", (session_id,))
            self.conn.commit()

    # ── messages ──────────────────────────────────────────────────────────────
    def add_message(self, session_id: str, role: str, content: str,
                    op_id: str | None = None, cost_usd: float | None = None) -> None:
        with self._lock:
            self.conn.execute(
                "INSERT INTO messages(session_id, role, content, ts, op_id, cost_usd) "
                "VALUES (?,?,?,?,?,?)", (session_id, role, content, _now(), op_id, cost_usd))
            self.conn.commit()

    def get_messages(self, session_id: str) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(
                "SELECT * FROM messages WHERE session_id=? ORDER BY id ASC", (session_id,)).fetchall()

    # ── operations ────────────────────────────────────────────────────────────
    def create_operation(self, op_id: str, *, source: str, request: str,
                          company: str | None = None, parent_id: str | None = None) -> None:
        with self._lock:
            self.conn.execute(
                "INSERT OR REPLACE INTO operations(id, parent_id, source, request, company, "
                "status, ts_created, ts_updated) VALUES (?,?,?,?,?,'running',?,?)",
                (op_id, parent_id, source, request, company, _now(), _now()))
            self.conn.commit()

    def create_child_operation(self, parent_id: str, *, source: str, request: str,
                               company: str) -> str:
        child = "op-" + uuid.uuid4().hex[:12]
        self.create_operation(child, source=source, request=request, company=company,
                              parent_id=parent_id)
        return child

    def update_operation_status(self, op_id: str, status: str, note: str | None = None) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE operations SET status=?, note=COALESCE(?, note), ts_updated=? WHERE id=?",
                (status, note, _now(), op_id))
            self.conn.commit()

    def set_report_path(self, op_id: str, report_path: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE operations SET report_path=? WHERE id=?", (report_path, op_id))
            self.conn.commit()

    def operations_by_status(self, status: str, limit: int = 50) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(
                "SELECT * FROM operations WHERE status=? ORDER BY ts_updated DESC LIMIT ?",
                (status, limit)).fetchall()

    # ── turns (durable jobs) ──────────────────────────────────────────────────
    def create_turn(self, op_id: str, chat_id: int, level: str, *, user_text: str,
                    session_id: str | None) -> None:
        with self._lock:
            self.conn.execute(
                "INSERT OR REPLACE INTO turns(op_id, chat_id, session_id, level, user_text, "
                "status, ts_created, ts_updated) VALUES (?,?,?,?,?,'running',?,?)",
                (op_id, chat_id, session_id, level, user_text, _now(), _now()))
            self.conn.commit()

    def set_turn_text(self, op_id: str, assistant_text: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE turns SET assistant_text=?, ts_updated=? WHERE op_id=?",
                (assistant_text, _now(), op_id))
            self.conn.commit()

    def get_turn(self, op_id: str) -> sqlite3.Row | None:
        with self._lock:
            return self.conn.execute("SELECT * FROM turns WHERE op_id=?", (op_id,)).fetchone()

    def running_turn_for(self, chat_id: int) -> str | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT op_id FROM turns WHERE chat_id=? AND status='running' "
                "ORDER BY ts_created DESC LIMIT 1", (chat_id,)).fetchone()
            return row["op_id"] if row else None

    def recent_turns(self, chat_id: int, since: str | None = None, limit: int = 20) -> list:
        with self._lock:
            if since:
                return self.conn.execute(
                    "SELECT * FROM turns WHERE chat_id=? AND ts_updated > ? AND status!='running' "
                    "ORDER BY ts_updated DESC LIMIT ?", (chat_id, since, limit)).fetchall()
            return self.conn.execute(
                "SELECT * FROM turns WHERE chat_id=? AND status!='running' "
                "ORDER BY ts_updated DESC LIMIT ?", (chat_id, limit)).fetchall()

    def complete_turn(self, op_id: str, chat_id: int, session_id: str, *, title: str,
                      user_text: str, assistant_text: str, write_user: bool, cost: float) -> None:
        """Atomically: ensure the session exists, write the transcript, finish the turn.
        A crash can't leave a session pointer without its transcript."""
        with self._lock:
            self.ensure_session(session_id, chat_id, title=title)
            if write_user:  # new chat: the user message was buffered at receipt; write it now
                self.add_message(session_id, "user", user_text, op_id=op_id)
            self.add_message(session_id, "assistant", assistant_text, op_id=op_id, cost_usd=cost)
            self.conn.execute(
                "UPDATE turns SET session_id=?, assistant_text=?, status='done', cost_usd=?, "
                "ts_updated=? WHERE op_id=?",
                (session_id, assistant_text, cost, _now(), op_id))
            self.touch_session(session_id)
            self.set_current_session(chat_id, session_id)
            self.conn.commit()

    def finish_turn(self, op_id: str, status: str, *, assistant_text: str | None = None,
                    error: str | None = None) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE turns SET status=?, assistant_text=COALESCE(?, assistant_text), "
                "error=COALESCE(?, error), ts_updated=? WHERE op_id=?",
                (status, assistant_text, error, _now(), op_id))
            self.conn.commit()

    def set_turn_feedback(self, op_id: str, rating: str) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE turns SET feedback=? WHERE op_id=?", (rating, op_id))
            self.conn.commit()

    def sweep_orphaned_turns(self) -> int:
        """On boot, any turn still 'running' belongs to a dead process — mark it failed."""
        with self._lock:
            cur = self.conn.execute(
                "UPDATE turns SET status='failed', error='interrupted by restart', ts_updated=? "
                "WHERE status='running'", (_now(),))
            self.conn.commit()
            return cur.rowcount

    # ── cost ledger ───────────────────────────────────────────────────────────
    def record_usage(self, agent: str, model: str, *, input_tokens: int, output_tokens: int,
                     operation_id: str | None, cost_usd: float, note: str = "",
                     provider: str = "anthropic") -> float:
        with self._lock:
            self.conn.execute(
                "INSERT INTO cost_ledger(ts, day, agent, operation_id, model, input_tokens, "
                "output_tokens, cost_usd, note, provider) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (_now(), _day(), agent, operation_id, model, input_tokens, output_tokens,
                 cost_usd, note, provider))
            self.conn.commit()
            return cost_usd

    def day_spend(self, day: str | None = None, provider: str | None = None) -> float:
        with self._lock:
            q = "SELECT COALESCE(SUM(cost_usd),0) s FROM cost_ledger WHERE day=?"
            args: list = [day or _day()]
            if provider:
                q += " AND provider=?"
                args.append(provider)
            return self.conn.execute(q, args).fetchone()["s"]

    def operation_spend(self, operation_id: str) -> float:
        with self._lock:
            return self.conn.execute(
                "SELECT COALESCE(SUM(cost_usd),0) s FROM cost_ledger WHERE operation_id=?",
                (operation_id,)).fetchone()["s"]

    def turn_spend(self, parent_op_id: str) -> float:
        """True cost of a whole turn: the parent op + every child company op routed under it."""
        with self._lock:
            return self.conn.execute(
                "SELECT COALESCE(SUM(cost_usd),0) s FROM cost_ledger WHERE operation_id=? OR "
                "operation_id IN (SELECT id FROM operations WHERE parent_id=?)",
                (parent_op_id, parent_op_id)).fetchone()["s"]

    # ── push tokens ───────────────────────────────────────────────────────────
    def register_push_token(self, token: str, platform: str = "android") -> None:
        with self._lock:
            self.conn.execute(
                "INSERT OR REPLACE INTO push_tokens(token, platform, ts_seen) VALUES (?,?,?)",
                (token, platform, _now()))
            self.conn.commit()

    def list_push_tokens(self) -> list[str]:
        with self._lock:
            return [r["token"] for r in self.conn.execute("SELECT token FROM push_tokens").fetchall()]

    def drop_push_token(self, token: str) -> None:
        with self._lock:
            self.conn.execute("DELETE FROM push_tokens WHERE token=?", (token,))
            self.conn.commit()

    # ── escalations (human gates) ─────────────────────────────────────────────
    def add_escalation(self, kind: str, message: str, operation_id: str | None = None) -> int:
        with self._lock:
            cur = self.conn.execute(
                "INSERT INTO escalations(kind, message, operation_id, status, ts) "
                "VALUES (?,?,?,'open',?)", (kind, message, operation_id, _now()))
            self.conn.commit()
            return cur.lastrowid

    def open_escalations(self) -> list[dict]:
        with self._lock:
            rows = self.conn.execute(
                "SELECT e.*, o.source AS op_source FROM escalations e "
                "LEFT JOIN operations o ON o.id = e.operation_id "
                "WHERE e.status='open' ORDER BY e.id DESC").fetchall()
            return [dict(r) for r in rows]

    def resolve_escalation(self, eid: int, decision: str | None = None,
                           note: str | None = None) -> None:
        with self._lock:
            self.conn.execute(
                "UPDATE escalations SET status='resolved', decision=?, note=?, resolved_ts=? "
                "WHERE id=?", (decision, note, _now(), eid))
            self.conn.commit()
