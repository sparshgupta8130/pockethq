import EncryptedStorage from 'react-native-encrypted-storage';

// Token + base URL persisted Keystore-backed (never hardcoded).
const KEY = 'pockethq_settings_v1';

// Default base URL. `10.0.2.2` is the Android emulator's alias for the host machine's loopback,
// so this points at a backend running on the host at port 8000 (see backend/server.py).
//
// On a real phone, the emulator alias won't resolve — override this in the in-app Settings
// screen with a URL the device can reach, e.g. your own LAN address (http://192.168.x.x:8000)
// or a private mesh node like https://<your-node>.ts.net/<path>.
export const DEFAULT_BASE_URL = 'http://10.0.2.2:8000';

export type Settings = { baseUrl: string; token: string };

export async function loadSettings(): Promise<Settings | null> {
  try {
    const raw = await EncryptedStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Settings>;
    if (!s.token) return null;
    return { baseUrl: s.baseUrl || DEFAULT_BASE_URL, token: s.token };
  } catch {
    return null;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await EncryptedStorage.setItem(
    KEY,
    JSON.stringify({ baseUrl: normalizeBaseUrl(s.baseUrl), token: s.token.trim() }),
  );
}

export async function clearSettings(): Promise<void> {
  try {
    await EncryptedStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// Strip a trailing slash so `${base}/api/...` never doubles up.
export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

// --- in-flight turn pointer ------------------------------------------------
// Persist the op id of a turn that's currently running so a cold start / foreground can
// reattach to it (or recover its result) instead of losing the turn.
const INFLIGHT_KEY = 'pockethq_inflight_op_v1';

export type Inflight = { opId: string; sessionId: string | null };

export async function saveInflight(v: Inflight): Promise<void> {
  try {
    await EncryptedStorage.setItem(INFLIGHT_KEY, JSON.stringify(v));
  } catch {
    /* non-fatal */
  }
}

export async function loadInflight(): Promise<Inflight | null> {
  try {
    const raw = await EncryptedStorage.getItem(INFLIGHT_KEY);
    return raw ? (JSON.parse(raw) as Inflight) : null;
  } catch {
    return null;
  }
}

export async function clearInflight(): Promise<void> {
  try {
    await EncryptedStorage.removeItem(INFLIGHT_KEY);
  } catch {
    /* ignore */
  }
}
