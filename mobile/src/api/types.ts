// API contract — mirrors the backend API surface (see backend/server.py in the public backend repo).

export type Level = 'instant' | 'low' | 'medium' | 'high' | 'xhigh';

export type AppState = {
  assistant: string;
  session_id: string | null;
  level: Level;
  levels: Level[];
  level_engines: Record<string, string>;
  google_ready: boolean;
};

export type SessionSummary = {
  id: string;
  title: string;
  status: 'active' | 'archived';
  created: string;
  last_active: string;
};

export type Message = {
  role: 'user' | 'assistant';
  content: string;
  ts: string;
  op_id?: string | null; // assistant messages carry their turn op (for 👍/👎)
  cost?: number | null; // turn's true (child-inclusive) cost, for the footer
};

export type Rating = 'up' | 'down';

// A company's saved full deliverable, reachable via GET /api/report/<op_id>.
export type Report = { op_id: string; company: string; title: string };

export type Cost = {
  p1_spend: number; // primary engine
  p1_ceiling: number;
  p2_spend: number; // secondary engine
  p2_ceiling: number;
  op_ceiling: number;
};

export type Escalation = {
  id: string;
  kind: string;
  message: string;
  ts: string;
  source: string;
  operation_id?: string | null; // the gate's op (e.g. a Builder handoff's build op)
};

// Result of POST /api/build/launch: starting an interactive build session on the host.
export type BuildLaunch = {
  ok: boolean;
  active?: boolean; // a build is already running (refused, unless force)
  message?: string;
  hint?: string; // how to steer it
  error?: string;
  session?: string;
};

// Live company-pipeline snapshot. Each `stage` frame is a full, idempotent snapshot of the
// running company's stages; the client just renders the latest.
export type StageState = 'pending' | 'running' | 'done' | 'failed';
export type PipelineStage = { key: string; label: string; state: StageState; note?: string };
export type StageEvent = {
  type: 'stage';
  company: string;
  title: string;
  stages: PipelineStage[];
  elapsed_s?: number; // wall-clock since turn start
  cost_usd?: number; // running TRUE turn cost (child-inclusive)
  eta_s?: number; // best-effort total estimate for this company
};

export type ReportEvent = { type: 'report'; items: Report[] };

// SSE frame from the turn stream
export type TurnEvent =
  | { type: 'text'; text: string }
  | { type: 'progress'; text: string }
  | { type: 'error'; text: string }
  | StageEvent
  | ReportEvent
  | { type: 'done'; session_id?: string | null; cost?: number | null };

// POST /api/turn {mode:"async"} — returns the durable job id to attach to.
export type TurnStart = { op_id: string; session_id: string | null };

export type TurnStatus = 'running' | 'done' | 'failed' | 'halted' | 'cancelled';

// GET /api/turn/{op} — snapshot for catch-up after a disconnect.
export type TurnSnapshot = {
  op_id: string;
  status: TurnStatus;
  session_id: string | null;
  assistant_text: string;
  cost: number | null;
  error: string | null;
};

// GET /api/turns/recent — turns that finished while we were away.
export type RecentTurn = {
  op_id: string;
  session_id: string | null;
  status: TurnStatus;
  assistant_text: string;
  ts: string;
};
