// AUTOMATION STUDIO, Discord side: listens to gateway and ECLIPSE events, runs published workflows through engine.ts and records every run.
// Safe by construction: bots never trigger workflows, automation-made role changes never re-trigger, dangerous roles are never assigned,
// every run is rate limited, de-duplicated and capped, and all mentions are suppressed except the trigger member and an explicitly chosen role.
import { ChannelType, EmbedBuilder, PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { audit } from '../../core/audit.ts';
import { bus, type EclipseEvent } from '../../core/bus.ts';
import { isDangerous } from '../../core/hierarchy.ts';
import { schedule, type Job } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR } from '../../ui/theme.ts';
import { addCase } from '../util.ts';
import { execute, health, LIMITS, nextRun, triggerMatches, type Ctx, type Def, type Perform, type RunRec, type TriggerType, type Workflow } from './engine.ts';

type S = Deps['store'];
export interface AutoCfg { on: boolean; alertChannel?: string }

// ── storage ──────────────────────────────────────────────────────────────────
const key = (gid: string, id: string) => `${gid}:${id}`;
export const wfOf = (s: S, gid: string, id: string) => s.get<Workflow>('wf', key(gid, id));
export const wfList = (s: S, gid: string) => s.entries<Workflow>('wf', `${gid}:`).map(([, v]) => v);
const cache = new Map<string, { at: number; list: Workflow[] }>();
export const invalidate = (gid: string) => void cache.delete(gid);
export const saveWf = (s: S, w: Workflow) => { s.set('wf', key(w.gid, w.id), w); invalidate(w.gid); };
export const delWf = (s: S, gid: string, id: string) => { s.del('wf', key(gid, id)); invalidate(gid); };
export const cfgOf = (s: S, gid: string): AutoCfg => ({ on: true, ...(s.get<AutoCfg>('cfg:automation', gid) ?? {}) });
export const saveCfg = (s: S, gid: string, c: AutoCfg) => s.set('cfg:automation', gid, c);
export const histOf = (s: S, gid: string): RunRec[] => s.get<{ runs: RunRec[] }>('wfhist', gid)?.runs ?? [];
export const record = (s: S, gid: string, r: RunRec) => s.upd<{ runs: RunRec[] }>('wfhist', gid, () => ({ runs: [] }), (v) => { v.runs.push(r); if (v.runs.length > LIMITS.history) v.runs.splice(0, v.runs.length - LIMITS.history); });
const activeOf = (s: S, gid: string) => {
  const c = cache.get(gid); if (c && Date.now() - c.at < 30_000) return c.list;
  const list = wfList(s, gid).filter((w) => w.status === 'active' && w.live); cache.set(gid, { at: Date.now(), list }); return list;
};

// ── guards against loops and floods ─────────────────────────────────────────────
const marks = new Map<string, number>(), seen = new Map<string, number>(), inflight = new Map<string, number>(), throttleNote = new Map<string, number>(), alerted = new Map<string, number>();
const sweep = (m: Map<string, number>, ttl: number) => { if (m.size < 500) return; const t = Date.now(); for (const [k, v] of m) if (t - v > ttl) m.delete(k); };
/** Automation's own role changes are marked so the resulting gateway event does not start another workflow. */
const mark = (k: string) => { sweep(marks, 15_000); marks.set(k, Date.now()); };
const marked = (k: string) => Date.now() - (marks.get(k) ?? 0) < 15_000;
const MISSED_MS = 10 * 60_000;

// ── context ──────────────────────────────────────────────────────────────────
export const serverCtx = (g: Guild): Ctx => ({ server: { id: g.id, name: g.name, members: g.memberCount }, now: Date.now(), prev: null });
const userCtx = (m: GuildMember) => ({ id: m.id, name: m.user.username, ageDays: Math.floor((Date.now() - m.user.createdTimestamp) / 86_400_000), roles: [...m.roles.cache.keys()] });
const emojiOf = (e: { id: string | null; name: string | null }) => (e.id ? `<:${e.name}:${e.id}>` : e.name ?? '');
const memberOf = async (g: Guild, id: string) => g.members.cache.get(id) ?? (await g.members.fetch(id).catch(() => null));

// ── performing actions ─────────────────────────────────────────────────────────
/** `dry` checks everything a real run would check, then reports instead of acting. */
export const performer = (d: Deps, g: Guild, w: Pick<Workflow, 'id' | 'name'>, ctx: Ctx, dry: boolean): Perform => async (a, say) => {
  const p = a.p, why = `ECLIPSE Automation: ${w.name}`.slice(0, 100), me = g.members.me; if (!me) throw new Error('Bot member is not available.');
  const chan = (id: unknown): any => { const c: any = id ? g.channels.cache.get(String(id)) : null; if (!c) throw new Error('Channel not found. It may have been deleted.'); return c; };
  const sendable = (id: unknown) => { const c = chan(id); if (!c.isSendable?.()) throw new Error('That channel cannot receive messages.'); if (!c.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) throw new Error(`I cannot send messages in #${c.name}.`); return c; };
  const member = async () => { if (!ctx.user) throw new Error('This trigger has no member.'); const m = await memberOf(g, ctx.user.id); if (!m) throw new Error('That member is no longer in the server.'); return m; };
  const roleFor = (id: unknown) => {
    const r = id ? g.roles.cache.get(String(id)) : null; if (!r) throw new Error('Role not found. It may have been deleted.');
    if (r.managed || r.id === g.id) throw new Error('Managed roles and @everyone cannot be assigned.');
    if (isDangerous(r)) throw new Error(`"${r.name}" has dangerous permissions. Automation never assigns those.`);
    if (me.roles.highest.position <= r.position) throw new Error(`"${r.name}" is above my highest role.`);
    return r;
  };
  const mentions = { parse: [] as never[], users: ctx.user ? [ctx.user.id] : [] };
  const post = async (id: unknown, payload: any, label: string) => { const c = sendable(id); if (dry) return `Would post in #${c.name}: ${label}`; await c.send(payload); return `Posted in #${c.name}`; };
  switch (a.type) {
    case 'send_message': { const t = say(String(p.content)).slice(0, 2000); return post(p.channelId, { content: t, allowedMentions: mentions }, t.slice(0, 120)); }
    case 'send_embed': {
      const em = new EmbedBuilder().setColor(p.color ? parseInt(String(p.color).replace('#', ''), 16) : COLOR.brand).setDescription(say(String(p.content)).slice(0, 2000) || ' ').setFooter({ text: 'ECLIPSE Automation' });
      if (p.title) em.setTitle(say(String(p.title)).slice(0, 256)); return post(p.channelId, { embeds: [em], allowedMentions: mentions }, (em.data.title ?? em.data.description ?? '').slice(0, 120));
    }
    case 'notify_staff': {
      const role = p.roleId ? g.roles.cache.get(String(p.roleId)) : null; if (p.roleId && !role) throw new Error('The role to ping no longer exists.');
      const t = `${role ? `<@&${role.id}> ` : ''}${say(String(p.content))}`.slice(0, 2000); return post(p.channelId, { content: t, allowedMentions: { ...mentions, roles: role ? [role.id] : [] } }, t.slice(0, 120));
    }
    case 'send_dm': {
      const m = await member(), t = say(String(p.content)).slice(0, 1800); if (dry) return `Would DM ${m.user.username}: ${t.slice(0, 120)}`;
      await m.send({ content: t, allowedMentions: { parse: [] } }).catch(() => { throw new Error('The member has direct messages closed.'); }); return `DM sent to ${m.user.username}`;
    }
    case 'add_role': case 'remove_role': {
      const m = await member(), r = roleFor(p.roleId), add = a.type === 'add_role';
      if (add === m.roles.cache.has(r.id)) return add ? `${m.user.username} already has ${r.name}` : `${m.user.username} does not have ${r.name}`;
      if (dry) return `Would ${add ? 'give' : 'remove'} ${r.name} ${add ? 'to' : 'from'} ${m.user.username}`;
      mark(`role:${g.id}:${m.id}:${r.id}`); await (add ? m.roles.add(r, why) : m.roles.remove(r, why)); return `${add ? 'Gave' : 'Removed'} ${r.name}`;
    }
    case 'add_reaction': case 'delete_message': {
      if (!ctx.channel || !ctx.message) throw new Error('This trigger has no message.'); const c = chan(ctx.channel.id); if (dry) return a.type === 'delete_message' ? 'Would delete the message' : `Would react ${p.emoji}`;
      const msg = await c.messages.fetch(ctx.message.id).catch(() => null); if (!msg) throw new Error('The message no longer exists.');
      if (a.type === 'delete_message') { if (!msg.deletable) throw new Error('I cannot delete that message.'); await msg.delete(); return 'Message deleted'; }
      await msg.react(String(p.emoji)).catch(() => { throw new Error('I could not add that reaction (unknown emoji or missing permission).'); }); return `Reacted ${p.emoji}`;
    }
    case 'create_thread': {
      const c = chan(p.channelId || ctx.channel?.id); if (c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement) throw new Error('Threads can only be created in text channels.');
      const name = say(String(p.name)).slice(0, 100) || 'thread'; if (dry) return `Would create thread "${name}" in #${c.name}`;
      await c.threads.create({ name, autoArchiveDuration: 1440, reason: why }).catch(() => { throw new Error('I could not create the thread. Check Create Public Threads.'); }); return `Created thread "${name}"`;
    }
    case 'timeout': {
      const m = await member(), min = Number(p.minutes); if (!m.moderatable) throw new Error('I cannot time out this member (role hierarchy or permissions).');
      if (dry) return `Would time out ${m.user.username} for ${min} min`; await m.timeout(min * 60_000, say(String(p.reason ?? '')).slice(0, 200) || why); return `Timed out ${m.user.username} for ${min} min`;
    }
    case 'create_case': {
      if (!ctx.user) throw new Error('This trigger has no member.'); const reason = say(String(p.reason)).slice(0, 300);
      if (dry) return `Would record a ${p.type} case: ${reason.slice(0, 100)}`; const c = addCase(d.store, g.id, String(p.type), ctx.user.id, 'automation', reason); return `Recorded case #${c.n}`;
    }
    default: throw new Error('Unknown action.');
  }
};

// ── running ─────────────────────────────────────────────────────────────────
async function alertFailure(d: Deps, g: Guild, w: Workflow, r: RunRec) {
  const cfg = cfgOf(d.store, g.id), ch: any = cfg.alertChannel ? g.channels.cache.get(cfg.alertChannel) : null; if (!ch?.isSendable?.()) return;
  if (Date.now() - (alerted.get(w.id) ?? 0) < 10 * 60_000) return; alerted.set(w.id, Date.now());
  const bad = r.steps.filter((s) => !s.ok).slice(0, 3).map((s) => `• ${s.label}: ${s.err ?? 'failed'}`).join('\n') || r.err || 'See the run history.';
  await ch.send({ embeds: [new EmbedBuilder().setColor(COLOR.warn).setTitle(`⚠️ Automation failed · ${w.name}`.slice(0, 256)).setDescription(bad.slice(0, 1500)).setFooter({ text: 'ECLIPSE Automation · alerts are limited to one per workflow every 10 minutes' })], allowedMentions: { parse: [] } }).catch(() => {});
}

export async function launch(d: Deps, g: Guild, w: Workflow, def: Def, ctx: Ctx, eventKey: string, opt: { retryOf?: string } = {}): Promise<RunRec | null> {
  const now = Date.now(), dk = `${w.id}:${eventKey}`;
  if (now - (seen.get(dk) ?? 0) < 60_000) return null; sweep(seen, 60_000); seen.set(dk, now);
  const mk = (over: Partial<RunRec>): RunRec => ({ id: randomUUID().slice(0, 8), wf: w.id, name: w.name, trigger: def.trigger.type, ts: now, ms: 0, ok: false, steps: [], ...over });
  if (!d.limiter.bucket(`wf:g:${g.id}`, LIMITS.runsPerMinuteGuild, 60_000) || !d.limiter.bucket(`wf:w:${w.id}`, LIMITS.runsPerMinuteWorkflow, 60_000)) {
    if (now - (throttleNote.get(w.id) ?? 0) < 60_000) return null; throttleNote.set(w.id, now);
    const r = mk({ err: 'Rate limit: too many runs in a minute. Further runs are skipped until it eases.' }); record(d.store, g.id, r); return r;
  }
  if ((inflight.get(w.id) ?? 0) >= LIMITS.inflight) return null;
  inflight.set(w.id, (inflight.get(w.id) ?? 0) + 1);
  try {
    const res = await execute(def, ctx, performer(d, g, w, ctx, false));
    const snap: Ctx = { ...ctx, message: ctx.message ? { id: ctx.message.id, content: ctx.message.content.slice(0, 300) } : undefined };
    const r = mk({ ok: res.ok, ms: res.ms, steps: res.steps, retryOf: opt.retryOf, snap });
    record(d.store, g.id, r);
    audit(d.store, d.client as any, { guildId: g.id, userId: ctx.user?.id ?? 'automation', feature: 'automation.run', phase: res.ok ? 'ok' : 'fail', detail: `${w.name} (${def.trigger.type}) ${res.steps.filter((s) => !s.ok).map((s) => s.err).join('; ')}`.slice(0, 180) });
    if (!res.ok) void alertFailure(d, g, w, r); return r;
  } finally { inflight.set(w.id, Math.max(0, (inflight.get(w.id) ?? 1) - 1)); }
}

async function dispatch(d: Deps, g: Guild, ev: { type: TriggerType; channelId?: string; roleId?: string; emoji?: string; key: string; ctx: Ctx }) {
  if (!cfgOf(d.store, g.id).on) return;
  for (const w of activeOf(d.store, g.id)) { const def = w.live!; if (triggerMatches(def.trigger, ev)) void launch(d, g, w, def, ev.ctx, ev.key).catch((e) => console.error('[automation]', w.id, e)); }
}
const hasListeners = (d: Deps, gid: string) => activeOf(d.store, gid).length > 0;

// ── schedules ───────────────────────────────────────────────────────────────
export function clearJobs(s: S, wfId: string) { for (const [id, j] of s.entries<Job>('jobs')) if (j.module === 'automation' && j.kind === 'wfrun' && j.data?.id === wfId) s.del('jobs', id); }
export const pendingJob = (s: S, wfId: string) => s.entries<Job>('jobs').map(([, j]) => j).find((j) => j.module === 'automation' && j.kind === 'wfrun' && j.data?.id === wfId);
/** Replaces any pending job with exactly one for the next slot, so a restart or a double publish never doubles runs. */
export function scheduleNext(d: Deps, w: Workflow, after = Date.now()) {
  clearJobs(d.store, w.id); const sch = w.live?.trigger.schedule;
  if (w.status !== 'active' || w.live?.trigger.type !== 'schedule' || !sch) return null;
  const at = nextRun(sch, after); if (at === null) return null;
  return schedule(d, { at, kind: 'wfrun', module: 'automation', guildId: w.gid, data: { id: w.id, v: w.version, at } });
}
export const jobs: Module['jobs'] = {
  async wfrun(job, d) {
    const { id, v, at } = job.data as { id: string; v: number; at: number }, g = d.client.guilds.cache.get(job.guildId), w = wfOf(d.store, job.guildId, id);
    if (!g || !w || w.status !== 'active' || !w.live || w.version !== v) return;
    if (Date.now() - at <= MISSED_MS) await launch(d, g, w, w.live, serverCtx(g), `sched:${at}`);
    else record(d.store, g.id, { id: randomUUID().slice(0, 8), wf: w.id, name: w.name, trigger: 'schedule', ts: Date.now(), ms: 0, ok: false, steps: [], err: 'Missed: the bot was offline at the scheduled time, so this run was skipped.' });
    const fresh = wfOf(d.store, g.id, id); if (!fresh) return;
    if (!scheduleNext(d, fresh, Math.max(Date.now(), at)) && fresh.live?.trigger.schedule?.kind === 'once') { fresh.status = 'paused'; fresh.updatedAt = Date.now(); saveWf(d.store, fresh); }
  },
};

// ── gateway and ECLIPSE events ──────────────────────────────────────────────
export const hook: Module['hook'] = (d) => {
  const c = d.client, on = (fn: () => Promise<void> | void) => void Promise.resolve(fn()).catch((e) => console.error('[automation]', e));
  c.on('guildMemberAdd', (m) => on(() => { if (m.user.bot || !hasListeners(d, m.guild.id)) return; return dispatch(d, m.guild, { type: 'member_join', key: `join:${m.id}:${m.joinedTimestamp}`, ctx: { ...serverCtx(m.guild), user: userCtx(m) } }); }));
  c.on('guildMemberRemove', (m) => on(() => { if (m.user.bot || !hasListeners(d, m.guild.id)) return; return dispatch(d, m.guild, { type: 'member_leave', key: `leave:${m.id}:${Math.floor(Date.now() / 5000)}`, ctx: { ...serverCtx(m.guild), user: userCtx(m as GuildMember) } }); }));
  const msgCtx = async (m: any, g: Guild): Promise<Ctx | null> => {
    if (!m.author || m.author.bot || m.system) return null; const mem = m.member ?? (await memberOf(g, m.author.id)); if (!mem) return null;
    return { ...serverCtx(g), user: userCtx(mem), channel: { id: m.channelId, name: m.channel?.name ?? '' }, message: { id: m.id, content: String(m.content ?? '').slice(0, 1000) } };
  };
  c.on('messageCreate', (m) => on(async () => { if (!m.guild || !hasListeners(d, m.guild.id)) return; const ctx = await msgCtx(m, m.guild); if (ctx) await dispatch(d, m.guild, { type: 'message_create', channelId: m.channelId, key: `msg:${m.id}`, ctx }); }));
  c.on('messageUpdate', (_o, n) => on(async () => { if (!n.guild || n.partial || n.content == null || !hasListeners(d, n.guild.id)) return; const ctx = await msgCtx(n, n.guild); if (ctx) await dispatch(d, n.guild, { type: 'message_edit', channelId: n.channelId, key: `edit:${n.id}:${n.editedTimestamp}`, ctx }); }));
  c.on('messageDelete', (m) => on(() => { if (!m.guild || m.author?.bot || !hasListeners(d, m.guild.id)) return; return dispatch(d, m.guild, { type: 'message_delete', channelId: m.channelId, key: `del:${m.id}`, ctx: { ...serverCtx(m.guild), channel: { id: m.channelId, name: (m.channel as any)?.name ?? '' }, message: { id: m.id, content: String(m.content ?? '').slice(0, 1000) } } }); }));
  const react = (type: 'reaction_add' | 'reaction_remove') => (r: any, u: any) => on(async () => {
    const g: Guild | null = r.message?.guild ?? null; if (!g || u.bot || !hasListeners(d, g.id)) return; const mem = await memberOf(g, u.id); if (!mem) return;
    const ch: any = g.channels.cache.get(r.message.channelId); const emoji = emojiOf(r.emoji);
    await dispatch(d, g, { type, channelId: r.message.channelId, emoji, key: `${type}:${r.message.id}:${u.id}:${emoji}:${Math.floor(Date.now() / 3000)}`, ctx: { ...serverCtx(g), user: userCtx(mem), channel: { id: r.message.channelId, name: ch?.name ?? '' }, message: { id: r.message.id, content: String(r.message.content ?? '').slice(0, 1000) } } });
  });
  c.on('messageReactionAdd', react('reaction_add')); c.on('messageReactionRemove', react('reaction_remove'));
  c.on('guildMemberUpdate', (o, n) => on(async () => {
    if (o.partial || n.user.bot || !hasListeners(d, n.guild.id)) return;
    const diff = (a: GuildMember, b: GuildMember) => [...a.roles.cache.keys()].filter((id) => !b.roles.cache.has(id));
    for (const [type, ids] of [['role_added', diff(n, o)], ['role_removed', diff(o, n)]] as const) for (const roleId of ids) {
      if (marked(`role:${n.guild.id}:${n.id}:${roleId}`)) continue; // our own change: do not chain workflows
      await dispatch(d, n.guild, { type, roleId, key: `${type}:${n.id}:${roleId}:${Math.floor(Date.now() / 3000)}`, ctx: { ...serverCtx(n.guild), user: userCtx(n) } });
    }
  }));
  bus.on('eclipse', (e: EclipseEvent) => on(async () => {
    const g = d.client.guilds.cache.get(e.gid); if (!g || !hasListeners(d, g.id)) return; const mem = await memberOf(g, e.uid); if (!mem || mem.user.bot) return;
    const ch: any = e.channelId ? g.channels.cache.get(e.channelId) : null, ctx: Ctx = { ...serverCtx(g), user: userCtx(mem), ...(ch ? { channel: { id: ch.id, name: ch.name } } : {}), ticket: e.ticket, event: e.event ? { n: e.event.n, title: e.event.title, going: e.event.going } : undefined, app: e.app };
    const type = ({ ticket_open: 'ticket_open', ticket_close: 'ticket_close', app_submitted: 'app_submitted', event_register: 'event_register' } as const)[e.type];
    await dispatch(d, g, { type, channelId: ch?.id, key: `${e.type}:${e.key}`, ctx });
  }));
  // Rebuild any schedule whose pending job is missing (crash mid-run, restored backup). scheduleNext keeps exactly one job per workflow.
  const repair = () => { for (const [, w] of d.store.entries<Workflow>('wf')) if (w.status === 'active' && w.live?.trigger.type === 'schedule' && !pendingJob(d.store, w.id)) scheduleNext(d, w); };
  setTimeout(repair, 20_000).unref(); setInterval(repair, 10 * 60_000).unref();
};

// ── slash commands ──────────────────────────────────────────────────────────
const find = (s: S, gid: string, ref: string) => wfList(s, gid).find((w) => w.id === ref.trim() || w.name.toLowerCase() === ref.trim().toLowerCase());
export const H: Record<string, Handler> = {
  async 'automation.list'(c) {
    const list = wfList(c.store, c.guild.id), runs = histOf(c.store, c.guild.id); if (!list.length) return 'No workflows yet. Build one in the dashboard: Automation → Automation Studio.';
    return `**Automation Studio** · ${cfgOf(c.store, c.guild.id).on ? 'on' : '⏸️ switched off'}\n${list.slice(0, 20).map((w) => `> \`${w.id}\` **${w.name}** · ${w.status} · ${w.live ? w.live.trigger.type : 'never published'} · ${health(runs.filter((r) => r.wf === w.id))}`).join('\n')}`;
  },
  async 'automation.pause'(c) {
    const w = find(c.store, c.guild.id, String(c.a.workflow)); if (!w) return '⚠️ No workflow with that name or id. Use /automation list.'; if (w.status !== 'active') return `Already ${w.status}.`;
    w.status = 'paused'; w.updatedAt = Date.now(); saveWf(c.store, w); clearJobs(c.store, w.id); audit(c.store, c.client as any, { guildId: c.guild.id, userId: c.actor.id, feature: 'automation.pause', phase: 'ok', detail: w.name }); return `⏸️ Paused **${w.name}**.`;
  },
  async 'automation.resume'(c) {
    const w = find(c.store, c.guild.id, String(c.a.workflow)); if (!w) return '⚠️ No workflow with that name or id. Use /automation list.'; if (!w.live) return '⚠️ This workflow was never published. Publish it in the dashboard first.'; if (w.status === 'active') return 'Already active.';
    w.status = 'active'; w.updatedAt = Date.now(); saveWf(c.store, w); scheduleNext(c as any, w); audit(c.store, c.client as any, { guildId: c.guild.id, userId: c.actor.id, feature: 'automation.resume', phase: 'ok', detail: w.name }); return `▶️ Resumed **${w.name}**.`;
  },
  async 'automation.history'(c) {
    const runs = histOf(c.store, c.guild.id).filter((r) => !r.dry).slice(-10).reverse(); if (!runs.length) return 'No runs recorded yet.';
    return runs.map((r) => `> <t:${Math.floor(r.ts / 1000)}:R> ${r.ok ? '✅' : '❌'} **${r.name}** · ${r.ms} ms${r.err ? ` · ${r.err}` : r.steps.find((s) => !s.ok) ? ` · ${r.steps.find((s) => !s.ok)!.err}` : ''}`).join('\n');
  },
  async 'automation.switch'(c) {
    const cfg = cfgOf(c.store, c.guild.id); cfg.on = !!c.a.enabled; saveCfg(c.store, c.guild.id, cfg); audit(c.store, c.client as any, { guildId: c.guild.id, userId: c.actor.id, feature: 'automation.switch', phase: 'ok', detail: cfg.on ? 'on' : 'off' });
    return cfg.on ? '▶️ Automation is on. Published workflows will run.' : '⏸️ Automation is switched off. No workflow will run until you turn it back on.';
  },
};
