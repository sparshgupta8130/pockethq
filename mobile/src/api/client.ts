import { normalizeBaseUrl } from '../storage/settings';
import type {
  AppState,
  BuildLaunch,
  Cost,
  Escalation,
  Level,
  Message,
  Rating,
  RecentTurn,
  SessionSummary,
  TurnSnapshot,
  TurnStart,
} from './types';

export class UnauthorizedError extends Error {
  constructor() {
    super('unauthorized');
    this.name = 'UnauthorizedError';
  }
}

/**
 * Thin REST client for the PocketHQ backend. Every /api/* call (except /api/health) sends
 * Authorization: Bearer <token>; a 401 throws UnauthorizedError → app bounces to Settings.
 * Mirrors the backend API contract (see backend/server.py).
 */
export class ApiClient {
  readonly baseUrl: string;
  readonly token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.token = token.trim();
  }

  private async req(path: string, opts: RequestInit = {}): Promise<Response> {
    const r = await fetch(this.baseUrl + path, {
      ...opts,
      headers: {
        ...(opts.headers || {}),
        Authorization: 'Bearer ' + this.token,
        'Content-Type': 'application/json',
      },
    });
    if (r.status === 401) throw new UnauthorizedError();
    if (!r.ok) throw new Error(`${path} → HTTP ${r.status}`);
    return r;
  }

  private async json<T>(path: string, opts: RequestInit = {}): Promise<T> {
    return (await this.req(path, opts)).json() as Promise<T>;
  }

  // --- reads ---
  getState() {
    return this.json<AppState>('/api/state');
  }
  getSessions() {
    return this.json<SessionSummary[]>('/api/sessions');
  }
  getMessages(id: string) {
    return this.json<Message[]>(`/api/session/${id}/messages`);
  }
  getCost() {
    return this.json<Cost>('/api/cost');
  }
  getEscalations() {
    return this.json<Escalation[]>('/api/escalations');
  }

  getTurn(opId: string) {
    return this.json<TurnSnapshot>(`/api/turn/${opId}`);
  }
  /** Fetch a company's full deliverable (markdown) by its child op id. */
  async getReport(opId: string): Promise<string> {
    return (await this.req(`/api/report/${opId}`)).text();
  }
  getRecentTurns(since?: string) {
    const q = since ? `?since=${encodeURIComponent(since)}` : '';
    return this.json<RecentTurn[]>(`/api/turns/recent${q}`);
  }

  // --- writes ---
  /** Start a durable turn; returns the op id to attach a stream to. */
  startTurn(text: string) {
    return this.json<TurnStart>('/api/turn', {
      method: 'POST',
      body: JSON.stringify({ text, mode: 'async' }),
    });
  }
  registerPushToken(token: string, platform = 'android') {
    return this.json<{ ok: boolean }>('/api/push/register', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    });
  }
  sendFeedback(opId: string, rating: Rating) {
    return this.json<{ ok: boolean }>(`/api/turn/${opId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ rating }),
    });
  }
  setLevel(level: Level) {
    return this.json<{ ok: boolean; level: Level }>('/api/level', {
      method: 'POST',
      body: JSON.stringify({ level }),
    });
  }
  newSession() {
    return this.json<{ ok: boolean }>('/api/session/new', { method: 'POST' });
  }
  resumeSession(session_id: string) {
    return this.json<{ ok: boolean }>('/api/session/resume', {
      method: 'POST',
      body: JSON.stringify({ session_id }),
    });
  }
  renameSession(session_id: string, title: string) {
    return this.json<{ ok: boolean }>('/api/session/rename', {
      method: 'POST',
      body: JSON.stringify({ session_id, title }),
    });
  }
  deleteSession(session_id: string) {
    return this.json<{ ok: boolean }>('/api/session/delete', {
      method: 'POST',
      body: JSON.stringify({ session_id }),
    });
  }
  resolveEscalation(id: string, decision: 'approve' | 'dismiss', note?: string) {
    return this.json<{ ok: boolean }>('/api/escalation/resolve', {
      method: 'POST',
      body: JSON.stringify(note ? { id, decision, note } : { id, decision }),
    });
  }

  // --- builds: launch / steer an interactive build session on the host from the phone ---
  /** Start an interactive build session on the host for a staged build, by its build op id. */
  launchBuild(opId: string, force = false) {
    return this.json<BuildLaunch>('/api/build/launch', {
      method: 'POST',
      body: JSON.stringify({ op_id: opId, force }),
    });
  }
  buildStatus() {
    return this.json<{ active: boolean; session: string }>('/api/build/status');
  }
  stopBuild() {
    return this.json<{ ok: boolean; stopped: boolean }>('/api/build/stop', { method: 'POST' });
  }
}
