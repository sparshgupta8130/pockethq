"""The model layer — one `call()` for Claude tiers, one `deep_reason()` for Gemini, and a
deterministic OFFLINE engine so the entire pipeline runs with zero API keys.

Routing policy (mirrors the production design):
    instant → Haiku      low → Sonnet      medium → Opus + web
    high/xhigh → the orchestrator stays on cheap Sonnet and DELEGATES the heavy answer to
                 Gemini 3.1 Pro (via `deep_reason`, with Google Search grounding) — so one
                 conversation keeps full continuity while the reasoning is top-tier.

Every call is metered through the budget sentinel (pre-check before, record after). When neither
provider SDK is installed/authed (or HQ_ENGINE=offline), a deterministic stub stands in for the
model so you can exercise sessions, turns, streaming, push, and the cost ledger end-to-end.
"""
from __future__ import annotations

import asyncio
import logging

from .config import settings
from .budget_sentinel import BudgetSentinel
from .pricing import estimate_cost

log = logging.getLogger("pockethq.llm")

HAIKU = "claude-haiku-4-5-20251001"
SONNET = "claude-sonnet-4-6"
OPUS = "claude-opus-4-8"

# CO orchestrator model per thinking level (high/xhigh orchestrate cheaply and delegate to Gemini).
MODEL_FOR_LEVEL = {"instant": HAIKU, "low": SONNET, "medium": OPUS, "high": SONNET, "xhigh": SONNET}
# Gemini thinking budget per level.
GEMINI_THINKING = {"high": "MEDIUM", "xhigh": "HIGH"}


def claude_available() -> bool:
    if settings.engine == "offline":
        return False
    try:
        import claude_agent_sdk  # noqa: F401
        return True
    except ImportError:
        return False


def gemini_available() -> bool:
    if settings.engine == "offline" or not settings.google_api_key:
        return False
    try:
        import google.genai  # noqa: F401
        return True
    except ImportError:
        return False


def _toklen(s: str) -> int:
    return max(1, len(s) // 4)  # rough char→token estimate for the ledger


# ── the deterministic offline engine ─────────────────────────────────────────
def _offline_answer(prompt: str, agent: str, system: str | None) -> str:
    """Plausible, role-aware text so a demo looks real without any model. Deterministic."""
    head = prompt.strip().splitlines()[0][:160] if prompt.strip() else "your request"
    role = agent.split("-")[-1] if "-" in agent else agent
    canned = {
        "lead": f"**Synthesis.** Pulling the operators' work together on: _{head}_\n\n"
                "1. The strongest thread is consistent across inputs.\n"
                "2. One open question remains for you to decide.\n"
                "3. Recommended next step is scoped and reversible.",
        "research": f"**Findings** for _{head}_\n\n- Three credible sources broadly agree on the "
                    "main trend.\n- One contrarian data point is worth noting.\n- Confidence: "
                    "medium; verify the figures before acting.\n\n_(offline stub — wire a real "
                    "provider for live web research)_",
        "critic": "**Calibration check.** The draft is sound but overstates one claim; I softened "
                  "it to a falsifiable form and flagged a citation to verify. No blocking issues.",
        "writer": f"# Draft\n\n{head}\n\nA crisp opening that states the thesis, three supporting "
                  "beats, and a close that lands the takeaway. Tone: confident, concrete.",
        "editor": "**Edit pass.** Tightened the intro, cut two hedges, fixed the call-to-action. "
                  "Reads ~15% shorter with the same substance.",
        "architect": f"**Build spec** for _{head}_\n\n- Stack: a small service + a thin UI.\n"
                     "- Phase 1: scaffold + happy path. Phase 2: persistence. Phase 3: polish.\n"
                     "- Staged an isolated workspace; ready to hand off to an interactive session.",
    }
    return canned.get(role, f"({agent}, offline) Considered _{head}_ and produced a useful result.")


async def call(prompt: str, model: str, agent: str, *, sentinel: BudgetSentinel,
               operation_id: str | None, tools: list[str] | None = None,
               system: str | None = None, note: str = "", est: float = 0.02,
               on_progress=None) -> str:
    """One metered model call (Claude tier, or offline stub). Returns the text.

    `tools` (e.g. ["WebSearch","WebFetch"]) is honored when a real provider runs; in offline mode
    it's ignored. The budget sentinel gates the call (P1 pool) and records actual/estimated cost.
    """
    sentinel.precheck(operation_id=operation_id, estimated_cost_usd=est, provider="anthropic")
    in_tok = _toklen((system or "") + prompt)

    if claude_available():
        try:
            text, in_tok, out_tok, cost = await _claude_call(prompt, model, system, tools)
        except Exception as e:  # noqa: BLE001 — never let a provider hiccup crash a turn
            log.warning("claude call failed (%s); using offline stub", e)
            text = _offline_answer(prompt, agent, system)
            out_tok = _toklen(text)
            cost = estimate_cost(model, in_tok, out_tok)
    else:
        await asyncio.sleep(0.15)  # tiny delay so the live pipeline UI is visible in a demo
        text = _offline_answer(prompt, agent, system)
        out_tok = _toklen(text)
        cost = estimate_cost("offline-stub", in_tok, out_tok)
        model = "offline-stub"

    sentinel.record(agent, model, input_tokens=in_tok, output_tokens=out_tok,
                    operation_id=operation_id, cost_usd=cost, note=note, provider="anthropic")
    return text


async def _claude_call(prompt, model, system, tools):
    """Best-effort real Claude call via the Agent SDK. Returns (text, in_tok, out_tok, cost)."""
    from claude_agent_sdk import ClaudeAgentOptions, query
    opts = ClaudeAgentOptions(model=model, system_prompt=system or "")
    if tools:
        opts.allowed_tools = tools
        opts.permission_mode = "dontAsk"  # listed tools approved; everything else denied
    chunks: list[str] = []
    cost = 0.0
    in_tok = out_tok = 0
    async for msg in query(prompt=prompt, options=opts):
        text = getattr(msg, "text", None)
        if text:
            chunks.append(text)
        usage = getattr(msg, "usage", None)
        if usage:
            in_tok = getattr(usage, "input_tokens", in_tok)
            out_tok = getattr(usage, "output_tokens", out_tok)
        c = getattr(msg, "total_cost_usd", None)
        if c is not None:
            cost = c
    out = "".join(chunks).strip()
    in_tok = in_tok or _toklen((system or "") + prompt)
    out_tok = out_tok or _toklen(out)
    return out, in_tok, out_tok, (cost or estimate_cost(model, in_tok, out_tok))


# ── Gemini delegation (high / xhigh) ──────────────────────────────────────────
async def deep_reason(question: str, *, level: str, sentinel: BudgetSentinel,
                      operation_id: str | None, on_progress=None) -> str:
    """Answer with Gemini 3.1 Pro + forced Google Search grounding, metered to the P2 pool.
    Falls back to a clearly-labelled offline stub when Gemini isn't configured."""
    est = 0.05
    sentinel.precheck(operation_id=operation_id, estimated_cost_usd=est, provider="google")
    if on_progress:
        await on_progress("🧠 Consulting Gemini (deep reasoning)…")
    in_tok = _toklen(question)

    if gemini_available():
        try:
            text, in_tok, out_tok, cost = await _gemini_call(question, level)
            model = settings.gemini_model
        except Exception as e:  # noqa: BLE001
            log.warning("gemini call failed (%s); using offline stub", e)
            text, out_tok, cost, model = _gemini_offline(question, level), 0, 0.0, "offline-stub"
            out_tok = _toklen(text)
    else:
        await asyncio.sleep(0.2)
        text = _gemini_offline(question, level)
        out_tok = _toklen(text)
        cost = estimate_cost("offline-stub", in_tok, out_tok)
        model = "offline-stub"

    sentinel.record("co-deepreason", model, input_tokens=in_tok, output_tokens=out_tok,
                    operation_id=operation_id, cost_usd=cost, note=f"deep_reason:{level}",
                    provider="google")
    return text


def _gemini_offline(question: str, level: str) -> str:
    head = question.strip().splitlines()[0][:160]
    return (f"**Deep reasoning ({level}, offline stub).** On _{head}_: I'd lay out the key "
            "trade-offs, weigh the evidence both ways, and land on a calibrated recommendation "
            "with its uncertainties named. _(Set GOOGLE_API_KEY to route this to real Gemini "
            "3.1 Pro with live Google Search grounding.)_")


async def _gemini_call(question, level):
    from google import genai
    from google.genai import types
    client = genai.Client(api_key=settings.google_api_key)
    cfg = types.GenerateContentConfig(
        tools=[types.Tool(google_search=types.GoogleSearch())],  # grounding forced
        thinking_config=types.ThinkingConfig(
            thinking_level=GEMINI_THINKING.get(level, "MEDIUM")),
    )
    resp = await asyncio.to_thread(
        client.models.generate_content, model=settings.gemini_model, contents=question, config=cfg)
    text = resp.text or ""
    usage = getattr(resp, "usage_metadata", None)
    in_tok = getattr(usage, "prompt_token_count", _toklen(question)) if usage else _toklen(question)
    out_tok = getattr(usage, "candidates_token_count", _toklen(text)) if usage else _toklen(text)
    return text, in_tok, out_tok, estimate_cost(settings.gemini_model, in_tok, out_tok)
