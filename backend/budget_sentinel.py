"""Budget sentinel — the cost kill-switch, built before anything else can spend money.

Two independent ceilings, checked on EVERY model call:
  • per-operation  — one turn (parent + its child company ops) can't exceed `op_ceiling`.
  • per-day, per-pool — Claude (P1) and Gemini (P2) each have their own daily ceiling, so a
    runaway in one provider can't drain the other.

`precheck()` runs before a call and raises `BudgetHalt` if the call would cross a ceiling;
`record()` runs after and writes actual usage to the ledger. A breach raises a `budget_breach`
escalation (a phone gate) and halts the operation.
"""
from __future__ import annotations

from typing import Callable

from .ledger import Ledger


class BudgetHalt(Exception):
    """Raised to stop a turn that would breach a ceiling. Callers relay it gracefully."""


def _default_alert(msg: str) -> None:
    print(f"[budget] {msg}")


class BudgetSentinel:
    def __init__(self, ledger: Ledger, op_ceiling_usd: float, day_ceiling_usd: float,
                 alert: Callable[[str], None] | None = None,
                 google_day_ceiling_usd: float = 10.0) -> None:
        self.ledger = ledger
        self.op_ceiling = op_ceiling_usd
        self.day_ceiling = day_ceiling_usd            # P1 / anthropic
        self.google_day_ceiling = google_day_ceiling_usd  # P2 / google
        self.alert = alert or _default_alert

    def _day_ceiling(self, provider: str) -> float:
        return self.google_day_ceiling if provider == "google" else self.day_ceiling

    def precheck(self, operation_id: str | None = None, estimated_cost_usd: float = 0.0,
                 provider: str = "anthropic") -> None:
        ceiling = self._day_ceiling(provider)
        day = self.ledger.day_spend(provider=provider)
        if day + estimated_cost_usd > ceiling:
            self._halt(f"{provider} daily", day, ceiling, operation_id)
        if operation_id:
            op = self.ledger.operation_spend(operation_id)
            if op + estimated_cost_usd > self.op_ceiling:
                self._halt("per-operation", op, self.op_ceiling, operation_id)

    def record(self, agent: str, model: str, *, input_tokens: int, output_tokens: int,
               operation_id: str | None, cost_usd: float, note: str = "",
               provider: str = "anthropic") -> float:
        cost = self.ledger.record_usage(
            agent, model, input_tokens=input_tokens, output_tokens=output_tokens,
            operation_id=operation_id, cost_usd=cost_usd, note=note, provider=provider)
        day = self.ledger.day_spend(provider=provider)
        ceiling = self._day_ceiling(provider)
        if day > ceiling:
            self.alert(f"{provider} daily spend ${day:.4f} crossed ${ceiling:.2f}; halting.")
        return cost

    def _halt(self, scope: str, current: float, ceiling: float, operation_id: str | None) -> None:
        msg = (f"HALT: {scope} ceiling reached (${current:.4f} of ${ceiling:.2f}). "
               f"Further model calls are blocked until you raise the ceiling or the day rolls over.")
        self.ledger.add_escalation("budget_breach", msg, operation_id)
        if operation_id:
            self.ledger.update_operation_status(operation_id, "halted")
        self.alert(msg)
        raise BudgetHalt(msg)
