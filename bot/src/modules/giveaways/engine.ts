// Giveaway orchestration: lifecycle, draws, claims, reminders and recovery. Every state change goes through `move`, and every
// timed action goes through one persisted job per giveaway (`gwtick`), so a restart can never lose or duplicate work.
import { PermissionFlagsBits, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Lite } from '../../core/types.ts';
import { edit } from '../../ui/componentsV2.ts';
import { emitLog } from '../logs/index.ts';
import { fmtDur, levelOf, wallet } from '../util.ts';
import { messageCounts, validInvites } from './activity.ts';
import { LIMITS, isEditable, move, type Claim, type Draw, type Giveaway } from './model.ts';
import { claimOf, claimsOf, dropClaim, dropEntry, entriesOf, freshId, getG, listG, note, refundAll, saveClaim, saveG, settingsOf, weightsOf } from './repo.ts';
import { qualifies, type Facts } from './rules.ts';
import { applyEdit, build, type EditInput, type GwInput } from './validate.ts';
import { card, jump, winnersCard } from './view.ts';
import { conduct } from './winners.ts';

type D = Lite;
const HOUR = 3_600_000;
export type Res<T = {}> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

// ── Discord helpers ───────────────────────────────────────────────────────────
const chanOf = async (d: D, id?: string): Promise<any> => (id ? (d.client.channels.cache.get(id) ?? (await d.client.channels.fetch(id).catch(() => null))) : null);
async function say(d: D, chId: string | undefined, payload: any): Promise<any> {
  const ch = await chanOf(d, chId); if (!ch?.isSendable?.()) return null;
  return ch.send(payload).catch(() => null);
}

/** Live card refresh. Coalesced: a burst of entries costs one edit, so the card never hits Discord's edit rate limit. */
const pendingEdit = new Map<string, NodeJS.Timeout>();
export function touch(d: D, id: string, delay = 4_000): void {
  if (pendingEdit.has(id)) return;
  const t = setTimeout(() => { pendingEdit.delete(id); void render(d, id); }, delay); t.unref(); pendingEdit.set(id, t);
}
export async function render(d: D, id: string): Promise<void> {
  const g = getG(d.store, id); if (!g?.msg) return;
  const ch = await chanOf(d, g.ch), m = await ch?.messages?.fetch(g.msg).catch(() => null);
  await m?.edit(edit(card(g))).catch(() => {});
}

// ── facts about a member, built here and never taken from the client ──────────
export function factsOf(d: D, gid: string, m: { id: string; roles: Iterable<string>; createdTimestamp: number; joinedTimestamp?: number | null }, now = Date.now()): Facts {
  const w = wallet(d.store, gid, m.id), act = messageCounts(d.store, gid, m.id, now);
  return {
    uid: m.id, roles: new Set(m.roles), accountDays: (now - m.createdTimestamp) / 86_400_000, serverDays: m.joinedTimestamp ? (now - m.joinedTimestamp) / 86_400_000 : 0,
    level: levelOf(w.xp), coins: w.coins, invites: validInvites(d.store.get<any>('invstats', gid)?.[m.id]), msgs: act.total, weekMsgs: act.week,
    verifiedRole: d.store.get<any>('cfg:verify', gid)?.role, now,
  };
}

// ── timers: one persisted job per giveaway ────────────────────────────────────
/** When this giveaway next needs attention, or null. Pure apart from reading settings/claims. */
export function wakeAt(d: D, g: Giveaway, now = Date.now()): number | null {
  const s = settingsOf(d.store, g.gid);
  switch (g.status) {
    case 'scheduled': {
      if (g.milestone) return now + 10 * 60_000;
      const up = s.upcomingMin && !g.fired.upcoming ? g.startAt - s.upcomingMin * 60_000 : Infinity;
      return Math.min(g.startAt, Math.max(now + 1_000, up));
    }
    case 'active': { const soon = s.soonMin && !g.fired.soon ? g.endAt - s.soonMin * 60_000 : Infinity; return Math.min(g.endAt, Math.max(now + 1_000, soon)); }
    case 'pending_verification': {
      const times = claimsOf(d.store, g.id).filter((c) => c.status === 'pending' && c.deadline).flatMap((c) => [c.deadline!, ...(s.claimRemind && !c.reminded ? [c.deadline! - (g.claim.hours * HOUR) / 2] : [])]);
      return times.length ? Math.max(now + 1_000, Math.min(...times)) : null;
    }
    case 'starting': case 'ending': case 'drawing': return now + 60_000;
    default: return null;
  }
}
/** (Re)arm the giveaway's single job. Safe to call any number of times: the old job is removed and a token makes stale ones inert. */
export function arm(d: D, id: string): void {
  const g = getG(d.store, id); if (!g) return;
  if (g.job) d.store.del('jobs', g.job);
  const at = wakeAt(d, g);
  g.job = undefined; g.tok = undefined;
  if (at !== null) { g.tok = Math.random().toString(36).slice(2, 10); g.job = schedule(d as Deps, { at, kind: 'gwtick', module: 'giveaways', guildId: g.gid, data: { id, tok: g.tok } }); }
  saveG(d.store, g);
}
export async function tickJob(d: D, id: string, tok?: string): Promise<void> {
  const g = getG(d.store, id); if (!g || g.status === 'cancelled') return;
  if (tok && g.tok && tok !== g.tok) return; // a newer job replaced this one
  try { await tick(d, id); } catch (e) { console.error('[giveaway tick]', id, e); note(d.store, id, 'system', 'tick failed', String((e as Error)?.message ?? e)); }
  arm(d, id);
}

export async function tick(d: D, id: string, now = Date.now()): Promise<void> {
  const g = getG(d.store, id); if (!g) return; const s = settingsOf(d.store, g.gid);
  if (g.status === 'scheduled') {
    if (g.milestone) { const guild = d.client.guilds.cache.get(g.gid); if (guild && guild.memberCount >= g.milestone.members) await publish(d, id, 'system'); return; }
    if (g.startAt <= now) { await publish(d, id, 'system'); return; }
    if (s.upcomingMin && !g.fired.upcoming && g.startAt - now <= s.upcomingMin * 60_000) {
      g.fired.upcoming = true; saveG(d.store, g);
      await say(d, g.announceCh ?? g.ch, { content: `📅 Coming up: **${g.prize}** — starts <t:${Math.floor(g.startAt / 1000)}:R>${g.pingRole ? ` <@&${g.pingRole}>` : ''}`, allowedMentions: { roles: g.pingRole ? [g.pingRole] : [] } });
    }
  } else if (g.status === 'active') {
    if (g.endAt <= now) { await end(d, id, 'system'); return; }
    if (s.soonMin && !g.fired.soon && g.endAt - now <= s.soonMin * 60_000) {
      g.fired.soon = true; saveG(d.store, g);
      if (g.durMs > s.soonMin * 120_000) await say(d, g.ch, { content: `⏳ **${g.prize}** ends ${`<t:${Math.floor(g.endAt / 1000)}:R>`} — ${g.count} entered. ${g.msg ? jump(g) : ''}`, allowedMentions: { parse: [] } });
    }
  } else if (g.status === 'pending_verification') await sweepClaims(d, id, now);
  else if (g.status === 'starting') { if (g.msg) { move(g, 'active'); saveG(d.store, g); } else await publish(d, id, 'system'); }
  else if (g.status === 'ending') { if (!busy.has(id)) await draw(d, id, 'initial', 'system'); }
  else if (g.status === 'drawing') await recoverDrawing(d, id);
}

// ── create / publish ──────────────────────────────────────────────────────────
export async function sendable(d: D, guild: Guild, chId: string): Promise<string | null> {
  const ch: any = await chanOf(d, chId);
  if (!ch?.isSendable?.() || ch.guildId !== guild.id) return 'I cannot post in that channel.';
  const me = guild.members.me, p = ch.permissionsFor?.(me);
  if (p && !p.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return `I need View Channel and Send Messages in <#${ch.id}>.`;
  return null;
}

export async function create(d: D, guild: Guild, actor: string, input: GwInput, mode: 'publish' | 'draft', channelFallback?: string): Promise<Res<{ g: Giveaway }>> {
  const all = listG(d.store, guild.id);
  if (all.filter((g) => ['active', 'paused', 'scheduled', 'starting'].includes(g.status)).length >= LIMITS.activeMax) return fail(`This server already has ${LIMITS.activeMax} live or scheduled giveaways. End or cancel one first.`);
  if (all.length >= LIMITS.perGuildTotal) return fail('This server has reached the giveaway record limit.');
  const ch = input.channelId ?? channelFallback;
  if (!ch) return fail('Pick a channel for the giveaway.');
  const bad = await sendable(d, guild, ch); if (bad) return fail(bad);
  if (input.announceCh) { const b = await sendable(d, guild, input.announceCh); if (b) return fail(b); }
  const built = build(input, { id: freshId(d.store), gid: guild.id, actor, ch, memberCount: guild.memberCount });
  if ('error' in built) return fail(built.error);
  const g = built.g; saveG(d.store, g); note(d.store, g.id, actor, 'created', `${g.kind} · ${g.prize}`);
  if (g.milestone || input.startAt !== undefined) { move(g, 'scheduled'); saveG(d.store, g); note(d.store, g.id, actor, 'scheduled', g.milestone ? `at ${g.milestone.members} members` : new Date(g.startAt).toISOString()); arm(d, g.id); return { ok: true, g }; }
  if (mode === 'draft') return { ok: true, g };
  const r = await publish(d, g.id, actor);
  return r.ok ? { ok: true, g: getG(d.store, g.id)! } : r;
}

/** draft | scheduled | failed(start) → starting → active. The message is posted first; the giveaway only counts as live once it exists. */
export async function publish(d: D, id: string, by: string, now = Date.now()): Promise<Res> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (!['draft', 'scheduled', 'failed'].includes(g.status)) return fail(`A ${g.status} giveaway cannot be started.`);
  if (g.status === 'failed' && g.failedFrom !== 'starting') return fail('This giveaway failed after it started. Use retry from its details.');
  move(g, 'starting', now); g.startAt = now; g.endAt = now + g.durMs; g.error = undefined; saveG(d.store, g);
  const ch = await chanOf(d, g.ch);
  if (!ch?.isSendable?.()) { move(g, 'failed'); g.error = 'The giveaway channel is missing or I cannot post there.'; saveG(d.store, g); note(d.store, id, by, 'start failed', g.error); return fail(g.error); }
  const m = await ch.send(card(g)).catch((e: Error) => { g.error = `Could not post: ${e.message}`.slice(0, 300); return null; });
  if (!m) { move(g, 'failed'); saveG(d.store, g); note(d.store, id, by, 'start failed', g.error); return fail(g.error ?? 'Could not post the giveaway.'); }
  g.msg = m.id; move(g, 'active'); saveG(d.store, g); note(d.store, id, by, 'started', `ends ${new Date(g.endAt).toISOString()}`);
  if (g.pingRole) await ch.send({ content: `📣 <@&${g.pingRole}> New giveaway: **${g.prize}**`, allowedMentions: { roles: [g.pingRole] } }).catch(() => {});
  const guild = d.client.guilds.cache.get(g.gid);
  if (guild) void emitLog(d, guild, 'members', '🎉 Giveaway started', [['Prize', g.prize], ['Host', `<@${g.host}>`], ['Channel', `<#${g.ch}>`], ['Ends', `<t:${Math.floor(g.endAt / 1000)}:R>`], ['Winners', g.winners]], g.style.accent ?? 0x7c3aed);
  arm(d, id);
  return { ok: true };
}

// ── pause / resume / edit / schedule / cancel ────────────────────────────────
export async function setPaused(d: D, id: string, paused: boolean, by: string): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (paused) {
    if (g.status === 'paused') return fail('That giveaway is already paused.');
    if (g.status !== 'active') return fail('Only a live giveaway can be paused.');
    g.remainingMs = Math.max(LIMITS.minMs, g.endAt - Date.now()); move(g, 'paused');
  } else {
    if (g.status !== 'paused') return fail('That giveaway is not paused.');
    g.endAt = Date.now() + Math.max(LIMITS.minMs, g.remainingMs ?? 60_000); g.remainingMs = undefined; move(g, 'active');
  }
  saveG(d.store, g); note(d.store, id, by, paused ? 'paused' : 'resumed'); arm(d, id); await render(d, id);
  return { ok: true, g };
}

export async function editGiveaway(d: D, id: string, patch: EditInput, by: string): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (!isEditable(g.status)) return fail(`A ${g.status.replace('_', ' ')} giveaway can no longer be edited.`);
  const e = applyEdit(g, patch); if (e) return fail(e);
  saveG(d.store, g); note(d.store, id, by, 'edited', Object.keys(patch).join(', ')); arm(d, id); await render(d, id);
  return { ok: true, g };
}

/** Change when a draft or scheduled giveaway starts. `when` null moves a scheduled one back to draft. */
export async function reschedule(d: D, id: string, when: number | null, by: string): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (g.status !== 'draft' && g.status !== 'scheduled') return fail('Only a draft or scheduled giveaway can be rescheduled.');
  if (when === null) { if (g.status === 'scheduled') move(g, 'draft'); }
  else {
    if (when < Date.now() + 5_000) return fail('The start time must be in the future.');
    g.startAt = when; g.endAt = when + g.durMs; if (g.status === 'draft') move(g, 'scheduled');
  }
  saveG(d.store, g); note(d.store, id, by, 'rescheduled', when ? new Date(when).toISOString() : 'back to draft'); arm(d, id);
  return { ok: true, g };
}

export async function cancel(d: D, id: string, by: string): Promise<Res<{ g: Giveaway; refunded: number }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (g.status === 'cancelled') return fail('That giveaway is already cancelled.');
  const wasLive = g.status === 'active' || g.status === 'paused';
  try { move(g, 'cancelled'); } catch { return fail(`A ${g.status.replace('_', ' ')} giveaway cannot be cancelled.`); }
  if (g.job) d.store.del('jobs', g.job);
  g.job = undefined; g.tok = undefined; g.endedAt = Date.now(); saveG(d.store, g);
  const refunded = wasLive ? refundAll(d.store, id) : 0; // after a draw the tickets were used, so nothing is refunded then
  note(d.store, id, by, 'cancelled', refunded ? `${refunded} refunded` : '');
  await render(d, id);
  if (g.msg) await say(d, g.ch, { content: `🚫 The giveaway for **${g.prize}** was cancelled.`, allowedMentions: { parse: [] } });
  const guild = d.client.guilds.cache.get(g.gid);
  if (guild) void emitLog(d, guild, 'members', '🚫 Giveaway cancelled', [['Prize', g.prize], ['By', by === 'system' ? 'system' : `<@${by}>`], ['Entries', g.count]], 0xef4444);
  return { ok: true, g, refunded };
}

// ── ending and drawing ────────────────────────────────────────────────────────
/** active | paused → ending → drawing → completed. The first line is the guard: a second call sees `ending` and is refused. */
export async function end(d: D, id: string, by: string): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (g.status !== 'active' && g.status !== 'paused') return fail(`A ${g.status.replace('_', ' ')} giveaway cannot be ended.`);
  move(g, 'ending'); g.endedAt = Date.now(); g.remainingMs = undefined; saveG(d.store, g); note(d.store, id, by, 'ended', `${g.count} entries`);
  return draw(d, id, 'initial', by);
}

/** Entries as they stand at draw time: members who left, and (when the giveaway asks) those who no longer qualify, are dropped. */
async function collect(d: D, g: Giveaway): Promise<{ kept: Record<string, number>; dropped: string[]; unchecked: boolean }> {
  const guild = d.client.guilds.cache.get(g.gid), entries = entriesOf(d.store, g.id), dropped: string[] = [];
  if (!guild) return { kept: Object.fromEntries(entries.map((e) => [e.uid, e.w])), dropped, unchecked: true };
  const members = new Map<string, any>();
  let unchecked = false;
  for (let i = 0; i < entries.length; i += 100) {
    const ids = entries.slice(i, i + 100).map((e) => e.uid);
    try { for (const [k, m] of await guild.members.fetch({ user: ids })) members.set(k, m); } catch { unchecked = true; for (const id of ids) { const m = guild.members.cache.get(id); if (m) members.set(id, m); } }
  }
  const probe = { reqs: g.reqs, activity: g.activity, bypassRoles: g.bypassRoles };
  for (const e of entries) {
    const m = members.get(e.uid);
    if (!m) { if (!unchecked) dropped.push(e.uid); continue; }
    if (g.revalidate && !qualifies(probe, factsOf(d, g.gid, { id: m.id, roles: m.roles.cache.keys(), createdTimestamp: m.user.createdTimestamp, joinedTimestamp: m.joinedTimestamp })).ok) dropped.push(e.uid);
  }
  for (const uid of dropped) dropEntry(d.store, g.id, uid);
  const w = weightsOf(d.store, g.id);
  return { kept: w, dropped, unchecked };
}

const everWon = (g: Giveaway) => [...new Set([...g.draws.flatMap((x) => x.winners), ...g.won, ...g.dq])];

export async function draw(d: D, id: string, kind: Draw['kind'], by: string, n?: number): Promise<Res<{ g: Giveaway; draw: Draw }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  try {
    if (kind === 'initial') { if (g.status !== 'ending') return fail(`A ${g.status.replace('_', ' ')} giveaway cannot be drawn.`); move(g, 'drawing'); }
    else if (g.status === 'completed' || g.status === 'pending_verification') move(g, 'drawing');
    else return fail('Only a finished giveaway can be rerolled.');
  } catch (e) { return fail((e as Error).message); }
  saveG(d.store, g); busy.add(id);
  try {
    const { kept, dropped, unchecked } = await collect(d, g);
    const cur = getG(d.store, id)!;
    const requested = kind === 'initial' ? cur.winners : Math.max(1, Math.min(LIMITS.winners, n ?? cur.winners));
    const rec = conduct(kept, { n: cur.draws.length + 1, requested, kind, exclude: kind === 'initial' ? [] : everWon(cur), dropped: dropped.length, by });
    cur.draws.push(rec);
    if (kind === 'initial') cur.won = rec.winners;
    else if (kind === 'reroll') { for (const w of cur.won) { const c = claimOf(d.store, id, w); if (c && c.status !== 'approved') saveClaim(d.store, id, { ...c, status: 'expired', by: 'reroll' }); } cur.won = rec.winners; }
    else cur.won = [...cur.won, ...rec.winners];
    cur.count = Object.keys(kept).length; cur.weight = Object.values(kept).reduce((s, w) => s + w, 0);
    const now = Date.now();
    if (cur.claim.hours > 0) for (const w of rec.winners) saveClaim(d.store, id, { uid: w, status: 'pending', ts: now, deadline: now + cur.claim.hours * HOUR });
    move(cur, cur.claim.hours > 0 && cur.won.length ? 'pending_verification' : 'completed', now); cur.error = undefined;
    saveG(d.store, cur);
    note(d.store, id, by, kind === 'initial' ? 'drawn' : kind, `${rec.winners.length}/${requested} · ${rec.eligible} eligible${dropped.length ? ` · ${dropped.length} dropped` : ''}${unchecked ? ' · membership not re-checked' : ''}`);
    await announce(d, cur, rec);
    spawnNext(d, cur);
    arm(d, id);
    return { ok: true, g: cur, draw: rec };
  } catch (e) {
    const cur = getG(d.store, id)!, msg = String((e as Error)?.message ?? e).slice(0, 300);
    if (cur.status === 'drawing') { if (cur.draws.length === 0) { move(cur, 'failed'); cur.error = msg; saveG(d.store, cur); } else restoreAfterRedraw(d, id); }
    note(d.store, id, 'system', 'draw failed', msg);
    return fail('The draw failed. It is safe to retry from the giveaway details.');
  } finally { busy.delete(id); }
}
/** A draw in progress in this process. The tick skips these so it cannot start a second draw on top of a slow one. */
const busy = new Set<string>();
/** A redraw that did not commit leaves the previous winners untouched; put the giveaway back where it was. */
function restoreAfterRedraw(d: D, id: string): void {
  const g = getG(d.store, id); if (!g || g.status !== 'drawing') return;
  move(g, g.claim.hours > 0 && g.won.length && claimsOf(d.store, id).some((c) => c.status === 'pending') ? 'pending_verification' : 'completed'); saveG(d.store, g);
}

/** After a crash: a draw that never committed left the previous result untouched, so put it back, or finish the first draw. */
async function recoverDrawing(d: D, id: string): Promise<void> {
  const g = getG(d.store, id); if (!g || g.status !== 'drawing') return;
  if (busy.has(id)) return;
  if (g.draws.length === 0) { move(g, 'failed'); saveG(d.store, g); move(g, 'ending'); saveG(d.store, g); note(d.store, id, 'system', 'recovered', 'draw restarted after a restart'); await draw(d, id, 'initial', 'system'); return; }
  restoreAfterRedraw(d, id); note(d.store, id, 'system', 'recovered', 'a reroll was interrupted by a restart; the previous winners stand');
}

async function announce(d: D, g: Giveaway, rec: Draw): Promise<void> {
  const guild = d.client.guilds.cache.get(g.gid), s = settingsOf(d.store, g.gid);
  await render(d, g.id);
  if (rec.kind === 'initial') { if (g.fired.done) return; g.fired.done = true; saveG(d.store, g); }
  const sent = await say(d, g.announceCh ?? g.ch, winnersCard(g, rec.kind, rec.winners));
  if (!sent) note(d.store, g.id, 'system', 'announcement failed', 'could not post in the giveaway channel');
  if (g.dmWinner) {
    let blocked = 0;
    for (const w of rec.winners) {
      const u = await d.client.users.fetch(w).catch(() => null);
      const ok = await u?.send(`🏆 You won **${g.prize}** in **${guild?.name ?? 'the server'}**!${g.claim.hours ? `\nPlease claim it within **${g.claim.hours}h** using the Claim button on the announcement.` : ''}\n${jump(g)}`).catch(() => null);
      if (!ok) blocked++;
    }
    if (blocked) note(d.store, g.id, 'system', 'dm failed', `${blocked} winner(s) have DMs closed`);
  }
  if (guild) void emitLog(d, guild, 'members', rec.kind === 'initial' ? '🏆 Giveaway completed' : '🔁 Giveaway redrawn', [['Prize', g.prize], ['Valid entries', rec.eligible], ['Winners', rec.winners.map((w) => `<@${w}>`).join(', ') || 'None'], ['Draw', `#${rec.n} · \`${rec.digest}\``]], 0xf59e0b);
  if (s.adminDone && s.logCh && rec.kind === 'initial') await say(d, s.logCh, { content: `✅ Giveaway **${g.prize}** (\`${g.id}\`) finished: ${rec.winners.length} winner(s) from ${rec.eligible} valid entries.${g.claim.hours ? ' Waiting for claims.' : ''}`, allowedMentions: { parse: [] } });
}

/** Recurring giveaways start their next round when this one is drawn. Marked first so a restart cannot start it twice. */
function spawnNext(d: D, g: Giveaway): void {
  if (!g.repeat || g.fired.spawned) return;
  g.fired.spawned = true; saveG(d.store, g);
  const left = g.repeat.left === undefined ? undefined : g.repeat.left - 1;
  if (left !== undefined && left <= 0) return;
  const next = structuredClone(g); const now = Date.now();
  Object.assign(next, { id: freshId(d.store), status: 'scheduled', created: now, updated: now, startAt: Math.max(now + 60_000, g.startAt + g.repeat.everyMs), msg: undefined, count: 0, weight: 0, won: [], dq: [], draws: [], fired: {}, job: undefined, tok: undefined, error: undefined, endedAt: undefined, remainingMs: undefined, repeat: { everyMs: g.repeat.everyMs, left }, legacy: undefined });
  next.endAt = next.startAt + next.durMs; saveG(d.store, next); note(d.store, next.id, 'system', 'created', `next round of ${g.id}`); arm(d, next.id);
}

export async function reroll(d: D, id: string, by: string, n?: number): Promise<Res<{ g: Giveaway; draw: Draw }>> { return draw(d, id, 'reroll', by, n); }

// ── winner verification ───────────────────────────────────────────────────────
/** Close the giveaway once every winner's claim has an outcome. */
export function settle(d: D, id: string): void {
  const g = getG(d.store, id); if (!g || g.status !== 'pending_verification') return;
  const open = g.won.some((w) => { const c = claimOf(d.store, id, w); return !c || c.status === 'pending' || c.status === 'confirmed'; });
  if (!open) { move(g, 'completed'); saveG(d.store, g); note(d.store, id, 'system', 'verification finished'); void render(d, id); arm(d, id); }
}

export async function claimPrize(d: D, id: string, uid: string): Promise<Res<{ needsReview: boolean }>> {
  const g = getG(d.store, id); if (!g) return fail('This giveaway no longer exists.');
  const c = claimOf(d.store, id, uid);
  if (!c || !g.won.includes(uid)) return fail('Only the winners can claim this prize.');
  if (c.status === 'approved' || c.status === 'confirmed') return fail('You already claimed this prize.');
  if (c.status !== 'pending') return fail(`Your claim is ${c.status}. Contact the host if this is wrong.`);
  if (c.deadline && Date.now() > c.deadline) { saveClaim(d.store, id, { ...c, status: 'expired' }); return fail('The claim window has closed. Contact the host.'); }
  c.status = g.claim.review ? 'confirmed' : 'approved'; saveClaim(d.store, id, c); note(d.store, id, uid, 'claimed', g.claim.review ? 'awaiting review' : 'auto-approved');
  if (g.claim.review) {
    const s = settingsOf(d.store, g.gid), { ActionRowBuilder, ButtonBuilder, ButtonStyle } = await import('discord.js');
    const row = new ActionRowBuilder<any>().addComponents(new ButtonBuilder().setCustomId(`giveaways:rv:a:${id}:${uid}`).setLabel('Approve').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(`giveaways:rv:r:${id}:${uid}`).setLabel('Reject & replace').setStyle(ButtonStyle.Danger));
    await say(d, g.claim.ch ?? s.logCh ?? g.ch, { content: `🛡️ <@${uid}> claimed **${g.prize}** (\`${id}\`). Review needed.`, components: [row], allowedMentions: { parse: [] } });
  }
  settle(d, id); await render(d, id);
  return { ok: true, needsReview: g.claim.review };
}

export async function reviewClaim(d: D, id: string, uid: string, approve: boolean, by: string): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  const c = claimOf(d.store, id, uid);
  if (!c || !g.won.includes(uid)) return fail('That member is not a current winner of this giveaway.');
  if (c.status === 'approved' || c.status === 'rejected') return fail(`That claim is already ${c.status}.`);
  if (approve) { saveClaim(d.store, id, { ...c, status: 'approved', by }); note(d.store, id, by, 'claim approved', uid); settle(d, id); return { ok: true, g: getG(d.store, id)! }; }
  return disqualify(d, id, uid, by, true);
}

/** Remove a winner (rejected claim, rule break, left the server) and, by default, draw a replacement who was never drawn before. */
export async function disqualify(d: D, id: string, uid: string, by: string, replace = true): Promise<Res<{ g: Giveaway }>> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (!['completed', 'pending_verification'].includes(g.status)) return fail('Winners can only be disqualified after the draw.');
  if (!g.won.includes(uid)) return fail('That member is not a current winner.');
  g.won = g.won.filter((w) => w !== uid); g.dq = [...new Set([...g.dq, uid])]; saveG(d.store, g);
  const c = claimOf(d.store, id, uid); if (c) saveClaim(d.store, id, { ...c, status: 'rejected', by });
  note(d.store, id, by, 'disqualified', uid);
  if (replace) { const r = await draw(d, id, 'replace', by, 1); if (!r.ok) return r; return { ok: true, g: r.g }; }
  const cur = getG(d.store, id)!; settle(d, id); await render(d, id);
  return { ok: true, g: cur };
}

/** Claim reminders and expiry. Each claim is reminded once and expired once; expiry escalates to staff and can replace the winner. */
async function sweepClaims(d: D, id: string, now: number): Promise<void> {
  const g = getG(d.store, id); if (!g) return; const s = settingsOf(d.store, g.gid);
  for (const c of claimsOf(d.store, id)) {
    if (c.status !== 'pending' || !c.deadline || !g.won.includes(c.uid)) continue;
    if (now >= c.deadline) {
      saveClaim(d.store, id, { ...c, status: 'expired', escalated: true }); note(d.store, id, 'system', 'claim expired', c.uid);
      if (s.escalate) await say(d, s.logCh ?? g.claim.ch ?? g.ch, { content: `⌛ <@${c.uid}> did not claim **${g.prize}** (\`${id}\`) in time. Use \`/giveaway claims id:${id} user:@member action:replace\` to draw a replacement.`, allowedMentions: { parse: [] } });
      if (s.autoReplace && g.draws.filter((x) => x.kind === 'replace').length < 3) { await disqualify(d, id, c.uid, 'system', true); return; }
    } else if (s.claimRemind && !c.reminded && now >= c.deadline - (g.claim.hours * HOUR) / 2) {
      saveClaim(d.store, id, { ...c, reminded: true });
      const u = await d.client.users.fetch(c.uid).catch(() => null);
      await u?.send(`⏰ Reminder: claim **${g.prize}** within ${fmtDur(c.deadline - now)} using the Claim button. ${jump(g)}`).catch(() => {});
    }
  }
  settle(d, id);
}

// ── recovery ──────────────────────────────────────────────────────────────────
/** On startup: re-arm every unfinished giveaway, finish interrupted transitions, and send any announcement a crash swallowed. */
export async function recover(d: D): Promise<number> {
  let n = 0;
  for (const [, g] of d.store.entries<Giveaway>('gw3')) {
    if (g.status === 'cancelled' || g.status === 'draft' || g.status === 'failed') continue;
    n++;
    try {
      if ((g.status === 'completed' || g.status === 'pending_verification') && !g.fired.done && g.draws[0]) await announce(d, g, g.draws[0]);
      if (g.status === 'completed') spawnNext(d, g);
      if (g.status === 'starting' || g.status === 'ending' || g.status === 'drawing' || g.status === 'active' && g.endAt <= Date.now()) await tick(d, g.id);
      arm(d, g.id);
    } catch (e) { console.error('[giveaway recover]', g.id, e); }
  }
  return n;
}

export async function retry(d: D, id: string, by: string): Promise<Res> {
  const g = getG(d.store, id); if (!g) return fail('Giveaway not found.');
  if (g.status !== 'failed') return fail('Only a failed giveaway can be retried.');
  note(d.store, id, by, 'retry', g.failedFrom ?? '');
  if (g.failedFrom === 'starting' || !g.msg) return publish(d, id, by);
  move(g, 'ending'); saveG(d.store, g);
  const r = await draw(d, id, 'initial', by); return r.ok ? { ok: true } : r;
}

export const audit3 = (d: D, guildId: string, userId: string, feature: string, detail?: string) => audit(d.store, d.client, { guildId, userId, feature, phase: 'ok', detail });
