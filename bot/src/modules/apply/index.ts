// Staff recruitment: generated panel, guided multi-step application, private review card with decisions, interviews and a full history.
// Approving never assigns a role by itself: `/recruit grant` is a separate, confirmed step that can never give administrator-level roles.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import { eph } from '../util.ts';

export type Status = 'pending' | 'info' | 'hold' | 'interview' | 'approved' | 'rejected' | 'withdrawn';
export type Action = 'approve' | 'reject' | 'interview' | 'info' | 'hold';
export interface Q { id: string; label: string; ph: string; long: boolean }
export interface App {
  id: number; gid: string; uid: string; name: string; pos: string; answers: { q: string; a: string }[]; status: Status; ts: number; reviewer?: string; msg?: string;
  hist: { ts: number; by: string; what: string; note?: string }[]; iv?: { status: 'requested' | 'scheduled' | 'done'; note: string; alt?: string; feedback: string[] }; ask?: string; follow: { q: string; a: string }[]; decided?: number;
}
export interface RecruitCfg { review?: string; panelCh?: string; panelMsg?: string; reviewer?: string; cooldown: number; roles: Record<string, string>; next: number }

export const POSITIONS: Record<string, { label: string; desc: string; q: string[] }> = {
  moderator: { label: 'Moderator', desc: 'Keep chat safe and enforce the rules', q: ['exp', 'why', 'avail', 'mod', 'prob', 'sit', 'comm', 'team'] },
  administrator: { label: 'Administrator', desc: 'Run the server day to day', q: ['exp', 'why', 'avail', 'resp', 'team', 'comm', 'prob', 'mod', 'sit'] },
  support: { label: 'Support Team', desc: 'Help members with questions and tickets', q: ['exp', 'why', 'avail', 'comm', 'team', 'prob'] },
  community_manager: { label: 'Community Manager', desc: 'Grow and look after the community', q: ['exp', 'why', 'avail', 'comm', 'resp', 'team', 'prob'] },
  event_manager: { label: 'Event Manager', desc: 'Plan and host community events', q: ['exp', 'why', 'avail', 'resp', 'team', 'prob'] },
};
export const POOL: Record<string, Q> = {
  exp: { id: 'exp', label: 'Your relevant experience', ph: 'Servers, roles or communities you have helped run', long: true },
  why: { id: 'why', label: 'Why do you want this role?', ph: 'What would you bring to the team?', long: true },
  avail: { id: 'avail', label: 'Availability and timezone', ph: 'e.g. weekdays 18:00-22:00 UTC+1', long: false },
  mod: { id: 'mod', label: 'Moderation knowledge', ph: 'Which tools, rules and escalation steps do you know?', long: true },
  prob: { id: 'prob', label: 'Problem-solving: derailed chat', ph: 'A member keeps derailing a busy channel. What do you do?', long: true },
  sit: { id: 'sit', label: 'Situation: a heated report', ph: 'Two members argue and one reports abuse. Walk through your steps.', long: true },
  comm: { id: 'comm', label: 'Communication under pressure', ph: 'How do you stay calm and clear in a disagreement?', long: true },
  resp: { id: 'resp', label: 'A time you took responsibility', ph: 'What happened and what did you do?', long: true },
  team: { id: 'team', label: 'Working with other staff', ph: 'How do you coordinate and handle disagreement with teammates?', long: true },
};
export const questionsFor = (pos: string): Q[] => (POSITIONS[pos]?.q ?? []).map((id) => POOL[id]);
export const steps = (qs: Q[]) => Array.from({ length: Math.ceil(qs.length / 5) }, (_, i) => qs.slice(i * 5, i * 5 + 5));

const OPEN: Status[] = ['pending', 'info', 'hold', 'interview'], DAY = 86_400_000;
const NEXT: Record<Action, Status> = { approve: 'approved', reject: 'rejected', interview: 'interview', info: 'info', hold: 'hold' };
export const isOpen = (s: Status) => OPEN.includes(s);
const cfgOf = (s: Deps['store'], gid: string): RecruitCfg => ({ cooldown: 14, roles: {}, next: 0, ...(s.get<RecruitCfg>('cfg:recruit', gid) ?? {}) });
const key = (gid: string, id: number) => `${gid}:${id}`;
const getApp = (s: Deps['store'], gid: string, id: number) => s.get<App>('app', key(gid, id));
const appsOf = (s: Deps['store'], gid: string) => s.entries<App>('app', `${gid}:`).map(([, v]) => v);
const save = (s: Deps['store'], a: App) => s.set('app', key(a.gid, a.id), a);

/** Why this member cannot apply right now, or null. One open application at a time; a cooldown after a decision. Pure, exported for tests. */
export function blocked(all: App[], uid: string, cooldownDays: number, now = Date.now()): string | null {
  const mine = all.filter((a) => a.uid === uid), open = mine.find((a) => isOpen(a.status)); if (open) return `You already have an open application (#${open.id}). Use \`/recruit status\`.`;
  const last = mine.filter((a) => a.decided).sort((x, y) => y.decided! - x.decided!)[0];
  return last && cooldownDays > 0 && now - last.decided! < cooldownDays * DAY ? `You can apply again <t:${Math.floor((last.decided! + cooldownDays * DAY) / 1000)}:R>.` : null;
}
/** Applies a reviewer decision. Only open applications can change; applicants can never review their own. Returns an error string or null. */
export function decide(a: App, action: Action, by: string, note: string | undefined, now = Date.now()): string | null {
  if (by === a.uid) return 'You cannot review your own application.'; if (!isOpen(a.status)) return `This application is already ${a.status}.`;
  if ((action === 'info' || action === 'interview') && !note?.trim()) return action === 'info' ? 'Write the question for the applicant.' : 'Add the proposed time or details.';
  a.status = NEXT[action]; a.reviewer ??= by; a.hist.push({ ts: now, by, what: action, note: note?.trim().slice(0, 300) });
  if (action === 'approve' || action === 'reject') a.decided = now;
  if (action === 'interview') a.iv = { status: 'requested', note: note!.trim().slice(0, 300), feedback: a.iv?.feedback ?? [] };
  if (action === 'info') a.ask = note!.trim().slice(0, 300);
  return null;
}
export const mayReview = (cfg: RecruitCfg, m: { roles: { cache: { has(id: string): boolean } }; permissions: { has(p: any): boolean } }) => !!cfg.reviewer && m.roles.cache.has(cfg.reviewer) || m.permissions.has(P.ManageGuild);

const LABEL: Record<Status, string> = { pending: '🟡 Pending review', info: '❓ Waiting for the applicant', hold: '⏸️ On hold', interview: '🎙️ Interview', approved: '✅ Approved', rejected: '❌ Rejected', withdrawn: '↩️ Withdrawn' };
const hist = (a: App, n = 4) => a.hist.slice(-n).map((h) => `<t:${Math.floor(h.ts / 1000)}:d> ${h.what} by <@${h.by}>${h.note ? ` — ${h.note.slice(0, 60)}` : ''}`).join('\n') || '—';
export function reviewCard(a: App, g: Pick<Guild, 'name'>) {
  const pos = POSITIONS[a.pos]?.label ?? a.pos, closed = !isOpen(a.status);
  const em = new EmbedBuilder().setColor(a.status === 'approved' ? COLOR.success : a.status === 'rejected' ? COLOR.danger : COLOR.brand).setTitle(`📋 Application #${a.id} · ${pos}`)
    .setDescription(`Applicant: <@${a.uid}> (${a.name} · \`${a.uid}\`)\nSubmitted: <t:${Math.floor(a.ts / 1000)}:F>`)
    .addFields({ name: 'Status', value: LABEL[a.status], inline: true }, { name: 'Reviewer', value: a.reviewer ? `<@${a.reviewer}>` : 'Unassigned', inline: true },
      ...(a.iv ? [{ name: 'Interview', value: `${a.iv.status}${a.iv.alt ? ` · applicant suggests: ${a.iv.alt.slice(0, 100)}` : ''}\n${a.iv.note.slice(0, 150)}`, inline: false }] : []),
      ...a.answers.map((x) => ({ name: x.q.slice(0, 100), value: (x.a.slice(0, 280) + (x.a.length > 280 ? '…' : '')) || '—' })).slice(0, 12), { name: 'History', value: hist(a).slice(0, 900) })
    .setFooter(brandFooter(`Recruitment · ${g.name}`.slice(0, 80)));
  const b = (id: string, l: string, s: ButtonStyle) => new ButtonBuilder().setCustomId(`apply:a:${a.id}:${id}`).setLabel(l).setStyle(s).setDisabled(closed);
  return { embeds: [em], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(b('approve', 'Approve', ButtonStyle.Success), b('reject', 'Reject', ButtonStyle.Danger), b('interview', 'Request interview', ButtonStyle.Primary), b('info', 'Request more info', ButtonStyle.Secondary), b('hold', 'Put on hold', ButtonStyle.Secondary)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`apply:claim:${a.id}`).setLabel('Assign to me').setStyle(ButtonStyle.Secondary).setDisabled(closed), new ButtonBuilder().setCustomId(`apply:full:${a.id}`).setLabel('Full answers').setStyle(ButtonStyle.Secondary))],
    allowedMentions: { parse: [] as never[] } };
}
export const panelCard = (g: Pick<Guild, 'name'>) => ({ embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('🌙 Join the team').setDescription(`Want to help run **${g.name}**? Choose a position below. You will answer a few short questions in guided steps, and the team reviews every application in private.\n\nYou can have one open application at a time.`)
  .setFooter(brandFooter('Staff applications'))], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('apply:pos').setPlaceholder('Choose a position')
  .addOptions(Object.entries(POSITIONS).map(([k, v]) => ({ label: v.label, description: v.desc.slice(0, 100), value: k }))))] });

const dm = (d: Pick<Deps, 'client'>, uid: string, payload: any) => d.client.users.fetch(uid).then((u) => u.send(payload)).then(() => true, () => false);
async function repost(d: Pick<Deps, 'client' | 'store'>, g: Guild, a: App) {
  const cfg = cfgOf(d.store, g.id), ch: any = cfg.review ? g.channels.cache.get(cfg.review) : null, m = a.msg ? await ch?.messages?.fetch(a.msg).catch(() => null) : null; if (m) await m.edit(reviewCard(a, g)).catch(() => {});
}
const note = async (d: Pick<Deps, 'client' | 'store'>, g: Guild, a: App, text: string) => { const cfg = cfgOf(d.store, g.id), ch: any = cfg.review ? g.channels.cache.get(cfg.review) : null; await ch?.send?.({ content: `📋 **#${a.id}** ${text}`, allowedMentions: { parse: [] } }).catch(() => {}); };
const modal = (id: string, title: string, fields: { id: string; label: string; ph?: string; long?: boolean; req?: boolean }[]) => new ModalBuilder().setCustomId(id).setTitle(title.slice(0, 45)).addLabelComponents(
  ...fields.map((f) => new LabelBuilder().setLabel(f.label.slice(0, 45)).setTextInputComponent(new TextInputBuilder().setCustomId(f.id).setStyle(f.long === false ? TextInputStyle.Short : TextInputStyle.Paragraph).setMaxLength(f.long === false ? 150 : 1000).setRequired(f.req ?? true).setPlaceholder((f.ph ?? '').slice(0, 100)))));

export const H: Record<string, Handler> = {
  async 'recruit.setup'(c) {
    const review: any = c.a.review_channel, panel: any = c.a.panel_channel ?? c.channel, role = c.a.reviewer_role;
    if (!review?.isSendable?.() || !review.permissionsFor(c.me)?.has('SendMessages')) return '⛔ I cannot post in the review channel.';
    if (review.permissionsFor(c.guild.roles.everyone)?.has('ViewChannel')) return '⛔ The review channel is visible to @everyone. Applications are private: pick a staff-only channel.';
    if (!panel?.isSendable?.() || !panel.permissionsFor(c.me)?.has('SendMessages')) return '⛔ I cannot post the panel in that channel.';
    if (isDangerous(role)) return '⛔ The reviewer role has dangerous permissions. Pick a plain staff role.';
    const cfg = cfgOf(c.store, c.guild.id);
    if (cfg.panelMsg && cfg.panelCh) { // one panel only: reuse it, or remove it if the channel changed
      const old: any = c.guild.channels.cache.get(cfg.panelCh), m = await old?.messages?.fetch(cfg.panelMsg).catch(() => null);
      if (m && cfg.panelCh === panel.id) { await m.edit(panelCard(c.guild)).catch(() => {}); cfg.review = review.id; cfg.reviewer = role.id; c.store.set('cfg:recruit', c.guild.id, cfg); return `✅ Settings updated. The existing panel in ${panel} was refreshed, so there is still only one.`; }
      if (m) await m.delete().catch(() => {});
    }
    const m = await panel.send(panelCard(c.guild)).catch(() => null); if (!m) return '⛔ I could not post the panel.';
    Object.assign(cfg, { review: review.id, panelCh: panel.id, panelMsg: m.id, reviewer: role.id }); if (c.a.cooldown_days !== undefined) cfg.cooldown = Math.min(365, Math.max(0, Number(c.a.cooldown_days)));
    c.store.set('cfg:recruit', c.guild.id, cfg); audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'recruit.setup', phase: 'ok', detail: '' });
    return `✅ Recruitment is live. Panel in ${panel}, reviews in ${review} for ${role}. Reapply cooldown: ${cfg.cooldown} day(s). Positions and questions were generated for you.`;
  },
  async 'recruit.config'(c) {
    const cfg = cfgOf(c.store, c.guild.id);
    if (c.a.cooldown_days !== undefined) cfg.cooldown = Math.min(365, Math.max(0, Number(c.a.cooldown_days)));
    if (c.a.position) {
      if (!POSITIONS[c.a.position]) return `⛔ Positions: ${Object.keys(POSITIONS).map((k) => `\`${k}\``).join(', ')}.`;
      if (c.a.role) { const e = checkRole(c.guild, c.actor, c.a.role); if (e) return `⛔ ${e}`; if (isDangerous(c.a.role) || c.a.role.permissions.has(P.Administrator)) return '⛔ Administrator-level roles can never be granted through recruitment.'; cfg.roles[c.a.position] = c.a.role.id; }
    }
    c.store.set('cfg:recruit', c.guild.id, cfg);
    return `✅ Cooldown ${cfg.cooldown} day(s). Roles by position: ${Object.entries(cfg.roles).map(([k, v]) => `${k} → <@&${v}>`).join(', ') || 'none set'}.`;
  },
  async 'recruit.list'(c) {
    if (!mayReview(cfgOf(c.store, c.guild.id), c.actor)) return eph('⛔ Only reviewers can list applications.');
    const only = c.a.status as Status | undefined, l = appsOf(c.store, c.guild.id).filter((a) => (only ? a.status === only : isOpen(a.status))).sort((x, y) => y.id - x.id).slice(0, 15);
    return eph(l.length ? l.map((a) => `**#${a.id}** ${POSITIONS[a.pos]?.label ?? a.pos} · <@${a.uid}> · ${LABEL[a.status]}${a.reviewer ? ` · <@${a.reviewer}>` : ''}`).join('\n') : 'No applications match.');
  },
  async 'recruit.view'(c) {
    const a = getApp(c.store, c.guild.id, Number(c.a.id)); if (!a) return eph('No such application.'); if (!mayReview(cfgOf(c.store, c.guild.id), c.actor)) return eph('⛔ Only reviewers can view applications.');
    return { ...reviewCard(a, c.guild), components: [], content: `**History**\n${hist(a, 20)}`.slice(0, 1900), flags: MessageFlags.Ephemeral };
  },
  async 'recruit.feedback'(c) {
    const a = getApp(c.store, c.guild.id, Number(c.a.id)); if (!a) return 'No such application.'; if (!mayReview(cfgOf(c.store, c.guild.id), c.actor) || c.actor.id === a.uid) return '⛔ Only reviewers (not the applicant) can add interview feedback.';
    a.iv ??= { status: 'done', note: 'Recorded without a request', feedback: [] }; a.iv.status = 'done'; a.iv.feedback.push(String(c.a.text).slice(0, 500)); a.hist.push({ ts: Date.now(), by: c.actor.id, what: 'feedback', note: String(c.a.text).slice(0, 80) });
    save(c.store, a); await repost(c, c.guild, a); return `✅ Interview feedback saved for #${a.id}.`;
  },
  async 'recruit.grant'(c) {
    const cfg = cfgOf(c.store, c.guild.id), a = getApp(c.store, c.guild.id, Number(c.a.id)); if (!a) return 'No such application.';
    if (!mayReview(cfg, c.actor) || c.actor.id === a.uid) return '⛔ Only reviewers (not the applicant) can grant a role.'; if (a.status !== 'approved') return '⛔ Only approved applications can be granted a role.';
    const role = c.a.role ?? (cfg.roles[a.pos] ? c.guild.roles.cache.get(cfg.roles[a.pos]) : null); if (!role) return '⛔ Pick a `role`, or set one for this position with `/recruit config`.';
    if (isDangerous(role) || role.permissions.has(P.Administrator)) return '⛔ Administrator-level roles can never be granted through recruitment.';
    const e = checkRole(c.guild, c.actor, role); if (e) return `⛔ ${e}`;
    const m = await c.member(a.uid); if (!m) return '⛔ The applicant is no longer in the server.'; if (m.roles.cache.has(role.id)) return `<@${a.uid}> already has ${role}.`;
    if (!(await c.confirm(`Give **${role.name}** to ${m.user.username} (application #${a.id})?`))) return 'Cancelled.';
    await m.roles.add(role, `recruitment #${a.id} by ${c.actor.user.tag}`); a.hist.push({ ts: Date.now(), by: c.actor.id, what: 'role granted', note: role.name }); save(c.store, a);
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'recruit.grant', phase: 'ok', detail: `#${a.id} ${role.name}` }); await dm(c, a.uid, `🎉 Welcome to the team in **${c.guild.name}**: you now have **${role.name}**.`);
    return `✅ Gave ${role} to <@${a.uid}>.`;
  },
  async 'recruit.status'(c) {
    const mine = appsOf(c.store, c.guild.id).filter((a) => a.uid === c.actor.id).sort((x, y) => y.id - x.id)[0]; if (!mine) return eph('You have not applied. Use the panel in the applications channel.');
    return eph(`Application **#${mine.id}** for **${POSITIONS[mine.pos]?.label ?? mine.pos}**: ${LABEL[mine.status]}${mine.status === 'info' && mine.ask ? `\nThe team asks: ${mine.ask}` : ''}`);
  },
  async 'recruit.withdraw'(c) {
    const a = appsOf(c.store, c.guild.id).find((x) => x.uid === c.actor.id && isOpen(x.status)); if (!a) return eph('You have no open application.');
    a.status = 'withdrawn'; a.decided = Date.now(); a.hist.push({ ts: Date.now(), by: c.actor.id, what: 'withdrawn' }); save(c.store, a); await repost(c, c.guild, a); return eph(`✅ Application #${a.id} withdrawn.`);
  },
};

async function finalize(i: any, d: Deps, pos: string, qs: Q[], answers: string[]) {
  const g: Guild = i.guild, cfg = cfgOf(d.store, g.id), ch: any = cfg.review ? g.channels.cache.get(cfg.review) : null;
  const why = blocked(appsOf(d.store, g.id), i.user.id, cfg.cooldown); if (why) return void i.reply(eph(`⛔ ${why}`));
  if (!ch?.isSendable?.()) return void i.reply(eph('⛔ Applications are not set up right now. Please tell staff.'));
  cfg.next += 1; d.store.set('cfg:recruit', g.id, cfg);
  const a: App = { id: cfg.next, gid: g.id, uid: i.user.id, name: i.user.username, pos, answers: qs.map((q, n) => ({ q: q.label, a: answers[n] ?? '' })), status: 'pending', ts: Date.now(), hist: [{ ts: Date.now(), by: i.user.id, what: 'submitted' }], follow: [] };
  const m = await ch.send({ ...reviewCard(a, g), content: cfg.reviewer ? `<@&${cfg.reviewer}> new application` : 'New application', allowedMentions: { roles: cfg.reviewer ? [cfg.reviewer] : [] } }).catch(() => null);
  if (!m) return void i.reply(eph('⛔ I could not deliver your application to the team. Please try again later.'));
  a.msg = m.id; save(d.store, a); d.store.del('appdraft', `${g.id}:${i.user.id}`);
  audit(d.store, d.client as any, { guildId: g.id, userId: i.user.id, feature: 'recruit.submit', phase: 'ok', detail: `#${a.id} ${pos}` });
  return void i.reply(eph(`✅ Application **#${a.id}** for **${POSITIONS[pos].label}** was submitted. You will be told here and by DM when the team decides.`));
}

/** Applicant replies from a DM: the button ids carry the server id because a DM has no guild. */
async function applicantReply(i: any, d: Deps, kind: string, gid: string, id: number) {
  const g = d.client.guilds.cache.get(gid), app = getApp(d.store, gid, id);
  if (!g || !app || app.uid !== i.user.id) return void i.reply(eph('This is not your application.'));
  const t = () => i.fields.getTextInputValue('t').trim().slice(0, 1000);
  if (kind === 'iv') { if (app.iv?.status !== 'requested') return void i.reply(eph('There is no open interview request.')); app.iv.status = 'scheduled'; app.hist.push({ ts: Date.now(), by: i.user.id, what: 'interview confirmed' }); save(d.store, app); await repost(d, g, app); await note(d, g, app, `applicant **confirmed** the interview: ${app.iv.note.slice(0, 150)}`); return void i.reply(eph('✅ Interview confirmed.')); }
  if (kind === 'ivb') return void i.showModal(modal(`apply:ivm:${gid}:${id}`, 'Suggest another time', [{ id: 't', label: 'Times that suit you', ph: 'e.g. Saturday 18:00 UTC', long: false }]));
  if (kind === 'ivm') { if (!app.iv) return void i.reply(eph('There is no interview request.')); app.iv.alt = t().slice(0, 150); app.hist.push({ ts: Date.now(), by: i.user.id, what: 'suggested another time', note: app.iv.alt }); save(d.store, app); await repost(d, g, app); await note(d, g, app, `applicant suggests another time: ${app.iv.alt}`); return void i.reply(eph('✅ Sent to the team.')); }
  if (kind === 'ir') { if (app.status !== 'info') return void i.reply(eph('The team is not waiting for an answer right now.')); return void i.showModal(modal(`apply:irm:${gid}:${id}`, 'Reply to the team', [{ id: 't', label: 'Your answer', ph: (app.ask ?? '').slice(0, 100) }])); }
  if (app.status !== 'info') return void i.reply(eph('The team is not waiting for an answer right now.'));
  const ans = t(); app.follow.push({ q: app.ask ?? '', a: ans }); app.answers.push({ q: `Follow-up: ${(app.ask ?? '').slice(0, 80)}`, a: ans }); app.status = 'pending'; app.hist.push({ ts: Date.now(), by: i.user.id, what: 'answered' });
  save(d.store, app); await repost(d, g, app); await note(d, g, app, 'the applicant answered your question.'); return void i.reply(eph('✅ Thanks, your answer was sent to the team.'));
}

export const component: Module['component'] = async (i, d) => {
  const parts = i.customId.split(':'); if (['iv', 'ivb', 'ivm', 'ir', 'irm'].includes(parts[1])) return applicantReply(i, d as Deps, parts[1], parts[2], Number(parts[3]));
  const [, kind, a1, a2] = parts, g: Guild = i.guild, cfg = cfgOf(d.store, g.id), dk = `${g.id}:${i.user.id}`;
  if (kind === 'pos') {
    const pos = i.values[0], why = blocked(appsOf(d.store, g.id), i.user.id, cfg.cooldown); if (why) return void i.reply(eph(`⛔ ${why}`)); if (!POSITIONS[pos] || !cfg.review) return void i.reply(eph('⛔ Applications are closed right now.'));
    d.store.set('appdraft', dk, { pos, a: [] as string[], ts: Date.now() }); const st = steps(questionsFor(pos));
    return void i.showModal(modal('apply:m:0', `${POSITIONS[pos].label} (1/${st.length})`, st[0].map((q) => ({ id: q.id, label: q.label, ph: q.ph, long: q.long }))));
  }
  if (kind === 'm' || kind === 'go') {
    const dr = d.store.get<{ pos: string; a: string[]; ts: number }>('appdraft', dk); if (!dr || Date.now() - dr.ts > 30 * 60_000) return void i.reply(eph('⚠️ This application timed out. Choose the position again on the panel.'));
    const qs = questionsFor(dr.pos), st = steps(qs), n = Number(a1);
    if (kind === 'go') return void i.showModal(modal(`apply:m:${n}`, `${POSITIONS[dr.pos].label} (${n + 1}/${st.length})`, st[n].map((q) => ({ id: q.id, label: q.label, ph: q.ph, long: q.long }))));
    const got = st[n].map((q) => i.fields.getTextInputValue(q.id).trim()); dr.a = [...dr.a.slice(0, n * 5), ...got]; d.store.set('appdraft', dk, dr);
    if (n + 1 < st.length) return void i.reply({ content: `Step ${n + 1}/${st.length} saved. Continue when you are ready.`, flags: MessageFlags.Ephemeral, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`apply:go:${n + 1}`).setLabel(`Continue (step ${n + 2}/${st.length})`).setStyle(ButtonStyle.Primary))] });
    return finalize(i, d as Deps, dr.pos, qs, dr.a);
  }
  const app = getApp(d.store, g.id, Number(a1));
  if (!app) return void i.reply(eph('This application no longer exists.'));
  if (!mayReview(cfg, i.member) || i.user.id === app.uid) return void i.reply(eph('⛔ Only reviewers (not the applicant) can do that.'));
  if (kind === 'full') return void i.reply({ content: app.answers.map((x) => `**${x.q}**\n${x.a}`).join('\n\n').slice(0, 1900), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (kind === 'claim') { if (!isOpen(app.status)) return void i.reply(eph('This application is closed.')); app.reviewer = i.user.id; app.hist.push({ ts: Date.now(), by: i.user.id, what: 'assigned' }); save(d.store, app); return void i.update(reviewCard(app, g)); }
  const act = a2 as Action;
  if (kind === 'a') {
    if (act === 'info' || act === 'interview' || act === 'reject') return void i.showModal(modal(`apply:rm:${app.id}:${act}`, act === 'info' ? 'Ask the applicant' : act === 'interview' ? 'Request an interview' : 'Reject application', [{ id: 't', label: act === 'info' ? 'Your question' : act === 'interview' ? 'Proposed time and details' : 'Reason (sent to the applicant)', req: act !== 'reject' }]));
    return finish(i, d as Deps, g, app, act, undefined);
  }
  if (kind === 'rm') return finish(i, d as Deps, g, app, act, i.fields.getTextInputValue('t'));
};

async function finish(i: any, d: Deps, g: Guild, app: App, act: Action, text: string | undefined) {
  const err = decide(app, act, i.user.id, text); if (err) return void i.reply(eph(`⛔ ${err}`));
  save(d.store, app); audit(d.store, d.client as any, { guildId: g.id, userId: i.user.id, feature: `recruit.${act}`, phase: 'ok', detail: `#${app.id}` });
  const pos = POSITIONS[app.pos]?.label ?? app.pos, btn = (id: string, l: string, s = ButtonStyle.Primary) => new ButtonBuilder().setCustomId(id).setLabel(l).setStyle(s);
  const payload: any = { allowedMentions: { parse: [] } };
  if (act === 'approve') payload.content = `🎉 Your **${pos}** application in **${g.name}** was **approved**. A moderator will follow up about your role.`;
  if (act === 'reject') payload.content = `Thank you for applying for **${pos}** in **${g.name}**. The team decided not to move forward.${text ? `\nReason: ${text}` : ''}`;
  if (act === 'hold') payload.content = `⏸️ Your **${pos}** application in **${g.name}** is on hold. We have not forgotten it.`;
  if (act === 'info') Object.assign(payload, { content: `❓ The team has a question about your **${pos}** application in **${g.name}**:\n> ${text}`, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`apply:ir:${g.id}:${app.id}`, 'Answer'))] });
  if (act === 'interview') Object.assign(payload, { content: `🎙️ The team would like to interview you for **${pos}** in **${g.name}**:\n> ${text}`, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`apply:iv:${g.id}:${app.id}`, 'Confirm', ButtonStyle.Success), btn(`apply:ivb:${g.id}:${app.id}`, 'Suggest another time', ButtonStyle.Secondary))] });
  const sent = await dm(d, app.uid, payload);
  await repost(d, g, app); const say = sent ? '' : ' (the applicant has DMs closed, so tell them in the server)';
  if (i.isModalSubmit()) return void i.reply(eph(`✅ #${app.id}: ${LABEL[app.status]}${say}`)); // buttons: the card was already refreshed, the runtime acknowledges the click
}
