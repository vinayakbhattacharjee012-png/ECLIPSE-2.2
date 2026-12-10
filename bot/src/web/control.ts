// Read-mostly dashboard views for the admin control center, AI moderation, suspicious activity, reports, engagement and onboarding.
// Everything comes from stored records; nothing is invented. Application answers and message history are never returned here.
import { ACH, cfgOf as achCfg, quests, type Rec } from '../modules/engage/index.ts';
import { summarize, PERIODS } from '../modules/modreport/index.ts';
import { funnel, needsVerify, type Prog } from '../modules/onboarding/index.ts';
import { DEFAULT_MIN, type SusCfg, type SusRec } from '../modules/suspicious/index.ts';
import type { Case } from '../modules/util.ts';
import { PermissionFlagsBits } from 'discord.js';
import { badSla, PRIORITIES, ratingStats, slaOf, slaState, type Rating, type Sla, type Ticket } from '../modules/tickets/config.ts';
import { GUARDS, cfgOf as secCfg, saveSec } from '../modules/security/engine.ts';
import { raidCfg } from '../modules/security/raid.ts';
import { cfgOf as amCfg } from '../modules/automod.ts';
import { canOperate as doomOperator, stateOf as doomState } from '../modules/doomsday/index.ts';
import { audit } from '../core/audit.ts';
import { addNote as addTicketNote, flowOf, movesOf, moveTo, saveMoves, stageOf, STAGES } from '../modules/tickets/flow.ts';
import { addEvidence, addNote, assign, extraOf, setStatus, STATUSES } from '../modules/casework/index.ts';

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
    members: (g as any).memberCount ?? null,
    bot: { uptimeMs: d.client?.uptime ?? null, pingMs: Number.isFinite(d.client?.ws?.ping) && d.client.ws.ping >= 0 ? Math.round(d.client.ws.ping) : null, guilds: d.client?.guilds?.cache?.size ?? null },
    trend: Object.entries(cases.filter((c) => now - c.ts < 14 * DAY).reduce((m: Record<string, number>, c) => { const k = new Date(c.ts).toISOString().slice(5, 10); m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort(),
    recent: cases.sort((x, y) => y.ts - x.ts).slice(0, 6).map((c) => ({ n: c.n, type: c.type, user: nameOf(g, c.userId) ?? c.userId, ts: c.ts, reason: c.reason })),
    upcoming: rows<any>(d, 'event', g.id).filter((e) => (e.status === 'open' || e.status === 'live') && e.end > now).sort((x, y) => x.start - y.start).slice(0, 4).map((e) => ({ n: e.n, title: e.title, start: e.start, status: e.status, going: e.going.length, cap: e.cap })),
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

// ── Event center and case management views ──
import { eventStats, type Ev } from '../modules/events/index.ts';
const nameOf = (g: G, uid: string) => g.members.cache.get(uid)?.user?.username ?? null;
const DAYMS = DAY;

export function eventsView(d: D, g: G) {
  const all = rows<Ev>(d, 'event', g.id).sort((a, b) => b.start - a.start), who = (u: string, here: string[]) => ({ uid: u, name: nameOf(g, u), here: here.includes(u) });
  return {
    stats: eventStats(all),
    events: all.slice(0, 50).map((e) => ({ n: e.n, title: e.title, cat: e.cat, host: e.host, hostName: nameOf(g, e.host), start: e.start, end: e.end, cap: e.cap, status: e.status, role: e.role ?? null,
      going: e.going.slice(0, 200).map((u) => who(u, e.here)), wait: e.wait.slice(0, 100).map((u) => who(u, e.here)), here: e.here.length, noShows: e.status === 'done' ? e.going.filter((u) => !e.here.includes(u)).length : null, res: e.res ?? null })),
  };
}

const PAGE = 15;
export function casesList(d: D, g: G, q: { search?: string; type?: string; mod?: string; status?: string; page?: number }) {
  const all = rows<Case>(d, 'cases', g.id).sort((a, b) => b.n - a.n), now = Date.now(), s = (q.search ?? '').trim().toLowerCase().slice(0, 60);
  const hit = all.filter((c) => (!q.status || extraOf(d.store, g.id, c.n).status === q.status) && (!q.type || c.type === q.type) && (!q.mod || c.modId === q.mod) && (!s || String(c.n) === s || c.userId === s || (c.reason ?? '').toLowerCase().includes(s) || (nameOf(g, c.userId) ?? '').toLowerCase().includes(s)));
  const pages = Math.max(1, Math.ceil(hit.length / PAGE)), page = Math.min(pages, Math.max(1, Math.round(Number(q.page)) || 1)), count = (f: (c: Case) => string) => { const m: Record<string, number> = {}; for (const c of all) m[f(c)] = (m[f(c)] ?? 0) + 1; return Object.entries(m); };
  const appeals = rows<any>(d, 'appeals', g.id);
  return {
    total: hit.length, page, pages, types: count((c) => c.type).map(([k]) => k), mods: count((c) => c.modId).map(([k]) => ({ id: k, name: nameOf(g, k) })),
    stats: { all: all.length, byStatus: STATUSES.map((st) => [st, all.filter((c) => extraOf(d.store, g.id, c.n).status === st).length] as [string, number]), last7d: all.filter((c) => now - c.ts < 7 * DAYMS).length, byType: count((c) => c.type), openAppeals: appeals.filter((a) => a.status === 'open').length },
    items: hit.slice((page - 1) * PAGE, page * PAGE).map((c) => ({ ...(({ status, assignee }) => ({ status, assignee, assigneeName: assignee ? nameOf(g, assignee) : null }))(extraOf(d.store, g.id, c.n)), n: c.n, type: c.type, userId: c.userId, user: nameOf(g, c.userId), modId: c.modId, mod: nameOf(g, c.modId), reason: c.reason, ts: c.ts })),
  };
}
export function caseDetail(d: D, g: G, n: number) {
  const c = d.store.get('cases', `${g.id}:${n}`) as Case | undefined; if (!c) return { ok: false, error: 'No such case.' };
  const mine = rows<Case>(d, 'cases', g.id).filter((x) => x.userId === c.userId).sort((a, b) => a.ts - b.ts), appeals = rows<any>(d, 'appeals', g.id).filter((a) => a.userId === c.userId).sort((a, b) => a.ts - b.ts);
  const x = extraOf(d.store, g.id, n), nm = (u?: string) => (u ? nameOf(g, u) ?? u : null);
  return { case: { ...c, user: nameOf(g, c.userId), mod: nameOf(g, c.modId) }, extra: { status: x.status, assignee: x.assignee ?? null, assigneeName: nm(x.assignee), notes: x.notes.map((t) => ({ ...t, name: nm(t.by) })), evidence: x.evidence.map((t) => ({ ...t, name: nm(t.by) })), log: x.log.map((l) => ({ ...l, name: nm(l.by), fromName: l.what === 'assigned' || l.what === 'unassigned' ? nm(l.from) : l.from, toName: l.what === 'assigned' ? nm(l.to) : l.to })), resolved: x.resolved ?? null }, history: mine.map((x) => ({ n: x.n, type: x.type, reason: x.reason, ts: x.ts, modId: x.modId })), previous: mine.filter((x) => x.n < c.n).length,
    appeals: appeals.map((a) => ({ n: a.n, type: a.type, status: a.status, ts: a.ts, reason: String(a.reason ?? '').slice(0, 400), by: a.by ?? null, note: a.note ?? null })) };
}
/** Per-moderator activity. Deliberately unranked (sorted by name): volume alone says nothing about quality. */
export function staffStats(d: D, g: G) {
  const m: Record<string, { cases: number; last: number; types: Record<string, number> }> = {};
  for (const c of rows<Case>(d, 'cases', g.id)) { const x = (m[c.modId] ??= { cases: 0, last: 0, types: {} }); x.cases += 1; x.last = Math.max(x.last, c.ts); x.types[c.type] = (x.types[c.type] ?? 0) + 1; }
  const now = Date.now(), days: Record<string, number> = {}; for (const c of rows<Case>(d, 'cases', g.id)) if (now - c.ts < 14 * DAYMS) { const k = new Date(c.ts).toISOString().slice(5, 10); days[k] = (days[k] ?? 0) + 1; }
  const ex = d.store.entries('casex', `${g.id}:`).map(([, v]: [string, any]) => v), cs = rows<Case>(d, 'cases', g.id), res = ex.filter((x: any) => x.resolved), pend: Record<string, number> = {}; for (const x of ex) if (x.assignee && x.status !== 'resolved') pend[x.assignee] = (pend[x.assignee] ?? 0) + 1;
  const times = d.store.entries('casex', `${g.id}:`).filter(([, v]: [string, any]) => v.resolved).map(([k, v]: [string, any]) => v.resolved - (d.store.get('cases', k)?.ts ?? v.resolved)).filter((t: number) => t >= 0);
  return { resolved: res.length, escalated: ex.filter((x: any) => x.status === 'escalated').length, avgResolutionHours: times.length ? Math.round(times.reduce((a: number, b: number) => a + b, 0) / times.length / 360000) / 10 : null, unassignedOpen: cs.filter((c) => { const x = extraOf(d.store, g.id, c.n); return !x.assignee && x.status !== 'resolved'; }).length,
    staff: Object.entries(m).map(([id, v]) => ({ id, name: nameOf(g, id), pending: pend[id] ?? 0, ...v })).sort((a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id))), trend: Object.entries(days).sort() };
}

/** Dashboard writes use the same rules as /casework. The caller is a verified Manage Server member of this guild. */
export function caseAction(d: D, g: G, actor: string, n: number, kind: string, b: any) {
  let e: string | null;
  if (kind === 'status') e = setStatus(d.store, g.id, n, actor, String(b.status ?? ''));
  else if (kind === 'assign') { const to = b.staff ? String(b.staff) : null, m = to ? g.members.cache.get(to) : null; e = to && !(m as any)?.permissions?.has?.(PermissionFlagsBits.ModerateMembers) ? 'Only members who can moderate can be assigned.' : assign(d.store, g.id, n, actor, to); }
  else if (kind === 'note') e = addNote(d.store, g.id, n, actor, String(b.text ?? ''));
  else if (kind === 'evidence') e = addEvidence(d.store, g.id, n, actor, String(b.url ?? ''), String(b.description ?? ''));
  else e = 'Unknown action.';
  if (!e) audit(d.store, d.client, { guildId: g.id, userId: actor, feature: `casework.${kind}`, phase: 'ok', detail: `#${n} (dashboard)` });
  return e ? { ok: false, error: e } : { ok: true };
}

const NEED: [string, bigint][] = [['View Audit Log', PermissionFlagsBits.ViewAuditLog], ['Manage Roles', PermissionFlagsBits.ManageRoles], ['Manage Channels', PermissionFlagsBits.ManageChannels], ['Ban Members', PermissionFlagsBits.BanMembers], ['Kick Members', PermissionFlagsBits.KickMembers], ['Moderate Members', PermissionFlagsBits.ModerateMembers], ['Manage Webhooks', PermissionFlagsBits.ManageWebhooks], ['Manage Server', PermissionFlagsBits.ManageGuild]];
/** Security overview for the dashboard. The score is a transparent checklist of what is switched on, not a guess about attackers. */
export function securityOverview(d: D, g: G, now = Date.now()) {
  const sec = secCfg(d.store, g.id), raid = raidCfg(d.store, g.id), am = amCfg(d.store, g.id), me = (g as any).members?.me?.permissions;
  const perms = NEED.map(([name, bit]) => ({ name, has: !!me?.has?.(bit) })), rulesOn = Object.values(am.rules).filter((r: any) => r.on).length;
  const parts = [['Anti-Nuke armed', sec.on, 30], ['Anti-Raid armed', raid.on, 15], ['3+ AutoMod rules on', rulesOn >= 3, 15], ['Instant recovery on', !!sec.recovery, 10], ['Auto-lock on attack', !!sec.autoLock, 10], ['Bot has every permission it needs', perms.every((p) => p.has), 10], ['Trusted list is set', sec.trusted.length > 0, 10]] as [string, boolean, number][];
  const inc = sec.incidents, by = (ms: number) => inc.filter((x) => now - x.ts < ms), actors: Record<string, number> = {}, guards: Record<string, number> = {};
  for (const x of by(30 * DAY)) { actors[x.by] = (actors[x.by] ?? 0) + 1; guards[x.guard] = (guards[x.guard] ?? 0) + 1; }
  return {
    score: Math.round((parts.filter((p) => p[1]).reduce((a, p) => a + p[2], 0) / parts.reduce((a, p) => a + p[2], 0)) * 100),
    parts: parts.map(([label, ok, w]) => ({ label, ok, weight: w })), perms,
    config: { on: sec.on, punish: sec.punish, beast: !!sec.beast, recovery: !!sec.recovery, autoLock: !!sec.autoLock, trusted: sec.trusted.length, approvedBots: sec.approvedBots.length, raid: raid.on, automodRules: rulesOn },
    doomsday: doomState(d.store, g.id).level,
    guards: Object.entries(GUARDS).map(([k, gd]) => ({ key: k, label: gd.label, severity: gd.severity, limit: sec.limits[k]?.limit ?? gd.limit, windowSec: sec.limits[k]?.windowSec ?? gd.windowSec, immediate: !!gd.immediate, hits30d: guards[k] ?? 0 })),
    incidents: { d7: by(7 * DAY).length, d30: by(30 * DAY).length, total: inc.length,
      repeat: Object.entries(actors).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ id, name: nameOf(g, id) ?? id, n })),
      recent: [...inc].reverse().slice(0, 10).map((x) => ({ ts: x.ts, guard: GUARDS[x.guard]?.label ?? x.guard, by: nameOf(g, x.by) ?? x.by, note: x.note })) },
  };
}

type Inc = { ts: number; guard: string; by: string; note: string; fp?: { by: string; ts: number; note: string }; evidence?: { ts: number; by: string; url: string; desc: string }[] };
const incId = (x: Inc) => `${x.ts}:${x.by}:${x.guard}`;
/** Full incident history (the bot keeps the last 100), with names resolved. */
export function incidentList(d: D, g: G, m: any) {
  const sec = secCfg(d.store, g.id), rows = (sec.incidents as Inc[]).slice().reverse();
  return {
    canOperate: doomOperator(d.store, g as any, m), guards: Object.entries(GUARDS).map(([k, v]) => ({ key: k, label: v.label })),
    items: rows.map((x) => ({ id: incId(x), ts: x.ts, guard: x.guard, label: GUARDS[x.guard]?.label ?? x.guard, by: x.by, name: nameOf(g, x.by), note: x.note, fp: x.fp ? { ...x.fp, name: nameOf(g, x.fp.by) } : null, evidence: (x.evidence ?? []).map((e) => ({ ...e, name: nameOf(g, e.by) })) })),
  };
}
/** Mark/unmark a false positive or attach https evidence. Same operators as Doomsday; every change is audited. */
export function incidentAction(d: D, g: G, m: any, id: string, kind: string, b: any) {
  if (!doomOperator(d.store, g as any, m)) return { ok: false, error: 'Only the owner or a trusted operator can review incidents.' };
  const sec = secCfg(d.store, g.id), x = (sec.incidents as Inc[]).find((i) => incId(i) === id); if (!x) return { ok: false, error: 'That incident is no longer recorded.' };
  if (kind === 'fp') {
    const note = String(b.note ?? '').trim().slice(0, 200);
    if (b.clear) delete x.fp; else x.fp = { by: m.id, ts: Date.now(), note };
  } else if (kind === 'evidence') {
    const url = String(b.url ?? '').trim(), desc = String(b.description ?? '').trim();
    if (!/^https:\/\/[^\s<>]{4,480}$/.test(url)) return { ok: false, error: 'Evidence must be an https:// link.' };
    if (desc.length > 200) return { ok: false, error: 'The description is at most 200 characters.' };
    x.evidence = x.evidence ?? []; if (x.evidence.length >= 10) return { ok: false, error: 'An incident can hold 10 evidence links.' };
    x.evidence.push({ ts: Date.now(), by: m.id, url, desc });
  } else return { ok: false, error: 'Unknown action.' };
  saveSec(d.store, g.id, sec as any);
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: `incident.${kind}`, phase: 'ok', detail: `${x.guard} ${id} (dashboard)`.slice(0, 180) });
  return { ok: true };
}

/** Ticket operations: live queue with SLA state, and per-staff performance. Listed alphabetically, never ranked by volume. */
export function ticketOps(d: D, g: G, now = Date.now()) {
  const sla = slaOf(d.store, g.id), open = (d.store.entries('ticket') as [string, Ticket][]).filter(([, t]) => t.gid === g.id && !t.closed);
  const done = (d.store.entries('ticketdone', `${g.id}:`) as [string, any][]).map(([, v]) => v), rates = (d.store.entries('ticketRate', `${g.id}:`) as [string, Rating][]).map(([, v]) => v);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), staff: Record<string, { handled: number; first: number[]; resolve: number[]; open: number }> = {};
  const S = (id: string) => (staff[id] ??= { handled: 0, first: [], resolve: [], open: 0 });
  for (const x of done) if (x.claimed) { const s = S(x.claimed); s.handled++; if (x.first && x.first >= x.opened) s.first.push(x.first - x.opened); if (x.closed >= x.opened) s.resolve.push(x.closed - x.opened); }
  for (const [, t] of open) if (t.claimed) S(t.claimed).open++;
  const rs = ratingStats(rates), rated = new Map(rs.staff.map((r) => [r.id, r]));
  const queue = open.map(([ch, t]) => { const s = slaState(t, sla, now); return { stage: stageOf(flowOf(d.store, g.id, t.number), t), ch, n: t.number, type: t.type, priority: t.priority, owner: nameOf(g, t.owner) ?? t.owner, claimed: t.claimed ? nameOf(g, t.claimed) ?? t.claimed : null, created: t.created, replied: !!t.firstReply, sla: s.state, due: s.state === 'off' ? null : t.firstReply ? s.resolveDue : Math.min(s.firstDue, s.resolveDue) }; })
    .sort((a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority) || a.created - b.created);
  const allFirst = done.filter((x) => x.first && x.first >= x.opened).map((x) => x.first - x.opened), allRes = done.filter((x) => x.closed >= x.opened).map((x) => x.closed - x.opened);
  return {
    sla, queue, stages: [...STAGES], moves: movesOf(d.store, g.id),
    totals: { open: open.length, unclaimed: open.filter(([, t]) => !t.claimed).length, overdue: queue.filter((q) => q.sla === 'first_due' || q.sla === 'resolve_due').length, closed: done.length,
      avgFirstMin: allFirst.length ? Math.round(avg(allFirst)! / 60_000) : null, avgResolveHours: allRes.length ? Math.round(avg(allRes)! / 360_000) / 10 : null, rating: rs.n ? { avg: rs.avg, n: rs.n } : null },
    staff: Object.entries(staff).map(([id, s]) => ({ id, name: nameOf(g, id) ?? id, handled: s.handled, open: s.open, avgFirstMin: s.first.length ? Math.round(avg(s.first)! / 60_000) : null, avgResolveHours: s.resolve.length ? Math.round(avg(s.resolve)! / 360_000) / 10 : null, rating: rated.get(id) ? { avg: rated.get(id)!.avg, n: rated.get(id)!.n } : null }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
export function saveTicketSla(d: D, g: G, actor: string, b: any) {
  const num = (o: any) => Object.fromEntries(PRIORITIES.map((p) => [p, Number(o?.[p])])) as Sla['first'];
  const next: Sla = { on: !!b.on, first: num(b.first), resolve: num(b.resolve) }, bad = badSla(next);
  if (bad) return { ok: false, error: bad };
  d.store.set('cfg:ticketsla', g.id, next);
  audit(d.store, d.client, { guildId: g.id, userId: actor, feature: 'tickets.sla', phase: 'ok', detail: `${next.on ? 'on' : 'off'} (dashboard)` });
  return { ok: true };
}

const ticketByNum = (d: D, g: G, n: number) => (d.store.entries('ticket') as [string, Ticket][]).map(([, t]) => t).find((t) => t.gid === g.id && t.number === n);
/** Private staff view of one ticket. Only reachable by dashboard managers; the ticket channel never receives this. */
export function ticketFlow(d: D, g: G, n: number) {
  const t = ticketByNum(d, g, n); if (!t) return { ok: false, error: 'No such ticket.' }; const f = flowOf(d.store, g.id, n), cur = stageOf(f, t);
  return { n, stage: cur, next: cur === 'closed' ? [] : movesOf(d.store, g.id)[cur], notes: f.notes.map((x) => ({ ts: x.ts, by: nameOf(g, x.by) ?? x.by, t: x.t })), log: f.log.slice(-20).map((x) => ({ ts: x.ts, by: nameOf(g, x.by) ?? x.by, from: x.from, to: x.to })) };
}
export function ticketFlowAct(d: D, g: G, actor: string, n: number, kind: string, b: any) {
  const t = ticketByNum(d, g, n); if (!t) return { ok: false, error: 'No such ticket.' };
  const e = kind === 'stage' ? moveTo(d.store, g.id, t, actor, String(b?.stage)) : kind === 'note' ? addTicketNote(d.store, g.id, n, actor, String(b?.text ?? '')) : 'Unknown action.';
  if (e) return { ok: false, error: e }; audit(d.store, d.client, { guildId: g.id, userId: actor, feature: `ticket.${kind}`, phase: 'ok', detail: `#${n} (dashboard)` }); return { ok: true };
}
export function saveTicketFlow(d: D, g: G, actor: string, b: any) { const e = saveMoves(d.store, g.id, b?.moves); if (e) return { ok: false, error: e }; audit(d.store, d.client, { guildId: g.id, userId: actor, feature: 'tickets.workflow', phase: 'ok', detail: 'moves saved (dashboard)' }); return { ok: true }; }

// ── Read-only views of modules that are configured from Discord (honeypot, invites, appeals, suggestions). ──
// Straight from the modules' own records; anonymous suggestions never carry their author.
type Stat = { j: number; l: number; f: number; r: number };
export function honeypotView(d: D, g: G) {
  const cfg = { on: false, action: 'ban', ...(d.store.get('cfg:honeypot', g.id) ?? {}) } as { on: boolean; channel?: string; action: string };
  const chName = cfg.channel ? (g as any).channels?.cache?.get(cfg.channel)?.name ?? null : null;
  const hits = (secCfg(d.store, g.id).incidents as Inc[]).filter((x) => x.guard === 'honeypot').reverse();
  return { on: !!cfg.on, channel: cfg.channel ?? null, channelName: chName, action: cfg.action, quarantineSet: !!secCfg(d.store, g.id).quarantine,
    total: hits.length, recent: hits.slice(0, 25).map((x) => ({ ts: x.ts, by: x.by, name: nameOf(g, x.by), note: x.note })) };
}
export function invitesView(d: D, g: G) {
  const cfg = { on: false, ...(d.store.get('cfg:invites', g.id) ?? {}) } as { on: boolean; log?: string }, st: Record<string, Stat> = d.store.get('invstats', g.id) ?? {};
  const sum = (f: keyof Stat) => Object.values(st).reduce((n, s) => n + (s[f] ?? 0), 0), active = (s: Stat) => Math.max(0, s.j - s.l);
  return { on: !!cfg.on, logChannel: cfg.log ?? null,
    totals: { joins: sum('j'), left: sum('l'), fake: sum('f'), rejoins: sum('r') },
    vanity: st['~v']?.j ?? 0, unknown: st['~u']?.j ?? 0,
    top: Object.entries(st).filter(([id]) => !id.startsWith('~')).sort((a, b) => active(b[1]) - active(a[1]) || b[1].j - a[1].j).slice(0, 25)
      .map(([id, s]) => ({ id, name: nameOf(g, id), joins: s.j, active: active(s), left: s.l, fake: s.f, rejoins: s.r })) };
}
export function appealsList(d: D, g: G) {
  const all = rows<any>(d, 'appeals', g.id).sort((a, b) => b.ts - a.ts), n = (s: string) => all.filter((a) => a.status === s).length;
  return { configured: !!d.store.get('cfg:appeals', g.id)?.channel, counts: { open: n('open'), approved: n('approved'), denied: n('denied') },
    items: all.slice(0, 100).map((a) => ({ n: a.n, type: a.type, status: a.status, ts: a.ts, userId: a.userId, user: nameOf(g, a.userId), reason: String(a.reason ?? '').slice(0, 400), by: a.by ? nameOf(g, a.by) ?? a.by : null, note: a.note ?? null })) };
}
export function suggestionsList(d: D, g: G) {
  const all = rows<any>(d, 'suggestion', g.id).sort((a, b) => b.ts - a.ts), n = (s: string) => all.filter((x) => x.status === s).length;
  return { configured: !!d.store.get('cfg:suggest', g.id)?.channel, counts: { open: n('open'), considering: n('considering'), approved: n('approved'), denied: n('denied') },
    items: all.slice(0, 100).map((s) => ({ n: s.n, text: String(s.text ?? '').slice(0, 400), status: s.status, ts: s.ts, up: s.up?.length ?? 0, down: s.down?.length ?? 0,
      author: s.anon ? null : nameOf(g, s.uid) ?? s.uid, reason: s.reason ?? null, by: s.by ? nameOf(g, s.by) ?? s.by : null })) };
}
