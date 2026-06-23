"""Model price table + a cost estimator.

Prices are illustrative $/million-tokens (in, out). The SDK reports an authoritative
`total_cost_usd` when you use real providers; this estimator backs the OFFLINE engine and any
call that doesn't return a cost, so the budget sentinel and ledger always have a number to gate on.
"""
from __future__ import annotations

# ($ per 1M input tokens, $ per 1M output tokens)
PRICES: dict[str, tuple[float, float]] = {
    # Claude (P1)
    "claude-haiku-4-5-20251001": (1.0, 5.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    "claude-opus-4-8": (5.0, 25.0),
    # Gemini (P2)
    "gemini-3.1-pro": (2.0, 12.0),
    # offline stub — SYNTHETIC pricing (Sonnet-like) so the cost dashboard + budget sentinel are
    # visibly demonstrable in offline mode. No real money is spent; this is for the demo only.
    "offline-stub": (3.0, 15.0),
}


def estimate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    pin, pout = PRICES.get(model, (3.0, 15.0))
    return (input_tokens / 1_000_000) * pin + (output_tokens / 1_000_000) * pout
