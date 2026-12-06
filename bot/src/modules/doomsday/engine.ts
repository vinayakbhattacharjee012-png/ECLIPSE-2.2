// DOOMSDAY MODE core: states, threat scoring, policy and recovery planning. Pure: no Discord calls, no store access.
// It only computes what should change. The Discord side (index.ts) applies those changes through the existing modules.

export const LEVELS = ['NORMAL', 'ALERT', 'DEFCON', 'DOOMSDAY'] as const;
export type Level = 0 | 1 | 2 | 3;
export const levelName = (l: Level) => LEVELS[l];
export const levelOf = (name: string): Level | undefined => { const i = LEVELS.indexOf(name.toUpperCase() as any); return i < 0 ? undefined : (i as Level); };

export type Signal = 'role_perm' | 'channel_change' | 'join_burst' | 'webhook' | 'mod_burst' | 'config_burst' | 'failed_admin' | 'important_setting';
/** points: what a signal adds once it has happened `min` times inside the window. A single event never reaches DEFCON. */
export const SIGNALS: Record<Signal, { points: number; min: number; label: string }> = {
  role_perm: { points: 25, min: 2, label: 'dangerous role permission changes' },
  channel_change: { points: 12, min: 3, label: 'channel create/delete/edit bursts' },
  join_burst: { points: 30, min: 5, label: 'join burst' },
  webhook: { points: 25, min: 1, label: 'webhook created or changed' },
  mod_burst: { points: 20, min: 5, label: 'moderation action burst' },
  config_burst: { points: 15, min: 4, label: 'rapid server setting changes' },
  failed_admin: { points: 12, min: 3, label: 'repeated denied admin actions' },
  important_setting: { points: 25, min: 1, label: 'important server setting weakened' },
};
export const WINDOW_MS = 120_000, DUP_MS = 10_000, QUIET_MS = 5 * 60_000, MAX_EVENTS = 500;
/** Score needed for each level. Automatic escalation stops at DEFCON; DOOMSDAY needs an operator to confirm. */
export const THRESHOLD = { alert: 25, defcon: 55, doomsday: 90 } as const;
export const AUTO_MAX: Level = 2;

export interface SignalEvent { key: string; signal: Signal; at: number }
/** Records a signal. The same key within DUP_MS is ignored (one Discord event delivered twice must not count twice). */
export function recordSignal(events: SignalEvent[], signal: Signal, key: string, now: number): { events: SignalEvent[]; added: boolean } {
  const fresh = events.filter((e) => now - e.at < WINDOW_MS);
  if (fresh.some((e) => e.key === key && now - e.at < DUP_MS)) return { events: fresh, added: false };
  fresh.push({ key, signal, at: now });
  return { events: fresh.slice(-MAX_EVENTS), added: true };
}

export interface ScoreBreakdown { total: number; parts: { signal: Signal; count: number; points: number }[] }
export function score(events: SignalEvent[], now: number): ScoreBreakdown {
  const parts: ScoreBreakdown['parts'] = [];
  for (const s of Object.keys(SIGNALS) as Signal[]) {
    const count = events.filter((e) => e.signal === s && now - e.at < WINDOW_MS).length, rule = SIGNALS[s];
    if (count >= rule.min) parts.push({ signal: s, count, points: rule.points });
  }
  return { total: parts.reduce((x, p) => x + p.points, 0), parts };
}

/** The level a score asks for, before the automatic cap and the manual-level rules are applied. */
export interface Thresholds { alert: number; defcon: number; doomsday: number }
/** A server's own thresholds must rise strictly and stay inside 10..100. Returns an error text or null. */
export function badThresholds(t: Thresholds): string | null {
  const v = [t.alert, t.defcon, t.doomsday];
  if (!v.every((n) => Number.isInteger(n) && n >= 10 && n <= 100)) return 'Thresholds are whole numbers from 10 to 100.';
  return t.alert < t.defcon && t.defcon < t.doomsday ? null : 'ALERT must be lower than DEFCON, and DEFCON lower than DOOMSDAY.';
}
export function levelFor(total: number, th: Thresholds = THRESHOLD): Level {
  return total >= th.doomsday ? 3 : total >= th.defcon ? 2 : total >= th.alert ? 1 : 0;
}

export interface EscalationDecision { target: Level; action: 'none' | 'raise' | 'lower' | 'recommend' | 'hold'; reason: string }
/**
 * What the automatic engine should do now.
 * - Raises to the scored level, but never above AUTO_MAX. A higher score is only recommended to operators.
 * - Lowers one step after QUIET_MS without high scores, and only if the current level was set automatically.
 * - Never lowers a level an operator set by hand.
 */
export function decide(current: Level, source: 'auto' | 'manual', total: number, quietSince: number | null, now: number, th: Thresholds = THRESHOLD): EscalationDecision {
  const want = levelFor(total, th);
  if (want > current) {
    if (want > AUTO_MAX && current >= AUTO_MAX) return { target: current, action: 'recommend', reason: `score ${total} asks for ${levelName(want)}; an operator must confirm` };
    const target = (want > AUTO_MAX ? AUTO_MAX : want) as Level;
    return target > current ? { target, action: 'raise', reason: `score ${total}` } : { target: current, action: 'hold', reason: '' };
  }
  if (want === current && current === 3) return { target: current, action: 'hold', reason: '' };
  if (current > 0 && source === 'auto' && total < th.alert && quietSince !== null && now - quietSince >= QUIET_MS) {
    return { target: (current - 1) as Level, action: 'lower', reason: `quiet for ${Math.round(QUIET_MS / 60_000)} minutes` };
  }
  return { target: current, action: 'hold', reason: '' };
}

// ── policy ──────────────────────────────────────────────────────────────────
/** A flat setting path → value map, e.g. "security.limits.nuke.limit" → 3. Only paths the policy controls are included. */
export type Flat = Record<string, string | number | boolean>;
export const AUTOMOD_RULES = ['spam', 'duplicates', 'mentions', 'invites', 'caps', 'zalgo', 'emoji', 'profanity', 'links', 'lines', 'stretch'] as const;
const DEFCON_RULES = ['spam', 'invites', 'mentions'], DOOMSDAY_RULES = [...AUTOMOD_RULES];

/** Which settings the policy may change. Everything else (trusted users, the role list, incidents, the lock map) is never touched. */
export function policyPaths(flat: Flat): string[] {
  return Object.keys(flat).filter((k) => k === 'security.on' || k === 'security.autoLock' || k === 'security.recovery' || k === 'antiraid.on' || k === 'antiraid.joins' || k === 'antiraid.autoLock'
    || (k.startsWith('security.limits.') && k.endsWith('.limit')) || (k.startsWith('automod.rules.') && k.endsWith('.on')));
}

/** The settings each level wants, computed from the baseline captured before the first escalation. NORMAL and ALERT are the baseline itself. */
export function desiredFor(level: Level, base: Flat): Flat {
  const out: Flat = { ...base }, scale = (v: unknown, f: number, min: number) => Math.max(min, Math.floor(Number(v) * f));
  if (level <= 1) return out; // NORMAL and ALERT keep the baseline; ALERT only raises monitoring
  for (const k of Object.keys(base)) {
    if (k.startsWith('security.limits.') && k.endsWith('.limit')) out[k] = scale(base[k], level === 3 ? 0.34 : 0.5, 1);
  }
  out['security.on'] = true; out['antiraid.on'] = true;
  if ('antiraid.joins' in base) out['antiraid.joins'] = scale(base['antiraid.joins'], level === 3 ? 0.4 : 0.6, 2);
  if (level === 3) { out['security.autoLock'] = true; out['security.recovery'] = true; out['antiraid.autoLock'] = true; }
  for (const r of AUTOMOD_RULES) {
    const k = `automod.rules.${r}.on`; if (!(k in base)) continue;
    out[k] = level === 3 ? DOOMSDAY_RULES.includes(r) : DEFCON_RULES.includes(r);
  }
  return out;
}

export interface Applied { before: string | number | boolean; after: string | number | boolean }
export interface PlanResult { set: Flat; applied: Record<string, Applied>; kept: string[] }
/**
 * Moves current settings toward `desired`, remembering the value each key had before DOOMSDAY touched it.
 * A key an administrator changed after DOOMSDAY set it is left alone and listed in `kept`.
 */
export function planApply(current: Flat, desired: Flat, applied: Record<string, Applied>): PlanResult {
  const set: Flat = {}, next: Record<string, Applied> = { ...applied }, kept: string[] = [];
  for (const k of Object.keys(desired)) {
    const want = desired[k], now = current[k];
    if (now === undefined) continue;
    if (now === want) { if (next[k] && next[k].before === want) delete next[k]; continue; }
    if (next[k] && now !== next[k].after) { kept.push(k); continue; } // changed by an administrator since
    set[k] = want;
    if (next[k]) next[k] = { before: next[k].before, after: want }; else next[k] = { before: now, after: want };
    if (next[k].before === want) delete next[k];
  }
  return { set, applied: next, kept };
}

/** Recovery: restore only what DOOMSDAY changed, and only where the value is still the one DOOMSDAY set. */
export function planRestore(current: Flat, applied: Record<string, Applied>): { set: Flat; restore: string[]; kept: string[] } {
  const set: Flat = {}, restore: string[] = [], kept: string[] = [];
  for (const [k, a] of Object.entries(applied)) {
    if (current[k] === undefined) continue;
    if (current[k] === a.after) { set[k] = a.before; restore.push(k); } else if (current[k] !== a.before) kept.push(k);
  }
  return { set, restore, kept };
}

/** Actions that DOOMSDAY may never take on its own. Used by tests and by the command layer. */
export const NEVER_AUTOMATED = ['delete_channel', 'delete_role', 'delete_message', 'ban_permanent', 'lock_owner'] as const;
