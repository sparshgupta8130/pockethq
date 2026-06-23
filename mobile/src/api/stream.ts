import EventSource from 'react-native-sse';
import { normalizeBaseUrl } from '../storage/settings';
import type { Report, StageEvent, TurnEvent } from './types';

export type TurnHandlers = {
  onText?: (delta: string) => void;
  onProgress?: (text: string) => void;
  onStage?: (ev: StageEvent) => void;
  onReport?: (items: Report[]) => void;
  onError?: (text: string) => void;
  onDone?: (sessionId: string | null, cost?: number | null) => void;
  // transport-level failure (network, 401, malformed) — distinct from a server "error" frame
  onFail?: (message: string) => void;
};

export type TurnStream = { close: () => void };

/**
 * Attach to a durable turn by op id: GET /api/turn/{op}/stream. Works whether the turn is still
 * running (live tokens, with backlog replay) or already finished (the server replays the stored
 * reply + done). This is what makes background→reopen recover a turn that ran while we were away.
 */
export function openTurnStream(
  baseUrl: string,
  token: string,
  opId: string,
  h: TurnHandlers,
): TurnStream {
  const es = new EventSource(
    normalizeBaseUrl(baseUrl) + '/api/turn/' + opId + '/stream',
    {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token.trim() },
      pollingInterval: 0,
    },
  );
  return wireTurnStream(es, h);
}

/** Shared SSE-frame wiring for both the POST stream and the reattach GET stream. */
function wireTurnStream(es: EventSource, h: TurnHandlers): TurnStream {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    es.removeAllEventListeners();
    es.close();
  };

  es.addEventListener('message', event => {
    if (!event.data) return;
    let ev: TurnEvent;
    try {
      ev = JSON.parse(event.data) as TurnEvent;
    } catch {
      return;
    }
    switch (ev.type) {
      case 'text':
        h.onText?.(ev.text);
        break;
      case 'progress':
        h.onProgress?.(ev.text);
        break;
      case 'stage':
        h.onStage?.(ev);
        break;
      case 'report':
        h.onReport?.(ev.items);
        break;
      case 'error':
        h.onError?.(ev.text);
        break;
      case 'done':
        h.onDone?.(ev.session_id ?? null, ev.cost ?? null);
        finish();
        break;
    }
  });

  es.addEventListener('error', (event: any) => {
    if (finished) return;
    const status = event?.xhrStatus;
    if (status === 401) h.onFail?.('unauthorized');
    else h.onFail?.(event?.message || 'connection error');
    finish();
  });

  return { close: finish };
}

/**
 * POST /api/turn as an SSE stream. Frames are `data: <json>\n\n`; react-native-sse delivers each
 * as a default "message" event whose .data is the JSON payload.
 */
export function streamTurn(
  baseUrl: string,
  token: string,
  text: string,
  h: TurnHandlers,
): TurnStream {
  const es = new EventSource(normalizeBaseUrl(baseUrl) + '/api/turn', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token.trim(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text }),
    pollingInterval: 0, // our stream ends with {type:"done"} — never auto-reconnect
    // react-native-sse default lineEndingCharacter handles \n\n framing
  });
  return wireTurnStream(es, h);
}
