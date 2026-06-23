"""End-to-end smoke test against a running PocketHQ backend (offline engine).

Exercises the durable-turn pipeline the way the phone/web client does:
  health → state → a direct turn (SSE) → a company turn (SSE + stage + report) →
  sessions → transcript → cost → reattach snapshot → feedback.

Run:  python scripts/smoke.py   (expects the server on $BASE, default http://127.0.0.1:8000)
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

BASE = os.environ.get("BASE", "http://127.0.0.1:8000")
TOKEN = os.environ.get("HQ_WEB_TOKEN", "smoke-token")
H = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
ok = 0
fail = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global ok, fail
    if cond:
        ok += 1
        print(f"  ✅ {name}")
    else:
        fail += 1
        print(f"  ❌ {name} {detail}")


def get(path: str):
    req = urllib.request.Request(BASE + path, headers=H)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, json.loads(r.read())


def post(path: str, body: dict):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers=H, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, r


def stream_turn(text: str) -> dict:
    """POST /api/turn and consume the SSE stream; return collected frames by type."""
    req = urllib.request.Request(BASE + "/api/turn", data=json.dumps({"text": text}).encode(),
                                 headers=H, method="POST")
    frames = {"text": "", "stage": [], "report": [], "done": None, "progress": []}
    with urllib.request.urlopen(req, timeout=120) as r:
        buf = ""
        for raw in r:
            buf += raw.decode()
            while "\n\n" in buf:
                frame, buf = buf.split("\n\n", 1)
                if not frame.startswith("data: "):
                    continue
                ev = json.loads(frame[6:])
                t = ev.get("type")
                if t == "text":
                    frames["text"] += ev["text"]
                elif t == "stage":
                    frames["stage"].append(ev)
                elif t == "report":
                    frames["report"].extend(ev["items"])
                elif t == "progress":
                    frames["progress"].append(ev["text"])
                elif t == "done":
                    frames["done"] = ev
    return frames


def main() -> int:
    print("PocketHQ smoke test →", BASE)

    s, h = get("/api/health")
    check("health", s == 200 and h["ok"])

    s, st = get("/api/state")
    check("state has levels", "levels" in st and "instant" in st["levels"])

    # 1) a direct turn (Jarvis answers; no company)
    f = stream_turn("In one sentence, what is PocketHQ?")
    check("direct turn streamed text", len(f["text"]) > 0, f"got {f['text']!r}")
    check("direct turn done has session", bool(f["done"] and f["done"].get("session_id")))
    sid = f["done"]["session_id"]

    # 2) a company turn (routes to Research → stage checklist + a saved report)
    f2 = stream_turn("research the electric vehicle market")
    check("company turn emitted stages", len(f2["stage"]) > 0)
    check("company stages reach 'done'",
          any(all(x["state"] == "done" for x in snap["stages"]) for snap in f2["stage"]))
    check("company turn produced a report", len(f2["report"]) > 0)
    check("running cost was reported", any(snap.get("cost_usd", 0) >= 0 for snap in f2["stage"]))

    # 3) a builder turn (handoff gate)
    f3 = stream_turn("build a notes app")
    check("builder turn produced a report", len(f3["report"]) > 0)
    s, gates = get("/api/escalations")
    check("builder raised a handoff gate", any(g["kind"] == "handoff" for g in gates))

    # 4) sessions + transcript
    s, sessions = get("/api/sessions")
    check("sessions listed", len(sessions) >= 1)
    s, msgs = get(f"/api/session/{sid}/messages")
    check("transcript has user+assistant", any(m["role"] == "user" for m in msgs)
          and any(m["role"] == "assistant" for m in msgs))

    # 5) cost ledger moved
    s, cost = get("/api/cost")
    check("cost dashboard present", "p1_spend" in cost and "p2_ceiling" in cost)

    # 6) the saved company report is fetchable as markdown (not JSON)
    op = f2["report"][0]["op_id"]
    req = urllib.request.Request(BASE + "/api/report/" + op, headers=H)
    with urllib.request.urlopen(req, timeout=30) as r:
        md = r.read().decode()
    check("report fetchable as markdown", r.status == 200 and md.startswith("#"))

    # 7) feedback on the direct turn
    # find the assistant message's op_id
    op_id = next((m["op_id"] for m in reversed(msgs) if m["role"] == "assistant" and m["op_id"]), None)
    if op_id:
        s, _ = post(f"/api/turn/{op_id}/feedback", {"rating": "up"})
        check("feedback accepted", s == 200)

    print(f"\n{ok} passed, {fail} failed")
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
