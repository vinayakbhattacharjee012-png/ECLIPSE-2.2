// Giveaway analytics. Everything is computed from the stored records on demand, so there is nothing to fake and nothing to drift.
import type { Store } from '../../storage/store.ts';
import type { Entry, Giveaway } from './model.ts';
import { entriesOf, listG } from './repo.ts';

const DAY = 86_400_000;
const FINISHED = (g: Giveaway) => g.status === 'completed' || g.status === 'pending_verification';

export function overview(s: Store, gid: string, now = Date.now()) {
  const all = listG(s, gid), by = (f: (g: Giveaway) => boolean) => all.filter(f).length;
  const fin = all.filter(FINISHED), closed = by((g) => FINISHED(g) || g.status === 'cancelled' || g.status === 'failed');
  const entrants = fin.reduce((n, g) => n + g.count, 0);
  return {
    total: all.length, active: by((g) => g.status === 'active' || g.status === 'paused'), scheduled: by((g) => g.status === 'scheduled'), drafts: by((g) => g.status === 'draft'),
    completed: fin.length, cancelled: by((g) => g.status === 'cancelled'), failed: by((g) => g.status === 'failed'), pendingVerification: by((g) => g.status === 'pending_verification'),
    entrants, avgEntrants: fin.length ? Math.round(entrants / fin.length) : 0, prizesAwarded: fin.reduce((n, g) => n + g.won.length, 0),
    completionRate: closed ? Math.round((fin.length / closed) * 100) : null, liveEntrants: all.filter((g) => g.status === 'active' || g.status === 'paused').reduce((n, g) => n + g.count, 0), now,
  };
}

/** Per-day series and breakdowns for the last `days` days of finished giveaways, plus the comparison with the period before it. */
export function analytics(s: Store, gid: string, days: number, now = Date.now()) {
  const n = [7, 30, 90, 365].includes(days) ? days : 30, from = now - n * DAY, prev = from - n * DAY;
  const fin = listG(s, gid).filter((g) => FINISHED(g) && (g.endedAt ?? g.endAt) >= prev);
  const inRange = fin.filter((g) => (g.endedAt ?? g.endAt) >= from), before = fin.filter((g) => (g.endedAt ?? g.endAt) < from);
  const series = new Map<string, { day: string; giveaways: number; entries: number }>();
  for (const g of inRange) { const day = new Date(g.endedAt ?? g.endAt).toISOString().slice(0, 10), r = series.get(day) ?? { day, giveaways: 0, entries: 0 }; r.giveaways++; r.entries += g.count; series.set(day, r); }
  const sum = (l: Giveaway[]) => ({ giveaways: l.length, entries: l.reduce((a, g) => a + g.count, 0), avg: l.length ? Math.round(l.reduce((a, g) => a + g.count, 0) / l.length) : 0 });
  const byKind: Record<string, { giveaways: number; entries: number }> = {};
  for (const g of inRange) { const r = (byKind[g.kind] ??= { giveaways: 0, entries: 0 }); r.giveaways++; r.entries += g.count; }
  const scheduled = inRange.filter((g) => g.kind === 'scheduled' || g.kind === 'recurring' || g.kind === 'milestone');
  const seen = new Map<string, number>();
  for (const g of inRange) for (const e of entriesOf(s, g.id)) seen.set(e.uid, (seen.get(e.uid) ?? 0) + 1);
  const returning = [...seen.values()].filter((c) => c > 1).length;
  return { days: n, series: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)), current: sum(inRange), previous: sum(before), byKind, scheduledVsImmediate: { scheduled: sum(scheduled), immediate: sum(inRange.filter((g) => !scheduled.includes(g))) }, participants: seen.size, returning };
}

/** Most wins and most entries across a server's giveaways. */
export function leaderboard(s: Store, gid: string, top = 10) {
  const wins = new Map<string, number>(), joined = new Map<string, number>();
  for (const g of listG(s, gid)) {
    for (const w of g.won) wins.set(w, (wins.get(w) ?? 0) + 1);
    if (FINISHED(g) || g.status === 'active') for (const e of s.entries<Entry>(`gw3e:${g.id}`)) joined.set(e[0], (joined.get(e[0]) ?? 0) + 1);
  }
  const rank = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, top).map(([uid, n]) => ({ uid, n }));
  return { wins: rank(wins), entries: rank(joined) };
}

/** CSV of finished giveaways for export. Fields are quoted and formula characters neutralised. */
export function exportCsv(s: Store, gid: string): string {
  const safe = (v: unknown) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; };
  const head = ['id', 'prize', 'type', 'status', 'host', 'started', 'ended', 'entries', 'tickets', 'winners'];
  const rows = listG(s, gid).sort((a, b) => a.created - b.created).map((g) => [g.id, g.prize, g.kind, g.status, g.host, new Date(g.startAt).toISOString(), g.endedAt ? new Date(g.endedAt).toISOString() : '', g.count, g.weight, g.won.join(' ')]);
  return [head, ...rows].map((r) => r.map(safe).join(',')).join('\n');
}
