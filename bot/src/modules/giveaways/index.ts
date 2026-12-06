// ECLIPSE Giveaway Engine 3.0 — Discord surface: slash commands, buttons, jobs and event hooks.
// The module id and the `giveaways:` button prefix are unchanged on purpose, so cards and scheduled jobs from the previous
// system keep routing here; migrate.ts converts their data. Logic lives in engine.ts, rules.ts, winners.ts and repo.ts.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { done, gate, refuse } from '../../core/guard.ts';
import type { Deps, Handler, HCtx, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';
import { authorize, staffTier } from '../staff/tiers.ts';
import { fmtDur, parseDurationStrict } from '../util.ts';
import { recordMessage } from './activity.ts';
import * as eng from './engine.ts';
import { migrateAll, migrateOne, type LegacyGw } from './migrate.ts';
import { LIMITS, type Giveaway } from './model.ts';
import { byMsg, claimsOf, enter, entriesOf, entryOf, getG, leave, listG, note, resolveId, saveG, saveSettings, settingsOf, trail } from './repo.ts';
import { qualifies, tickets } from './rules.ts';
import { leaderboard } from './stats.ts';
import { DURATION_HELP, applyRules, parseWhen, type EditInput, type GwInput } from './validate.ts';
import { HFILTERS, STATUS_LABEL, btn, card, detailsView, historyView, infoView, jump, participantsView, requirementsView, type HistFilter } from './view.ts';
import { getGuildPrefix } from '../prefix/index.ts';

export { parseAccentColor, validateImageUrl } from './validate.ts';
export { drawWinners } from './winners.ts';

const NO = '⚠️ No matching giveaway. Use its ID (on the card and in `/giveaway history`) or paste its message link.';
const eph = (content: string) => ({ content, flags: MessageFlags.Ephemeral } as const);
const isStaff = (d: Pick<Deps, 'store'>, i: any): boolean => !!i.guild && !!i.member && authorize({ perms: PermissionFlagsBits.ManageGuild, grant: 2 }, staffTier(d.store, i.guild, i.member), !!i.member.permissions?.has?.(PermissionFlagsBits.ManageGuild));
/** Find by ID, message ID or (legacy) message ID, inside this server only. */
const gOf = (d: Pick<Deps, 'store'>, gid: string, ref: unknown): Giveaway | undefined => { const g = getG(d.store, String(ref ?? '').toLowerCase()) ?? byMsg(d.store, String(ref ?? '')); return g && g.gid === gid ? g : undefined; };
const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
const id = (r?: { id: string } | null) => r?.id;

function inputOf(c: HCtx): GwInput | string {
  const a = c.a, dur = parseDurationStrict(a.duration);
  if (!dur) return `⚠️ Invalid duration. ${DURATION_HELP}`;
  const startAt = a.start ? parseWhen(a.start) : undefined, every = a.repeat ? parseDurationStrict(a.repeat) : undefined;
  if (a.start && !startAt) return '⚠️ Invalid `start`. Use `2h`, `1d 6h`, `2026-12-24 18:00` (UTC) or a Unix timestamp.';
  if (a.repeat && !every) return `⚠️ Invalid \`repeat\`. ${DURATION_HELP}`;
  const kind = a.type ?? (a.milestone ? 'milestone' : every ? 'recurring' : startAt ? 'scheduled' : undefined);
  return {
    prize: a.prize, durationMs: dur, kind, winners: num(a.winners), channelId: id(a.channel) ?? c.channel?.id, description: a.description, imageUrl: a.image_url, sponsor: a.sponsor, pingRole: id(a.ping_role),
    role: id(a.role), excludedRole: id(a.excluded_role), bypassRole: id(a.bypass_role), minLevel: num(a.min_level), minAgeDays: num(a.min_age_days), minServerDays: num(a.min_server_days),
    minInvites: num(a.min_invites), minMsgs: num(a.min_messages), bonusRole: id(a.bonus_role), bonusN: num(a.bonus_entries), maxEntries: num(a.max_entries), claimHours: num(a.claim_hours),
    startAt: startAt ?? undefined, repeatEveryMs: every ?? undefined, milestoneMembers: num(a.milestone), host: c.actor.id,
  };
}

const sum = (g: Giveaway) => `**${g.prize}** (\`${g.id}\`) · ${STATUS_LABEL[g.status]}`;
const logA = (c: HCtx, feature: string, detail?: string) => audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature, phase: 'ok', detail });

export const H: Record<string, Handler> = {
  async 'giveaway.create'(c) {
    const input = inputOf(c); if (typeof input === 'string') return input;
    const r = await eng.create(c, c.guild, c.actor.id, input, c.a.draft ? 'draft' : 'publish', c.channel?.id);
    if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, 'giveaway.create', `${r.g.prize} · ${r.g.kind} · ${r.g.status}`);
    const where = r.g.status === 'scheduled' ? (r.g.milestone ? `waiting for **${r.g.milestone.members}** members` : `starts <t:${Math.floor(r.g.startAt / 1000)}:R>`) : r.g.status === 'draft' ? 'saved as a draft. Use `/giveaway rules` to tune it and `/giveaway schedule` to start it' : `live in <#${r.g.ch}>${r.g.msg ? ` · [message](${jump(r.g)})` : ''}`;
    return eph(`🎉 ${sum(r.g)} — ${where}.`);
  },

  async 'giveaway.edit'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
    const a = c.a, add = a.add_time ? parseDurationStrict(a.add_time) : undefined, dur = a.duration ? parseDurationStrict(a.duration) : undefined;
    if ((a.add_time && !add) || (a.duration && !dur)) return `⚠️ Invalid duration. ${DURATION_HELP}`;
    const p: EditInput = { prize: a.prize, addMs: add ?? undefined, durationMs: dur ?? undefined, winners: num(a.winners), description: a.description, sponsor: a.sponsor, maxEntries: num(a.max_entries), claimHours: num(a.claim_hours), claimCh: id(a.claim_channel), accent: a.accent_color, imageUrl: a.image_url, footer: a.footer, button: a.button_text, host: id(a.host), dmWinner: a.dm_winner };
    for (const k of Object.keys(p) as (keyof EditInput)[]) if (p[k] === undefined) delete p[k];
    if (!Object.keys(p).length) return '⚠️ Nothing to change. Give at least one option.';
    const r = await eng.editGiveaway(c, g.id, p, c.actor.id); if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, 'giveaway.edit', `${g.id}: ${Object.keys(p).join(', ')}`); return eph(`✏️ Updated ${sum(r.g)}.`);
  },

  async 'giveaway.rules'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
    const a = c.a, err = applyRules(g, { role: a.role ? a.role.id : undefined, excludedRole: a.excluded_role?.id, bypassRole: a.bypass_role?.id, minLevel: num(a.min_level), minAgeDays: num(a.min_age_days), minServerDays: num(a.min_server_days), minCoins: num(a.min_coins), entryCost: num(a.entry_cost),
      minInvites: num(a.min_invites), minMsgs: num(a.min_messages), minWeekMsgs: num(a.min_weekly_messages), activityMode: a.require, bonusRole: a.bonus_role?.id, bonusN: num(a.bonus_entries), bonusInvites: num(a.bonus_invites), bonusMsgs: num(a.bonus_messages), bonusWeek: num(a.bonus_weekly_messages), verifiedBonus: num(a.verified_bonus) });
    if (err) return `⚠️ ${err}`;
    saveG(c.store, g); note(c.store, g.id, c.actor.id, 'rules changed'); eng.arm(c, g.id); await eng.render(c, g.id);
    logA(c, 'giveaway.rules', g.id); return eph(`✅ Rules updated for ${sum(g)}. Use \`/giveaway preview id:${g.id}\` to see the card.`);
  },

  async 'giveaway.end'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
    const r = await eng.end(c, g.id, c.actor.id); if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, 'giveaway.end', g.id); return eph(`🏁 Ended ${sum(r.g)}: ${r.g.won.length ? r.g.won.map((w) => `<@${w}>`).join(', ') : 'no valid entries'}.`);
  },
  async 'giveaway.pause'(c) { return flip(c, true); },
  async 'giveaway.resume'(c) { return flip(c, false); },

  async 'giveaway.cancel'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
    if (!(await c.confirm(`Cancel **${g.prize}** (\`${g.id}\`)? ${g.entryCost ? 'Entry fees are refunded.' : 'This cannot be undone.'}`))) return eph('Cancelled nothing.');
    const r = await eng.cancel(c, g.id, c.actor.id); if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, 'giveaway.cancel', g.id); return eph(`🚫 Cancelled ${sum(r.g)}${r.refunded ? ` · refunded ${r.refunded} entrant(s)` : ''}.`);
  },

  async 'giveaway.reroll'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'done'); if (!g) return '⚠️ No finished giveaway found to reroll. Give its ID.';
    const r = await eng.reroll(c, g.id, c.actor.id, num(c.a.winners)); if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, 'giveaway.reroll', g.id); return eph(`🔁 Rerolled ${sum(r.g)}: ${r.draw.winners.map((w) => `<@${w}>`).join(', ') || 'nobody else is eligible'}.`);
  },

  async 'giveaway.participants'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'any'); if (!g) return NO;
    return participantsView(g, entriesOf(c.store, g.id), (num(c.a.page) ?? 1) - 1, true);
  },
  async 'giveaway.details'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'any'); if (!g) return NO;
    return detailsView(g, claimsOf(c.store, g.id), trail(c.store, g.id), c.guild.name);
  },
  async 'giveaway.preview'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'any'); if (!g) return NO;
    const p = card(g); (p as any).flags |= MessageFlags.Ephemeral; return p;
  },
  async 'giveaway.history'(c) {
    const f = HFILTERS.includes(c.a.filter) ? (c.a.filter as HistFilter) : 'all';
    return historyView(c.guild.name, listG(c.store, c.guild.id), f, (num(c.a.page) ?? 1) - 1);
  },

  async 'giveaway.schedule'(c) {
    const act = String(c.a.action ?? (c.a.when ? 'move' : c.a.id ? 'start' : 'list'));
    if (act === 'list') return historyView(c.guild.name, listG(c.store, c.guild.id), 'scheduled', 0);
    const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
    if (act === 'start') { const r = await eng.publish(c, g.id, c.actor.id); logA(c, 'giveaway.start', g.id); return r.ok ? eph(`🚀 ${sum(getG(c.store, g.id)!)} is live.`) : `⚠️ ${r.error}`; }
    if (act === 'unschedule') { const r = await eng.reschedule(c, g.id, null, c.actor.id); return r.ok ? eph(`📝 ${sum(r.g)} moved back to draft.`) : `⚠️ ${r.error}`; }
    const when = parseWhen(c.a.when); if (!when) return '⚠️ Give `when`: `2h`, `2026-12-24 18:00` (UTC) or a Unix timestamp.';
    const r = await eng.reschedule(c, g.id, when, c.actor.id); logA(c, 'giveaway.schedule', g.id);
    return r.ok ? eph(`🕒 ${sum(r.g)} starts <t:${Math.floor(r.g.startAt / 1000)}:R>.`) : `⚠️ ${r.error}`;
  },

  async 'giveaway.claims'(c) {
    const g = resolveId(c.store, c.guild.id, c.a.id, 'done'); if (!g) return '⚠️ No giveaway with winners found. Give its ID.';
    const act = String(c.a.action ?? 'list'), u = c.a.user?.id;
    if (act === 'list') return detailsView(g, claimsOf(c.store, g.id), trail(c.store, g.id), c.guild.name);
    if (!u) return '⚠️ Choose the winner with `user`.';
    const r = act === 'approve' ? await eng.reviewClaim(c, g.id, u, true, c.actor.id) : act === 'reject' ? await eng.reviewClaim(c, g.id, u, false, c.actor.id) : await eng.disqualify(c, g.id, u, c.actor.id, false);
    if (!r.ok) return `⚠️ ${r.error}`;
    logA(c, `giveaway.claim.${act}`, `${g.id}:${u}`); return eph(`✅ ${act === 'approve' ? 'Approved' : act === 'reject' ? 'Rejected and replaced' : 'Disqualified'} <@${u}> in ${sum(r.g)}.`);
  },

  async 'giveaway.settings'(c) {
    const s = settingsOf(c.store, c.guild.id), a = c.a, n = (k: string, lo: number, hi: number) => (a[k] === undefined ? undefined : Number.isInteger(Number(a[k])) && Number(a[k]) >= lo && Number(a[k]) <= hi ? Number(a[k]) : NaN);
    const changes: Partial<typeof s> = {};
    const nums: [string, keyof typeof s, number, number][] = [['claim_hours', 'claimH', 0, LIMITS.claimHours], ['upcoming_minutes', 'upcomingMin', 0, 10_080], ['ending_soon_minutes', 'soonMin', 0, 10_080]];
    for (const [k, f, lo, hi] of nums) { const v = n(k, lo, hi); if (v !== undefined && Number.isNaN(v)) return `⚠️ \`${k}\` must be a whole number from ${lo} to ${hi}.`; if (v !== undefined) (changes as any)[f] = v; }
    if (a.announce_channel) changes.announceCh = a.announce_channel.id; if (a.log_channel) changes.logCh = a.log_channel.id;
    for (const [k, f] of [['claim_reminders', 'claimRemind'], ['escalate', 'escalate'], ['auto_replace', 'autoReplace'], ['admin_notice', 'adminDone']] as const) if (a[k] !== undefined) (changes as any)[f] = !!a[k];
    if (a.milestones !== undefined) {
      const list = String(a.milestones).split(/[ ,]+/).filter(Boolean).map(Number);
      if (list.some((x) => !Number.isInteger(x) || x < 2 || x > 1_000_000) || list.length > 10) return '⚠️ `milestones` is up to 10 participant counts, e.g. `50,100,500`.';
      changes.milestones = [...new Set(list)].sort((x, y) => x - y);
    }
    const next = { ...s, ...changes }; if (Object.keys(changes).length) { saveSettings(c.store, c.guild.id, next); logA(c, 'giveaway.settings', Object.keys(changes).join(',')); }
    const ch = (x?: string) => (x ? `<#${x}>` : '—'), on = (b: boolean) => (b ? 'on' : 'off');
    return panel({ title: 'Giveaway settings', badge: Object.keys(changes).length ? '✅ Saved' : 'Current settings', accent: COLOR.brand, ephemeral: true, body: [rows([['Announcements', ch(next.announceCh)], ['Staff log', ch(next.logCh)], ['Default claim window', next.claimH ? `${next.claimH}h` : 'none'],
      ['Announce upcoming', next.upcomingMin ? `${fmtDur(next.upcomingMin * 60_000)} before` : 'off'], ['Ending-soon reminder', next.soonMin ? `${fmtDur(next.soonMin * 60_000)} before` : 'off'], ['Claim reminders', on(next.claimRemind)], ['Escalate unclaimed', on(next.escalate)], ['Auto-replace unclaimed', on(next.autoReplace)], ['Completion notice to staff', on(next.adminDone)], ['Participant milestones', next.milestones.length ? next.milestones.join(', ') : 'off']])], footer: 'Automations only fire once per giveaway' });
  },

  async 'giveaway.leaderboard'(c) {
    const lb = leaderboard(c.store, c.guild.id), line = (l: { uid: string; n: number }[], unit: string) => l.map((r, i) => `${i + 1}. <@${r.uid}> · ${r.n} ${unit}`).join('\n') || '> Nothing yet.';
    return panel({ title: 'Giveaway leaderboard', badge: c.guild.name, accent: COLOR.brand, ephemeral: true, body: [`**Most wins**\n${line(lb.wins, 'win(s)')}`, `**Most entries**\n${line(lb.entries, 'giveaway(s)')}`] });
  },
};

async function flip(c: HCtx, pause: boolean) {
  const g = resolveId(c.store, c.guild.id, c.a.id, 'live'); if (!g) return NO;
  const r = await eng.setPaused(c, g.id, pause, c.actor.id); if (!r.ok) return `⚠️ ${r.error}`;
  logA(c, pause ? 'giveaway.pause' : 'giveaway.resume', g.id);
  return eph(pause ? `⏸️ Paused ${sum(r.g)} with **${fmtDur(r.g.remainingMs ?? 60_000)}** left.` : `▶️ Resumed ${sum(r.g)} — ends <t:${Math.floor(r.g.endAt / 1000)}:R>.`);
}

const confirmRow = (act: string, gid: string, label: string) => ({ ...eph(`Are you sure? This will ${label}.`), components: [new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`giveaways:act:${act}:${gid}`, `Yes, ${label}`, ButtonStyle.Danger))] });
const modalRow = (idn: string, label: string, o: { style?: TextInputStyle; value?: string; required?: boolean; max?: number; ph?: string } = {}) => new ActionRowBuilder<TextInputBuilder>().addComponents(
  (() => { const t = new TextInputBuilder().setCustomId(idn).setLabel(label).setStyle(o.style ?? TextInputStyle.Short).setRequired(o.required ?? false).setMaxLength(o.max ?? 100); if (o.value) t.setValue(o.value.slice(0, o.max ?? 100)); if (o.ph) t.setPlaceholder(o.ph); return t; })());

export const component: Module['component'] = async (i, d) => {
  const [, rawKind, a, b, c2] = i.customId.split(':');
  const kind = ({ odds: 'req', rules: 'info', pf: 'hist', openmodal: 'new' } as Record<string, string>)[rawKind] ?? rawKind;
  const why = gate(d, i, { feature: `giveaway.${kind}`, module: 'giveaways', ms: kind === 'enter' ? 1500 : 600 });
  if (why) return void refuse(i, why);
  const staff = isStaff(d, i), gid = i.guildId as string;
  const here = () => (['pg', 'leave', 'claim'].includes(kind) ? gOf(d, gid, a) : byMsg(d.store, i.message?.id ?? ''));

  // ── staff-only surfaces ──
  if (['act', 'hist', 'inspect', 'rv', 'new', 'newmodal', 'editmodal'].includes(kind)) {
    if (!staff) return void refuse(i, '⛔ Only staff can manage giveaways.');
    if (kind === 'new') return void (await i.showModal(new ModalBuilder().setCustomId('giveaways:newmodal').setTitle('New giveaway').addComponents(modalRow('prize', 'Prize', { required: true, max: 150 }), modalRow('duration', 'Duration (30m, 2h, 1d 12h)', { required: true, max: 20, value: '1h' }), modalRow('winners', 'Winners (1-20)', { max: 4, value: '1' }), modalRow('sponsor', 'Sponsor (optional)', { max: 80 }), modalRow('description', 'Description (optional)', { style: TextInputStyle.Paragraph, max: 300 }))));
    if (kind === 'newmodal' && i.isModalSubmit()) {
      const dur = parseDurationStrict(i.fields.getTextInputValue('duration').trim()); if (!dur) return void refuse(i, `⚠️ Invalid duration. ${DURATION_HELP}`);
      const r = await eng.create(d, i.guild, i.user.id, { prize: i.fields.getTextInputValue('prize'), durationMs: dur, winners: num(i.fields.getTextInputValue('winners')) ?? 1, sponsor: i.fields.getTextInputValue('sponsor'), description: i.fields.getTextInputValue('description'), channelId: i.channelId, host: i.user.id, kind: i.fields.getTextInputValue('sponsor').trim() ? 'sponsored' : 'standard' }, 'publish');
      if (!r.ok) return void refuse(i, `⚠️ ${r.error}`);
      done(d, i, 'giveaway.create'); return void i.reply(eph(`🎉 Started ${sum(r.g)}.`));
    }
    if (kind === 'hist') { const f = (HFILTERS.includes(a as HistFilter) ? a : a === 'active' ? 'live' : a === 'ended' ? 'done' : 'all') as HistFilter; return void i.update(edit(historyView(i.guild.name, listG(d.store, gid), f, Number(b ?? 0)))); }
    if (kind === 'inspect' && i.isStringSelectMenu?.()) { const g = gOf(d, gid, i.values[0]); if (!g) return void refuse(i, 'This giveaway no longer exists.'); return void i.update(edit(detailsView(g, claimsOf(d.store, g.id), trail(d.store, g.id), i.guild.name))); }
    if (kind === 'editmodal' && i.isModalSubmit()) {
      const g = gOf(d, gid, a); if (!g) return void refuse(i, 'This giveaway no longer exists.');
      const f = (k: string) => i.fields.getTextInputValue(k).trim(), add = f('add_time') ? parseDurationStrict(f('add_time')) : undefined;
      if (f('add_time') && !add) return void refuse(i, `⚠️ Invalid extra time. ${DURATION_HELP}`);
      const r = await eng.editGiveaway(d, g.id, { prize: f('prize') || undefined, addMs: add ?? undefined, winners: num(f('winners')), sponsor: f('sponsor'), description: f('description') }, i.user.id);
      if (!r.ok) return void refuse(i, `⚠️ ${r.error}`);
      done(d, i, 'giveaway.edit'); return void i.reply({ ...detailsView(r.g, claimsOf(d.store, r.g.id), trail(d.store, r.g.id), i.guild.name) });
    }
    if (kind === 'rv') { // claim review buttons posted to staff
      const r = await eng.reviewClaim(d, b, c2, a === 'a', i.user.id); if (!r.ok) return void refuse(i, `⚠️ ${r.error}`);
      done(d, i, `giveaway.claim.${a === 'a' ? 'approve' : 'reject'}`); return void i.update({ content: `${a === 'a' ? '✅ Approved' : '🔄 Rejected and replaced'} by <@${i.user.id}> — <@${c2}> · \`${b}\``, components: [], allowedMentions: { parse: [] } });
    }
    if (kind === 'act') {
      const g = gOf(d, gid, b); if (!g) return void refuse(i, 'This giveaway no longer exists.');
      const show = (x: Giveaway) => i.update(edit(detailsView(x, claimsOf(d.store, x.id), trail(d.store, x.id), i.guild.name)));
      const fin = async (res: { ok: boolean; error?: string; g?: Giveaway }, feature: string) => { if (!res.ok) return void refuse(i, `⚠️ ${res.error}`); done(d, i, feature); return void show(getG(d.store, g.id)!); };
      switch (a) {
        case 'refresh': return void show(g);
        case 'pause': return void (await fin(await eng.setPaused(d, g.id, true, i.user.id), 'giveaway.pause'));
        case 'resume': return void (await fin(await eng.setPaused(d, g.id, false, i.user.id), 'giveaway.resume'));
        case 'publish': return void (await fin(await eng.publish(d, g.id, i.user.id), 'giveaway.start'));
        case 'retry': return void (await fin(await eng.retry(d, g.id, i.user.id), 'giveaway.retry'));
        case 'edit': return void (await i.showModal(new ModalBuilder().setCustomId(`giveaways:editmodal:${g.id}`).setTitle('Edit giveaway').addComponents(modalRow('prize', 'Prize', { required: true, max: 150, value: g.prize }), modalRow('add_time', 'Extend by (e.g. 30m, 2h)', { max: 20 }), modalRow('winners', 'Winners (1-20)', { max: 4, value: String(g.winners) }), modalRow('sponsor', 'Sponsor (blank clears)', { max: 80, value: g.sponsor }), modalRow('description', 'Description (blank clears)', { style: TextInputStyle.Paragraph, max: 300, value: g.description }))));
        case 'end': return void i.reply(confirmRow('endok', g.id, 'end it now and draw winners'));
        case 'cancel': return void i.reply(confirmRow('cancelok', g.id, 'cancel it'));
        case 'reroll': return void i.reply(confirmRow('rerollok', g.id, 'reroll the winners'));
        case 'endok': return void (await fin(await eng.end(d, g.id, i.user.id), 'giveaway.end'));
        case 'cancelok': return void (await fin(await eng.cancel(d, g.id, i.user.id), 'giveaway.cancel'));
        case 'rerollok': return void (await fin(await eng.reroll(d, g.id, i.user.id), 'giveaway.reroll'));
        case 'claims': return void show(g);
      }
      return void refuse(i, 'Unknown action.');
    }
  }

  // ── member surfaces (the card and its ephemeral follow-ups) ──
  const g = here();
  if (!g) return void refuse(i, 'This giveaway no longer exists.');
  const m = i.member, facts = () => eng.factsOf(d, gid, { id: i.user.id, roles: m.roles.cache.keys(), createdTimestamp: i.user.createdTimestamp, joinedTimestamp: m.joinedTimestamp });

  if (kind === 'enter') {
    const f = facts(), r = enter(d.store, g.id, f);
    if (!r.ok) return void (r.kind === 'dup' ? i.reply(requirementsView(g, f, undefined, r.already)) : refuse(i, r.reason));
    done(d, i, 'giveaway.enter'); note(d.store, g.id, i.user.id, 'entered', `${r.entry.w} ticket(s)`);
    eng.touch(d, g.id); void milestone(d, r.g);
    return void i.reply(eph(`${r.g.style.success ?? '🎟️ You are in!'}\n**${r.entry.w}** ticket(s):\n${r.entry.lines.map((l) => `> ${l}`).join('\n')}${r.entry.paid ? `\n🪙 ${r.entry.paid.toLocaleString()} coins paid.` : ''}`));
  }
  if (kind === 'leave') {
    if (g.status !== 'active' && g.status !== 'paused') return void refuse(i, 'This giveaway is no longer open.');
    const e = leave(d.store, g.id, i.user.id); if (!e) return void refuse(i, 'You are not entered in this giveaway.');
    done(d, i, 'giveaway.leave'); note(d.store, g.id, i.user.id, 'left'); eng.touch(d, g.id);
    return void i.reply(eph(`👋 You left **${g.prize}**${e.paid ? ` and got **${e.paid.toLocaleString()}** coins back` : ''}.`));
  }
  if (kind === 'req') {
    const f = facts(), mine = entryOf(d.store, g.id, i.user.id);
    const v = qualifies(g, f), t = tickets(g, f);
    return void i.reply(requirementsView(g, f, v.ok ? { ok: true, weight: t.weight, lines: t.lines, reasons: [] } : { ok: false, weight: 0, lines: [], reasons: v.reasons }, mine));
  }
  if (kind === 'pp' || kind === 'pg') {
    if (g.showList === 'staff' && !staff) return void refuse(i, 'The participant list is private to staff for this giveaway.');
    const p = participantsView(g, entriesOf(d.store, g.id), Number(kind === 'pp' ? a : b), staff);
    return void (kind === 'pp' ? i.reply(p) : i.update(edit(p)));
  }
  if (kind === 'info') return void i.reply(staff ? detailsView(g, claimsOf(d.store, g.id), trail(d.store, g.id), i.guild.name) : infoView(g));
  if (kind === 'claim') {
    const r = await eng.claimPrize(d, g.id, i.user.id); if (!r.ok) return void refuse(i, `⚠️ ${r.error}`);
    done(d, i, 'giveaway.claim'); return void i.reply(eph(r.needsReview ? '✅ Claim received. Staff will review it shortly.' : '✅ Prize claimed. The host will be in touch.'));
  }
  if (kind === 'noop') return void i.deferUpdate();
  return void refuse(i, 'Unknown giveaway action.');
};

/** Participant-count milestones from the settings: each is announced once per giveaway. */
async function milestone(d: Pick<Deps, 'client' | 'store'>, g: Giveaway): Promise<void> {
  const s = settingsOf(d.store, g.gid), hit = s.milestones.find((m) => g.count >= m && !(g.fired.mile ?? []).includes(m));
  if (!hit) return;
  const cur = getG(d.store, g.id); if (!cur) return;
  cur.fired.mile = [...(cur.fired.mile ?? []), ...s.milestones.filter((m) => cur.count >= m && !(cur.fired.mile ?? []).includes(m))]; saveG(d.store, cur);
  const ch: any = d.client.channels.cache.get(cur.ch); await ch?.send?.({ content: `🎉 **${hit}** members have entered the **${cur.prize}** giveaway!`, allowedMentions: { parse: [] } }).catch(() => {});
}

export const hook: Module['hook'] = (d) => {
  // Message activity feeds the activity requirements and bonuses.
  d.client.on('messageCreate', (m) => {
    if (!m.inGuild() || m.author.bot || m.webhookId || m.content.startsWith('/') || m.content.startsWith(getGuildPrefix(d.store, m.guildId))) return;
    recordMessage(d.store, m.guildId, m.author.id);
  });
  // A community milestone giveaway starts the moment the server reaches its member target.
  d.client.on('guildMemberAdd', (m) => {
    for (const g of listG(d.store, m.guild.id)) if (g.status === 'scheduled' && g.milestone && m.guild.memberCount >= g.milestone.members) void eng.tick(d, g.id).then(() => eng.arm(d, g.id));
  });
  // Startup: bring old giveaways over, then finish anything a restart interrupted. Both are safe to repeat.
  void (async () => {
    try {
      const mig = migrateAll(d); if (mig.migrated) console.log(`[giveaways] migrated ${mig.migrated} record(s) from the previous system`);
      const n = await eng.recover(d); if (n) console.log(`[giveaways] re-armed ${n} giveaway(s)`);
    } catch (e) { console.error('[giveaways] startup', e); }
  })();
};

/** Jobs: `gwtick` is the 3.0 timer. `gwend` and `gwclaim` can still arrive for giveaways created before the upgrade; they migrate that giveaway (which replaces them) instead of acting. */
const legacy = async (j: any, d: Deps) => { const l = d.store.get<LegacyGw>('giveaway', j.data?.id); if (l && !l.migrated) migrateOne(d, j.data.id, l); };
export const jobs: Module['jobs'] = {
  async gwtick(j, d) { await eng.tickJob(d, j.data.id, j.data.tok); },
  gwend: legacy,
  gwclaim: legacy,
};
