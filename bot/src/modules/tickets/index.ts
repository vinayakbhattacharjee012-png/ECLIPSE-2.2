import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, FileUploadBuilder, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, type Guild, type TextChannel } from 'discord.js';
import { emitEclipse } from '../../core/bus.ts';
import { audit } from '../../core/audit.ts';
import { gate, refuse } from '../../core/guard.ts';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { eph, fmtDur } from '../util.ts';
import { needsReminder, slaOf, slaState, parseQuestions, ratingStats, summarySystem, transcriptForAi, type Rating } from './config.ts';
import { callAI } from '../ai.ts';
import { schedule } from '../../core/scheduler.ts';
import { FORMATS, MAX_BUTTON_TYPES, MAX_TYPES, PRESETS, PRIORITIES, PRIORITY_COLOR, PRIORITY_ICON, cfgOf, formatTranscript, formatTranscriptHtml, isPriority, isStaff, nextNumber, openCount, parseReasons, sanitizeName, saveCfg, slug, ticketName, validPattern, validateType, type Line, type Priority, type Ticket, type TicketCfg, type TicketType, type TranscriptFormat } from './config.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { COLOR } from '../../ui/theme.ts';
import { addNote, flowOf, moveTo, stageOf } from './flow.ts';

type Lite = Pick<Deps, 'client' | 'store'>;
const btn = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...c: any[]) => new ActionRowBuilder<any>().addComponents(...c);
const ticketOf = (s: Lite['store'], chId: string | undefined) => (chId ? s.get<Ticket>('ticket', chId) : undefined);
const pad = (n: number) => String(n).padStart(4, '0');
const typeLine = (t: TicketType) => `${t.emoji ?? `${EM.community.ticket}`} **${t.label}** (\`${t.id}\`)`;
const logChannel = (d: Lite, g: Guild, cfg: TicketCfg): any => { const id = cfg.transcripts ?? cfg.log ?? d.store.get<any>('cfg:cfg', g.id)?.logChannel; return id ? g.channels.cache.get(id) : undefined; };

// ── cards ────────────────────────────────────────────────────────────────────
/** The public panel: one button per type (up to 10) or one select menu (up to 25). */
export function panelPayload(cfg: TicketCfg, ids: string[], style: 'buttons' | 'select', title: string, description: string) {
  const types = ids.map((id) => cfg.types[id]).filter(Boolean);
  const controls = style === 'select'
    ? [row(new StringSelectMenuBuilder().setCustomId('tickets:pick').setPlaceholder('🎫 What do you need help with?').addOptions(types.map((t) => ({ label: t.label, value: t.id, description: (t.description || 'Open a private ticket').slice(0, 100), emoji: t.emoji ?? '🎫' }))))]
    : Array.from({ length: Math.ceil(types.length / 5) }, (_, k) => row(...types.slice(k * 5, k * 5 + 5).map((t, j) => { const b = btn(`tickets:open:${t.id}`, t.label, k === 0 && j === 0 ? ButtonStyle.Primary : ButtonStyle.Secondary); b.setEmoji(t.emoji ?? '🎫'); return b; })));
  return panel({ dividers: true, title, badge: '🟢 Support is open · only you and staff can see your ticket', accent: COLOR.brand, icon: 'shield',
    body: [description,
      `**📂 What can we help with?**\n${types.map((t) => `${t.emoji ?? `${EM.community.ticket}`} **${t.label}**\n-# ${(t.description || 'Open a private ticket').slice(0, 120)}`).join('\n')}`,
      `**🧭 How it works**\n1️⃣ ${style === 'select' ? 'Pick a topic in the menu below' : 'Press the button for your topic'}\n2️⃣ A private channel opens for you and our team\n3️⃣ Explain the problem; staff reply right there\n4️⃣ A transcript is saved when it closes`,
      '**💡 Before you open one**\n› Have screenshots, links or IDs ready\n› One ticket per issue, please\n› Don\'t ping staff; we see every new ticket'],
    controls, footer: `${EM.system.eclipse} Eclipse · Support · ${types.length} topic${types.length === 1 ? '' : 's'}` });
}

/** The card pinned at the top of every ticket channel. Re-rendered when claimed / re-prioritised / moved. */
export function ticketCard(t: Ticket, ty: TicketType | undefined, types: TicketType[] = []) {
  const body = [
    `<@${t.owner}>${ty?.roles.length ? ' ' + ty.roles.map((r) => `<@&${r}>`).join(' ') : ''}`,
    rows([['Opened by', `<@${t.owner}>`], ['Type', ty ? typeLine(ty) : t.type], ['Reason', t.reason.slice(0, 100)], ['Priority', `${PRIORITY_ICON[t.priority]} ${t.priority}`], ['Claimed by', t.claimed ? `<@${t.claimed}>` : 'No one yet']]),
    `**Details**\n${t.details.slice(0, 900)}${t.shot ? `\n> 📎 [Screenshot](${t.shot})` : ''}`,
    ...(ty?.welcome ? [ty.welcome.slice(0, 500)] : []),
  ];
  return panel({ dividers: true, title: `🎫 Ticket #${pad(t.number)} · ${ty?.label ?? t.type}`, badge: `${PRIORITY_ICON[t.priority]} ${t.priority} priority`, accent: PRIORITY_COLOR[t.priority], icon: 'shield', body,
    controls: t.closed ? [row(btn('tickets:reopen', 'Reopen', ButtonStyle.Success), btn('tickets:tr', 'Transcript'), btn('tickets:del', 'Delete', ButtonStyle.Danger))]
      : [row(btn('tickets:claim', t.claimed ? 'Unclaim' : 'Claim', ButtonStyle.Success), btn('tickets:tr', 'Transcript'), btn('tickets:close', 'Close', ButtonStyle.Danger), btn('tickets:rn', 'Rename'), btn('tickets:nf', 'Notify')),
        row(new UserSelectMenuBuilder().setCustomId('tickets:add').setPlaceholder('Add a member to this ticket (staff)').setMinValues(1).setMaxValues(1)),
        row(new UserSelectMenuBuilder().setCustomId('tickets:rm').setPlaceholder('Remove a member from this ticket (staff)').setMinValues(1).setMaxValues(1)),
        ...(types.length > 1 ? [row(new StringSelectMenuBuilder().setCustomId('tickets:mv').setPlaceholder('Change category (staff)').addOptions(types.slice(0, 25).map((x) => ({ label: x.label.slice(0, 100), value: x.id, default: x.id === t.type }))))] : [])],
    footer: `${EM.system.eclipse} Eclipse · Support · opened <t:${Math.floor(t.created / 1000)}:R>` });
}

async function refreshCard(guild: Guild, ch: TextChannel, t: Ticket, cfg: TicketCfg) {
  const m = t.msg ? await ch.messages.fetch(t.msg).catch(() => null) : null;
  await (m as any)?.edit(edit(ticketCard(t, cfg.types[t.type], Object.values(cfg.types)))).catch(() => {}); void guild;
}

// ── transcripts + closing ────────────────────────────────────────────────────
async function buildTranscript(ch: TextChannel, header: string[], format: TranscriptFormat = 'text'): Promise<AttachmentBuilder[]> {
  const lines: Line[] = []; let before: string | undefined;
  for (let k = 0; k < 10; k++) { // up to 1000 messages
    const b = await ch.messages.fetch({ limit: 100, before }).catch(() => null); if (!b?.size) break;
    for (const m of b.values()) lines.push({ ts: m.createdAt.toISOString(), author: m.author.tag, content: m.content || (m.components.length || m.embeds.length ? '[card]' : ''), attachments: [...m.attachments.values()].map((a) => a.url) });
    before = b.last()!.id; if (b.size < 100) break;
  }
  lines.reverse();
  const files: AttachmentBuilder[] = [];
  if (format !== 'html') files.push(new AttachmentBuilder(Buffer.from(formatTranscript(header, lines)), { name: `transcript-${ch.name}.txt` }));
  if (format !== 'text') files.push(new AttachmentBuilder(Buffer.from(formatTranscriptHtml(header, lines)), { name: `transcript-${ch.name}.html` }));
  return files;
}
const headerOf = (t: Ticket, cfg: TicketCfg, extra: string[] = []) => [`Ticket #${pad(t.number)} · ${cfg.types[t.type]?.label ?? t.type}`, `Opened by: ${t.owner}`, `Reason: ${t.reason}`, `Priority: ${t.priority}`, `Claimed by: ${t.claimed ?? '-'}`, `Opened: ${new Date(t.created).toISOString()}`, ...extra];

/** One line per ticket event in the log channel (claims, renames, member changes, reopen, delete). Best effort. */
async function tlog(d: Lite, guild: Guild, cfg: TicketCfg, t: Ticket, text: string) {
  const log = logChannel(d, guild, cfg); if (log?.isSendable()) await log.send({ content: `🎫 **#${pad(t.number)}** ${text}`, allowedMentions: { parse: [] } }).catch(() => {});
}
async function reopenTicket(d: Lite, guild: Guild, ch: TextChannel, t: Ticket, cfg: TicketCfg, by: string) {
  delete t.closed; t.firstReply = undefined; d.store.set('ticket', ch.id, t); d.store.del('ticketdone', `${guild.id}:${t.number}`);
  await ch.permissionOverwrites.edit(t.owner, { SendMessages: true }).catch(() => {}); await refreshCard(guild, ch, t, cfg);
  await ch.send({ content: `🔓 Ticket reopened by <@${by}>. <@${t.owner}>`, allowedMentions: { users: [t.owner] } }).catch(() => {});
  audit(d.store, d.client, { guildId: guild.id, userId: by, feature: 'ticket.reopen', phase: 'ok', detail: `#${t.number}` }); await tlog(d, guild, cfg, t, `🔓 reopened by <@${by}>`);
}
async function deleteTicket(d: Lite, guild: Guild, ch: TextChannel, t: Ticket, cfg: TicketCfg, by: string) {
  d.store.del('ticket', ch.id); audit(d.store, d.client, { guildId: guild.id, userId: by, feature: 'ticket.delete', phase: 'ok', detail: `#${t.number}` });
  await tlog(d, guild, cfg, t, `🗑️ channel deleted by <@${by}>`); await ch.delete(`ticket #${t.number} deleted by ${by}`).catch(() => {});
}

/** Save a transcript (log channel + DM), then delete the channel (or keep it closed when close_mode is keep). Returns whether a log channel received it. */
async function closeTicket(d: Lite, guild: Guild, ch: TextChannel, by: string, reason: string) {
  const t = ticketOf(d.store, ch.id); if (!t) return false;
  const cfg = cfgOf(d.store, guild.id), files = await buildTranscript(ch, headerOf(t, cfg, [`Closed by: ${by}`, `Close reason: ${reason || '-'}`]), cfg.transcriptFormat);
  const log = logChannel(d, guild, cfg); let logged = false;
  if (log?.isSendable()) {
    await log.send(panel({ dividers: true, title: `🎫 Ticket #${pad(t.number)} closed`, badge: cfg.types[t.type]?.label ?? t.type, accent: COLOR.neutral, icon: 'shield',
      body: [rows([['Opened by', `<@${t.owner}>`], ['Reason', t.reason.slice(0, 100)], ['Claimed by', t.claimed ? `<@${t.claimed}>` : '—'], ['Closed by', `<@${by}>`], ['Close reason', reason ? reason.slice(0, 200) : '—'], ['Open for', fmtDur(Date.now() - t.created)]])] })).catch(() => {});
    logged = !!(await log.send({ files, allowedMentions: { parse: [] } }).catch(() => null));
  }
  if (cfg.dmTranscript) await (await d.client.users.fetch(t.owner).catch(() => null))?.send({ content: `Your ticket **#${pad(t.number)}** in **${guild.name}** was closed${reason ? `: ${reason.slice(0, 200)}` : '.'} Transcript attached.`, files: files.map((f) => new AttachmentBuilder(f.attachment as Buffer, { name: f.name ?? 'transcript.txt' })) }).catch(() => {});
  audit(d.store, d.client, { guildId: guild.id, userId: by, feature: 'ticket.close', phase: 'ok', detail: `#${t.number} ${reason}`.slice(0, 200) });
  emitEclipse({ type: 'ticket_close', gid: guild.id, uid: t.owner, key: `${t.number}:${t.created}`, ticket: { number: t.number, type: t.type, priority: t.priority } });
  const rate = new ActionRowBuilder<ButtonBuilder>().addComponents([1, 2, 3, 4, 5].map((n) => new ButtonBuilder().setCustomId(`tickets:rate:${guild.id}:${t.number}:${n}`).setLabel('★'.repeat(n)).setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary)));
  d.store.set('ticketRate', `${guild.id}:${t.number}`, { owner: t.owner, claimed: t.claimed, ts: Date.now(), score: 0 });
  await (await d.client.users.fetch(t.owner).catch(() => null))?.send({ content: `How was your support for ticket **#${pad(t.number)}** in **${guild.name}**? Tap a rating.`, components: [rate] }).catch(() => {});
  d.store.set('ticketdone', `${guild.id}:${t.number}`, { claimed: t.claimed, opened: t.created, closed: Date.now(), first: t.firstReply });
  if (cfg.closeMode === 'keep') {
    t.closed = { by, ts: Date.now(), reason: reason.slice(0, 200) }; d.store.set('ticket', ch.id, t);
    await ch.permissionOverwrites.edit(t.owner, { SendMessages: false }).catch(() => {}); await refreshCard(guild, ch, t, cfg);
    await ch.send({ content: `🔒 Ticket closed by <@${by}>${reason ? `: ${reason.slice(0, 200)}` : '.'} It stays here for ${cfg.retainHours ?? 48}h unless a staff member deletes it.`, components: [row(btn('tickets:reopen', 'Reopen', ButtonStyle.Success), btn('tickets:del', 'Delete channel', ButtonStyle.Danger))], allowedMentions: { parse: [] } }).catch(() => {});
    schedule(d as Deps, { at: Date.now() + (cfg.retainHours ?? 48) * 3_600_000, kind: 'tdel', module: 'tickets', guildId: guild.id, data: { ch: ch.id, ts: t.closed.ts } });
    return logged;
  }
  d.store.del('ticket', ch.id); await ch.delete(`ticket #${t.number} closed by ${by}`).catch(() => {});
  return logged;
}

// ── helpers for slash handlers ───────────────────────────────────────────────
const staffOf = (c: HCtx, t: Ticket) => isStaff([...c.actor.roles.cache.keys()], cfgOf(c.store, c.guild.id).types[t.type], c.actor.permissions.has(P.ManageMessages));
function here(c: HCtx, allowClosed = false): { t: Ticket; ch: TextChannel; cfg: TicketCfg } | string {
  const t = ticketOf(c.store, c.channel?.id); if (!t || t.gid !== c.guild.id) return 'Run this inside a ticket channel.';
  if (t.closed && !allowClosed) return 'This ticket is closed. Use `/ticket reopen` or `/ticket delete`.';
  return { t, ch: c.channel as TextChannel, cfg: cfgOf(c.store, c.guild.id) };
}
const needStaff = (c: HCtx, t: Ticket) => (staffOf(c, t) ? null : '⛔ Only ticket staff can do that.');
const typeOr = (cfg: TicketCfg, id: unknown) => { const k = slug(String(id ?? '')); return cfg.types[k] ? { ty: cfg.types[k] } : { err: `Unknown type \`${k}\`. Types: ${Object.keys(cfg.types).map((x) => `\`${x}\``).join(', ') || 'none yet — use /ticket quicksetup'}.` }; };
const settings = (cfg: TicketCfg) => panel({ dividers: true, title: 'Ticket settings', accent: COLOR.brand, icon: 'shield', ephemeral: true,
  body: [rows([['Types', Object.keys(cfg.types).length], ['Log channel', cfg.log ? `<#${cfg.log}>` : '—'], ['Transcripts to', cfg.transcripts ? `<#${cfg.transcripts}>` : cfg.log ? 'log channel' : '—'], ['Max open per user', cfg.maxOpen], ['After closing', cfg.closeMode === 'keep' ? `keep ${cfg.retainHours ?? 48}h, reopen possible` : 'delete the channel'], ['Close reason required', cfg.closeReason ? 'yes' : 'no'], ['DM transcript to opener', cfg.dmTranscript ? 'yes' : 'no'], ['Transcript format', cfg.transcriptFormat], ['Channel names', `\`${cfg.namePattern}\``]])] });
const sendable = (ch: any) => !!ch?.isSendable?.() && ch.guild;

export const H: Record<string, Handler> = {
  // ── configuration ──
  async 'ticket.setup'(c) {
    const cfg = cfgOf(c.store, c.guild.id), a = c.a;
    for (const [k, v] of [['log', a.log], ['transcripts', a.transcripts]] as const) if (v) { if (!sendable(v)) return `⛔ \`${k}\` must be a text channel I can send in.`; cfg[k] = v.id; }
    if (a.max_open !== undefined) cfg.maxOpen = Math.min(10, Math.max(1, Math.floor(Number(a.max_open))));
    if (a.close_reason !== undefined) cfg.closeReason = !!a.close_reason;
    if (a.dm_transcript !== undefined) cfg.dmTranscript = !!a.dm_transcript;
    if (a.remind_hours !== undefined) cfg.remindHours = Number(a.remind_hours) > 0 ? Math.min(168, Math.floor(Number(a.remind_hours))) : undefined;
    if (a.transcript_format) { const f = String(a.transcript_format).toLowerCase() as TranscriptFormat; if (!FORMATS.includes(f)) return `⛔ transcript_format: ${FORMATS.join(' | ')}`; cfg.transcriptFormat = f; }
    if (a.name_pattern) { if (!validPattern(String(a.name_pattern))) return '⛔ Name pattern must be ≤ 40 characters and include `{number}`. Tokens: `{type}` `{number}` `{user}`.'; cfg.namePattern = String(a.name_pattern); }
    if (a.close_mode) { if (!['delete', 'keep'].includes(String(a.close_mode))) return '⛔ close_mode: delete | keep.'; cfg.closeMode = a.close_mode; }
    if (a.retain_hours !== undefined) cfg.retainHours = Math.min(720, Math.max(1, Math.floor(Number(a.retain_hours))));
    saveCfg(c.store, c.guild.id, cfg); return settings(cfg);
  },
  async 'ticket.quicksetup'(c) {
    const cfg = cfgOf(c.store, c.guild.id), cat = c.a.category; if (cat && cat.type !== ChannelType.GuildCategory) return '⛔ `category` must be a Category channel.';
    const added: string[] = [];
    for (const p of PRESETS) { if (cfg.types[p.id] || Object.keys(cfg.types).length >= MAX_TYPES) continue; cfg.types[p.id] = { ...p, category: cat?.id, roles: c.a.role ? [c.a.role.id] : [] }; added.push(p.label); }
    if (c.a.log) { if (!sendable(c.a.log)) return '⛔ `log` must be a text channel I can send in.'; cfg.log = c.a.log.id; }
    saveCfg(c.store, c.guild.id, cfg); return added.length ? `✅ Added ${added.join(', ')}. Post a panel with \`/ticket panel\`.` : 'All preset types already exist.';
  },
  async 'ticket.type-add'(c) {
    const cfg = cfgOf(c.store, c.guild.id), a = c.a, id = slug(String(a.id)); if (cfg.types[id]) return `⛔ Type \`${id}\` already exists. Use /ticket type-edit.`;
    if (Object.keys(cfg.types).length >= MAX_TYPES) return `⛔ Limit of ${MAX_TYPES} types reached.`;
    if (a.category && a.category.type !== ChannelType.GuildCategory) return '⛔ `category` must be a Category channel (it is where this type\'s tickets are created).';
    if (a.role && a.role.id === c.guild.id) return '⛔ @everyone cannot be a handler role.';
    const t: TicketType = { id, label: String(a.label).trim(), emoji: a.emoji ? String(a.emoji).trim() : undefined, description: String(a.description ?? '').trim(), category: a.category?.id, roles: a.role ? [a.role.id] : [], reasons: parseReasons(a.reasons), welcome: a.welcome ? String(a.welcome) : undefined, questions: a.questions ? parseQuestions(a.questions) : undefined, priority: (a.priority ?? 'normal') as Priority };
    const err = validateType(t); if (err) return `⛔ ${err}`;
    cfg.types[id] = t; saveCfg(c.store, c.guild.id, cfg); return `✅ Added ${typeLine(t)}${t.reasons.length ? ` with ${t.reasons.length} reason(s)` : ''}.`;
  },
  async 'ticket.type-edit'(c) {
    const cfg = cfgOf(c.store, c.guild.id), a = c.a, r = typeOr(cfg, a.id); if (!r.ty) return `⛔ ${r.err}`; const t = { ...r.ty };
    if (a.label) t.label = String(a.label).trim(); if (a.emoji) t.emoji = String(a.emoji).trim(); if (a.description !== undefined) t.description = String(a.description).trim();
    if (a.category) { if (a.category.type !== ChannelType.GuildCategory) return '⛔ `category` must be a Category channel.'; t.category = a.category.id; }
    if (a.add_role) { if (a.add_role.id === c.guild.id) return '⛔ @everyone cannot be a handler role.'; t.roles = [...new Set([...t.roles, a.add_role.id])].slice(0, 10); }
    if (a.remove_role) t.roles = t.roles.filter((x) => x !== a.remove_role.id);
    if (a.reasons !== undefined) t.reasons = parseReasons(a.reasons); if (a.welcome !== undefined) t.welcome = String(a.welcome) || undefined; if (a.priority) t.priority = a.priority;
    if (a.questions !== undefined) t.questions = parseQuestions(a.questions).length ? parseQuestions(a.questions) : undefined;
    const err = validateType(t); if (err) return `⛔ ${err}`; cfg.types[t.id] = t; saveCfg(c.store, c.guild.id, cfg); return `✅ Updated ${typeLine(t)}. Re-post the panel to show label changes.`;
  },
  async 'ticket.type-remove'(c) {
    const cfg = cfgOf(c.store, c.guild.id), r = typeOr(cfg, c.a.id); if (!r.ty) return `⛔ ${r.err}`; delete cfg.types[r.ty.id]; saveCfg(c.store, c.guild.id, cfg);
    return `🗑️ Removed \`${r.ty.id}\`. Open tickets stay open; panels that still show it will say the type no longer exists.`;
  },
  async 'ticket.reopen'(c) {
    const t = ticketOf(c.store, c.channel?.id); if (!t || t.gid !== c.guild.id) return 'Run this inside a ticket channel.'; if (!t.closed) return 'This ticket is not closed.';
    const cfg = cfgOf(c.store, c.guild.id); if (!staffOf(c, t) && t.owner !== c.actor.id) return '⛔ Only staff or the opener can reopen this ticket.';
    await reopenTicket(c, c.guild, c.channel as TextChannel, t, cfg, c.actor.id); return;
  },
  async 'ticket.delete'(c) {
    const t = ticketOf(c.store, c.channel?.id); if (!t || t.gid !== c.guild.id) return 'Run this inside a ticket channel.';
    const cfg = cfgOf(c.store, c.guild.id); if (!staffOf(c, t)) return '⛔ Only ticket staff can delete a ticket channel.';
    if (!(await c.confirm(`Permanently delete this ticket channel? The transcript was ${t.closed ? 'already saved when it was closed' : 'NOT saved yet; use /ticket close to keep one'}.`))) return;
    await deleteTicket(c, c.guild, c.channel as TextChannel, t, cfg, c.actor.id); return;
  },
  async 'ticket.stats'(c) {
    const st = ratingStats(c.store.entries<Rating>('ticketRate', `${c.guild.id}:`).map(([, r]) => r).filter((r) => r.score > 0));
    const open = c.store.entries<Ticket>('ticket').filter(([, t]) => t.gid === c.guild.id && !t.closed).length;
    const dn = c.store.entries<any>('ticketdone', `${c.guild.id}:`).map(([, v]) => v), avg = (a: number[]) => (a.length ? fmtDur(a.reduce((x, y) => x + y, 0) / a.length) : '—');
    const first = avg(dn.filter((x) => x.first).map((x) => x.first - x.opened)), resolve = avg(dn.map((x) => x.closed - x.opened));
    return panel({ dividers: true, title: `${EM.community.ticket} Ticket stats`, accent: COLOR.brand, icon: 'shield', ephemeral: true,
      body: [rows([['Open now', open], ['Closed (tracked)', dn.length], ['Avg first staff reply', first], ['Avg time to close', resolve], ['Ratings', st.n], ['Average rating', st.n ? `${'★'.repeat(Math.round(st.avg))} ${st.avg}/5` : '—']]),
        st.staff.length ? `**By staff (claimed tickets)**\n${st.staff.slice(0, 10).map((x) => `> <@${x.id}> · ${x.avg}/5 from ${x.n} rating(s)`).join('\n')}` : '> No rated, claimed tickets yet.'] });
  },
  async 'ticket.types'(c) {
    const cfg = cfgOf(c.store, c.guild.id), l = Object.values(cfg.types);
    return panel({ dividers: true, title: 'Ticket types', badge: `${l.length} of ${MAX_TYPES}`, accent: COLOR.brand, icon: 'shield', ephemeral: true,
      body: [l.map((t) => `${typeLine(t)}\n> **Where:** ${t.category ? `<#${t.category}>` : 'no category'} · **Handlers:** ${t.roles.length ? t.roles.map((r) => `<@&${r}>`).join(' ') : 'Manage Messages'} · **Priority:** ${t.priority}\n> **Reasons:** ${t.reasons.length ? t.reasons.join(' · ') : 'free text'}`).join('\n') || 'No types yet. Run `/ticket quicksetup` or `/ticket type-add`.'] });
  },
  async 'ticket.panel'(c) {
    const cfg = cfgOf(c.store, c.guild.id), ch: any = c.a.channel ?? c.channel; if (!sendable(ch)) return '⛔ Pick a text channel I can send in.';
    const ids = c.a.types ? String(c.a.types).split(/[|,\s]+/).filter(Boolean).map(slug) : Object.keys(cfg.types), bad = ids.filter((i) => !cfg.types[i]);
    if (bad.length) return `⛔ Unknown type(s): ${bad.map((b) => `\`${b}\``).join(', ')}.`; if (!ids.length) return '⛔ No ticket types yet. Run `/ticket quicksetup` first.';
    const style = String(c.a.style ?? (ids.length > MAX_BUTTON_TYPES ? 'select' : 'buttons')); if (style !== 'buttons' && style !== 'select') return '⛔ style: buttons | select.';
    if (style === 'buttons' && ids.length > MAX_BUTTON_TYPES) return `⛔ Buttons fit ${MAX_BUTTON_TYPES} types. Use \`style:select\` or pick fewer types.`;
    if (ids.length > MAX_TYPES) return `⛔ At most ${MAX_TYPES} types per panel.`;
    await ch.send(panelPayload(cfg, ids, style, String(c.a.title ?? `${EM.community.ticket} Support`).slice(0, 100), String(c.a.description ?? 'Need help? Open a private ticket and our team will reply here.').slice(0, 500)));
    return { content: `✅ Panel posted in ${ch}.`, flags: MessageFlags.Ephemeral };
  },
  // ── inside a ticket ──
  async 'ticket.claim'(c) { const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; return claimTicket(c, h, c.actor.id); },
  async 'ticket.unclaim'(c) {
    const h = here(c); if (typeof h === 'string') return h; if (!h.t.claimed) return 'Nobody has claimed this ticket.';
    if (h.t.claimed !== c.actor.id && !c.actor.permissions.has(P.ManageGuild)) return '⛔ Only the claimer or a server manager can unclaim.';
    return claimTicket(c, h, undefined);
  },
  async 'ticket.transfer'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; const m = await c.member(c.a.user.id);
    if (!m || !isStaff([...m.roles.cache.keys()], h.cfg.types[h.t.type], m.permissions.has(P.ManageMessages))) return '⛔ That person is not staff for this ticket type.'; return claimTicket(c, h, m.id);
  },
  async 'ticket.close'(c) {
    const h = here(c); if (typeof h === 'string') return h; if (!staffOf(c, h.t) && h.t.owner !== c.actor.id) return '⛔ Only staff or the opener can close this ticket.';
    const reason = String(c.a.reason ?? '').trim().slice(0, 300); if (h.cfg.closeReason && !reason) return '⛔ This server requires a close reason: `/ticket close reason:…`.';
    if (!(await c.confirm('Close this ticket and save a transcript?'))) return;
    const logged = await closeTicket(c, c.guild, h.ch, c.actor.id, reason); return logged ? undefined : 'Closed. No log channel is set, so the transcript was only sent to the opener (if DMs are on). Set one with `/ticket setup`.';
  },
  async 'ticket.transcript'(c) {
    const h = here(c, true); if (typeof h === 'string') return h; if (!staffOf(c, h.t) && h.t.owner !== c.actor.id) return '⛔ Only staff or the opener can do that.';
    return { files: await buildTranscript(h.ch, headerOf(h.t, h.cfg), h.cfg.transcriptFormat) };
  },
  async 'ticket.adduser'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; if (!(await c.member(c.a.user.id))) return 'That user is not in this server.';
    await h.ch.permissionOverwrites.edit(c.a.user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }); return `✅ Added ${c.a.user}.`;
  },
  async 'ticket.removeuser'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; const id = c.a.user.id;
    if (id === h.t.owner) return '⛔ You cannot remove the ticket opener.'; if (id === c.client.user?.id) return '⛔ I stay in the ticket.';
    const m = await c.member(id); if (m && isStaff([...m.roles.cache.keys()], h.cfg.types[h.t.type], m.permissions.has(P.ManageMessages))) return '⛔ That person is staff for this ticket.';
    await h.ch.permissionOverwrites.delete(id); return `✅ Removed ${c.a.user}.`;
  },
  async 'ticket.rename'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; const n = sanitizeName(String(c.a.name)); if (!n) return '⛔ Use letters, numbers, `-` or `_`.';
    await h.ch.setName(n, `renamed by ${c.actor.user.tag}`); return `✅ Renamed to \`${n}\`.`;
  },
  async 'ticket.stage'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; const err = moveTo(c.store, c.guild.id, h.t, c.actor.id, String(c.a.stage));
    if (err) return `⛔ ${err}`; audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'ticket.stage', phase: 'ok', detail: `#${h.t.number} → ${c.a.stage}` }); return `🔁 Ticket stage is now **${c.a.stage}**.`;
  },
  async 'ticketnote.add'(c) { // private: only the staff member sees the reply, and nothing is posted in the channel
    const h = here(c, true); if (typeof h === 'string') return eph(h); const e = needStaff(c, h.t); if (e) return eph(e); const err = addNote(c.store, c.guild.id, h.t.number, c.actor.id, String(c.a.text));
    return eph(err ? `⛔ ${err}` : `🔒 Private note saved. The ticket opener can't see it.`);
  },
  async 'ticketnote.view'(c) {
    const h = here(c, true); if (typeof h === 'string') return eph(h); const e = needStaff(c, h.t); if (e) return eph(e); const f = flowOf(c.store, c.guild.id, h.t.number);
    return { content: `**Ticket #${h.t.number}** · stage **${stageOf(f, h.t)}**\n${f.notes.slice(-10).map((n) => `<t:${Math.floor(n.ts / 1000)}:R> <@${n.by}>: ${n.t}`).join('\n') || 'No private notes yet.'}`.slice(0, 1900), flags: 64, allowedMentions: { parse: [] } };
  },
  async 'ticket.priority'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; if (!isPriority(c.a.level)) return `⛔ level: ${PRIORITIES.join(' | ')}.`;
    h.t.priority = c.a.level; c.store.set('ticket', h.ch.id, h.t); await refreshCard(c.guild, h.ch, h.t, h.cfg); return `${PRIORITY_ICON[h.t.priority]} Priority set to **${h.t.priority}**.`;
  },
  async 'ticket.move'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e; const r = typeOr(h.cfg, c.a.type); if (!r.ty) return `⛔ ${r.err}`;
    const cat = r.ty.category && c.guild.channels.cache.get(r.ty.category); if (cat && cat.type !== ChannelType.GuildCategory) return '⛔ That type\'s category no longer exists. Fix it with /ticket type-edit.';
    if (cat) await h.ch.setParent(cat.id, { lockPermissions: false });
    for (const rid of r.ty.roles.filter((x) => c.guild.roles.cache.has(x))) await h.ch.permissionOverwrites.edit(rid, { ViewChannel: true, SendMessages: true, ManageMessages: true, ReadMessageHistory: true, AttachFiles: true });
    h.t.type = r.ty.id; c.store.set('ticket', h.ch.id, h.t); await refreshCard(c.guild, h.ch, h.t, h.cfg); return `✅ Moved to ${typeLine(r.ty)}${cat ? ` (${cat})` : ''}.`;
  },
  async 'ticket.info'(c) {
    const h = here(c, true); if (typeof h === 'string') return h; if (!staffOf(c, h.t) && h.t.owner !== c.actor.id) return '⛔ Only staff or the opener can do that.';
    const ty = h.cfg.types[h.t.type]; return panel({ dividers: true, title: `Ticket #${pad(h.t.number)}`, badge: `${PRIORITY_ICON[h.t.priority]} ${h.t.priority}`, accent: PRIORITY_COLOR[h.t.priority], ephemeral: true,
      body: [rows([['Opened by', `<@${h.t.owner}>`], ['Type', ty ? typeLine(ty) : h.t.type], ['Reason', h.t.reason.slice(0, 100)], ['Claimed by', h.t.claimed ? `<@${h.t.claimed}>` : '—'], ['Open for', fmtDur(Date.now() - h.t.created)]]), `**Details**\n${h.t.details.slice(0, 900)}`] });
  },
  async 'ticket.summarize'(c) {
    const h = here(c); if (typeof h === 'string') return h; const e = needStaff(c, h.t); if (e) return e;
    const got = await (c.channel as any)?.messages?.fetch({ limit: 100 }).catch(() => null); if (!got) return '⛔ I could not read this ticket channel.';
    const msgs = [...got.values()].reverse().map((m: any) => ({ author: m.member?.displayName ?? m.author.username, opener: m.author.id === h.t.owner, bot: m.author.bot, text: m.content ?? '' }));
    const text = transcriptForAi(msgs); if (!text) return eph('Nothing to summarise yet: this ticket has no messages from people.');
    const r = await callAI(summarySystem(Object.keys(h.cfg.types)), text);
    return r.ok ? { content: `${r.text.slice(0, 1700)}\n\n-# AI summary of the last ${msgs.length} messages. Suggestions only; nothing was changed.`, allowedMentions: { parse: [] as never[] }, flags: MessageFlags.Ephemeral } : eph(r.notice);
  },
  async 'ticket.list'(c) {
    const cfg = cfgOf(c.store, c.guild.id), only = c.a.type ? slug(String(c.a.type)) : undefined;
    const l = c.store.entries<Ticket>('ticket').filter(([, t]) => t.gid === c.guild.id && !t.closed && (!only || t.type === only) && (!c.a.user || t.owner === c.a.user.id)).sort((a, b) => a[1].number - b[1].number);
    return panel({ dividers: true, title: 'Open tickets', badge: `${l.length} open`, accent: COLOR.brand, icon: 'shield', ephemeral: true,
      body: [l.slice(0, 20).map(([ch, t]) => `> ${PRIORITY_ICON[t.priority]} **#${pad(t.number)}** <#${ch}> · ${cfg.types[t.type]?.label ?? t.type} · <@${t.owner}> · ${t.claimed ? `claimed by <@${t.claimed}>` : '**unclaimed**'}`).join('\n') || '> No open tickets.'] });
  },
};

async function claimTicket(c: Pick<HCtx, 'client' | 'store' | 'guild'>, h: { t: Ticket; ch: TextChannel; cfg: TicketCfg }, by: string | undefined) {
  h.t.claimed = by; c.store.set('ticket', h.ch.id, h.t); await refreshCard(c.guild, h.ch, h.t, h.cfg); void tlog(c, c.guild, h.cfg, h.t, by ? `🙋 assigned to <@${by}>` : '↩️ unclaimed');
  return by ? `🙋 <@${by}> is handling this ticket.` : '↩️ Ticket unclaimed.';
}

// ── buttons, selects, modals ─────────────────────────────────────────────────
function openModal(ty: TicketType) {
  const reason = ty.reasons.length
    ? new LabelBuilder().setLabel('Reason').setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('reason').setPlaceholder('Pick a reason').addOptions(ty.reasons.map((r) => ({ label: r, value: r }))))
    : new LabelBuilder().setLabel('Reason').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true));
  return new ModalBuilder().setCustomId(`tickets:modal:${ty.id}`).setTitle(`${ty.label} ticket`.slice(0, 45)).addLabelComponents(reason,
    new LabelBuilder().setLabel('Tell us what is going on').setTextInputComponent(new TextInputBuilder().setCustomId('details').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true)),
    ...(ty.questions ?? []).map((q, k) => new LabelBuilder().setLabel(q).setTextInputComponent(new TextInputBuilder().setCustomId(`q${k}`).setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true))),
    new LabelBuilder().setLabel('Screenshot (optional, images only)').setFileUploadComponent(new FileUploadBuilder().setCustomId('shot').setFileTypes('image').setMinValues(0).setMaxValues(1).setRequired(false)));
}
const closeModal = (required: boolean) => new ModalBuilder().setCustomId('tickets:closem').setTitle('Close ticket').addLabelComponents(
  new LabelBuilder().setLabel(required ? 'Reason for closing' : 'Reason for closing (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(required)));

export const component: Module['component'] = async (i, d) => {
  if (i.customId.startsWith('tickets:rate:')) {
    const [, , gid, num, score] = i.customId.split(':'), k = `${gid}:${num}`, r = d.store.get<Rating>('ticketRate', k);
    if (!r || r.owner !== i.user.id) return void i.reply(eph('This rating is not available.'));
    if (r.score) return void i.update({ content: `You already rated this ticket ${'★'.repeat(r.score)}. Thanks!`, components: [] });
    r.score = Math.min(5, Math.max(1, Number(score))); d.store.set('ticketRate', k, r);
    audit(d.store, d.client, { guildId: gid, userId: i.user.id, feature: 'ticket.rate', phase: 'ok', detail: `#${num}: ${r.score}/5` });
    return void i.update({ content: `Thanks! You rated ticket **#${num}** ${'★'.repeat(r.score)}.`, components: [] });
  }
  const [, kind, arg] = i.customId.split(':'), cfg = cfgOf(d.store, i.guildId);
  if (kind === 'open' || kind === 'pick' || kind === 'modal') {
    const why = gate(d, i, { feature: 'ticket.open', module: 'tickets', ms: kind === 'modal' ? 500 : 2500 }); if (why) return void refuse(i, why);
    const ty = cfg.types[kind === 'pick' ? i.values?.[0] : arg]; if (!ty) return void refuse(i, 'That ticket type no longer exists. Ask staff to re-post the panel.');
    if (openCount(d.store, i.guildId, i.user.id) >= cfg.maxOpen) return void refuse(i, `You already have ${cfg.maxOpen === 1 ? 'an open ticket' : `${cfg.maxOpen} open tickets`}. Close ${cfg.maxOpen === 1 ? 'it' : 'one'} first.`);
    if (!i.guild.members.me.permissions.has(P.ManageChannels)) return void refuse(i, 'I need the Manage Channels permission to open tickets.');
    if (kind !== 'modal') return void i.showModal(openModal(ty));
    const reason = (ty.reasons.length ? i.fields.getStringSelectValues('reason')[0] : i.fields.getTextInputValue('reason'))?.trim();
    if (!reason || (ty.reasons.length && !ty.reasons.includes(reason))) return void refuse(i, 'Please pick a valid reason.');
    const answers = (ty.questions ?? []).map((q, k) => `**${q}**\n${(() => { try { return i.fields.getTextInputValue(`q${k}`).trim(); } catch { return '—'; } })()}`);
    const details = [i.fields.getTextInputValue('details').trim(), ...answers].join('\n\n').slice(0, 1800), file = i.fields.getUploadedFiles('shot', false)?.first(), shot = file?.contentType?.startsWith('image/') ? file.url : undefined;
    const cat = ty.category && i.guild.channels.cache.get(ty.category), n = nextNumber(d.store, i.guildId);
    const base = { allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] };
    const ow: any[] = [{ id: i.guild.id, deny: [P.ViewChannel] }, { id: i.user.id, ...base }, { id: i.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels, P.ManageMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
      ...ty.roles.filter((r) => i.guild.roles.cache.has(r)).map((id) => ({ id, allow: [...base.allow, P.ManageMessages] }))];
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const ch = await i.guild.channels.create({ name: ticketName(cfg.namePattern, ty.id, n, i.user.username), type: ChannelType.GuildText, parent: cat && cat.type === ChannelType.GuildCategory ? cat.id : undefined, permissionOverwrites: ow, topic: `Ticket #${pad(n)} · ${ty.label} · ${i.user.tag}`.slice(0, 1000), reason: `ticket #${n} opened by ${i.user.tag}` }).catch((e: Error) => e);
    if (ch instanceof Error) return void i.editReply({ content: `⚠️ Could not create the ticket channel: ${ch.message.slice(0, 150)}. Check my permissions and the type's category.` });
    const t: Ticket = { gid: i.guildId, owner: i.user.id, type: ty.id, number: n, reason: reason.slice(0, 100), details, priority: ty.priority, created: Date.now(), shot };
    const msg = await ch.send({ ...ticketCard(t, ty, Object.values(cfg.types)), allowedMentions: { users: [i.user.id], roles: ty.roles } }); t.msg = msg.id; d.store.set('ticket', ch.id, t);
    audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'ticket.open', phase: 'ok', detail: `#${n} ${ty.id}: ${t.reason}` });
    emitEclipse({ type: 'ticket_open', gid: i.guildId, uid: i.user.id, key: String(n), channelId: ch.id, ticket: { number: n, type: ty.id, priority: t.priority } });
    void tlog(d, i.guild, cfg, t, `🆕 opened by <@${i.user.id}> (${ty.label})`); return void i.editReply({ content: `🎫 Your ticket is ready: ${ch}` });
  }
  const t = ticketOf(d.store, i.channelId); if (!t || t.gid !== i.guildId) return void refuse(i, 'This is not an open ticket.');
  const staff = isStaff([...i.member.roles.cache.keys()], cfg.types[t.type], i.member.permissions.has(P.ManageMessages));
  const why = gate(d, i, { feature: `ticket.${kind}`, module: 'tickets', ms: 800 }); if (why) return void refuse(i, why);
  if (t.closed && !['reopen', 'del', 'delc', 'tr'].includes(kind)) return void refuse(i, 'This ticket is closed. Reopen it first.');
  if (kind === 'reopen') { if (!t.closed) return void refuse(i, 'This ticket is not closed.'); if (!staff && t.owner !== i.user.id) return void refuse(i, '⛔ Only staff or the opener can reopen this ticket.'); await i.deferUpdate().catch(() => {}); return void reopenTicket(d, i.guild, i.channel, t, cfg, i.user.id); }
  if (kind === 'del') { if (!staff) return void refuse(i, '⛔ Only ticket staff can delete a ticket channel.'); return void i.reply({ content: `Permanently delete this channel?${t.closed ? '' : ' No transcript has been saved yet.'}`, flags: MessageFlags.Ephemeral, components: [row(btn('tickets:delc', 'Yes, delete it', ButtonStyle.Danger))] }); }
  if (kind === 'delc') { if (!staff) return void refuse(i, '⛔ Only ticket staff can delete a ticket channel.'); await i.update({ content: 'Deleting…', components: [] }).catch(() => {}); return void deleteTicket(d, i.guild, i.channel, t, cfg, i.user.id); }
  if (kind === 'rn') { if (!staff) return void refuse(i, '⛔ Only ticket staff can rename.'); return void i.showModal(new ModalBuilder().setCustomId('tickets:rnm').setTitle('Rename ticket').addLabelComponents(new LabelBuilder().setLabel('New channel name').setTextInputComponent(new TextInputBuilder().setCustomId('n').setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(true)))); }
  if (kind === 'rnm' && i.isModalSubmit()) { if (!staff) return void refuse(i, '⛔ Only ticket staff can rename.'); const n = sanitizeName(i.fields.getTextInputValue('n')); if (!n) return void refuse(i, 'Use letters, numbers, `-` or `_`.'); await i.channel.setName(n, `renamed by ${i.user.tag}`); void tlog(d, i.guild, cfg, t, `📝 renamed to \`${n}\` by <@${i.user.id}>`); return void i.reply(eph(`✅ Renamed to \`${n}\`.`)); }
  if (kind === 'nf') {
    if (t.notified && Date.now() - t.notified < 600_000) return void refuse(i, 'Someone was notified a few minutes ago. Please wait before pinging again.');
    const users = staff ? [t.owner] : t.claimed ? [t.claimed] : [], roles = staff || t.claimed ? [] : (cfg.types[t.type]?.roles ?? []);
    if (!users.length && !roles.length) return void refuse(i, 'There is no one to notify yet.');
    t.notified = Date.now(); d.store.set('ticket', i.channelId, t);
    return void i.reply({ content: `🔔 ${[...users.map((u: string) => `<@${u}>`), ...roles.map((r: string) => `<@&${r}>`)].join(' ')}: <@${i.user.id}> is asking for attention in this ticket.`, allowedMentions: { users, roles } });
  }
  if (kind === 'mv') {
    if (!staff) return void refuse(i, '⛔ Only ticket staff can change the category.'); const ty = cfg.types[i.values?.[0]]; if (!ty) return void refuse(i, 'That type no longer exists.');
    const cat = ty.category && i.guild.channels.cache.get(ty.category); if (cat && cat.type === ChannelType.GuildCategory) await i.channel.setParent(cat.id, { lockPermissions: false }).catch(() => {});
    for (const rid of ty.roles.filter((x: string) => i.guild.roles.cache.has(x))) await i.channel.permissionOverwrites.edit(rid, { ViewChannel: true, SendMessages: true, ManageMessages: true, ReadMessageHistory: true, AttachFiles: true }).catch(() => {});
    t.type = ty.id; d.store.set('ticket', i.channelId, t); void tlog(d, i.guild, cfg, t, `📂 moved to ${ty.label} by <@${i.user.id}>`);
    return void i.update(edit(ticketCard(t, ty, Object.values(cfg.types))));
  }
  if (kind === 'claim') {
    if (!staff) return void refuse(i, '⛔ Only ticket staff can claim.');
    if (t.claimed && t.claimed !== i.user.id && !i.member.permissions.has(P.ManageGuild)) return void refuse(i, `Already claimed by <@${t.claimed}>. Use /ticket transfer to hand it over.`);
    t.claimed = t.claimed === i.user.id ? undefined : i.user.id; d.store.set('ticket', i.channelId, t);
    void tlog(d, i.guild, cfg, t, t.claimed ? `🙋 claimed by <@${i.user.id}>` : `↩️ unclaimed by <@${i.user.id}>`); return void i.update(edit(ticketCard(t, cfg.types[t.type], Object.values(cfg.types))));
  }
  if (kind === 'close') { if (!staff && t.owner !== i.user.id) return void refuse(i, '⛔ Only staff or the opener can close this ticket.'); return void i.showModal(closeModal(cfg.closeReason)); }
  if (kind === 'tr') { // transcript for staff or the opener, sent privately
    if (!staff && t.owner !== i.user.id) return void refuse(i, '⛔ Only staff or the opener can get the transcript.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    return void i.editReply({ content: `📄 Transcript of ticket **#${pad(t.number)}** so far.`, files: await buildTranscript(i.channel, headerOf(t, cfg), cfg.transcriptFormat) });
  }
  if (kind === 'add' || kind === 'rm') {
    if (!staff) return void refuse(i, '⛔ Only ticket staff can change who is in this ticket.');
    const uid = i.values?.[0], m = uid ? await i.guild.members.fetch(uid).catch(() => null) : null; if (!m) return void refuse(i, '⚠️ That member is not in the server.');
    if (m.user.bot) return void refuse(i, '⚠️ Bots can\'t be added or removed here.');
    if (kind === 'rm') {
      if (uid === t.owner) return void refuse(i, '⛔ The person who opened the ticket stays in it.');
      if (isStaff([...m.roles.cache.keys()], cfg.types[t.type], m.permissions.has(P.ManageMessages))) return void refuse(i, '⛔ That person is staff for this ticket.');
      await i.channel.permissionOverwrites.delete(uid);
    } else await i.channel.permissionOverwrites.edit(uid, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
    void tlog(d, i.guild, cfg, t, kind === 'add' ? `➕ <@${uid}> added by <@${i.user.id}>` : `➖ <@${uid}> removed by <@${i.user.id}>`);
    audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, targetId: uid, feature: `ticket.${kind === 'add' ? 'adduser' : 'removeuser'}`, phase: 'ok', detail: `#${t.number}` });
    return void i.reply({ content: kind === 'add' ? `➕ <@${uid}> was added to this ticket by <@${i.user.id}>.` : `➖ <@${uid}> was removed from this ticket by <@${i.user.id}>.`, allowedMentions: { users: kind === 'add' ? [uid] : [] } });
  }
  if (kind === 'closem' && i.isModalSubmit()) {
    if (!staff && t.owner !== i.user.id) return void refuse(i, '⛔ Only staff or the opener can close this ticket.');
    await i.reply({ content: `${EM.security.lock} Closing this ticket…`, flags: MessageFlags.Ephemeral }); await closeTicket(d, i.guild, i.channel, i.user.id, i.fields.getTextInputValue('reason').trim());
  }
};

/** Inactivity reminders: every 15 minutes, ping the opener (and the claimer) in tickets that went quiet. */
export const jobs: Module['jobs'] = {
  /** Retention: a closed-but-kept ticket channel is deleted after the configured hours, unless it was reopened or closed again since. */
  async tdel(job, d) {
    const t = ticketOf(d.store, job.data.ch); if (!t?.closed || t.closed.ts !== job.data.ts) return;
    d.store.del('ticket', job.data.ch); await (d.client.channels.cache.get(job.data.ch) as any)?.delete?.('ticket retention elapsed').catch(() => {});
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', (m) => { // first staff reply time, for the stats
    if (!m.guildId || m.author.bot) return; const tk = ticketOf(d.store, m.channelId); if (!tk || tk.closed || tk.firstReply || m.author.id === tk.owner) return;
    if (isStaff([...(m.member?.roles.cache.keys() ?? [])], cfgOf(d.store, tk.gid).types[tk.type], !!m.member?.permissions.has(P.ManageMessages))) { tk.firstReply = Date.now(); d.store.set('ticket', m.channelId, tk); }
  });
  const t = setInterval(async () => {
    const now = Date.now();
    for (const [chId, tk] of d.store.entries<Ticket>('ticket')) {
      if (tk.closed) continue;
      // SLA: alert the ticket log once per state, so a restart or the next tick never repeats it.
      const sla = slaOf(d.store, tk.gid), st = slaState(tk, sla, now).state;
      if ((st === 'first_due' || st === 'resolve_due') && tk.breach !== st) {
        const logId = cfgOf(d.store, tk.gid).log, log: any = logId ? d.client.channels.cache.get(logId) : null;
        d.store.set('ticket', chId, { ...tk, breach: st }); tk.breach = st;
        if (log?.isSendable?.()) await log.send({ content: `⏱️ SLA ${st === 'first_due' ? 'first response' : 'resolution'} overdue · <#${chId}> · #${tk.number} · ${tk.priority}${tk.claimed ? ` · claimed by <@${tk.claimed}>` : ' · unclaimed'}`, allowedMentions: { parse: [] } }).catch(() => {});
      }
      const hours = cfgOf(d.store, tk.gid).remindHours; if (!hours) continue;
      const ch: any = d.client.channels.cache.get(chId); const last = ch?.lastMessageId ?? null; if (!last) continue;
      const ts = Number((BigInt(last) >> 22n) + 1420070400000n);
      if (!needsReminder(tk, last, ts, now, hours)) continue;
      const m = await ch.send({ content: `⏰ This ticket has been quiet for ${hours}h. <@${tk.owner}>${tk.claimed ? ` <@${tk.claimed}>` : ''}, is there anything else? If not, it can be closed.`, allowedMentions: { users: [tk.owner, ...(tk.claimed ? [tk.claimed] : [])] } }).catch(() => null);
      if (m) d.store.set('ticket', chId, { ...tk, reminded: m.id });
    }
  }, 5 * 60_000); t.unref();
};
