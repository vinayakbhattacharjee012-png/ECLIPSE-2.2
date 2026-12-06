// ECLIPSE Sentinel (phase 1): groups errors into incidents, removes secrets, and decides when an alert is worth sending.
import { createHash } from 'node:crypto';
import type { Store } from '../storage/store.ts';

export interface Incident { id: string; name: string; message: string; frame: string; module: string; count: number; first: number; last: number; release: string; alerted?: number; alertCount?: number; diag?: { text: string; at: number; source: 'ai' } }

// Patterns for values that must never be stored or sent. Message text from users is never recorded at all.
const SECRETS: [RegExp, string][] = [
  [/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}/g, '[token]'],
  [/Bearer\s+[^\s'"]+/gi, 'Bearer [redacted]'],
  [/\b(?:sk|pk|xox[bp])[-_][A-Za-z0-9_-]{10,}/g, '[key]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/(password|passwd|secret|token|api[_-]?key)\s*[=:]\s*\S+/gi, '$1=[redacted]'],
];
export const redact = (s: string) => SECRETS.reduce((t, [re, rep]) => t.replace(re, rep), s);

/** The first ECLIPSE code frame in a stack, as `path:line`. Node internals and node_modules are skipped. */
export function appFrame(stack = ''): string {
  for (const line of stack.split('\n').slice(1)) {
    if (line.includes('node_modules') || line.includes('node:')) continue;
    const m = /((?:bot|src)\/[^\s():]+|server\.ts):(\d+)/.exec(line);
    if (m) return `${m[1]}:${m[2]}`;
  }
  return 'unknown';
}

/** Same kind of error at the same place = one incident. Numbers are ignored, so ids in messages do not split groups. */
export const incidentId = (name: string, frame: string, message: string) =>
  createHash('sha256').update(`${name}|${frame}|${message.replace(/\d+/g, '#').slice(0, 160)}`).digest('hex').slice(0, 12);

/** Errors that usually fix themselves (network, Discord rate limits, timeouts). The AI diagnosis can refine this. */
export const LIKELY_TEMPORARY = /ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|timed? ?out|rate ?limit|429|503|EAI_AGAIN|fetch failed/i;

export function record(store: Store, err: unknown, module: string, now = Date.now()): { incident: Incident; fresh: boolean } {
  const e = err instanceof Error ? err : new Error(String(err));
  const message = redact(e.message).slice(0, 300), frame = appFrame(e.stack), id = incidentId(e.name, frame, message);
  const prev = store.get<Incident>('incident', id);
  const incident: Incident = { ...(prev ?? { id, name: e.name, message, frame, module, first: now, alerted: undefined, alertCount: undefined, diag: undefined }),
    count: (prev?.count ?? 0) + 1, last: now, release: process.env.K_REVISION ?? process.env.RELEASE ?? 'local' };
  store.set('incident', id, incident);
  return { incident, fresh: !prev };
}

/** Alert on a new incident, then again only after 30 minutes and only when the count has doubled. */
export function shouldAlert(i: Incident, now = Date.now()): boolean {
  if (i.alerted === undefined) return true;
  return now - i.alerted >= 30 * 60_000 && i.count >= (i.alertCount ?? 1) * 2;
}

/** Operators allowed to see incidents and run diagnoses: a comma-separated list of Discord user ids in SENTINEL_ADMIN_IDS. Empty = nobody. */
export const isSentinelAdmin = (userId: string) => (process.env.SENTINEL_ADMIN_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean).includes(userId);
