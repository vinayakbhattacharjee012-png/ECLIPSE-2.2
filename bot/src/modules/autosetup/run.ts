// Executes a setup plan against Discord. Every step is confirmed by what Discord actually returns before it is marked done.
// One run per server at a time; every step is journaled so progress can be watched, cancelled, and (where safe) rolled back.
import { ChannelType, OverwriteType, PermissionFlagsBits as P, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import type { Lite } from '../../core/types.ts';
import { applyBind, hasMap, revertBind, type BindResult } from './bind.ts';
import { buildPlan, type Item, type Plan, type Snap, type SnapChannel } from './plan.ts';
import { BASE, CATEGORIES, presetOf, type Spec } from './presets.ts';

export type StepStatus = 'pending' | 'created' | 'reused' | 'set' | 'kept' | 'failed' | 'skipped' | 'rolled_back' | 'kept_on_rollback';
export interface Step { id: string; module: string; kind: Item['kind']; name: string; status: StepStatus; rid?: string; note?: string; bind?: BindResult }
export type RunStatus = 'running' | 'done' | 'partial' | 'cancelled' | 'failed' | 'rolled_back';
export interface Run { id: string; gid: string; by: string; preset: string; modules: string[]; started: number; finished?: number; status: RunStatus; cancel?: boolean; steps: Step[]; rolledBack?: number }

const COL = 'autosetup:run';
const runs = (s: Lite['store'], gid: string): Run[] => s.entries<Run>(COL, `${gid}:`).map(([, r]) => r).sort((a, b) => b.started - a.started);
export const historyOf = (s: Lite['store'], gid: string) => runs(s, gid).slice(0, 25);
export const runOf = (s: Lite['store'], gid: string, id: string) => s.get<Run>(COL, `${gid}:${id}`) ?? null;
const save = (s: Lite['store'], r: Run) => s.set(COL, `${r.gid}:${r.id}`, r);
const active = new Set<string>();
export const isRunning = (gid: string) => active.has(gid);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function snapshot(d: Lite, g: Guild): Snap {
  const me = g.members.me, has = (f: bigint) => !!me?.permissions.has(f);
  const type = (c: any): SnapChannel['type'] => c.type === ChannelType.GuildCategory ? 'category' : c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? 'voice' : c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement ? 'text' : 'other';
  return {
    guildId: g.id, name: g.name, memberCount: g.memberCount, ownerId: g.ownerId, icon: (g as any).iconURL?.({ size: 128 }) ?? null, boosts: (g as any).premiumSubscriptionCount ?? 0,
    channels: [...g.channels.cache.values()].map((c: any) => ({ id: c.id, name: c.name, type: type(c), parent: c.parentId ?? undefined })),
    roles: [...g.roles.cache.values()].map((r: any) => ({ id: r.id, name: r.name, managed: !!r.managed, position: r.position })),
    bot: { admin: has(P.Administrator), manageChannels: has(P.ManageChannels), manageRoles: has(P.ManageRoles), viewChannel: has(P.ViewChannel), sendMessages: has(P.SendMessages), topRole: me?.roles.highest.position ?? 0 },
    has: hasMap(d.store, g.id),
  };
}
export const planFor = (d: Lite, g: Guild, preset: string, modules?: string[]): Plan => buildPlan(snapshot(d, g), preset, modules);

/** Transient failures (timeouts, 5xx, rate limits) are retried with backoff; permission and validation errors are not. */
export async function withRetry<T>(fn: () => Promise<T>, o: { tries?: number; wait?: (ms: number) => Promise<void> } = {}): Promise<T> {
  const tries = o.tries ?? 3, wait = o.wait ?? sleep; let last: any;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e: any) {
      last = e; const status = Number(e?.status ?? e?.httpStatus ?? 0), transient = status === 429 || status >= 500 || ['ETIMEDOUT', 'ECONNRESET', 'UND_ERR_CONNECT_TIMEOUT'].includes(e?.code) || /timeout|rate limit/i.test(String(e?.message));
      if (!transient || i === tries - 1) throw e; await wait(400 * 2 ** i);
    }
  }
  throw last;
}
const reason = (e: any) => String(e?.rawError?.message ?? e?.message ?? e).slice(0, 200);

const specOf = (id: string): Spec | undefined => [...BASE, ...CATEGORIES, ...(presetOf('general')?.extra ?? []), ...['gaming', 'community', 'developer', 'support', 'creator'].flatMap((p) => presetOf(p)?.extra ?? [])].find((s) => s.id === id);

/** Validates, then starts a run in the background. Refuses a second run for the same server. */
export function startRun(d: Lite, g: Guild, by: string, preset: string, modules: string[] | undefined, o: { wait?: (ms: number) => Promise<void> } = {}): { ok: true; id: string; done: Promise<Run> } | { ok: false; error: string } {
  if (!presetOf(preset)) return { ok: false, error: 'Unknown preset.' };
  if (active.has(g.id)) return { ok: false, error: 'A setup is already running for this server.' };
  const plan = planFor(d, g, preset, modules);   // always rebuilt from the live server; a stale preview is never trusted
  if (plan.blockers.length && plan.summary.create) return { ok: false, error: `Setup cannot start: ${plan.blockers[0]}` };
  if (!plan.canRun) return { ok: false, error: 'Nothing needs to be created or configured. Your server already has these.' };
  const id = Math.random().toString(36).slice(2, 8), run: Run = { id, gid: g.id, by, preset, modules: plan.modules, started: Date.now(), status: 'running',
    steps: plan.items.map((i) => ({ id: i.id, module: i.module, kind: i.kind, name: i.name, status: i.status === 'blocked' ? 'skipped' : 'pending', ...(i.status === 'blocked' ? { note: i.reason } : {}) })) };
  save(d.store, run); active.add(g.id);
  audit(d.store, d.client as any, { guildId: g.id, userId: by, feature: 'autosetup.start', phase: 'ok', detail: `${preset}: ${plan.summary.create} to create, ${plan.summary.set} to configure` });
  const done = execute(d, g, run, plan, o.wait).finally(() => active.delete(g.id));
  return { ok: true, id, done };
}

async function execute(d: Lite, g: Guild, run: Run, plan: Plan, wait?: (ms: number) => Promise<void>): Promise<Run> {
  const ids: Record<string, string> = {}; let failed = 0;
  const step = (id: string) => run.steps.find((s) => s.id === id)!, tick = () => save(d.store, run);
  const everyone = g.roles.everyone?.id ?? g.id, me = g.members.me;
  const order = [...plan.items.filter((i) => i.kind === 'role'), ...plan.items.filter((i) => i.kind === 'category'), ...plan.items.filter((i) => i.kind === 'text' || i.kind === 'voice'), ...plan.items.filter((i) => i.kind === 'config')];
  for (const item of order) {
    const st = step(item.id);
    if (d.store.get<Run>(COL, `${run.gid}:${run.id}`)?.cancel) { run.status = 'cancelled'; for (const s of run.steps) if (s.status === 'pending') { s.status = 'skipped'; s.note = 'Cancelled before this step.'; } break; }
    if (st.status === 'skipped') continue;
    try {
      if (item.status === 'exists') { st.status = 'reused'; st.rid = item.existingId; ids[item.id] = item.existingId!; st.note = item.warn ?? 'Already existed; reused.'; tick(); continue; }
      if (item.status === 'kept') { st.status = 'kept'; st.note = item.reason; tick(); continue; }
      if (item.kind === 'config') {
        const r = applyBind(d.store, g.id, item.module, ids);
        if ('skipped' in r) { st.status = 'kept'; st.note = r.skipped; } else { st.status = 'set'; st.bind = r; st.note = 'Saved and read back.'; }
        tick(); continue;
      }
      const spec = specOf(item.id)!, made: any = await withRetry<any>(() => item.kind === 'role'
        ? g.roles.create({ name: item.name, permissions: [], mentionable: false, reason: `ECLIPSE Auto Setup (${run.preset})` })
        : g.channels.create({ name: item.name, type: item.kind === 'category' ? ChannelType.GuildCategory : item.kind === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText, topic: item.kind === 'text' ? spec.topic : undefined,
            parent: item.parent ? ids[item.parent] : undefined, reason: `ECLIPSE Auto Setup (${run.preset})`,
            permissionOverwrites: item.private ? [{ id: everyone, type: OverwriteType.Role, deny: [P.ViewChannel] }, ...(me ? [{ id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageChannels] }] : []),
              ...(['staff.mod', 'staff.staff'].filter((k) => ids[k]).map((k) => ({ id: ids[k], type: OverwriteType.Role, allow: [P.ViewChannel, P.SendMessages] })))] : undefined }), { wait });
      const confirmed = made?.id && (item.kind === 'role' ? (g.roles.cache.get(made.id) ?? await g.roles.fetch(made.id).catch(() => null)) : (g.channels.cache.get(made.id) ?? await g.channels.fetch(made.id).catch(() => null)));
      if (!confirmed) throw new Error('Discord did not confirm the new item.');
      st.status = 'created'; st.rid = made.id; ids[item.id] = made.id; tick();
    } catch (e) { failed++; st.status = 'failed'; st.note = reason(e); tick(); audit(d.store, d.client as any, { guildId: g.id, userId: run.by, feature: 'autosetup.step', phase: 'fail', detail: `${item.name}: ${st.note}` }); }
  }
  if (run.status === 'running') run.status = failed ? (run.steps.some((s) => s.status === 'created' || s.status === 'set') ? 'partial' : 'failed') : 'done';
  run.finished = Date.now(); save(d.store, run);
  audit(d.store, d.client as any, { guildId: g.id, userId: run.by, feature: 'autosetup.finish', phase: run.status === 'done' ? 'ok' : 'fail', detail: `${run.status}: ${run.steps.filter((s) => s.status === 'created').length} created, ${run.steps.filter((s) => s.status === 'set').length} configured, ${failed} failed` });
  return run;
}

/** Stops after the step in progress. Already-created items stay (use rollback to undo them). */
export function cancelRun(d: Lite, gid: string, id: string): boolean { const r = runOf(d.store, gid, id); if (!r || r.status !== 'running') return false; r.cancel = true; save(d.store, r); return true; }

/** Undoes only what this run created or configured, and only where that is safe: untouched settings, empty channels, memberless roles. */
export async function rollback(d: Lite, g: Guild, id: string, by: string): Promise<{ ok: true; undone: number; kept: number; run: Run } | { ok: false; error: string }> {
  const run = runOf(d.store, g.id, id); if (!run) return { ok: false, error: 'Run not found.' };
  if (run.status === 'running') return { ok: false, error: 'Wait for the run to finish or cancel it first.' };
  if (run.status === 'rolled_back') return { ok: false, error: 'This run was already rolled back.' };
  if (active.has(g.id)) return { ok: false, error: 'A setup is running for this server.' };
  active.add(g.id); let undone = 0, kept = 0;
  try {
    for (const st of [...run.steps].reverse()) {
      if (st.status !== 'created' && st.status !== 'set') continue;
      try {
        if (st.status === 'set') { const r = revertBind(d.store, g.id, st.module, st.bind!); st.status = r === 'reverted' ? 'rolled_back' : 'kept_on_rollback'; st.note = r === 'reverted' ? 'Setting restored.' : 'Left alone: it was changed after setup.'; }
        else if (st.kind === 'role') { const r: any = g.roles.cache.get(st.rid!) ?? await g.roles.fetch(st.rid!).catch(() => null);
          if (!r) { st.status = 'rolled_back'; st.note = 'Already gone.'; } else if (r.members?.size) { st.status = 'kept_on_rollback'; st.note = `Kept: ${r.members.size} member(s) have it.`; } else { await withRetry(() => r.delete('ECLIPSE Auto Setup rollback')); st.status = 'rolled_back'; st.note = 'Deleted.'; } }
        else { const c: any = g.channels.cache.get(st.rid!) ?? await g.channels.fetch(st.rid!).catch(() => null);
          const kids = st.kind === 'category' ? [...g.channels.cache.values()].filter((x: any) => x.parentId === st.rid).length : 0;
          if (!c) { st.status = 'rolled_back'; st.note = 'Already gone.'; } else if (kids) { st.status = 'kept_on_rollback'; st.note = 'Kept: it still has channels in it.'; } else if (c.lastMessageId) { st.status = 'kept_on_rollback'; st.note = 'Kept: people have posted in it.'; } else { await withRetry(() => c.delete('ECLIPSE Auto Setup rollback')); st.status = 'rolled_back'; st.note = 'Deleted.'; } }
      } catch (e) { st.status = 'kept_on_rollback'; st.note = `Could not undo: ${reason(e)}`; }
      st.status === 'rolled_back' ? undone++ : kept++; save(d.store, run);
    }
    run.status = kept ? run.status : 'rolled_back'; run.rolledBack = Date.now(); save(d.store, run);
    audit(d.store, d.client as any, { guildId: g.id, userId: by, feature: 'autosetup.rollback', phase: kept ? 'fail' : 'ok', detail: `${undone} undone, ${kept} kept` });
    return { ok: true, undone, kept, run };
  } finally { active.delete(g.id); }
}
