import { embedFor, inlineFields, stackedEmbed } from '../ui/theme.ts';
import { checkRole } from '../core/hierarchy.ts';
import { ChannelType, MessageFlags, PermissionFlagsBits as P, type GuildTextBasedChannel } from 'discord.js';
import type { Handler, Module, Reply } from '../core/types.ts';
import { schedule } from '../core/scheduler.ts';
import { addCase, auditReason, botNeeds, card, fmtDur, reasonOf, target, userCases } from './util.ts';
import { issueWarning } from './warnings.ts';

import { ECLIPSE_EMOJIS as EM } from '../ui/emojis.ts';
const TITLES: Record<string, [string, 'danger' | 'warn' | 'success']> = { ban: [`${EM.moderation.ban} Member Banned`, 'danger'], kick: [`${EM.moderation.kick} Member Kicked`, 'danger'], softban: [`${EM.moderation.purge} Member Softbanned`, 'warn'], tempban: [`${EM.moderation.timeout} Member Temp-Banned`, 'danger'], timeout: [`${EM.moderation.timeout} Member Timed Out`, 'warn'], unmute: [`${EM.system.check} Timeout Removed`, 'success'], unban: [`${EM.system.check} Member Unbanned`, 'success'] };
/** Result card for a moderation action, in the Server Snapshot style. */
export function actionCard(c: Parameters<Handler>[0], kind: string, who: { id: string; tag?: string; displayAvatarURL?: (o?: any) => string }, k: { n: number; reason: string }, extra: [string, string][] = []) {
  const [title, tone] = TITLES[kind] ?? [`Case · ${kind}`, 'warn' as const];
  return { embeds: [stackedEmbed(tone, title, `**${who.tag ?? who.id}** was handled by **${c.actor.user.tag}**.`, [['Member', who.tag ?? who.id], ['Moderator', c.actor.user.tag], ['Reason', k.reason], ...extra, ['Case', `#${k.n}`], ['When', `<t:${Math.floor(Date.now() / 1000)}:F>`]], who.displayAvatarURL?.({ size: 256 }))], allowedMentions: { parse: [] as never[] } };
}
const days = (a: any) => Math.min(7, Math.max(0, Number(a.days ?? 0)));

async function removal(c: Parameters<Handler>[0], kind: 'ban' | 'kick' | 'softban' | 'tempban') {
  const need = botNeeds(c, kind === 'kick' ? P.KickMembers : P.BanMembers); if (need) return need;
  const u = c.a.user, t = await target(c, u); if (t.err) return `⛔ ${t.err}`;
  if (kind === 'kick' && !t.member) return '⚠️ That user is not in the server.';
  const q = (await import('./modcenter/index.ts')).gate(c, kind, reasonOf(c), { hours: kind === 'tempban' ? Number(c.a.hours ?? 24) : undefined, days: days(c.a) }); if (q) return q;
  const reason = auditReason(c), ds = days(c.a) * 86400;
  if (kind === 'kick') await t.member!.kick(reason);
  else {
    await c.guild.members.ban(u, { deleteMessageSeconds: kind === 'softban' ? Math.max(86400, ds) : ds, reason });
    if (kind === 'softban') await c.guild.members.unban(u, reason);
    if (kind === 'tempban') {
      const h = Math.min(720, Math.max(1, Number(c.a.hours ?? 24)));
      schedule({ client: c.client, store: c.store } as any, { at: Date.now() + h * 3600_000, kind: 'unban', module: 'moderation', guildId: c.guild.id, data: { userId: u.id } });
      c.a.reason = `${reasonOf(c)} (tempban ${h}h)`;
    }
  }
  const k = addCase(c.store, c.guild.id, kind, u.id, c.actor.id, reasonOf(c));
  return actionCard(c, kind, u, k, kind === 'tempban' ? [['Duration', `${Math.min(720, Math.max(1, Number(c.a.hours ?? 24)))}h`]] : []);
}

export const H: Record<string, Handler> = {
  ban: (c) => removal(c, 'ban'), kick: (c) => removal(c, 'kick'), softban: (c) => removal(c, 'softban'), tempban: (c) => removal(c, 'tempban'),
  async unban(c) {
    const need = botNeeds(c, P.BanMembers); if (need) return need;
    const id = String(c.a.userid).trim(); if (!/^\d{15,22}$/.test(id)) return '⚠️ Provide a valid user ID.';
    await c.guild.members.unban(id, auditReason(c));
    const k = addCase(c.store, c.guild.id, 'unban', id, c.actor.id, reasonOf(c));
    return actionCard(c, 'unban', { id }, k);
  },
  async timeout(c) {
    const need = botNeeds(c, P.ModerateMembers); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return '⚠️ That user is not in the server.';
    const min = Math.min(40320, Math.max(1, Number(c.a.minutes ?? 10)));
    await t.member.timeout(min * 60_000, auditReason(c));
    const k = addCase(c.store, c.guild.id, 'timeout', t.member.id, c.actor.id, `${reasonOf(c)} (${fmtDur(min * 60_000)})`);
    return actionCard(c, 'timeout', t.member.user, k, [['Duration', fmtDur(min * 60_000)]]);
  },
  async unmute(c) {
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return '⚠️ That user is not in the server.';
    await t.member.timeout(null, auditReason(c)); const k = addCase(c.store, c.guild.id, 'unmute', t.member.id, c.actor.id, reasonOf(c));
    return actionCard(c, 'unmute', t.member.user, k);
  },
  async warn(c) {
    return issueWarning(c, c.a.user, reasonOf(c), Number(c.a.severity ?? 1));
  },
  async cases(c) {
    const l = userCases(c.store, c.guild.id, c.a.user.id).slice(-15).reverse();
    return { embeds: [card(`Cases for ${c.a.user.tag}`, l.map((k) => `**#${k.n}** ${k.type} — ${k.reason} (<t:${Math.floor(k.ts / 1000)}:R>)`).join('\n') || 'No cases.')], flags: MessageFlags.Ephemeral };
  },
  async case(c) {
    const k = c.store.get<any>('cases', `${c.guild.id}:${c.a.id}`);
    if (!k) return '⚠️ No such case.';
    const tone = /^(ban|kick|softban|tempban|jail)/.test(k.type) ? 'danger' : /^(unban|unmute|release)/.test(k.type) ? 'success' : 'warn';
    const e = inlineFields(embedFor(tone, `Case #${k.n} · ${String(k.type).toUpperCase()}`, `**Reason**\n${String(k.reason).slice(0, 900)}`), [['User', `<@${k.userId}>`], ['Moderator', `<@${k.modId}>`], ['When', `<t:${Math.floor(k.ts / 1000)}:R>`]]);
    return { embeds: [e], allowedMentions: { parse: [] } };
  },
  async purge(c) {
    const need = botNeeds(c, P.ManageMessages); if (need) return need;
    const ch = c.channel as GuildTextBasedChannel | null; if (!ch || !('bulkDelete' in ch)) return '⚠️ Use this in a text channel.';
    const f = String(c.a.filter ?? 'all'), uid = c.a.user?.id;
    const msgs = (await ch.messages.fetch({ limit: 100 })).filter((m) => (!uid || m.author.id === uid) &&
      (f === 'all' || (f === 'bots' && m.author.bot) || (f === 'humans' && !m.author.bot) || (f === 'links' && /https?:\/\//i.test(m.content)) || (f === 'attachments' && m.attachments.size > 0) || (f === 'embeds' && m.embeds.length > 0)));
    const del = await ch.bulkDelete([...msgs.values()].slice(0, Math.min(100, Math.max(1, Number(c.a.amount)))), true);
    addCase(c.store, c.guild.id, 'purge', uid ?? '-', c.actor.id, `${del.size} msgs (${f})`);
    return { content: `🧹 Deleted ${del.size} messages (messages older than 14 days are skipped by Discord).`, flags: MessageFlags.Ephemeral };
  },
  async slowmode(c) {
    const need = botNeeds(c, P.ManageChannels); if (need) return need;
    const ch: any = c.a.channel ?? c.channel; if (!ch?.setRateLimitPerUser) return '⚠️ Pick a text channel.';
    await ch.setRateLimitPerUser(Math.min(21600, Number(c.a.seconds)), auditReason(c)); return `🐌 Slowmode in ${ch} set to ${c.a.seconds}s.`;
  },
  lock: (c) => setLock(c, false), unlock: (c) => setLock(c, true),
  async note(c) {
    const key = `${c.guild.id}:${c.a.user.id}`, text = String(c.a.text).slice(0, 500);
    const n = c.store.upd<any[]>('mnotes', key, () => [], (a) => { a.push({ by: c.actor.id, ts: Date.now(), text }); if (a.length > 25) a.shift(); }).length;
    return { embeds: [stackedEmbed('brand', '📝 Staff Note Saved', `Private note added for **${c.a.user.tag}**. Members cannot see it.`, [['Member', c.a.user.tag], ['Note', text], ['Notes on file', n]], c.a.user.displayAvatarURL({ size: 256 }))], flags: MessageFlags.Ephemeral };
  },
  async notes(c) {
    const a = c.store.get<any[]>('mnotes', `${c.guild.id}:${c.a.user.id}`) ?? [];
    return { embeds: [stackedEmbed('brand', `📝 Notes · ${c.a.user.tag}`, a.length ? '' : 'No notes yet.', a.slice(-10).reverse().map((x, i): [string, string] => [`#${a.length - i} · ${new Date(x.ts).toISOString().slice(0, 10)}`, `${x.text}\n— <@${x.by}>`]), c.a.user.displayAvatarURL({ size: 256 }))], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  },
  async history(c) {
    const u = c.a.user, l = userCases(c.store, c.guild.id, u.id), by: Record<string, number> = {}; for (const k of l) by[k.type] = (by[k.type] ?? 0) + 1;
    const m = await c.member(u.id), notes = (c.store.get<any[]>('mnotes', `${c.guild.id}:${u.id}`) ?? []).length;
    return { embeds: [stackedEmbed(l.length > 5 ? 'danger' : l.length ? 'warn' : 'success', `📚 Moderation History`, `Record for **${u.tag}**.`, [['Account created', `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`], ['Joined server', m?.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : 'not in server'], ['Total cases', l.length], ['Breakdown', Object.entries(by).map(([t, n]) => `${t} ×${n}`).join(' · ') || 'clean record'], ['Staff notes', notes],
      ['Latest', l.slice(-3).reverse().map((k) => `#${k.n} ${k.type} — ${k.reason.slice(0, 60)}`).join('\n') || 'none']], u.displayAvatarURL({ size: 256 }))], flags: MessageFlags.Ephemeral };
  },
  async reason(c) {
    const k = c.store.get<any>('cases', `${c.guild.id}:${c.a.id}`); if (!k) return '⚠️ No such case.';
    const old = k.reason; k.reason = String(c.a.reason).slice(0, 400); c.store.set('cases', `${c.guild.id}:${c.a.id}`, k);
    return { embeds: [stackedEmbed('brand', `✏️ Case #${k.n} Updated`, 'Reason edited.', [['Before', old], ['After', k.reason], ['Edited by', c.actor.user.tag]])], flags: MessageFlags.Ephemeral };
  },
  async modlog(c) {
    const mod = c.a.moderator?.id, l = c.store.entries<any>('cases', `${c.guild.id}:`).map(([, v]) => v).filter((k) => !mod || k.modId === mod).sort((a, b) => b.n - a.n).slice(0, 10);
    return { embeds: [stackedEmbed('neutral', '📜 Recent Moderation', mod ? `Actions by <@${mod}>` : 'Last 10 actions in this server.', l.map((k): [string, string] => [`#${k.n} · ${k.type}`, `<@${k.userId}> by <@${k.modId}> <t:${Math.floor(k.ts / 1000)}:R>\n${String(k.reason).slice(0, 80)}`]))], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  },
  async nick(c) {
    const need = botNeeds(c, P.ManageNicknames); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return '⚠️ That user is not in the server.';
    const before = t.member.displayName, nn = c.a.nickname ? String(c.a.nickname).slice(0, 32) : null; await t.member.setNickname(nn, auditReason(c));
    return { embeds: [stackedEmbed('brand', '🏷️ Nickname Changed', `Updated **${t.member.user.tag}**.`, [['Before', before], ['After', nn ?? '(reset)'], ['Moderator', c.actor.user.tag]], t.member.user.displayAvatarURL({ size: 256 }))] };
  },
  async role(c) {
    const need = botNeeds(c, P.ManageRoles); if (need) return need;
    const e = checkRole(c.guild as any, c.actor as any, c.a.role); if (e) return `⛔ ${e}`;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return '⚠️ That user is not in the server.';
    const rm = !!c.a.remove; await (rm ? t.member.roles.remove(c.a.role, auditReason(c)) : t.member.roles.add(c.a.role, auditReason(c)));
    const k = addCase(c.store, c.guild.id, rm ? 'role-remove' : 'role-add', t.member.id, c.actor.id, `${c.a.role.name}: ${reasonOf(c)}`);
    return { embeds: [stackedEmbed(rm ? 'warn' : 'success', rm ? '➖ Role Removed' : '➕ Role Added', `Updated **${t.member.user.tag}**.`, [['Member', t.member.user.tag], ['Role', `<@&${c.a.role.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]], t.member.user.displayAvatarURL({ size: 256 }))], allowedMentions: { parse: [] } };
  },
  async 'role.add'(c) { return roleSet(c, 'add'); }, async 'role.remove'(c) { return roleSet(c, 'remove'); }, async 'role.toggle'(c) { return roleSet(c, 'toggle'); },
  async 'clear.user'(c) { return purgeBy(c, 'user', (m) => m.author.id === c.a.user.id); },
  async 'clear.bots'(c) { return purgeBy(c, 'bots', (m) => m.author.bot); },
  async 'clear.links'(c) { return purgeBy(c, 'links', (m) => /https?:\/\//i.test(m.content)); },
  async 'clear.attachments'(c) { return purgeBy(c, 'attachments', (m) => m.attachments.size > 0); },
  async 'clear.contains'(c) { const t = String(c.a.text).toLowerCase(); return purgeBy(c, `"${t.slice(0, 20)}"`, (m) => m.content.toLowerCase().includes(t)); },
  async 'clear.all'(c) { return purgeBy(c, 'all', () => true); },
  async 'clear.until'(c) {
    const id = String(c.a.message_id).trim(); if (!/^\d{15,22}$/.test(id)) return '⚠️ Give a valid message ID.';
    return purgeBy(c, 'since message', (m) => BigInt(m.id) > BigInt(id), 100);
  },
  async vckick(c) {
    const need = botNeeds(c, P.MoveMembers); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member?.voice.channel) return '⚠️ That member is not in a voice channel.';
    const ch = t.member.voice.channel.name; await t.member.voice.disconnect(auditReason(c)); const k = addCase(c.store, c.guild.id, 'vckick', t.member.id, c.actor.id, reasonOf(c));
    return { embeds: [stackedEmbed('warn', '🔌 Disconnected From Voice', `Removed **${t.member.user.tag}** from **${ch}**.`, [['Member', t.member.user.tag], ['Reason', reasonOf(c)], ['Case', `#${k.n}`]], t.member.user.displayAvatarURL({ size: 256 }))] };
  },
  async massban(c) {
    const need = botNeeds(c, P.BanMembers); if (need) return need;
    const ids = [...new Set(String(c.a.ids).split(/[\s,]+/).filter((x) => /^\d{15,22}$/.test(x)))].slice(0, 25); if (!ids.length) return '⚠️ Give up to 25 user IDs separated by spaces or commas.';
    if (!(await c.confirm(`Ban **${ids.length}** user(s)? ${ids.slice(0, 6).map((x) => `\`${x}\``).join(' ')}${ids.length > 6 ? ' …' : ''}`))) return;
    let ok = 0, skipped = 0; for (const id of ids) {
      const t = await target(c, { id } as any); if (t.err) { skipped++; continue; }
      if (await c.guild.members.ban(id, { reason: auditReason(c) }).then(() => true).catch(() => false)) { ok++; addCase(c.store, c.guild.id, 'ban', id, c.actor.id, `massban: ${reasonOf(c)}`); } else skipped++;
    }
    return { embeds: [stackedEmbed(ok ? 'danger' : 'warn', `${EM.moderation.ban} Mass Ban Complete`, `Processed **${ids.length}** ID(s).`, [['Banned', ok], ['Skipped', skipped], ['Moderator', c.actor.user.tag], ['Reason', reasonOf(c)]])] };
  },
  async nuke(c) {
    const need = botNeeds(c, P.ManageChannels); if (need) return need;
    const ch: any = c.a.channel ?? c.channel; if (ch?.type !== ChannelType.GuildText) return '⚠️ Pick a text channel.';
    if (!(await c.confirm(`Wipe ALL messages in ${ch} by recreating it? Webhooks and pins are lost; permissions are kept.`))) return;
    const fresh = await ch.clone({ reason: auditReason(c) }); await fresh.setPosition(ch.position).catch(() => {}); await ch.delete(auditReason(c));
    addCase(c.store, c.guild.id, 'nuke', '-', c.actor.id, `#${fresh.name} recreated`);
    await fresh.send({ embeds: [stackedEmbed('warn', '💥 Channel Nuked', 'This channel was wiped clean.', [['Moderator', c.actor.user.tag], ['Reason', reasonOf(c)]])] }).catch(() => {});
  },
};
async function roleSet(c: Parameters<Handler>[0], mode: 'add' | 'remove' | 'toggle'): Promise<Reply> {
  const need = botNeeds(c, P.ManageRoles); if (need) return need;
  const e = checkRole(c.guild as any, c.actor as any, c.a.role); if (e) return `⛔ ${e}`;
  const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return '⚠️ That user is not in the server.';
  const has = t.member.roles.cache.has(c.a.role.id), rm = mode === 'remove' || (mode === 'toggle' && has);
  if (mode === 'add' && has) return `${t.member} already has that role.`; if (mode === 'remove' && !has) return `${t.member} does not have that role.`;
  await (rm ? t.member.roles.remove(c.a.role, auditReason(c)) : t.member.roles.add(c.a.role, auditReason(c)));
  const k = addCase(c.store, c.guild.id, rm ? 'role-remove' : 'role-add', t.member.id, c.actor.id, `${c.a.role.name}: ${reasonOf(c)}`);
  return { embeds: [stackedEmbed(rm ? 'warn' : 'success', rm ? '➖ Role Removed' : '➕ Role Added', `Updated **${t.member.user.tag}**.`, [['Member', t.member.user.tag], ['Role', `<@&${c.a.role.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]], t.member.user.displayAvatarURL({ size: 256 }))], allowedMentions: { parse: [] as never[] } };
}
async function purgeBy(c: Parameters<Handler>[0], label: string, pred: (m: any) => boolean, cap = 100): Promise<Reply> {
  const need = botNeeds(c, P.ManageMessages); if (need) return need;
  const ch = c.channel as GuildTextBasedChannel | null; if (!ch || !('bulkDelete' in ch)) return '⚠️ Use this in a text channel.';
  const n = Math.min(cap, Math.max(1, Number(c.a.amount ?? 100))), msgs = (await ch.messages.fetch({ limit: 100 })).filter((m) => !m.pinned && pred(m));
  const del = await ch.bulkDelete([...msgs.values()].slice(0, n), true), k = addCase(c.store, c.guild.id, 'purge', c.a.user?.id ?? '-', c.actor.id, `${del.size} msgs (${label})`);
  return { embeds: [stackedEmbed('success', `${EM.moderation.purge} Messages Purged`, 'Messages older than 14 days and pinned messages are skipped.', [['Deleted', del.size], ['Filter', label], ['Channel', `<#${ch.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]])], flags: MessageFlags.Ephemeral };
}
async function setLock(c: Parameters<Handler>[0], open: boolean) {
  const need = botNeeds(c, P.ManageChannels); if (need) return need;
  const ch: any = c.a.channel ?? c.channel; if (ch?.type !== ChannelType.GuildText) return '⚠️ Pick a text channel.';
  await ch.permissionOverwrites.edit(c.guild.roles.everyone, { SendMessages: open ? null : false }, { reason: auditReason(c) });
  return open ? `🔓 ${ch} unlocked.` : `🔒 ${ch} locked.`;
}

export const jobs: NonNullable<Module['jobs']> = {
  async unban(j, d) { const g = d.client.guilds.cache.get(j.guildId); await g?.members.unban(j.data.userId, 'tempban expired').catch(() => {}); },
};
