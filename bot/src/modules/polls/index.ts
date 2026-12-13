// Polls 2.0: single / multiple / ranked choice, anonymous or public, role-restricted, timed, scheduled and recurring.
// The old `/poll poll` command keeps working; its buttons live in the community module.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { edit, editFor, panel } from '../../ui/componentsV2.ts';
import { pageOf, pager } from '../../ui/nav.ts';
import { eph } from '../util.ts';
import { parseWhen } from '../events/index.ts';

export type Mode = 'single' | 'multi' | 'ranked';
export interface Poll {
  id: number; gid: string; q: string; desc: string; opts: string[]; img?: string; mode: Mode; max: number; anon: boolean; hide: boolean; roles: string[];
  ch: string; msg?: string; by: string; created: number; dur: number; end: number; status: 'scheduled' | 'open' | 'closed'; publishAt?: number; recur?: 'daily' | 'weekly';
}
export type Ballots = Record<string, number[]>;
export interface PollCfg { ch?: string; defMin: number; anon: boolean; hide: boolean; roles: string[]; next: number }
export const MAX_OPTS = 10, MAX_MIN = 43_200, DAY = 86_400_000;
export const TEMPLATES: Record<string, { q: string; opts: string[]; mode?: Mode }> = {
  decision: { q: 'Should we go ahead with this change?', opts: ['Yes', 'No', 'Need more information'] },
  gaming: { q: 'What should we play next?', opts: ['Option A', 'Option B', 'Option C'] },
  event: { q: 'Which time works best for the event?', opts: ['Weekday evening', 'Weekend afternoon', 'Weekend evening'], mode: 'multi' },
  feedback: { q: 'How would you rate the server this month?', opts: ['1 - Poor', '2', '3', '4', '5 - Excellent'] },
  suggestion: { q: 'Should we add this suggestion?', opts: ['Yes, add it', 'Needs changes', 'No'] },
  staff: { q: 'Staff decision', opts: ['Approve', 'Reject', 'Abstain'] },
  community: { q: 'What would you like to see more of?', opts: ['Events', 'Giveaways', 'Game nights', 'Q&A sessions'], mode: 'multi' },
};

const cfgOf = (s: Deps['store'], gid: string): PollCfg => ({ defMin: 1440, anon: false, hide: false, roles: [], next: 0, ...(s.get<PollCfg>('cfg:polls', gid) ?? {}) });
const key = (gid: string, id: number) => `${gid}:${id}`;
const getP = (s: Deps['store'], gid: string, id: number) => s.get<Poll>('poll', key(gid, id));
const getB = (s: Deps['store'], gid: string, id: number): Ballots => s.get<Ballots>('pollv', key(gid, id)) ?? {};

/** "A | B | C" (or one per line, or commas when there is no pipe) → 2..10 unique options, or an error string. */
export function parseOptions(raw: string): string[] | string {
  const parts = (raw.includes('|') || raw.includes('\n') ? raw.split(/[|\n]/) : raw.split(',')).map((x) => x.trim().slice(0, 80)).filter(Boolean);
  const seen = new Set<string>(), out = parts.filter((x) => !seen.has(x.toLowerCase()) && !!seen.add(x.toLowerCase()));
  return out.length < 2 ? 'Give at least 2 different options, separated by `|`.' : out.length > MAX_OPTS ? `At most ${MAX_OPTS} options.` : out;
}
/** Valid, de-duplicated picks for this poll's mode, or an error string. */
export function validatePicks(p: Pick<Poll, 'mode' | 'max' | 'opts'>, picks: number[]): number[] | string {
  const u = [...new Set(picks)];
  if (!u.length) return 'Pick at least one option.'; if (u.some((x) => !Number.isInteger(x) || x < 0 || x >= p.opts.length)) return 'One of those options does not exist.';
  if (p.mode === 'single' && u.length !== 1) return 'This poll allows exactly one choice.';
  if (p.mode === 'multi' && u.length > p.max) return `You can pick at most ${p.max}.`;
  return u;
}
export const parseRank = (raw: string, n: number) => raw.split(/[\s,>]+/).filter(Boolean).map((x) => Number(x) - 1).filter((x) => Number.isFinite(x)).slice(0, n + 5);
/** Instant-runoff: drop the weakest option until one has a majority of the ballots still counting. Ties drop the later option. */
export function irv(n: number, ballots: number[][]): { winner: number | null; rounds: number[][] } {
  const alive = new Set(Array.from({ length: n }, (_, i) => i)), rounds: number[][] = [];
  while (alive.size) {
    const c = Array(n).fill(0); let live = 0;
    for (const b of ballots) { const top = b.find((x) => alive.has(x)); if (top !== undefined) { c[top]++; live++; } }
    rounds.push(c); if (!live) return { winner: null, rounds };
    const best = Math.max(...[...alive].map((i) => c[i]));
    if (best * 2 > live || alive.size === 1) return { winner: [...alive].find((i) => c[i] === best)!, rounds };
    const worst = Math.min(...[...alive].map((i) => c[i])); alive.delete([...alive].filter((i) => c[i] === worst).pop()!);
  }
  return { winner: null, rounds };
}
export function tally(p: Pick<Poll, 'mode' | 'opts'>, b: Ballots) {
  const counts = Array(p.opts.length).fill(0), list = Object.values(b);
  for (const v of list) for (const i of p.mode === 'ranked' ? v.slice(0, 1) : v) counts[i]++;
  const voters = list.length, top = Math.max(0, ...counts);
  const winner = p.mode === 'ranked' ? irv(p.opts.length, list).winner : voters && counts.filter((c) => c === top).length === 1 ? counts.indexOf(top) : null;
  return { counts, voters, winner, tie: voters > 0 && winner === null };
}
const bar = (n: number, total: number) => { const k = total ? Math.round((n / total) * 10) : 0; return '█'.repeat(k) + '░'.repeat(10 - k); };
const showResults = (p: Poll) => !p.hide || p.status === 'closed';

/** The poll message. `view` makes a private copy without voting controls (results, /poll results); `extra` adds a block (voter list). */
export function card(p: Poll, b: Ballots, g: Pick<Guild, 'name'>, view?: { extra?: string }) {
  const t = tally(p, b), total = p.mode === 'multi' ? t.counts.reduce((a, c) => a + c, 0) : t.voters, closed = p.status === 'closed';
  const lines = p.opts.map((o, i) => showResults(p) ? `**${i + 1}.** ${o}\n${bar(t.counts[i], total)} ${t.counts[i]} · ${total ? Math.round((t.counts[i] / total) * 100) : 0}%${closed && t.winner === i ? ' 🏆' : ''}` : `**${i + 1}.** ${o}`).join('\n\n');
  const how = p.mode === 'single' ? 'one choice' : p.mode === 'multi' ? `up to ${p.max} choices` : 'rank options, best first';
  const status = closed ? (t.tie ? '🔒 Closed · tie' : '🔒 Closed') : p.end ? `🟢 Open · closes <t:${Math.floor(p.end / 1000)}:R>` : '🟢 Open · no end time';
  const facts = `• **Voting** · ${how} · ${p.anon ? '🕶️ anonymous' : '👥 public'}${p.hide && !closed ? ' · results hidden until close' : ''}\n• **Participants** · ${t.voters}${p.roles.length ? `\n• **Who can vote** · ${p.roles.map((r) => `<@&${r}>`).join(' ')}` : ''}`;
  return panel({
    title: `📊 ${p.q}`.slice(0, 256), badge: status, accent: closed ? COLOR.warn : COLOR.brand, icon: 'radar', dividers: true, image: p.img,
    body: [...(p.desc ? [p.desc.slice(0, 600)] : []), lines.slice(0, 2400), facts, ...(view?.extra ? [view.extra] : [])],
    controls: closed || view ? [] : controls(p), ephemeral: !!view, footer: sig(`Poll #${p.id} · ${g.name}`.slice(0, 80)),
  });
}
function controls(p: Poll) {
  const rows: ActionRowBuilder<any>[] = [];
  if (p.mode !== 'ranked') rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`polls:s:${p.id}`).setPlaceholder(p.mode === 'single' ? 'Choose one option' : `Choose up to ${p.max} options`)
    .setMinValues(1).setMaxValues(p.mode === 'single' ? 1 : Math.min(p.max, p.opts.length)).addOptions(p.opts.map((o, i) => ({ label: `${i + 1}. ${o}`.slice(0, 100), value: String(i) })))));
  const b = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`polls:${id}:${p.id}`).setLabel(label).setStyle(style);
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...(p.mode === 'ranked' ? [b('rk', 'Rank options', ButtonStyle.Primary)] : []), b('x', 'Remove my vote'), b('r', 'View results')));
  return rows;
}

const save = (s: Deps['store'], p: Poll) => s.set('poll', key(p.gid, p.id), p);
const staff = (m: { permissions: { has(p: any): boolean } }) => m.permissions.has('ManageMessages');
const mayManage = (p: Poll, m: { id: string; permissions: { has(p: any): boolean } }) => m.id === p.by || staff(m);

const timers = new Map<string, NodeJS.Timeout>();
/** Edits the poll message at most once every 3 s per poll, however many votes arrive. */
function refresh(d: Pick<Deps, 'store' | 'client'>, g: Guild, p: Poll, now = false) {
  const k = key(p.gid, p.id), run = async () => {
    timers.delete(k); const fresh = getP(d.store, p.gid, p.id); if (!fresh?.msg) return;
    const ch: any = g.channels.cache.get(fresh.ch), m = await ch?.messages?.fetch(fresh.msg).catch(() => null); if (m) await m.edit(editFor(m, card(fresh, getB(d.store, p.gid, p.id), g))).catch(() => {});
  };
  if (now) { clearTimeout(timers.get(k)); return run(); }
  if (!timers.has(k)) timers.set(k, setTimeout(() => void run(), 3000).unref());
}

/** Posts a scheduled/new poll, starts its clock and schedules close + reminder. Returns an error string or null. */
export async function publish(d: Deps, g: Guild, p: Poll): Promise<string | null> {
  const ch: any = g.channels.cache.get(p.ch); if (!ch?.isSendable?.() || !ch.permissionsFor(g.members.me)?.has('SendMessages')) return `I cannot post in <#${p.ch}>.`;
  p.status = 'open'; p.end = p.dur ? Date.now() + p.dur * 60_000 : 0;
  const m = await ch.send(card(p, {}, g)).catch(() => null); if (!m) { p.status = 'scheduled'; return 'I could not post the poll.'; }
  p.msg = m.id; save(d.store, p);
  if (p.end) { schedule(d, { at: p.end, kind: 'close', module: 'polls', guildId: p.gid, data: { id: p.id } }); if (p.dur >= 180) schedule(d, { at: p.end - 3_600_000, kind: 'remind', module: 'polls', guildId: p.gid, data: { id: p.id } }); }
  return null;
}
export async function closePoll(d: Deps, g: Guild, p: Poll, by: string) {
  if (p.status !== 'open') return false;
  p.status = 'closed'; save(d.store, p); await refresh(d, g, p, true);
  const t = tally(p, getB(d.store, p.gid, p.id)), ch: any = g.channels.cache.get(p.ch);
  await ch?.send?.({ content: `🔒 Poll **${p.q}** is closed. ${t.voters ? (t.winner !== null ? `Result: **${p.opts[t.winner]}** (${t.voters} participant${t.voters === 1 ? '' : 's'}).` : `It ended in a tie (${t.voters} participants).`) : 'Nobody voted.'}`, allowedMentions: { parse: [] } }).catch(() => {});
  audit(d.store, d.client as any, { guildId: p.gid, userId: by, feature: 'poll.close', phase: 'ok', detail: `#${p.id}` });
  if (p.recur) {
    const cfg = cfgOf(d.store, p.gid); cfg.next = Math.max(cfg.next, p.id) + 1; d.store.set('cfg:polls', p.gid, cfg);
    const next: Poll = { ...p, id: cfg.next, status: 'scheduled', msg: undefined, end: 0, created: Date.now(), publishAt: Date.now() + (p.recur === 'daily' ? DAY : 7 * DAY) };
    save(d.store, next); schedule(d, { at: next.publishAt!, kind: 'publish', module: 'polls', guildId: p.gid, data: { id: next.id } });
  }
  return true;
}

/** Records or replaces a member's vote. Returns a message for the voter. */
export function castVote(d: Pick<Deps, 'store'>, p: Poll, uid: string, roleIds: string[], picks: number[], now = Date.now()): string {
  if (p.status !== 'open' || (p.end && now >= p.end)) return 'This poll is closed.';
  if (p.roles.length && !p.roles.some((r) => roleIds.includes(r))) return '⛔ You do not have a role that may vote in this poll.';
  const v = validatePicks(p, picks); if (typeof v === 'string') return `⚠️ ${v}`;
  const b = getB(d.store, p.gid, p.id), had = !!b[uid]; b[uid] = v; d.store.set('pollv', key(p.gid, p.id), b);
  return `✅ ${had ? 'Your vote was changed' : 'Vote recorded'}: ${v.map((i) => `**${p.opts[i]}**`).join(p.mode === 'ranked' ? ' › ' : ', ')}.${p.anon ? ' This poll is anonymous.' : ''}`;
}

function build(c: any, a: Record<string, any>, publishAt?: number): Poll | string {
  const cfg = cfgOf(c.store, c.guild.id), tpl = a.template ? TEMPLATES[a.template] : undefined; if (a.template && !tpl) return `Unknown template. Use \`/poll templates\`.`;
  const q = String(a.question ?? tpl?.q ?? '').trim().slice(0, 200); if (q.length < 3) return 'Write a question (at least 3 characters).';
  const opts = a.options ? parseOptions(String(a.options)) : tpl?.opts ?? 'Give the options, separated by `|`.'; if (typeof opts === 'string') return opts;
  const ch: any = a.channel ?? (cfg.ch ? c.guild.channels.cache.get(cfg.ch) : c.channel); if (!ch?.isSendable?.() || !ch.permissionsFor(c.me)?.has('SendMessages')) return 'I cannot post in that channel.';
  const mode: Mode = ['single', 'multi', 'ranked'].includes(a.mode) ? a.mode : tpl?.mode ?? 'single';
  const img = a.image ? String(a.image) : undefined; if (img && !/^https:\/\/\S+$/.test(img)) return 'The image must be a https link.';
  const dur = a.minutes !== undefined ? Math.min(MAX_MIN, Math.max(0, Number(a.minutes))) : cfg.defMin;
  const roles = a.role ? [a.role.id as string] : cfg.roles;
  cfg.next += 1; c.store.set('cfg:polls', c.guild.id, cfg);
  return { id: cfg.next, gid: c.guild.id, q, desc: String(a.description ?? '').slice(0, 600), opts, img, mode, max: Math.min(opts.length, Math.max(1, Number(a.max ?? opts.length))), anon: a.anonymous ?? cfg.anon, hide: a.hide_results ?? cfg.hide, roles,
    ch: ch.id, by: c.actor.id, created: Date.now(), dur, end: 0, status: publishAt ? 'scheduled' : 'open', publishAt, recur: a.repeat === 'daily' || a.repeat === 'weekly' ? a.repeat : undefined };
}
async function launch(c: any, p: Poll): Promise<string> {
  if (p.status === 'scheduled') { save(c.store, p); schedule(c, { at: p.publishAt!, kind: 'publish', module: 'polls', guildId: p.gid, data: { id: p.id } }); return `✅ Poll **#${p.id}** will be posted in <#${p.ch}> <t:${Math.floor(p.publishAt! / 1000)}:R>.`; }
  const err = await publish(c, c.guild, p); if (err) return `⛔ ${err}`;
  audit(c.store, c.client, { guildId: p.gid, userId: c.actor.id, feature: 'poll.create', phase: 'ok', detail: `#${p.id}` });
  return `✅ Poll **#${p.id}** is live in <#${p.ch}>.`;
}
const openBy = (s: Deps['store'], gid: string, uid: string) => s.entries<Poll>('poll', `${gid}:`).filter(([, v]) => v.by === uid && v.status !== 'closed').length;

export const H: Record<string, Handler> = {
  async 'poll.create'(c) { const p = build(c, c.a); return typeof p === 'string' ? `⛔ ${p}` : launch(c, p); },
  async 'poll.quick'(c) {
    if (openBy(c.store, c.guild.id, c.actor.id) >= 3 && !staff(c.actor)) return '⛔ You already have 3 open polls. Close one first.';
    const p = build(c, { question: c.a.question, options: c.a.options ?? 'Yes | No', minutes: c.a.minutes ?? 60, mode: 'single' }); return typeof p === 'string' ? `⛔ ${p}` : launch(c, p);
  },
  async 'poll.schedule'(c) {
    const at = parseWhen(String(c.a.when), Number(c.a.tz ?? 0)); if (at === null) return '⛔ `when` must look like `2026-12-20 18:00` (24h). Add `tz` as your UTC offset in hours.';
    if (at <= Date.now() + 60_000) return '⛔ The time must be in the future.';
    const p = build(c, c.a, at); return typeof p === 'string' ? `⛔ ${p}` : launch(c, p);
  },
  async 'poll.close'(c) {
    const p = getP(c.store, c.guild.id, Number(c.a.id)); if (!p) return `No poll #${c.a.id} here.`; if (!mayManage(p, c.actor)) return '⛔ Only the creator or staff can close this poll.';
    return (await closePoll(c as unknown as Deps, c.guild, p, c.actor.id)) ? `✅ Poll #${p.id} closed.` : `Poll #${p.id} is not open.`;
  },
  async 'poll.results'(c) {
    const p = getP(c.store, c.guild.id, Number(c.a.id)); if (!p) return eph(`No poll #${c.a.id} here.`);
    if (!showResults(p) && !mayManage(p, c.actor)) return eph('Results are hidden until this poll closes.');
    const b = getB(c.store, c.guild.id, p.id); let extra: string | undefined;
    if (c.a.voters) {
      if (p.anon) return eph('⛔ This poll is anonymous. Voter identities are not shown to anyone.'); if (!mayManage(p, c.actor)) return eph('⛔ Only the creator or staff can see who voted.');
      extra = `**Voters**\n${Object.entries(b).slice(0, 40).map(([u, v]) => `<@${u}> → ${v.map((i) => p.opts[i]).join(p.mode === 'ranked' ? ' › ' : ', ')}`).join('\n').slice(0, 1800) || 'No votes yet.'}`;
    }
    return card(p, b, c.guild, { extra });
  },
  async 'poll.edit'(c) {
    const p = getP(c.store, c.guild.id, Number(c.a.id)); if (!p) return `No poll #${c.a.id} here.`; if (!mayManage(p, c.actor)) return '⛔ Only the creator or staff can edit this poll.';
    if (p.status === 'closed') return '⛔ A closed poll cannot be edited.';
    if (c.a.question) p.q = String(c.a.question).trim().slice(0, 200); if (c.a.description !== undefined) p.desc = String(c.a.description).slice(0, 600);
    save(c.store, p); await refresh(c, c.guild, p, true); return `✅ Poll #${p.id} updated. Options and the voting mode cannot change once a poll exists.`;
  },
  async 'poll.duplicate'(c) {
    const o = getP(c.store, c.guild.id, Number(c.a.id)); if (!o) return `No poll #${c.a.id} here.`; if (!mayManage(o, c.actor)) return '⛔ Only the creator or staff can duplicate this poll.';
    const cfg = cfgOf(c.store, c.guild.id); cfg.next += 1; c.store.set('cfg:polls', c.guild.id, cfg);
    return launch(c, { ...o, id: cfg.next, by: c.actor.id, msg: undefined, end: 0, status: 'open', created: Date.now(), publishAt: undefined });
  },
  async 'poll.delete'(c) {
    const p = getP(c.store, c.guild.id, Number(c.a.id)); if (!p) return `No poll #${c.a.id} here.`; if (!mayManage(p, c.actor)) return '⛔ Only the creator or staff can delete this poll.';
    if (!(await c.confirm(`Delete poll #${p.id} and all its votes?`))) return 'Cancelled.';
    const ch: any = c.guild.channels.cache.get(p.ch); if (p.msg) await (await ch?.messages?.fetch(p.msg).catch(() => null))?.delete().catch(() => {});
    p.status = 'closed'; c.store.del('poll', key(p.gid, p.id)); c.store.del('pollv', key(p.gid, p.id));
    audit(c.store, c.client, { guildId: p.gid, userId: c.actor.id, feature: 'poll.delete', phase: 'ok', detail: `#${p.id}` }); return `✅ Poll #${p.id} deleted.`;
  },
  async 'poll.history'(c) { return historyCard(c.store, c.guild.id, Number(c.a.page ?? 1) - 1); },
  async 'poll.stats'(c) {
    const all = c.store.entries<Poll>('poll', `${c.guild.id}:`).map(([, v]) => v), closed = all.filter((p) => p.status === 'closed'), votes = all.reduce((n, p) => n + Object.keys(getB(c.store, p.gid, p.id)).length, 0);
    const avg = closed.length ? (closed.reduce((n, p) => n + Object.keys(getB(c.store, p.gid, p.id)).length, 0) / closed.length).toFixed(1) : '—';
    return eph(`📈 **Poll stats**\nPolls: **${all.length}** (${all.filter((p) => p.status === 'open').length} open, ${closed.length} closed, ${all.filter((p) => p.status === 'scheduled').length} scheduled)\nTotal participants across polls: **${votes}**\nAverage participation per closed poll: **${avg}**`);
  },
  async 'poll.templates'() { return eph(`**Poll templates** — use with \`/poll create template:<name>\`\n${Object.entries(TEMPLATES).map(([k, t]) => `• \`${k}\` — ${t.q} (${t.opts.join(' / ')})`).join('\n')}`); },
  async 'poll.config'(c) {
    const cfg = cfgOf(c.store, c.guild.id);
    if (c.a.channel) { if (!c.a.channel.isSendable?.()) return '⛔ Pick a text channel.'; cfg.ch = c.a.channel.id; }
    if (c.a.minutes !== undefined) cfg.defMin = Math.min(MAX_MIN, Math.max(0, Number(c.a.minutes)));
    if (c.a.anonymous !== undefined) cfg.anon = !!c.a.anonymous; if (c.a.hide_results !== undefined) cfg.hide = !!c.a.hide_results;
    if (c.a.voter_role) cfg.roles = [c.a.voter_role.id]; if (c.a.clear_roles) cfg.roles = [];
    c.store.set('cfg:polls', c.guild.id, cfg);
    return `✅ Defaults: channel ${cfg.ch ? `<#${cfg.ch}>` : 'where the command is used'} · ${cfg.defMin ? `${cfg.defMin} min` : 'no end'} · ${cfg.anon ? 'anonymous' : 'public'} · results ${cfg.hide ? 'hidden until close' : 'live'} · voters ${cfg.roles.length ? cfg.roles.map((r) => `<@&${r}>`).join(' ') : 'everyone'}`;
  },
};

/** Closed polls, newest first, 8 per page with page buttons. */
export function historyCard(s: Deps['store'], gid: string, want: unknown) {
  const all = s.entries<Poll>('poll', `${gid}:`).map(([, v]) => v).filter((p) => p.status === 'closed').sort((a, b) => b.id - a.id), { page, pages, start } = pageOf(all.length, 8, want);
  const lines = all.slice(start, start + 8).map((p) => { const t = tally(p, getB(s, p.gid, p.id)); return `**#${p.id}** ${p.q.slice(0, 60)}\n> ${t.voters} participants · ${t.winner !== null ? `🏆 ${p.opts[t.winner]}` : t.voters ? 'tie' : 'no votes'}`; });
  const nav = pager('polls:hist', page, pages);
  return panel({ title: '🗂️ Poll history', badge: `${all.length} closed poll${all.length === 1 ? '' : 's'}`, icon: 'radar', body: [lines.join('\n\n') || 'No closed polls yet. Close one with `/poll close`.'], controls: nav ? [nav] : [], ephemeral: true, footer: sig('Polls') });
}

export const component: Module['component'] = async (i, d) => {
  if (i.customId.startsWith('polls:hist:')) return void (await i.update(edit(historyCard(d.store, i.guildId, i.customId.split(':')[2]))));
  const [, kind, ids] = i.customId.split(':'), p = getP(d.store, i.guildId, Number(ids)), g: Guild = i.guild;
  if (!p) return void i.reply(eph('This poll no longer exists.'));
  if (p.end && Date.now() >= p.end && p.status === 'open') await closePoll(d as Deps, g, p, 'timer');
  const roleIds = [...(i.member?.roles?.cache?.keys?.() ?? [])] as string[], done = (msg: string) => { refresh(d, g, p); return void i.reply(eph(msg)); };
  if (kind === 's') return done(castVote(d, p, i.user.id, roleIds, (i.values as string[]).map(Number)));
  if (kind === 'rk') {
    if (p.status !== 'open') return void i.reply(eph('This poll is closed.'));
    return void i.showModal(new ModalBuilder().setCustomId(`polls:rkm:${p.id}`).setTitle('Rank the options').addLabelComponents(new LabelBuilder().setLabel(`Option numbers, best first (1-${p.opts.length}), e.g. 2 1 3`)
      .setTextInputComponent(new TextInputBuilder().setCustomId('order').setStyle(TextInputStyle.Short).setMaxLength(40).setRequired(true))));
  }
  if (kind === 'rkm') return done(castVote(d, p, i.user.id, roleIds, parseRank(i.fields.getTextInputValue('order'), p.opts.length)));
  if (kind === 'x') {
    const b = getB(d.store, p.gid, p.id); if (p.status !== 'open') return void i.reply(eph('This poll is closed.')); if (!b[i.user.id]) return void i.reply(eph('You have not voted in this poll.'));
    delete b[i.user.id]; d.store.set('pollv', key(p.gid, p.id), b); return done('✅ Your vote was removed.');
  }
  if (kind === 'r') {
    if (!showResults(p) && !mayManage(p, i.member)) return void i.reply(eph('Results are hidden until this poll closes.'));
    return void i.reply(card(p, getB(d.store, p.gid, p.id), g, {}));
  }
};

export const jobs: Module['jobs'] = {
  async publish(job, d) {
    const p = getP(d.store, job.guildId, job.data.id), g = d.client.guilds.cache.get(job.guildId); if (!p || !g || p.status !== 'scheduled') return;
    const err = await publish(d, g, p); if (err) console.error('[poll] publish', p.id, err);
  },
  async close(job, d) { const p = getP(d.store, job.guildId, job.data.id), g = d.client.guilds.cache.get(job.guildId); if (p && g && p.end && Date.now() >= p.end - 1000) await closePoll(d, g, p, 'timer'); },
  async remind(job, d) {
    const p = getP(d.store, job.guildId, job.data.id), g = d.client.guilds.cache.get(job.guildId); if (!p || !g || p.status !== 'open') return;
    const ch: any = g.channels.cache.get(p.ch); await ch?.send?.({ content: `⏰ Poll **${p.q}** closes <t:${Math.floor(p.end / 1000)}:R>. ${Object.keys(getB(d.store, p.gid, p.id)).length} have voted.`, allowedMentions: { parse: [] } }).catch(() => {});
  },
};
