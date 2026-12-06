// Read-mostly dashboard views for the admin control center, AI moderation, suspicious activity, reports, engagement and onboarding.
// Everything comes from stored records; nothing is invented. Application answers and message history are never returned here.
import { ACH, cfgOf as achCfg, quests, type Rec } from '../modules/engage/index.ts';
import { summarize, PERIODS } from '../modules/modreport/index.ts';
import { funnel, needsVerify, type Prog } from '../modules/onboarding/index.ts';
import { DEFAULT_MIN, type SusCfg, type SusRec } from '../modules/suspicious/index.ts';
import type { Case } from '../modules/util.ts';

type D = { store: any; client?: any };
type G = { id: string; members: { cache: Map<string, any> } };
const rows = <T>(d: D, c: string, gid: string) => d.store.entries(c, `${gid}:`).map(([, v]: [string, T]) => v) as T[];
const DAY = 86_400_000;

export function control(d: D, g: G) {
  const now = Date.now(), cases = rows<Case>(d, 'cases', g.id), tickets = (d.store.entries('ticket') as [string, any][]).map(([, t]) => t).filter((t) => t.gid === g.id && !t.closed);
  return {
    openTickets: tickets.length,
    pendingApps: rows<any>(d, 'app', g.id).filter((a) => a.status === 'pending' || a.status === 'info').length,
    aiPending: rows<any>(d, 'aiq', g.id).filter((i) => i.status === 'pending').length,
    suspiciousOpen: rows<SusRec>(d, 'sus', g.id).filter((s) => s.status === 'open').length,
    cases7d: cases.filter((c) => now - c.ts < 7 * DAY).length,
    activeEvents: rows<any>(d, 'event', g.id).filter((e) => e.status === 'open' || e.status === 'live').length,
    activePolls: rows<any>(d, 'poll', g.id).filter((p) => p.status === 'open').length,
    aiOn: !!d.store.get('cfg:aimod', g.id)?.on,
  };
}

export function aimodView(d: D, g: G) {
  const items = rows<any>(d, 'aiq', g.id).sort((a, b) => b.ts - a.ts);
  const cfg = d.store.get('cfg:aimod', g.id) ?? null;
  const n = (s: string) => items.filter((i) => i.status === s).length;
  return {
    cfg, pending: n('pending'), actioned: n('actioned'), dismissed: n('dismissed'),
    queue: items.filter((i) => i.status === 'pending').slice(0, 25).map((i) => ({ id: i.id, uid: i.uid, label: i.label, confidence: i.confidence, band: i.band, reason: i.reason, excerpt: i.excerpt, ts: i.ts })),
  };
}
/** Only turns an already-set-up review on/off or changes its threshold; the review channel is set with /aimod setup. */
export function saveAimod(d: D, g: G, b: any) {
  const cfg = d.store.get('cfg:aimod', g.id); if (!cfg) return { ok: false, error: 'Run /aimod setup in Discord first to choose the review channel.' };
  const threshold = b.threshold === undefined ? cfg.threshold : Math.round(Number(b.threshold));
  if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) return { ok: false, error: 'Threshold must be between 1 and 100.' };
  d.store.set('cfg:aimod', g.id, { ...cfg, on: b.on === undefined ? cfg.on : !!b.on, threshold }); return { ok: true };
}

export function susList(d: D, g: G) {
  const cfg = d.store.get('cfg:sus', g.id) as SusCfg | undefined;
  return { on: !cfg?.off, min: cfg?.min ?? DEFAULT_MIN, items: rows<SusRec>(d, 'sus', g.id).sort((a, b) => b.ts - a.ts).slice(0, 100) };
}
export function saveSus(d: D, g: G, b: any) {
  const min = b.min === undefined ? undefined : Math.round(Number(b.min));
  if (min !== undefined && (!Number.isFinite(min) || min < 10 || min > 100)) return { ok: false, error: 'Sensitivity must be between 10 and 100.' };
  const cur = (d.store.get('cfg:sus', g.id) ?? {}) as SusCfg; d.store.set('cfg:sus', g.id, { ...cur, ...(b.on === undefined ? {} : { off: !b.on }), ...(min === undefined ? {} : { min }) }); return { ok: true };
}
export function dismissSus(d: D, g: G, uid: string) {
  const k = `${g.id}:${uid}`, r = d.store.get('sus', k) as SusRec | undefined; if (!r) return { ok: false, error: 'That record no longer exists.' };
  d.store.set('sus', k, { ...r, status: 'dismissed' }); return { ok: true };
}

export function reports(d: D, g: G, period: string) {
  const days = PERIODS[period as keyof typeof PERIODS] ?? 7, to = Date.now(), from = to - days * DAY;
  return { days, ...summarize(rows<Case>(d, 'cases', g.id), from, to) };
}

export function engage(d: D, g: G) {
  const cfg = achCfg(d.store, g.id), recs = d.store.entries('ach', `${g.id}:`) as [string, Rec][];
  return {
    on: cfg.on, members: recs.length,
    achievements: ACH.filter((a) => !cfg.off.includes(a.key)).map((a) => ({ key: a.key, name: a.name, rarity: a.rarity, unlocked: recs.filter(([, r]) => r.unlocked[a.key]).length })),
    quests: quests(cfg).map((q) => ({ id: q.id, name: q.name, period: q.period, target: q.target, points: q.points })),
    questsDone: recs.reduce((n, [, r]) => n + (r.qdone ?? 0), 0),
    top: recs.sort((a, b) => b[1].points - a[1].points).slice(0, 10).map(([k, r]) => ({ uid: k.split(':')[1], name: g.members.cache.get(k.split(':')[1])?.user?.username ?? null, points: r.points })),
  };
}

export function onboardingView(d: D, g: G) {
  const cfg = d.store.get('cfg:onboard', g.id);
  return { configured: !!cfg, ...funnel(rows<Prog>(d, 'onbd', g.id), needsVerify(d.store, g.id)) };
}
