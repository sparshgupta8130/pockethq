import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { ApiClient } from '../api/client';
import {
  registerForPush,
  onPushTokenRefresh,
  wirePushDeepLink,
} from '../push';
import {
  clearSettings,
  loadSettings,
  saveSettings,
  type Settings,
} from '../storage/settings';
import type { AppState, Cost, Escalation, Level, SessionSummary } from '../api/types';

type Status = 'loading' | 'needsAuth' | 'ready';

type Ctx = {
  status: Status;
  client: ApiClient | null;
  settings: Settings | null;
  state: AppState | null;
  sessions: SessionSummary[];
  currentSessionId: string | null;
  cost: Cost | null;
  escalations: Escalation[];
  /** True when a 401 bounced us to the connect screen but kept the saved token. */
  reauth: boolean;
  /** Validate (GET /api/state) then persist + go ready. Throws on bad token / unreachable. */
  connect: (baseUrl: string, token: string) => Promise<void>;
  /** Re-fetch /api/state into context. */
  refreshState: () => Promise<AppState | null>;
  refreshSessions: () => Promise<void>;
  refreshCost: () => Promise<void>;
  refreshEscalations: () => Promise<void>;
  setLevel: (level: Level) => Promise<void>;
  resolveEscalation: (id: string, decision: 'approve' | 'dismiss', note?: string) => Promise<void>;
  /** Resume an existing session and make it current. */
  selectSession: (id: string) => Promise<void>;
  /** Adopt a session id locally (no server call) — used when a turn reveals its session id. */
  adoptSession: (id: string | null) => void;
  /** Start a fresh session and make it current. */
  newChat: () => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  /** Bounce to Settings on a 401, keeping the saved token (soft re-auth). */
  sessionExpired: () => void;
  /** Forget the token entirely (explicit, user-initiated). */
  signOut: () => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [client, setClient] = useState<ApiClient | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [state, setState] = useState<AppState | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [cost, setCost] = useState<Cost | null>(null);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [reauth, setReauth] = useState(false); // true when a 401 bounced us, with the token kept

  const tearDownSession = useCallback(() => {
    setClient(null);
    setState(null);
    setSessions([]);
    setCurrentSessionId(null);
    setCost(null);
    setEscalations([]);
    setStatus('needsAuth');
  }, []);

  // Soft re-auth on a 401: bounce to the connect screen but KEEP the saved token, so a
  // transient blip (a background poll/reattach/push call failing) is a one-tap reconnect — not
  // a 32-char re-type. The token only leaves the device on an explicit signOut().
  const sessionExpired = useCallback(() => {
    setReauth(true);
    tearDownSession();
  }, [tearDownSession]);

  const signOut = useCallback(async () => {
    await clearSettings(); // explicit, user-initiated: forget the token entirely
    setSettings(null);
    setReauth(false);
    tearDownSession();
  }, [tearDownSession]);

  const guard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (e: any) {
        if (e?.name === 'UnauthorizedError') sessionExpired();
        return null;
      }
    },
    [sessionExpired],
  );

  const refreshSessions = useCallback(async () => {
    if (!client) return;
    const list = await guard(() => client.getSessions());
    if (list) setSessions(list);
  }, [client, guard]);

  const refreshState = useCallback(async () => {
    if (!client) return null;
    const st = await guard(() => client.getState());
    if (st) setState(st);
    return st;
  }, [client, guard]);

  const refreshCost = useCallback(async () => {
    if (!client) return;
    const c = await guard(() => client.getCost());
    if (c) setCost(c);
  }, [client, guard]);

  const refreshEscalations = useCallback(async () => {
    if (!client) return;
    const e = await guard(() => client.getEscalations());
    if (e) setEscalations(e);
  }, [client, guard]);

  const setLevel = useCallback(
    async (level: Level) => {
      if (!client) return;
      const res = await guard(() => client.setLevel(level));
      if (res) setState(prev => (prev ? { ...prev, level: res.level } : prev));
    },
    [client, guard],
  );

  const resolveEscalation = useCallback(
    async (id: string, decision: 'approve' | 'dismiss', note?: string) => {
      if (!client) return;
      await guard(() => client.resolveEscalation(id, decision, note));
      setEscalations(prev => prev.filter(e => e.id !== id));
    },
    [client, guard],
  );

  const selectSession = useCallback(
    async (id: string) => {
      if (!client) return;
      await guard(() => client.resumeSession(id));
      setCurrentSessionId(id);
    },
    [client, guard],
  );

  const adoptSession = useCallback((id: string | null) => {
    setCurrentSessionId(prev => (prev === id ? prev : id));
  }, []);

  const newChat = useCallback(async () => {
    if (!client) return;
    await guard(() => client.newSession());
    const st = await guard(() => client.getState());
    if (st) setState(st);
    setCurrentSessionId(st?.session_id ?? null);
    await refreshSessions();
  }, [client, guard, refreshSessions]);

  const renameSession = useCallback(
    async (id: string, title: string) => {
      if (!client) return;
      await guard(() => client.renameSession(id, title));
      await refreshSessions();
    },
    [client, guard, refreshSessions],
  );

  const deleteSession = useCallback(
    async (id: string) => {
      if (!client) return;
      await guard(() => client.deleteSession(id));
      if (id === currentSessionId) {
        const st = await guard(() => client.getState());
        if (st) setState(st);
        setCurrentSessionId(st?.session_id ?? null);
      }
      await refreshSessions();
    },
    [client, guard, currentSessionId, refreshSessions],
  );

  const connect = useCallback(async (baseUrl: string, token: string) => {
    const c = new ApiClient(baseUrl, token);
    const st = await c.getState(); // throws UnauthorizedError on bad token
    await saveSettings({ baseUrl: c.baseUrl, token: c.token });
    setSettings({ baseUrl: c.baseUrl, token: c.token });
    setReauth(false);
    setClient(c);
    setState(st);
    setCurrentSessionId(st.session_id);
    setStatus('ready');
    try {
      const [s, co, es] = await Promise.all([
        c.getSessions(),
        c.getCost().catch(() => null),
        c.getEscalations().catch(() => []),
      ]);
      setSessions(s);
      if (co) setCost(co);
      setEscalations(es ?? []);
    } catch {
      /* non-fatal */
    }
  }, []);

  // On launch: try stored settings, validate them, else require auth.
  useEffect(() => {
    (async () => {
      const s = await loadSettings();
      if (!s) {
        setStatus('needsAuth');
        return;
      }
      try {
        const c = new ApiClient(s.baseUrl, s.token);
        const st = await c.getState();
        setSettings(s);
        setClient(c);
        setState(st);
        setCurrentSessionId(st.session_id);
        setStatus('ready');
        try {
          const [sl, co, es] = await Promise.all([
            c.getSessions(),
            c.getCost().catch(() => null),
            c.getEscalations().catch(() => []),
          ]);
          setSessions(sl);
          if (co) setCost(co);
          setEscalations(es ?? []);
        } catch {
          /* non-fatal */
        }
      } catch (e: any) {
        setSettings(s); // prefill the form — keep the saved token either way
        // A rejected token → flag re-auth (show the reconnect hint). A network error → just
        // needsAuth without the "expired" message (the backend may simply be unreachable).
        if (e?.name === 'UnauthorizedError') setReauth(true);
        setStatus('needsAuth');
      }
    })();
  }, []);

  // Poll cost + gates while connected (mirrors the web's 15s cost refresh).
  useEffect(() => {
    if (status !== 'ready') return;
    const t = setInterval(() => {
      refreshCost();
      refreshEscalations();
    }, 15000);
    return () => clearInterval(t);
  }, [status, refreshCost, refreshEscalations]);

  // Register for FCM push once connected, and route a notification tap into its session.
  useEffect(() => {
    if (status !== 'ready' || !client) return;
    registerForPush(client);
    const offRefresh = onPushTokenRefresh(client);
    const offOpen = wirePushDeepLink(sid => {
      selectSession(sid);
    });
    return () => {
      offRefresh();
      offOpen();
    };
  }, [status, client, selectSession]);

  const value = useMemo<Ctx>(
    () => ({
      status,
      client,
      settings,
      state,
      sessions,
      currentSessionId,
      cost,
      escalations,
      reauth,
      connect,
      refreshState,
      refreshSessions,
      refreshCost,
      refreshEscalations,
      setLevel,
      resolveEscalation,
      selectSession,
      adoptSession,
      newChat,
      renameSession,
      deleteSession,
      sessionExpired,
      signOut,
    }),
    [
      status,
      client,
      settings,
      state,
      sessions,
      currentSessionId,
      cost,
      escalations,
      reauth,
      connect,
      refreshState,
      refreshSessions,
      refreshCost,
      refreshEscalations,
      setLevel,
      resolveEscalation,
      selectSession,
      adoptSession,
      newChat,
      renameSession,
      deleteSession,
      sessionExpired,
      signOut,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error('useApp must be used within AppProvider');
  return c;
}
