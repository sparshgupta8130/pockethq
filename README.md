# PocketHQ

**A self-hosted organization of AI agents you command from your phone.**

PocketHQ runs on a machine you own (a Mac mini, a home server, a spare laptop), reachable from
your phone over a private tailnet. You talk to **Jarvis** — a chief-of-staff orchestrator — who
holds a multi-turn conversation, routes work to specialist **companies** of agents, mixes **Claude
and Gemini** for their respective strengths, streams a live pipeline back to your phone, and pushes
you a notification when long jobs finish. Work runs as **durable background turns** that survive
your phone backgrounding, the network dropping, or the app being killed.

> This is an **illustrative, open reference implementation** — a clean, runnable distillation of a
> private system. The companies here (`Research`, `Content`, `AI Builder`) are **mock** examples
> meant to show how *you* would configure your own team of agents. It runs **fully offline** with a
> deterministic stub engine (no API keys needed), and routes to real models when you wire them up.

---

## Why build this? (the honest version)

Anthropic and the broader Claude ecosystem ship a *lot* here, and any case for a custom build has to
start by admitting that. As of 2026 you can already: run **Claude Code on the web** (async cloud
sessions, steerable from the mobile app, with push); use **Remote Control** to drive a Claude Code
session on your own machine from your phone; spin up **subagents** and an experimental **Agent
Teams** mode; and call **Managed Agents** over an API. "You can't use Claude from your phone" is
simply false.

So PocketHQ isn't about reaching a model remotely. It's about the parts that *remain* yours to build
— and they're specific:

| Gap | Why off-the-shelf falls short | What PocketHQ does |
|---|---|---|
| **A *standing* organization** | Agent Teams die with the session; can't nest; don't survive `/resume`. Remote Control dies if the laptop sleeps >10 min. | Server-side **durable turn jobs + reattach** — work survives client disconnect, reboot, and app-kill. |
| **Cross-vendor model mixing** | Claude Code is Claude-only by design ("the workers are Claude sessions"). | One conversation routes **Claude (Haiku/Sonnet/Opus) + Gemini** by thinking level, with continuity. |
| **Self-hosted / owned** | Every native + competitor option is vendor-cloud. | Runs on **your** box, over **your** tailnet, deployed by **your** pipeline. |
| **Always-on economics** | Subscriptions ring-fence automation into a small fixed credit that drains then stops or spills to metered API. | **Two-pool discipline** + a **budget kill-switch** with per-op and per-day ceilings. |
| **A phone control plane over *separated* workspaces** | The mobile app is one conversation list; it can't even create a Project on mobile. | Switchable companies + **isolated per-project Builder repos**, commanded from one surface. |
| **An owned durable notification layer** | Native push is tethered to a live session and a machine staying awake. | **FCM push on completion** that deep-links into the exact session; **ntfy** for system/budget alerts. |

**In one line:** Anthropic ships every *ingredient* — remote sessions, push, subagents, even a
"team" mode — as ephemeral, Claude-only, vendor-cloud, session-scoped primitives. PocketHQ is the
persistent, self-hosted, cross-vendor control plane that assembles them into a standing organization
— the exact "front door" the Agent SDK docs say Anthropic leaves to you.

---

## Architecture

```
   Your phone  ─────────────────►  Tailnet (encrypted, no public inbound)
   (native app + PWA)                         │
                                              ▼
   ┌──────────────────────────────  FastAPI command center  ──────────────────────────────┐
   │  durable turn jobs · SSE stream + reattach · sessions · cost dashboard · push · gates   │
   └───────────────────────────────────────┬────────────────────────────────────────────────┘
                                            ▼
                              Jarvis — orchestrator (chief of staff)
              routes by thinking level:  instant→Haiku  low→Sonnet  medium→Opus+web
                                         high/xhigh→Gemini 3.1 Pro (deep_reason, Google Search)
                                            │
              ┌──────────────────┬──────────┴───────────┬─────────────────────┐
              ▼                  ▼                      ▼                     ▼
          Research            Content                AI Builder         (answers directly)
       lead→ops→critic     director→writer→editor   architect → stages an isolated repo,
       (web-sandboxed)                               hands off to an interactive session
              │
              ▼
        SQLite ledger  ·  budget sentinel (kill-switch, two pools)  ·  FCM / ntfy push
```

Every model call is metered through a **budget sentinel** before it runs and recorded in a SQLite
**cost ledger** after, with two independent daily pools (Claude P1 / Gemini P2). A turn's *true*
cost rolls up the parent op plus every child company op.

**The signature mechanism — durable turns.** A turn is persisted on receipt (the user message is
written before any model work), runs as a background job held in a registry so a disconnecting
client can't cancel it, and fans its events to any number of SSE subscribers via an in-memory
broadcaster. Reconnect at any time with `GET /api/turn/{op}/stream` — if the job is live you get the
backlog + live tail; if it already finished, the stored reply is replayed. On boot, any turn still
`running` (a crashed process) is swept to `failed`. That's what makes "background your phone
mid-task and walk away" safe.

---

## Quickstart

### 1. Run it offline (no API keys, ~30 seconds)

```bash
# needs Python 3.11+ and uv (https://docs.astral.sh/uv/)
uv venv .venv && VIRTUAL_ENV=.venv uv pip install fastapi 'uvicorn[standard]'
HQ_ENGINE=offline HQ_WEB_TOKEN=dev-token .venv/bin/python -m backend.server
```

Open `http://127.0.0.1:8000/`, paste `dev-token`, and try:

- `explain RAG in one line` → Jarvis answers directly
- `research the EV market` → routes to the **Research** company (watch the live stage checklist)
- `write a launch post` → routes to **Content**
- `build a notes app` → **AI Builder** stages an isolated repo and raises a handoff gate

The offline engine is deterministic (no models, no spend) but exercises the *entire* pipeline —
sessions, streaming, stage events, reports, cost ledger, gates, reattach.

### 2. Verify end-to-end

```bash
HQ_WEB_TOKEN=dev-token .venv/bin/python scripts/smoke.py   # 15 checks against a running server
```

### 3. Wire up real models (optional)

```bash
uv pip install ".[claude]"    # Claude tiers via the Claude Agent SDK
uv pip install ".[gemini]"    # high/xhigh + Google Search grounding via Gemini
cp .env.example .env          # then edit
HQ_ENGINE=auto .venv/bin/python -m backend.server
```

> **The counter-intuitive auth rule:** to bill your Claude **subscription** (not pay-per-token),
> the Agent SDK must run with `ANTHROPIC_API_KEY` **unset** (it uses your logged-in CLI session).
> Gemini has no subscription path, so `GOOGLE_API_KEY` must be **set**. The two providers want
> *opposite* auth states.

### 4. Reach it from your phone

```bash
tailscale serve 8000          # publishes https://<your-node>.ts.net/ over your tailnet
```

Then either open that URL in mobile Safari/Chrome (it's an installable PWA) or build the native app
(`mobile/`, see [mobile/README.md](mobile/README.md)) and point its Settings at the same URL + token.

---

## Repo layout

```
backend/
  server.py          FastAPI command center — durable turns, sessions, cost, push, gates
  orchestrator.py    Jarvis — model routing (Claude tiers + Gemini) + company dispatch + streaming
  llm.py             one call() for Claude, deep_reason() for Gemini, + the OFFLINE stub engine
  ledger.py          all durable state in one SQLite file (sessions/turns/messages/ops/cost/…)
  budget_sentinel.py the cost kill-switch (per-op + per-day, two pools)
  broadcast.py       in-memory per-turn event broadcaster (SSE fan-out + backlog replay)
  push.py            ntfy (system alerts) + FCM (native-app push), both graceful no-ops
  pricing.py         model price table + cost estimator
  companies/
    base.py          StageReporter (the live pipeline checklist) + the company contract
    research.py      mock: web-sandboxed lead → operators → critic
    writing.py       mock: director → writer → editor
    builder.py       mock: architect stages an isolated repo, then hands off (human-in-loop)
    workspace.py     one git repo per project, indexed by PROJECTS.json
  static/index.html  a single-file PWA command center (works in any browser)
mobile/              bare React Native app (native push, SSE reattach, sessions panel)
scripts/             dev.sh (boot) · smoke.py (e2e test)
```

## Add your own company

A company is just an `async def handle(objective, op, ledger, sentinel, *, on_stage=None,
on_progress=None, **kw) -> dict` returning `{ok, brief, full, needs_human?}`. Use `StageReporter`
to stream a checklist, call `backend.llm.call(...)` for each operator (it's metered for you), then
register it in `backend/companies/__init__.py` and add a keyword to the router in
`backend/orchestrator.py`. See `research.py` for the canonical lead→operators→critic shape.

## Security model

- The backend binds `127.0.0.1` only — the **tailnet**, not the LAN, is the perimeter (no public
  inbound).
- Every `/api/*` call requires a bearer token (constant-time compared).
- No agent holds a dangerous tool: web operators get `WebSearch`/`WebFetch` only; all filesystem/git
  side effects happen in trusted Python, never a model-held tool.
- The budget sentinel halts the system before a runaway can spend past your ceilings.

## License

MIT — see [LICENSE](LICENSE). Not affiliated with Anthropic or Google; "Claude" and "Gemini" are
trademarks of their respective owners.

"Jarvis" here is a generic default name for the assistant persona and is not affiliated with,
endorsed by, or derived from any Marvel or Disney property.
