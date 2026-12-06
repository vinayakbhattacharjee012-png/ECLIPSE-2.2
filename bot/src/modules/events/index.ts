// Community events: create, register (with capacity + waitlist), reminders, check-in, host controls, export.
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, MessageFlags, PermissionFlagsBits as P, type Guild } from 'discord.js';
import { emitEclipse } from '../../core/bus.ts';
import { audit } from '../../core/audit.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import { track } from '../engage/index.ts';
import { eph } from '../util.ts';

export type EvStatus = 'open' | 'live' | 'done' | 'cancelled';
export interface Ev {
  n: number; gid: string; title: string; desc: string; cat: string; host: string; co: string[]; start: number; end: number; cap: number;
  role?: string; ch: string; msg?: string; de?: string; status: EvStatus; going: string[]; wait: string[]; here: string[]; reminded: number[]; ts: number; res?: Result;
}
export interface Result { first?: string; second?: string; third?: string; note?: string; ts: number; by: string }
export interface EvCfg { ch?: string; remind: number[]; next: number }
export const CATS = ['community', 'gaming', 'tournament', 'giveaway', 'competition', 'qa', 'meeting', 'celebration'] as const;
export const MAX_OPEN = 25, MAX_CAP = 500, DEFAULT_REMIND = [1440, 60, 15];
const cfgOf = (s: Deps['store'], gid: string): EvCfg => ({ remind: DEFAULT_REMIND, next: 0, ...(s.get<EvCfg>('cfg:events', gid) ?? {}) });
const key = (gid: string, n: number) => `${gid}:${n}`;
const getEv = (s: Deps['store'], gid: string, n: number) => s.get<Ev>('event', key(gid, n));
const live = (e: Ev) => e.status === 'open' || e.status === 'live';

/** "2026-12-20 18:00" in the given UTC offset (hours) → epoch ms, or null if it is not a real date. */
export function parseWhen(raw: string, tz = 0): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(raw.trim()); if (!m || !Number.isInteger(tz) || tz < -12 || tz > 14) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number), t = Date.UTC(y, mo - 1, d, h, mi), c = new Date(t);
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d || c.getUTCHours() !== h || c.getUTCMinutes() !== mi) return null;
  return t - tz * 3600_000;
}

/** Register: in order, up to capacity, then the waitlist. One entry per member. Mutates e. */
export function join(e: Ev, uid: string, now = Date.now()): 'in' | 'wait' | 'dup' | 'closed' {
  if (e.status !== 'open' || now >= e.end) return 'closed';
  if (e.going.includes(uid) || e.wait.includes(uid)) return 'dup';
  if (!e.cap || e.going.length < e.cap) { e.going.push(uid); return 'in'; }
  e.wait.push(uid); return 'wait';
}
/** Cancel a registration; the first waitlisted member takes a freed place. Mutates e. */
export function leave(e: Ev, uid: string): { left: boolean; promoted?: string } {
  if (e.wait.includes(uid)) { e.wait = e.wait.filter((x) => x !== uid); return { left: true }; }
  if (!e.going.includes(uid)) return { left: false };
  e.going = e.going.filter((x) => x !== uid); e.here = e.here.filter((x) => x !== uid);
  const next = e.wait.shift(); if (next && (!e.cap || e.going.length < e.cap)) { e.going.push(next); return { left: true, promoted: next }; }
  if (next) e.wait.unshift(next);
  return { left: true };
}
export const noShows = (e: Ev) => e.going.filter((u) => !e.here.includes(u));
/** Totals for the analytics views. Only real events count; attendance is measured on events that ended. Pure, exported for tests and the dashboard. */
export function eventStats(all: Ev[]) {
  const done = all.filter((e) => e.status === 'done'), withGoing = done.filter((e) => e.going.length), by = (f: (e: Ev) => string) => { const m: Record<string, number> = {}; for (const e of all) m[f(e)] = (m[f(e)] ?? 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  return { total: all.length, active: all.filter(live).length, completed: done.length, cancelled: all.filter((e) => e.status === 'cancelled').length, registrations: all.reduce((n, e) => n + e.going.length, 0),
    avgAttendance: withGoing.length ? Math.round(withGoing.reduce((n, e) => n + e.here.length / e.going.length, 0) / withGoing.length * 100) : null, categories: by((e) => e.cat), hosts: by((e) => e.host) };
}
export const resultText = (e: Ev, r: Result) => [`🏆 **Results · ${e.title}**`, r.first && `🥇 <@${r.first}>`, r.second && `🥈 <@${r.second}>`, r.third && `🥉 <@${r.third}>`, r.note && `\n${r.note}`].filter(Boolean).join('\n');
export const csv = (e: Ev) => ['user_id,status,checked_in', ...e.going.map((u) => `${u},registered,${e.here.includes(u) ? 'yes' : 'no'}`), ...e.wait.map((u) => `${u},waitlist,no`)].join('\n');

const LABEL: Record<EvStatus, { t: string; c: number }> = {
  open: { t: '🟢 Registration open', c: COLOR.brand }, live: { t: '🔴 Live now', c: COLOR.success }, done: { t: '✅ Completed', c: COLOR.warn }, cancelled: { t: '❌ Cancelled', c: COLOR.danger },
};
export function card(e: Ev, g: Pick<Guild, 'name'>) {
  const full = e.cap > 0 && e.going.length >= e.cap, st = LABEL[e.status], s = Math.floor(e.start / 1000);
  const em = new EmbedBuilder().setColor(st.c).setTitle(`🌙 ${e.title}`.slice(0, 256)).setDescription(e.desc.slice(0, 1500) || ' ')
    .addFields({ name: 'Status', value: e.status === 'open' && full ? '🟡 Full · waitlist open' : st.t, inline: true }, { name: 'Host', value: `<@${e.host}>${e.co.length ? ` + ${e.co.map((c) => `<@${c}>`).join(' ')}` : ''}`, inline: true },
      { name: 'Category', value: e.cat, inline: true }, { name: 'When', value: `<t:${s}:F> (<t:${s}:R>)`, inline: false },
      { name: 'Participants', value: `${e.going.length}/${e.cap || '∞'}${e.wait.length ? ` · ${e.wait.length} waiting` : ''}`, inline: true },
      ...(e.role ? [{ name: 'Open to', value: `<@&${e.role}>`, inline: true }] : []))
    .setFooter(brandFooter(`Event #${e.n} · ${g.name}`.slice(0, 80))).setTimestamp(e.ts);
  const btn = (id: string, label: string, style: ButtonStyle, off = false) => new ButtonBuilder().setCustomId(`events:${id}:${e.n}`).setLabel(label).setStyle(style).setDisabled(off);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    btn('r', full ? 'Join waitlist' : 'Register', ButtonStyle.Success, e.status !== 'open'), btn('c', 'Cancel registration', ButtonStyle.Secondary, !live(e)),
    ...(e.status === 'live' ? [btn('ci', 'Check in', ButtonStyle.Primary)] : []), btn('d', 'Details', ButtonStyle.Secondary));
  return { embeds: [em], components: [row], allowedMentions: { parse: [] as never[] } };
}

const canHost = (e: Ev, m: { id: string; permissions: { has(p: bigint): boolean } }) => m.id === e.host || e.co.includes(m.id) || m.permissions.has(P.ManageGuild);

async function refresh(g: Guild, e: Ev) {
  const ch: any = g.channels.cache.get(e.ch), m = e.msg ? await ch?.messages?.fetch(e.msg).catch(() => null) : null;
  if (m) await m.edit(card(e, g)).catch(() => {});
}
async function dm(d: Pick<Deps, 'client'>, uid: string, text: string) { await (await d.client.users.fetch(uid).catch(() => null))?.send({ content: text, allowedMentions: { parse: [] } }).catch(() => {}); }
const say = async (g: Guild, e: Ev, text: string) => { const ch: any = g.channels.cache.get(e.ch); await ch?.send?.({ content: text, allowedMentions: { parse: [] } }).catch(() => {}); };
const save = (s: Deps['store'], e: Ev) => s.set('event', key(e.gid, e.n), e);
const dropDiscordEvent = (g: Guild, e: Ev) => e.de ? g.scheduledEvents.delete(e.de).catch(() => {}) : undefined;

/** The host control panel: participant numbers plus start / end / cancel buttons. */
function manage(e: Ev, g: Guild) {
  const names = (a: string[]) => a.length ? a.slice(0, 25).map((u) => `<@${u}>`).join(' ') + (a.length > 25 ? ` +${a.length - 25} more` : '') : '—';
  const em = new EmbedBuilder().setColor(LABEL[e.status].c).setTitle(`🎛️ Host panel · ${e.title}`.slice(0, 256)).setDescription(`${LABEL[e.status].t} · <t:${Math.floor(e.start / 1000)}:R>`)
    .addFields({ name: `Registered (${e.going.length}/${e.cap || '∞'})`, value: names(e.going).slice(0, 1000) }, { name: `Waitlist (${e.wait.length})`, value: names(e.wait).slice(0, 1000) },
      { name: `Checked in (${e.here.length})`, value: names(e.here).slice(0, 1000) }).setFooter(brandFooter(`Event #${e.n} · ${g.name}`.slice(0, 80)));
  const b = (a: string, l: string, s: ButtonStyle, off: boolean) => new ButtonBuilder().setCustomId(`events:h:${e.n}:${a}`).setLabel(l).setStyle(s).setDisabled(off);
  return { embeds: [em], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(b('start', 'Start event', ButtonStyle.Success, e.status !== 'open'), b('end', 'End event', ButtonStyle.Primary, e.status !== 'live'),
    b('cancel', 'Cancel event', ButtonStyle.Danger, !live(e)), b('refresh', 'Refresh', ButtonStyle.Secondary, false))], flags: MessageFlags.Ephemeral } as const;
}

async function finish(d: Deps, g: Guild, e: Ev, status: 'live' | 'done' | 'cancelled', by: string) {
  e.status = status; save(d.store, e);
  if (status !== 'live') await dropDiscordEvent(g, e);
  await refresh(g, e);
  audit(d.store, d.client as any, { guildId: g.id, userId: by, feature: `event.${status}`, phase: 'ok', detail: `#${e.n}` });
  if (status === 'live') await say(g, e, `🔴 **${e.title}** is live now. Use **Check in** on the event post.`);
  if (status === 'done') await say(g, e, `✅ **${e.title}** has ended. ${e.going.length} registered · ${e.here.length} checked in · ${noShows(e).length} no-shows.`);
  if (status === 'cancelled') { await say(g, e, `❌ **${e.title}** was cancelled.`); for (const u of [...e.going, ...e.wait]) await dm(d, u, `❌ **${e.title}** in ${g.name} was cancelled.`); }
}

export const H: Record<string, Handler> = {
  async 'event.setup'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.()) return '⛔ Pick a text channel I can post in.';
    const cfg = cfgOf(c.store, c.guild.id); cfg.ch = ch.id;
    if (c.a.reminders) {
      const list = String(c.a.reminders).split(/[ ,]+/).filter(Boolean).map(Number);
      if (!list.length || list.some((m) => !Number.isInteger(m) || m < 1 || m > 10080)) return '⛔ Reminders are minutes before the start, 1–10080, e.g. `1440,60,15`.';
      cfg.remind = [...new Set(list)].sort((a, b) => b - a);
    }
    c.store.set('cfg:events', c.guild.id, cfg);
    return `✅ Events post in <#${ch.id}>. Reminders: ${cfg.remind.map((m) => (m >= 60 ? `${m / 60}h` : `${m}m`)).join(', ')} before the start.`;
  },
  async 'event.create'(c) {
    const cfg = cfgOf(c.store, c.guild.id), ch: any = c.a.channel ?? (cfg.ch ? c.guild.channels.cache.get(cfg.ch) : null);
    if (!ch?.isSendable?.()) return '⛔ Choose the channel to post in (`channel`) or run `/event setup` first. I will not guess.';
    if (!ch.permissionsFor(c.me)?.has(P.SendMessages)) return `⛔ I cannot send messages in ${ch}.`;
    const title = String(c.a.title).trim().slice(0, 100); if (!title) return '⛔ The title is empty.';
    const start = parseWhen(String(c.a.when), Number(c.a.tz ?? 0)); if (start === null) return '⛔ `when` must look like `2026-12-20 18:00` (24h). Add `tz` as your UTC offset in hours, e.g. 5 or -4.';
    if (start <= Date.now() + 60_000) return '⛔ The start time must be in the future.';
    const mins = Math.min(1440, Math.max(5, Number(c.a.duration ?? 60))), cap = Math.min(MAX_CAP, Math.max(0, Number(c.a.capacity ?? 0)));
    if (c.store.entries<Ev>('event', `${c.guild.id}:`).filter(([, v]) => live(v)).length >= MAX_OPEN) return `⛔ ${MAX_OPEN} events are already active. End or cancel one first.`;
    const co = c.a.cohost && c.a.cohost.id !== c.actor.id ? [c.a.cohost.id as string] : [];
    cfg.next += 1; c.store.set('cfg:events', c.guild.id, cfg);
    const e: Ev = { n: cfg.next, gid: c.guild.id, title, desc: String(c.a.description ?? '').slice(0, 1500), cat: CATS.includes(c.a.category) ? c.a.category : 'community', host: c.actor.id, co, start, end: start + mins * 60_000,
      cap, role: c.a.role?.id, ch: ch.id, status: 'open', going: [], wait: [], here: [], reminded: [], ts: Date.now() };
    const m = await ch.send(card(e, c.guild)).catch(() => null); if (!m) return '⛔ I could not post in that channel, so nothing was created.';
    e.msg = m.id;
    let note = '';
    if (c.a.discord_event) {
      const se = await c.guild.scheduledEvents.create({ name: title, scheduledStartTime: new Date(e.start), scheduledEndTime: new Date(e.end), privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External, entityMetadata: { location: `#${ch.name}` }, description: e.desc || undefined }).catch(() => null);
      if (se?.id) { e.de = se.id; note = ' Discord event created.'; } else note = ' I could not create the Discord scheduled event (needs Manage Events).';
    }
    save(c.store, e);
    for (const mins of cfg.remind) if (e.start - mins * 60_000 > Date.now()) schedule(c as unknown as Deps, { at: e.start - mins * 60_000, kind: 'evremind', module: 'events', guildId: c.guild.id, data: { n: e.n, m: mins } });
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'event.create', phase: 'ok', detail: `#${e.n}` });
    return `✅ Event **#${e.n}** published in ${ch}.${note} Manage it with \`/event manage id:${e.n}\`.`;
  },
  async 'event.list'(c) {
    const all = c.store.entries<Ev>('event', `${c.guild.id}:`).map(([, v]) => v).filter(live).sort((a, b) => a.start - b.start).slice(0, 15);
    if (!all.length) return eph('No upcoming events.');
    return { embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('📅 Upcoming events').setDescription(all.map((e) => `**#${e.n}** ${e.title}\n<t:${Math.floor(e.start / 1000)}:f> · ${e.status === 'live' ? '🔴 live' : `${e.going.length}/${e.cap || '∞'} registered`}`).join('\n\n')).setFooter(brandFooter(c.guild.name))], flags: MessageFlags.Ephemeral };
  },
  async 'event.info'(c) {
    const e = getEv(c.store, c.guild.id, Number(c.a.id)); if (!e) return eph(`No event #${c.a.id} here.`);
    return { ...card(e, c.guild), components: [], flags: MessageFlags.Ephemeral };
  },
  async 'event.manage'(c) {
    const e = getEv(c.store, c.guild.id, Number(c.a.id)); if (!e) return eph(`No event #${c.a.id} here.`);
    if (!canHost(e, c.actor)) return eph('⛔ Only the host, a co-host or staff with Manage Server can manage this event.');
    return manage(e, c.guild);
  },
  async 'event.attend'(c) {
    const e = getEv(c.store, c.guild.id, Number(c.a.id)); if (!e) return `No event #${c.a.id} here.`;
    if (!canHost(e, c.actor)) return '⛔ Only the host, a co-host or staff can mark attendance.';
    if (e.status !== 'live') return '⛔ Attendance can be marked while the event is live.';
    const u = c.a.user.id as string; if (!e.going.includes(u)) return `⛔ <@${u}> is not registered for this event.`;
    if (!e.here.includes(u)) { e.here.push(u); void track(c, c.guild.id, u, 'event'); } save(c.store, e); return `✅ Marked <@${u}> as present (${e.here.length}/${e.going.length}).`;
  },
  async 'event.result'(c) {
    const e = getEv(c.store, c.guild.id, Number(c.a.id)); if (!e) return `No event #${c.a.id} here.`;
    if (!canHost(e, c.actor)) return '⛔ Only the host, a co-host or staff can publish results.'; if (e.status !== 'done') return '⛔ End the event first, then publish results.';
    if (e.res) return '⛔ Results were already published for this event.';
    const w = [c.a.first, c.a.second, c.a.third].filter(Boolean).map((u: any) => u.id as string);
    if (new Set(w).size !== w.length) return '⛔ Each place needs a different member.'; const bad = w.find((u) => !e.going.includes(u)); if (bad) return `⛔ <@${bad}> was not registered for this event.`;
    const r: Result = { first: c.a.first.id, second: c.a.second?.id, third: c.a.third?.id, note: c.a.note ? String(c.a.note).slice(0, 500) : undefined, ts: Date.now(), by: c.actor.id };
    if (!(await c.confirm(`Publish these results for **${e.title}**? This only announces them; no rewards are given automatically.`))) return 'Cancelled.';
    e.res = r; save(c.store, e); await say(c.guild, e, resultText(e, r)); audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'event.result', phase: 'ok', detail: `#${e.n}` });
    return '✅ Results published. Hand out any prizes yourself; nothing was given automatically.';
  },
  async 'event.stats'(c) {
    if (!c.actor.permissions.has(P.ManageEvents)) return eph('⛔ Only event managers can see event analytics.');
    const s = eventStats(c.store.entries<Ev>('event', `${c.guild.id}:`).map(([, v]) => v));
    return eph(`**Event analytics**\nEvents: ${s.total} · active ${s.active} · completed ${s.completed} · cancelled ${s.cancelled}\nRegistrations: ${s.registrations} · average attendance: ${s.avgAttendance === null ? 'no finished events yet' : `${s.avgAttendance}%`}\nCategories: ${s.categories.map(([k, n]) => `${k} ${n}`).join(', ') || '—'}\nBusiest hosts: ${s.hosts.slice(0, 5).map(([k, n]) => `<@${k}> ${n}`).join(', ') || '—'}`);
  },
  async 'event.export'(c) {
    const e = getEv(c.store, c.guild.id, Number(c.a.id)); if (!e) return eph(`No event #${c.a.id} here.`);
    if (!canHost(e, c.actor)) return eph('⛔ Only the host, a co-host or staff can export participants.');
    return { content: `Participants of **${e.title}** (${e.going.length} registered, ${e.wait.length} waitlisted).`, files: [new AttachmentBuilder(Buffer.from(csv(e)), { name: `event-${e.n}.csv` })], flags: MessageFlags.Ephemeral };
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, n, act] = i.customId.split(':'), e = getEv(d.store, i.guildId, Number(n));
  if (!e) return void i.reply(eph('This event no longer exists.'));
  const g: Guild = i.guild, uid: string = i.user.id;
  if (kind === 'r') {
    if (e.role && !i.member.roles.cache.has(e.role)) return void i.reply(eph(`⛔ This event is for <@&${e.role}> members.`));
    const r = join(e, uid);
    if (r === 'closed') return void i.reply(eph('Registration for this event is closed.'));
    if (r === 'dup') return void i.reply(eph('You are already registered (or on the waitlist).'));
    save(d.store, e); await refresh(g, e);
    emitEclipse({ type: 'event_register', gid: g.id, uid, key: `${e.n}:${uid}`, channelId: i.channelId, event: { n: e.n, title: e.title, going: e.going.length } });
    const pos = e.wait.indexOf(uid) + 1;
    void dm(d, uid, r === 'in' ? `✅ You are registered for **${e.title}** (<t:${Math.floor(e.start / 1000)}:F>). Registration #${n}-${e.going.indexOf(uid) + 1}.` : `🕒 **${e.title}** is full. You are #${pos} on the waitlist.`);
    return void i.reply(eph(r === 'in' ? `✅ You are registered for **${e.title}**. Reminders will be sent before it starts.` : `🕒 The event is full. You are **#${pos}** on the waitlist and will be added if a place opens.`));
  }
  if (kind === 'c') {
    const r = leave(e, uid); if (!r.left) return void i.reply(eph('You are not registered for this event.'));
    save(d.store, e); await refresh(g, e);
    if (r.promoted) void dm(d, r.promoted, `🎉 A place opened up: you are now registered for **${e.title}** in ${g.name}.`);
    return void i.reply(eph('✅ Your registration was cancelled.'));
  }
  if (kind === 'ci') {
    if (e.status !== 'live') return void i.reply(eph('Check-in is only open while the event is live.'));
    if (!e.going.includes(uid)) return void i.reply(eph('Only registered members can check in.'));
    if (e.here.includes(uid)) return void i.reply(eph('You are already checked in.'));
    e.here.push(uid); save(d.store, e); void track(d, e.gid, uid, 'event'); return void i.reply(eph('✅ You are checked in. Enjoy the event!'));
  }
  if (kind === 'd') {
    const mine = e.going.includes(uid) ? 'You are registered.' : e.wait.includes(uid) ? `You are #${e.wait.indexOf(uid) + 1} on the waitlist.` : 'You are not registered.';
    return void i.reply(eph(`**${e.title}**\n${e.desc || 'No description.'}\n\nStarts <t:${Math.floor(e.start / 1000)}:F> · ends <t:${Math.floor(e.end / 1000)}:t>\n${e.going.length}/${e.cap || '∞'} registered · ${e.wait.length} waiting\n${mine}`));
  }
  if (kind === 'h') {
    if (!canHost(e, i.member)) return void i.reply(eph('⛔ Only the host, a co-host or staff can do that.'));
    if (act === 'start' && e.status === 'open') await finish(d as Deps, g, e, 'live', uid);
    else if (act === 'end' && e.status === 'live') await finish(d as Deps, g, e, 'done', uid);
    else if (act === 'cancel' && live(e)) {
      return void i.reply({ content: `Cancel **${e.title}** and notify ${e.going.length + e.wait.length} people?`, flags: MessageFlags.Ephemeral, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`events:h:${n}:cancel2`).setLabel('Yes, cancel the event').setStyle(ButtonStyle.Danger))] });
    }
    else if (act === 'cancel2' && live(e)) { await finish(d as Deps, g, e, 'cancelled', uid); return void i.update({ content: '✅ Event cancelled and participants notified.', components: [] }); }
    return void i.update(manage(getEv(d.store, i.guildId, Number(n))!, g) as any);
  }
};

export const jobs: Module['jobs'] = {
  async evremind(job, d) {
    const e = getEv(d.store, job.guildId, job.data.n), m = Number(job.data.m), g = d.client.guilds.cache.get(job.guildId);
    if (!e || !g || e.status !== 'open' || e.reminded.includes(m)) return;
    e.reminded.push(m); save(d.store, e);
    const when = m >= 1440 ? `${m / 1440} day(s)` : m >= 60 ? `${m / 60} hour(s)` : `${m} minutes`;
    await say(g, e, `⏰ **${e.title}** starts in ${when} (<t:${Math.floor(e.start / 1000)}:R>). ${e.going.length} registered.`);
    for (const u of e.going) await dm(d, u, `⏰ **${e.title}** in ${g.name} starts in ${when}.`);
  },
};
