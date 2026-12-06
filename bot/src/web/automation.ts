// Automation Studio, dashboard side. Every function re-checks the editor against Discord (roles they may assign, permissions they hold)
// so the dashboard cannot be used to give automation more power than the person editing it already has.
import { ChannelType, PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { audit } from '../core/audit.ts';
import { checkRole, isDangerous } from '../core/hierarchy.ts';
import { Limiter } from '../core/limiter.ts';
import { ACTION_SPECS, ACTIONS, LEAVES, LIMITS, nextRun, PROVIDES, TEMPLATES, TRIGGERS, VARIABLES, execute, health, validateDef, type Ctx, type Def, type Step, type Workflow } from '../modules/automation/engine.ts';
import { cfgOf, clearJobs, delWf, histOf, launch, pendingJob, performer, saveCfg, saveWf, scheduleNext, serverCtx, wfList, wfOf } from '../modules/automation/index.ts';

type D = { store: any; client?: any }; type G = Guild;
const DAY = 86_400_000, id6 = () => `w${randomUUID().replace(/-/g, '').slice(0, 6)}`, sid = () => Math.random().toString(36).slice(2, 9);
// Manual retries are rare and operator-driven; they use their own limiter, so they cannot consume the live event budget.
const webLimiter = new Limiter();
const deps = (d: D) => ({ store: d.store, client: d.client, limiter: webLimiter }) as any;
const nameOf = (g: G, id?: string) => (id ? g.members.cache.get(id)?.user?.username ?? id : null);

const trigName = (def: Def) => TRIGGERS[def.trigger.type];
/** Everything the editor needs to build forms: no secrets, no per-server data. */
export function catalog() {
  return {
    triggers: Object.entries(TRIGGERS).map(([id, label]) => ({ id, label, provides: PROVIDES[id as keyof typeof TRIGGERS] })),
    actions: ACTIONS.map((id) => ({ id, label: ACTION_SPECS[id].label, needs: ACTION_SPECS[id].needs, fields: ACTION_SPECS[id].fields })),
    conditions: LEAVES, variables: Object.entries(VARIABLES).map(([name, v]) => ({ name, needs: v.needs })),
    templates: TEMPLATES.map((t) => ({ id: t.id, name: t.name, blurb: t.blurb, needs: t.needs, trigger: t.def().trigger.type })), limits: LIMITS,
  };
}
export const templateDef = (id: string) => { const t = TEMPLATES.find((x) => x.id === id); return t ? { ok: true, data: { name: t.name, def: t.def() } } : { ok: false, error: 'Unknown template.' }; };

/** Checks that everything the workflow points at exists, is allowed, and that the editor is entitled to the power it grants. */
export function checkRefs(g: G, m: GuildMember, def: Def): string | null {
  const me = g.members.me; if (!me) return 'The bot member is not available.';
  const chan = (id?: string | number, label = 'channel') => { if (!id) return null; const c: any = g.channels.cache.get(String(id)); return c ? null : `A ${label} used here no longer exists. Pick it again.`; };
  const role = (id: unknown, assign: boolean): string | null => {
    const r = g.roles.cache.get(String(id)); if (!r) return 'A role used here no longer exists. Pick it again.';
    if (!assign) return null;
    if (isDangerous(r)) return `"${r.name}" has dangerous permissions. Automation never assigns roles like that.`;
    return checkRole(g as any, m as any, r as any) ?? null;
  };
  const t = def.trigger, e0 = chan(t.channelId) ?? (t.roleId ? role(t.roleId, false) : null); if (e0) return e0;
  const need = (perm: bigint, why: string) => (m.permissions.has(perm) || m.id === g.ownerId ? null : `You need ${why} yourself to build this action.`);
  const cond = (x: any): string | null => { if (x.items) { for (const i of x.items) { const e = cond(i); if (e) return e; } return null; } if (x.roleId) return role(x.roleId, false); if (x.channelId) return chan(x.channelId); return null; };
  const walk = (steps: Step[]): string | null => {
    for (const s of steps) {
      if (s.kind === 'if') { const e = cond(s.cond) ?? walk(s.then) ?? walk(s.else); if (e) return e; continue; }
      const p = s.p;
      let e: string | null = null;
      if (s.type === 'send_message' || s.type === 'send_embed' || s.type === 'notify_staff') { e = chan(p.channelId); const c: any = g.channels.cache.get(String(p.channelId)); if (!e && !c?.isSendable?.()) e = 'That channel cannot receive messages.'; else if (!e && !c.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) e = `I cannot send messages in #${c.name}.`; if (!e && p.roleId) e = role(p.roleId, false); }
      else if (s.type === 'add_role' || s.type === 'remove_role') e = role(p.roleId, true);
      else if (s.type === 'create_thread') { e = chan(p.channelId); const c: any = p.channelId ? g.channels.cache.get(String(p.channelId)) : null; if (!e && c && c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement) e = 'Threads can only be created in text channels.'; }
      else if (s.type === 'timeout') e = need(P.ModerateMembers, 'the Timeout Members permission');
      else if (s.type === 'create_case') e = need(P.ModerateMembers, 'the Timeout Members permission');
      else if (s.type === 'delete_message') e = need(P.ManageMessages, 'the Manage Messages permission');
      if (e) return e;
    } return null;
  };
  return walk(def.steps);
}

const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const reid = (steps: Step[]): Step[] => steps.map((s) => (s.kind === 'if' ? { ...s, id: sid(), then: reid(s.then), else: reid(s.else) } : { ...s, id: sid() }));
const dirty = (w: Workflow) => !w.live || JSON.stringify(w.live) !== JSON.stringify(w.draft);

export function list(d: D, g: G, now = Date.now()) {
  const runs = histOf(d.store, g.id), cfg = cfgOf(d.store, g.id);
  return {
    on: cfg.on, limits: LIMITS,
    items: wfList(d.store, g.id).sort((a, b) => b.updatedAt - a.updatedAt).map((w) => {
      const mine = runs.filter((r) => r.wf === w.id && !r.dry), last = mine[mine.length - 1], job = pendingJob(d.store, w.id);
      return { id: w.id, name: w.name, status: w.status, trigger: trigName(w.live ?? w.draft), version: w.version, dirty: dirty(w), health: health(mine), runs24h: mine.filter((r) => now - r.ts < DAY).length, lastRun: last ? { ts: last.ts, ok: last.ok } : null, next: job?.at ?? null, updatedAt: w.updatedAt, publishedAt: w.publishedAt ?? null };
    }),
  };
}

export function overview(d: D, g: G, now = Date.now()) {
  const wfs = wfList(d.store, g.id), runs = histOf(d.store, g.id).filter((r) => !r.dry), day = runs.filter((r) => now - r.ts < DAY), ok = day.filter((r) => r.ok);
  return {
    on: cfgOf(d.store, g.id).on, workflows: wfs.length, active: wfs.filter((w) => w.status === 'active').length, drafts: wfs.filter((w) => w.status === 'draft').length, paused: wfs.filter((w) => w.status === 'paused').length,
    runs24h: day.length, ok24h: ok.length, failed24h: day.length - ok.length, avgMs: day.length ? Math.round(day.reduce((a, r) => a + r.ms, 0) / day.length) : null, total: runs.length,
    byWorkflow: wfs.map((w) => ({ id: w.id, name: w.name, status: w.status, health: health(runs.filter((r) => r.wf === w.id)) })),
    recent: runs.slice(-8).reverse().map((r) => ({ id: r.id, wf: r.wf, name: r.name, ts: r.ts, ok: r.ok, ms: r.ms, err: r.err ?? r.steps.find((s) => !s.ok)?.err ?? null })),
    errors: runs.filter((r) => !r.ok).slice(-5).reverse().map((r) => ({ id: r.id, name: r.name, ts: r.ts, err: r.err ?? r.steps.find((s) => !s.ok)?.err ?? 'Failed' })),
  };
}

export const get = (d: D, g: G, id: string) => { const w = wfOf(d.store, g.id, id); return w ? { ...w, dirty: dirty(w) } : { ok: false, error: 'Workflow not found.' }; };

/** Creates or updates the DRAFT. Nothing goes live until Publish, so a half-edited workflow never runs. */
export function save(d: D, g: G, m: GuildMember, b: any) {
  const name = cleanName(b?.name); if (!name || name.length > LIMITS.name) return { ok: false, error: `Give the workflow a name (max ${LIMITS.name} characters).` };
  const def: Def = { trigger: b?.def?.trigger, steps: b?.def?.steps ?? [], vars: b?.def?.vars ?? {} };
  const bad = validateDef(def) ?? checkRefs(g, m, def); if (bad) return { ok: false, error: bad };
  const all = wfList(d.store, g.id); let w = b?.id ? wfOf(d.store, g.id, String(b.id)) : undefined;
  if (b?.id && !w) return { ok: false, error: 'Workflow not found.' };
  if (all.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== w?.id)) return { ok: false, error: 'Another workflow already has that name.' };
  const now = Date.now();
  if (!w) { if (all.length >= LIMITS.workflows) return { ok: false, error: `A server can have ${LIMITS.workflows} workflows.` }; w = { id: id6(), gid: g.id, name, status: 'draft', draft: def, version: 0, createdBy: m.id, createdAt: now, updatedAt: now }; }
  else { w.name = name; w.draft = def; w.updatedAt = now; }
  saveWf(d.store, w); audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'automation.save', phase: 'ok', detail: `${w.name} (${w.id}) draft` });
  return { ok: true, data: { id: w.id } };
}

/** Real, but safe, test: conditions are evaluated and every action is checked, nothing is sent, changed or recorded. Uses the draft. */
export async function test(d: D, g: G, m: GuildMember, id: string, b: any) {
  const w = wfOf(d.store, g.id, id); if (!w) return { ok: false, error: 'Workflow not found.' };
  const def = w.draft, bad = validateDef(def) ?? checkRefs(g, m, def); if (bad) return { ok: false, error: bad };
  const has = new Set(PROVIDES[def.trigger.type]), ch: any = (def.trigger.channelId && g.channels.cache.get(def.trigger.channelId)) || [...g.channels.cache.values()].find((c: any) => c.type === ChannelType.GuildText);
  const ctx: Ctx = { ...serverCtx(g), prev: null,
    ...(has.has('user') ? { user: { id: m.id, name: m.user.username, ageDays: Math.floor((Date.now() - m.user.createdTimestamp) / DAY), roles: [...m.roles.cache.keys()] } } : {}),
    ...(has.has('channel') && ch ? { channel: { id: ch.id, name: ch.name } } : {}),
    ...(has.has('message') ? { message: { id: '0', content: String(b?.sample ?? 'sample message').slice(0, 300) } } : {}),
    ...(has.has('ticket') ? { ticket: { number: 1, type: 'support', priority: ['low', 'normal', 'high', 'urgent'].includes(b?.priority) ? b.priority : 'normal' } } : {}),
    ...(has.has('event') ? { event: { n: 1, title: 'Sample event', going: Math.max(0, Math.min(10_000, Number(b?.count) || 1)) } } : {}),
    ...(has.has('app') ? { app: { id: 1, pos: 'Moderator' } } : {}) };
  const res = await execute(def, ctx, performer(deps(d), g, w, ctx, true));
  return { ok: true, data: { ...res, sample: ctx, note: 'Dry run: nothing was sent, changed or saved. It used the draft and you as the triggering member.' } };
}

/** Publish, pause, resume, delete and duplicate. Publish re-validates everything against the guild as it is now. */
export function act(d: D, g: G, m: GuildMember, id: string, kind: string) {
  const w = wfOf(d.store, g.id, id); if (!w) return { ok: false, error: 'Workflow not found.' };
  const log = (what: string) => audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: `automation.${what}`, phase: 'ok', detail: `${w.name} (${w.id})`.slice(0, 180) }), now = Date.now();
  if (kind === 'delete') { clearJobs(d.store, w.id); delWf(d.store, g.id, w.id); log('delete'); return { ok: true }; }
  if (kind === 'duplicate') {
    const all = wfList(d.store, g.id); if (all.length >= LIMITS.workflows) return { ok: false, error: `A server can have ${LIMITS.workflows} workflows.` };
    let name = `${w.name} (copy)`.slice(0, LIMITS.name); for (let n = 2; all.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${w.name.slice(0, LIMITS.name - 8)} (copy ${n})`;
    const c: Workflow = { id: id6(), gid: g.id, name, status: 'draft', draft: { ...structuredClone(w.draft), steps: reid(structuredClone(w.draft.steps)) }, version: 0, createdBy: m.id, createdAt: now, updatedAt: now };
    saveWf(d.store, c); log('duplicate'); return { ok: true, data: { id: c.id } };
  }
  if (kind === 'pause') { if (w.status !== 'active') return { ok: false, error: 'Only an active workflow can be paused.' }; w.status = 'paused'; w.updatedAt = now; saveWf(d.store, w); clearJobs(d.store, w.id); log('pause'); return { ok: true }; }
  if (kind === 'publish' || kind === 'resume') {
    if (kind === 'resume') { if (!w.live) return { ok: false, error: 'Publish this workflow first.' }; if (w.status === 'active') return { ok: false, error: 'It is already active.' }; }
    const def = kind === 'publish' ? w.draft : w.live!, bad = validateDef(def, now) ?? checkRefs(g, m, def); if (bad) return { ok: false, error: bad };
    if (kind === 'publish') { w.live = structuredClone(w.draft); w.version += 1; w.publishedAt = now; w.publishedBy = m.id; }
    w.status = 'active'; w.updatedAt = now; saveWf(d.store, w); scheduleNext(deps(d), w, now); log(kind); return { ok: true };
  }
  return { ok: false, error: 'Unknown action.' };
}

/** Runs a recorded failed run again with its saved snapshot. Allowed only for active workflows; conditions are evaluated again. */
export async function retry(d: D, g: G, m: GuildMember, runId: string) {
  const run = histOf(d.store, g.id).find((r) => r.id === runId); if (!run || !run.snap) return { ok: false, error: 'That run cannot be retried.' };
  const w = wfOf(d.store, g.id, run.wf); if (!w || w.status !== 'active' || !w.live) return { ok: false, error: 'The workflow is not active.' };
  const r = await launch(deps(d), g, w, w.live, { ...run.snap, now: Date.now(), prev: null }, `retry:${runId}:${Date.now()}`, { retryOf: runId });
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'automation.retry', phase: 'ok', detail: `${w.name} run ${runId}`.slice(0, 180) });
  return r ? { ok: true, data: { ok: r.ok, id: r.id } } : { ok: false, error: 'It was skipped because of a rate limit.' };
}

export function history(d: D, g: G, q: { wf?: string; status?: string; page?: number }) {
  const PAGE = 25, all = histOf(d.store, g.id).filter((r) => !r.dry && (!q.wf || r.wf === q.wf) && (!q.status || (q.status === 'failed' ? !r.ok : r.ok))).reverse();
  const pages = Math.max(1, Math.ceil(all.length / PAGE)), page = Math.min(Math.max(1, Math.floor(q.page ?? 1)), pages);
  return { total: all.length, page, pages, items: all.slice((page - 1) * PAGE, page * PAGE).map((r) => ({ id: r.id, wf: r.wf, name: r.name, trigger: TRIGGERS[r.trigger] ?? r.trigger, ts: r.ts, ms: r.ms, ok: r.ok, retryOf: r.retryOf ?? null, err: r.err ?? null, retryable: !r.ok && !!r.snap, steps: r.steps })) };
}

/** Upcoming scheduled runs, from the persisted jobs, so it shows exactly what the bot will do. */
export function scheduled(d: D, g: G, now = Date.now()) {
  return { items: wfList(d.store, g.id).filter((w) => w.live?.trigger.type === 'schedule').map((w) => {
    const sch = w.live!.trigger.schedule!, job = pendingJob(d.store, w.id), last = histOf(d.store, g.id).filter((r) => r.wf === w.id && !r.dry).pop();
    return { id: w.id, name: w.name, status: w.status, schedule: sch, next: w.status === 'active' ? job?.at ?? nextRun(sch, now) : null, pending: !!job, last: last ? { ts: last.ts, ok: last.ok } : null };
  }) };
}

export const settings = (d: D, g: G) => ({ ...cfgOf(d.store, g.id), channels: [...g.channels.cache.values()].filter((c: any) => c.type === ChannelType.GuildText).map((c: any) => ({ id: c.id, name: c.name })) });
export function saveSettings(d: D, g: G, m: GuildMember, b: any) {
  const cfg = cfgOf(d.store, g.id), ch = String(b?.alertChannel ?? '');
  if (ch && g.channels.cache.get(ch)?.type !== ChannelType.GuildText) return { ok: false, error: 'Pick a text channel for failure alerts.' };
  cfg.on = b?.on === undefined ? cfg.on : !!b.on; cfg.alertChannel = ch || undefined; saveCfg(d.store, g.id, cfg);
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'automation.settings', phase: 'ok', detail: `${cfg.on ? 'on' : 'off'}${cfg.alertChannel ? ' alerts' : ''}` });
  return { ok: true };
}
