import { normalizeBaseUrl } from '../storage/settings';
import type { Report } from '../api/types';

export type MediaKind = 'image' | 'audio' | 'video';
export type MediaItem = { kind: MediaKind; path: string; alt?: string };

// The server appends a fenced ```media [...] ``` block to a reply that produced assets.
const MEDIA_RE = /```media\s*\n([\s\S]*?)\n```/g;
// …and a fenced ```report [...] ``` block to a reply whose company saved a full deliverable.
const REPORT_RE = /```report\s*\n([\s\S]*?)\n```/g;

/** Pull any media blocks out of an assistant message; returns the prose (block stripped) + items. */
export function extractMedia(content: string): { text: string; items: MediaItem[] } {
  const items: MediaItem[] = [];
  const text = content
    .replace(MEDIA_RE, (_full, body) => {
      try {
        const arr = JSON.parse(String(body).trim());
        if (Array.isArray(arr)) {
          for (const it of arr) {
            if (it && typeof it.path === 'string' && it.kind) {
              items.push({ kind: it.kind, path: it.path, alt: it.alt });
            }
          }
        }
      } catch {
        /* malformed block — drop it */
      }
      return '';
    })
    .trim();
  return { text, items };
}

/** Pull any report blocks out of an assistant message; returns the prose (block stripped) + refs. */
export function extractReports(content: string): { text: string; reports: Report[] } {
  const reports: Report[] = [];
  const text = content
    .replace(REPORT_RE, (_full, body) => {
      try {
        const arr = JSON.parse(String(body).trim());
        if (Array.isArray(arr)) {
          for (const it of arr) {
            if (it && typeof it.op_id === 'string') {
              reports.push({ op_id: it.op_id, company: it.company || '', title: it.title || '' });
            }
          }
        }
      } catch {
        /* malformed block — drop it */
      }
      return '';
    })
    .trim();
  return { text, reports };
}

/** Authed URL for a produced asset (paths are stored as `outputs/<company>/media/..`). */
export function mediaUri(baseUrl: string, path: string): string {
  return normalizeBaseUrl(baseUrl) + '/api/media/' + path.split('/').map(encodeURIComponent).join('/');
}
