import { factCard } from '../ui/cards.ts';
import { checkRole } from '../core/hierarchy.ts';
import { ChannelType, PermissionFlagsBits as P, type GuildTextBasedChannel } from 'discord.js';
import type { Handler, Module, Reply } from '../core/types.ts';
import { schedule } from '../core/scheduler.ts';
import { addCase, auditReason, botNeeds, fmtDur, reasonOf, target, userCases } from './util.ts';
import { issueWarning } from './warnings.ts';
import { editCaseReason2, getModConfig2, modFailureCard, modPartialCard, type ModCommandKey } from './moderation2.ts';

import { ECLIPSE_EMOJIS as EM } from '../ui/emojis.ts';
const TITLES: Record<string, [string, 'danger' | 'warn' | 'success']> = { ban: [`${EM.moderation.ban} Member Banned`, 'danger'], kick: [`${EM.moderation.kick} Member Kicked`, 'danger'], softban: [`${EM.moderation.purge} Member Softbanned`, 'warn'], tempban: [`${EM.moderation.timeout} Member Temp-Banned`, 'danger'], timeout: [`${EM.moderation.timeout} Member Timed Out`, 'warn'], unmute: [`${EM.system.check} Timeout Removed`, 'success'], untimeout: [`${EM.system.check} Timeout Removed`, 'success'], unban: [`${EM.system.check} Member Unbanned`, 'success'] };
/** Result card for a moderation action, in the Server Snapshot style. */
export function actionCard(c: Parameters<Handler>[0], kind: string, who: { id: string; tag?: string; displayAvatarURL?: (o?: any) => string }, k: { n: number; reason: string }, extra: [string, string][] = []): Reply {
  const [title, tone] = TITLES[kind] ?? [`Case · ${kind}`, 'warn' as const];
  const modLabel = c.actor.user?.tag ?? c.actor.id;
  return factCard({ tone, title, desc: `**${who.tag ?? who.id}** was handled by **${modLabel}**.`, fields: [['Member', who.tag ?? who.id], ['Moderator', modLabel], ['Reason', k.reason], ...extra, ['Case', `#${k.n}`], ['When', `<t:${Math.floor(Date.now() / 1000)}:F>`]], thumb: who.displayAvatarURL?.({ size: 256 }) });
}
const days = (a: any) => Math.min(7, Math.max(0, Number(a.days ?? 0)));

function checkCmdPolicy(c: Parameters<Handler>[0], cmd: ModCommandKey): { err: Reply | null; cfg: ReturnType<typeof getModConfig2>; policy: ReturnType<typeof getModConfig2>['commands'][ModCommandKey] } {
  const cfg = getModConfig2(c.store, c.guild.id);
  const policy = cfg.commands[cmd];
  if (!policy.enabled) {
    return { err: modFailureCard({ action: cmd.toUpperCase(), error: `The \`${cmd}\` moderation command is currently disabled in Moderation 2.0 settings.`, guidance: 'Enable it in the NEBULA Moderation 2.0 dashboard.', footer: cfg.footerText }), cfg, policy };
  }
  const rawReason = String(c.a.reason ?? '').trim();
  if (policy.requireReason && rawReason.length < 2) {
    return { err: modFailureCard({ action: cmd.toUpperCase(), error: 'A moderation reason is required by server policy for this command.', guidance: 'Re-run the command with a clear `reason` option.', footer: cfg.footerText }), cfg, policy };
  }
  return { err: null, cfg, policy };
}

async function tryDmTarget(user: any, guildName: string, action: string, reason: string, appealUrl?: string): Promise<boolean> {
  if (!user?.send) return false;
  try {
    const appeal = appealUrl ? `\nAppeal link: ${appealUrl}` : '';
    await user.send(`You received a **${action}** in **${guildName}**.\nReason: ${reason}${appeal}`);
    return true;
  } catch {
    return false;
  }
}

async function removal(c: Parameters<Handler>[0], kind: 'ban' | 'kick' | 'softban' | 'tempban'): Promise<Reply> {
  const { err: policyErr, cfg, policy } = checkCmdPolicy(c, kind);
  if (policyErr) return policyErr;
  const need = botNeeds(c, kind === 'kick' ? P.KickMembers : P.BanMembers); if (need) return need;
  const u = c.a.user, t = await target(c, u); if (t.err) return `⛔ ${t.err}`;
  if (kind === 'kick' && !t.member) return 'That user is not in the server.';
  if (t.member && cfg.exemptRoles.some((r) => t.member!.roles.cache.has(r))) {
    return modFailureCard({ action: kind.toUpperCase(), targetLabel: u.tag ?? u.id, error: 'Target holds an exempt role configured in Moderation 2.0.', guidance: 'Remove the exempt role or adjust moderation exemptions before acting.', footer: cfg.footerText });
  }
  const q = (await import('./modcenter/index.ts')).gate(c, kind, reasonOf(c), { hours: kind === 'tempban' ? Number(c.a.hours ?? 24) : undefined, days: days(c.a) }); if (q) return q;

  let dmDelivered: boolean | undefined;
  if (policy.dmOnAction) {
    dmDelivered = await tryDmTarget(u, c.guild.name, kind, reasonOf(c), cfg.appealUrl);
  }

  const reason = auditReason(c), ds = days(c.a) * 86400;
  let softbanUnbanFailed = false;
  if (kind === 'kick') await t.member!.kick(reason);
  else {
    await c.guild.members.ban(u, { deleteMessageSeconds: kind === 'softban' ? Math.max(86400, ds) : ds, reason });
    if (kind === 'softban') {
      try {
        await c.guild.members.unban(u, reason);
      } catch {
        softbanUnbanFailed = true;
      }
    }
    if (kind === 'tempban') {
      const h = Math.min(720, Math.max(1, Number(c.a.hours ?? 24)));
      schedule({ client: c.client, store: c.store } as any, { at: Date.now() + h * 3600_000, kind: 'unban', module: 'moderation', guildId: c.guild.id, data: { userId: u.id } });
      c.a.reason = `${reasonOf(c)} (tempban ${h}h)`;
    }
  }
  const k = addCase(c.store, c.guild.id, kind, u.id, c.actor.id, reasonOf(c));
  if (dmDelivered !== undefined) {
    const raw = c.store.get<any>('cases', `${c.guild.id}:${k.n}`);
    if (raw) c.store.set('cases', `${c.guild.id}:${k.n}`, { ...raw, dmDelivered });
  }
  if (softbanUnbanFailed) {
    return modPartialCard({
      action: 'SOFTBAN',
      caseId: k.n,
      summary: `**${u.tag ?? u.id}** was banned and messages were cleared, but the automatic unban failed.`,
      completed: `Banned <@${u.id}> (Case #${k.n})`,
      incomplete: 'Automatic unban failed — run `/mod unban` manually to complete softban.',
      footer: cfg.footerText,
    });
  }
  const extra: [string, string][] = [];
  if (kind === 'tempban') extra.push(['Duration', `${Math.min(720, Math.max(1, Number(c.a.hours ?? 24)))}h`]);
  if (dmDelivered !== undefined) extra.push(['Member DM', dmDelivered ? 'Delivered' : 'Not delivered']);
  return actionCard(c, kind, u, k, extra);
}

async function removeTimeout(c: Parameters<Handler>[0], kind: 'unmute' | 'untimeout'): Promise<Reply> {
  const { err: policyErr } = checkCmdPolicy(c, 'untimeout');
  if (policyErr) return policyErr;
  const need = botNeeds(c, P.ModerateMembers); if (need) return need;
  const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
  await t.member.timeout(null, auditReason(c));
  const k = addCase(c.store, c.guild.id, kind, t.member.id, c.actor.id, reasonOf(c));
  return actionCard(c, kind, t.member.user, k);
}

export const H: Record<string, Handler> = {
  ban: (c) => removal(c, 'ban'), kick: (c) => removal(c, 'kick'), softban: (c) => removal(c, 'softban'), tempban: (c) => removal(c, 'tempban'),
  async unban(c) {
    const { err: policyErr, cfg } = checkCmdPolicy(c, 'unban'); if (policyErr) return policyErr;
    const need = botNeeds(c, P.BanMembers); if (need) return need;
    const id = String(c.a.userid).trim(); if (!/^\d{15,22}$/.test(id)) return 'Provide a valid user ID.';
    try { await c.guild.members.unban(id, auditReason(c)); }
    catch (e: any) { if (e?.code === 10026) return modFailureCard({ action: 'UNBAN', targetLabel: `<@${id}>`, error: `<@${id}> is not banned from this server, so there is nothing to undo.`, footer: cfg.footerText }); throw e; }
    const k = addCase(c.store, c.guild.id, 'unban', id, c.actor.id, reasonOf(c));
    return actionCard(c, 'unban', { id }, k);
  },
  async timeout(c) {
    const { err: policyErr, cfg, policy } = checkCmdPolicy(c, 'timeout'); if (policyErr) return policyErr;
    const need = botNeeds(c, P.ModerateMembers); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    if (cfg.exemptRoles.some((r) => t.member!.roles.cache.has(r))) {
      return modFailureCard({ action: 'TIMEOUT', targetLabel: t.member.user.tag, error: 'Target holds an exempt role configured in Moderation 2.0.', footer: cfg.footerText });
    }
    const min = Math.min(40320, Math.max(1, Number(c.a.minutes ?? 10)));
    const prevUntil = t.member.communicationDisabledUntilTimestamp, replaced = prevUntil && prevUntil > Date.now() ? prevUntil : 0;
    try { await t.member.timeout(min * 60_000, auditReason(c)); }
    catch { return modFailureCard({ action: 'TIMEOUT', targetLabel: t.member.user.tag, error: 'Discord did not apply the timeout. Nothing was logged.', guidance: "Check the bot has Timeout Members and its role is above the member's.", footer: cfg.footerText }); }
    let dmDelivered: boolean | undefined;
    if (policy.dmOnAction) dmDelivered = await tryDmTarget(t.member.user, c.guild.name, `timeout (${fmtDur(min * 60_000)})`, reasonOf(c), cfg.appealUrl);
    const k = addCase(c.store, c.guild.id, 'timeout', t.member.id, c.actor.id, `${reasonOf(c)} (${fmtDur(min * 60_000)})`);
    const extra: [string, string][] = [['Duration', fmtDur(min * 60_000)]];
    if (replaced) extra.push(['Replaced timeout', `ended <t:${Math.floor(replaced / 1000)}:R>`]);
    if (dmDelivered !== undefined) extra.push(['Member DM', dmDelivered ? 'Delivered' : 'Not delivered']);
    return actionCard(c, 'timeout', t.member.user, k, extra);
  },
  unmute: (c) => removeTimeout(c, 'unmute'),
  untimeout: (c) => removeTimeout(c, 'untimeout'),
  async warn(c) {
    const { err: policyErr } = checkCmdPolicy(c, 'warn'); if (policyErr) return policyErr;
    return issueWarning(c, c.a.user, reasonOf(c), Number(c.a.severity ?? 1));
  },
  async cases(c) {
    const l = userCases(c.store, c.guild.id, c.a.user.id).slice(-15).reverse();
    return factCard({ tone: 'brand', title: `Cases for ${c.a.user.tag}`, desc: l.map((k) => `**#${k.n}** ${k.type} — ${String(k.reason).slice(0, 200)} (<t:${Math.floor(k.ts / 1000)}:R>)`).join('\n') || 'No cases.', ephemeral: true });
  },
  async case(c) {
    const k = c.store.get<any>('cases', `${c.guild.id}:${c.a.id}`);
    if (!k) return '⚠️ No such case.';
    const tone = /^(ban|kick|softban|tempban|jail)/.test(k.type) ? 'danger' : /^(unban|unmute|untimeout|unlock|release)/.test(k.type) ? 'success' : 'warn';
    const edits = Array.isArray(k.reasonHistory) && k.reasonHistory.length ? `\n\n*Reason edited ${k.reasonHistory.length}×*` : '';
    return factCard({ tone, title: `Case #${k.n} · ${String(k.type).toUpperCase()}`, desc: `**Reason**\n${String(k.reason).slice(0, 900)}${edits}`, fields: [['User', `<@${k.userId}>`], ['Moderator', `<@${k.modId}>`], ['When', `<t:${Math.floor(k.ts / 1000)}:R>`]] });
  },
  async purge(c) {
    const { err: policyErr, cfg } = checkCmdPolicy(c, 'purge'); if (policyErr) return policyErr;
    const need = botNeeds(c, P.ManageMessages); if (need) return need;
    const ch = c.channel as GuildTextBasedChannel | null; if (!ch || !('bulkDelete' in ch)) return 'Use this in a text channel.';
    const rawAmt = Math.floor(Number(c.a.amount));
    if (!Number.isInteger(rawAmt) || rawAmt < 1 || rawAmt > cfg.purgeMaxLimit) {
      return modFailureCard({ action: 'PURGE', error: `Purge amount must be between 1 and ${cfg.purgeMaxLimit} messages per server policy.`, guidance: 'Lower the requested count or raise Purge Max Limit in Moderation 2.0 settings.', footer: cfg.footerText });
    }
    const requested = rawAmt;
    const f = String(c.a.filter ?? 'all'), uid = c.a.user?.id;
    const msgs = (await ch.messages.fetch({ limit: 100 })).filter((m) => (!uid || m.author.id === uid) &&
      (f === 'all' || (f === 'bots' && m.author.bot) || (f === 'humans' && !m.author.bot) || (f === 'links' && /https?:\/\//i.test(m.content)) || (f === 'attachments' && m.attachments.size > 0) || (f === 'embeds' && m.embeds.length > 0)));
    const selected = [...msgs.values()].slice(0, requested);
    const del = await ch.bulkDelete(selected, true);
    const skipped = Math.max(0, selected.length - del.size);
    addCase(c.store, c.guild.id, 'purge', uid ?? '-', c.actor.id, `${del.size} msgs (${f})${skipped ? `, ${skipped} skipped >14d` : ''}`);
    return factCard({ tone: 'success', title: `${EM.moderation.purge} Messages Purged`, desc: `Deleted **${del.size}** messages${skipped ? ` (**${skipped}** older than 14 days could not be bulk-deleted by Discord)` : ''}.`, ephemeral: true });
  },
  async slowmode(c) {
    const { err: policyErr } = checkCmdPolicy(c, 'slowmode'); if (policyErr) return policyErr;
    const need = botNeeds(c, P.ManageChannels); if (need) return need;
    const ch: any = c.a.channel ?? c.channel; if (!ch?.setRateLimitPerUser) return 'Pick a text channel.';
    await ch.setRateLimitPerUser(Math.min(21600, Math.max(0, Number(c.a.seconds))), auditReason(c)); return `🐌 Slowmode in ${ch} set to ${c.a.seconds}s.`;
  },
  lock: (c) => setLock(c, false), unlock: (c) => setLock(c, true),
  async note(c) {
    const key = `${c.guild.id}:${c.a.user.id}`, text = String(c.a.text).slice(0, 500);
    const n = c.store.upd<any[]>('mnotes', key, () => [], (a) => { a.push({ by: c.actor.id, ts: Date.now(), text }); if (a.length > 25) a.shift(); }).length;
    return factCard({ tone: 'brand', title: '📝 Staff Note Saved', desc: `Private note added for **${c.a.user.tag}**. Members cannot see it.`, fields: [['Member', c.a.user.tag], ['Note', text], ['Notes on file', n]], thumb: c.a.user.displayAvatarURL({ size: 256 }), ephemeral: true });
  },
  async notes(c) {
    const a = c.store.get<any[]>('mnotes', `${c.guild.id}:${c.a.user.id}`) ?? [];
    const list = a.slice(-10).reverse().map((x, i) => `**#${a.length - i} · ${new Date(x.ts).toISOString().slice(0, 10)}**\n${String(x.text).slice(0, 300)}\n— <@${x.by}>`).join('\n\n');
    return factCard({ tone: 'brand', title: `📝 Notes · ${c.a.user.tag}`, desc: list || 'No notes yet.', thumb: c.a.user.displayAvatarURL({ size: 256 }), ephemeral: true });
  },
  async history(c) {
    const u = c.a.user, l = userCases(c.store, c.guild.id, u.id), by: Record<string, number> = {}; for (const k of l) by[k.type] = (by[k.type] ?? 0) + 1;
    const m = await c.member(u.id), notes = (c.store.get<any[]>('mnotes', `${c.guild.id}:${u.id}`) ?? []).length;
    return factCard({ tone: l.length > 5 ? 'danger' : l.length ? 'warn' : 'success', title: `📚 Moderation History`, desc: `Record for **${u.tag}**.`, fields: [['Account created', `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`], ['Joined server', m?.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : 'not in server'], ['Total cases', l.length], ['Breakdown', Object.entries(by).map(([t, n]) => `${t} ×${n}`).join(' · ') || 'clean record'], ['Staff notes', notes],
      ['Latest', l.slice(-3).reverse().map((k) => `#${k.n} ${k.type} — ${k.reason.slice(0, 60)}`).join('\n') || 'none']], thumb: u.displayAvatarURL({ size: 256 }), ephemeral: true });
  },
  async reason(c) {
    const id = Number(c.a.id);
    const old = c.store.get<any>('cases', `${c.guild.id}:${id}`)?.reason ?? '';
    const res = editCaseReason2(c.store, c.guild.id, id, c.actor.id, String(c.a.reason ?? ''));
    if (!res.ok) return res.error;
    return factCard({ tone: 'brand', title: `✏️ Case #${res.caseData.n} Updated`, desc: 'Reason edited and logged to case history.', fields: [['Before', old || 'None'], ['After', res.caseData.reason], ['Edited by', c.actor.user.tag]], ephemeral: true });
  },
  async modlog(c) {
    const mod = c.a.moderator?.id, l = c.store.entries<any>('cases', `${c.guild.id}:`).map(([, v]) => v).filter((k) => !mod || k.modId === mod).sort((a, b) => b.n - a.n).slice(0, 10);
    const list = l.map((k) => `**#${k.n} · ${k.type}**\n<@${k.userId}> by <@${k.modId}> <t:${Math.floor(k.ts / 1000)}:R>\n${String(k.reason).slice(0, 80)}`).join('\n\n');
    return factCard({ tone: 'neutral', title: '📜 Recent Moderation', desc: `${mod ? `Actions by <@${mod}>` : 'Last 10 actions in this server.'}\n\n${list || 'Nothing yet.'}`, ephemeral: true });
  },
  async nick(c) {
    const need = botNeeds(c, P.ManageNicknames); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    const before = t.member.displayName, nn = c.a.nickname ? String(c.a.nickname).slice(0, 32) : null; await t.member.setNickname(nn, auditReason(c));
    return factCard({ tone: 'brand', title: '🏷️ Nickname Changed', desc: `Updated **${t.member.user.tag}**.`, fields: [['Before', before], ['After', nn ?? '(reset)'], ['Moderator', c.actor.user.tag]], thumb: t.member.user.displayAvatarURL({ size: 256 }) });
  },
  async role(c) {
    const need = botNeeds(c, P.ManageRoles); if (need) return need;
    const e = checkRole(c.guild as any, c.actor as any, c.a.role); if (e) return `⛔ ${e}`;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    const rm = !!c.a.remove; await (rm ? t.member.roles.remove(c.a.role, auditReason(c)) : t.member.roles.add(c.a.role, auditReason(c)));
    const k = addCase(c.store, c.guild.id, rm ? 'role-remove' : 'role-add', t.member.id, c.actor.id, `${c.a.role.name}: ${reasonOf(c)}`);
    return factCard({ tone: rm ? 'warn' : 'success', title: rm ? '➖ Role Removed' : '➕ Role Added', desc: `Updated **${t.member.user.tag}**.`, fields: [['Member', t.member.user.tag], ['Role', `<@&${c.a.role.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]], thumb: t.member.user.displayAvatarURL({ size: 256 }) });
  },
  async 'role.add'(c) { return roleSet(c, 'add'); }, async 'role.remove'(c) { return roleSet(c, 'remove'); }, async 'role.toggle'(c) { return roleSet(c, 'toggle'); },
  async 'clear.user'(c) { return purgeBy(c, 'user', (m) => m.author.id === c.a.user.id); },
  async 'clear.bots'(c) { return purgeBy(c, 'bots', (m) => m.author.bot); },
  async 'clear.links'(c) { return purgeBy(c, 'links', (m) => /https?:\/\//i.test(m.content)); },
  async 'clear.attachments'(c) { return purgeBy(c, 'attachments', (m) => m.attachments.size > 0); },
  async 'clear.contains'(c) { const t = String(c.a.text).toLowerCase(); return purgeBy(c, `"${t.slice(0, 20)}"`, (m) => m.content.toLowerCase().includes(t)); },
  async 'clear.all'(c) { return purgeBy(c, 'all', () => true); },
  async 'clear.until'(c) {
    const id = String(c.a.message_id).trim(); if (!/^\d{15,22}$/.test(id)) return 'Give a valid message ID.';
    return purgeBy(c, 'since message', (m) => BigInt(m.id) > BigInt(id), 100);
  },
  async vckick(c) {
    const need = botNeeds(c, P.MoveMembers); if (need) return need;
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member?.voice.channel) return 'That member is not in a voice channel.';
    const ch = t.member.voice.channel.name; await t.member.voice.disconnect(auditReason(c)); const k = addCase(c.store, c.guild.id, 'vckick', t.member.id, c.actor.id, reasonOf(c));
    return factCard({ tone: 'warn', title: '🔌 Disconnected From Voice', desc: `Removed **${t.member.user.tag}** from **${ch}**.`, fields: [['Member', t.member.user.tag], ['Reason', reasonOf(c)], ['Case', `#${k.n}`]], thumb: t.member.user.displayAvatarURL({ size: 256 }) });
  },
  async massban(c) {
    const need = botNeeds(c, P.BanMembers); if (need) return need;
    const ids = [...new Set(String(c.a.ids).split(/[\s,]+/).filter((x) => /^\d{15,22}$/.test(x)))].slice(0, 25); if (!ids.length) return 'Give up to 25 user IDs separated by spaces or commas.';
    if (!(await c.confirm(`Ban **${ids.length}** user(s)? ${ids.slice(0, 6).map((x) => `\`${x}\``).join(' ')}${ids.length > 6 ? ' …' : ''}`))) return;
    let ok = 0, skipped = 0; for (const id of ids) {
      const t = await target(c, { id } as any); if (t.err) { skipped++; continue; }
      if (await c.guild.members.ban(id, { reason: auditReason(c) }).then(() => true).catch(() => false)) { ok++; addCase(c.store, c.guild.id, 'ban', id, c.actor.id, `massban: ${reasonOf(c)}`); } else skipped++;
    }
    return factCard({ tone: ok ? 'danger' : 'warn', title: `${EM.moderation.ban} Mass Ban Complete`, desc: `Processed **${ids.length}** ID(s).`, fields: [['Banned', ok], ['Skipped', skipped], ['Moderator', c.actor.user.tag], ['Reason', reasonOf(c)]] });
  },
  async nuke(c) {
    const need = botNeeds(c, P.ManageChannels); if (need) return need;
    const ch: any = c.a.channel ?? c.channel; if (ch?.type !== ChannelType.GuildText) return 'Pick a text channel.';
    if (!(await c.confirm(`Wipe ALL messages in ${ch} by recreating it? Webhooks and pins are lost; permissions are kept.`))) return;
    const fresh = await ch.clone({ reason: auditReason(c) }); await fresh.setPosition(ch.position).catch(() => {}); await ch.delete(auditReason(c));
    addCase(c.store, c.guild.id, 'nuke', '-', c.actor.id, `#${fresh.name} recreated`);
    await fresh.send(factCard({ tone: 'warn', title: '💥 Channel Nuked', desc: 'This channel was wiped clean.', fields: [['Moderator', c.actor.user.tag], ['Reason', reasonOf(c)]] })).catch(() => {});
  },
};
async function roleSet(c: Parameters<Handler>[0], mode: 'add' | 'remove' | 'toggle'): Promise<Reply> {
  const need = botNeeds(c, P.ManageRoles); if (need) return need;
  const e = checkRole(c.guild as any, c.actor as any, c.a.role); if (e) return `⛔ ${e}`;
  const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
  const has = t.member.roles.cache.has(c.a.role.id), rm = mode === 'remove' || (mode === 'toggle' && has);
  if (mode === 'add' && has) return `${t.member} already has that role.`; if (mode === 'remove' && !has) return `${t.member} does not have that role.`;
  await (rm ? t.member.roles.remove(c.a.role, auditReason(c)) : t.member.roles.add(c.a.role, auditReason(c)));
  const k = addCase(c.store, c.guild.id, rm ? 'role-remove' : 'role-add', t.member.id, c.actor.id, `${c.a.role.name}: ${reasonOf(c)}`);
  return factCard({ tone: rm ? 'warn' : 'success', title: rm ? '➖ Role Removed' : '➕ Role Added', desc: `Updated **${t.member.user.tag}**.`, fields: [['Member', t.member.user.tag], ['Role', `<@&${c.a.role.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]], thumb: t.member.user.displayAvatarURL({ size: 256 }) });
}
async function purgeBy(c: Parameters<Handler>[0], label: string, pred: (m: any) => boolean, cap = 100): Promise<Reply> {
  const need = botNeeds(c, P.ManageMessages); if (need) return need;
  const ch = c.channel as GuildTextBasedChannel | null; if (!ch || !('bulkDelete' in ch)) return 'Use this in a text channel.';
  const n = Math.min(cap, Math.max(1, Number(c.a.amount ?? 100))), msgs = (await ch.messages.fetch({ limit: 100 })).filter((m) => !m.pinned && pred(m));
  const del = await ch.bulkDelete([...msgs.values()].slice(0, n), true), k = addCase(c.store, c.guild.id, 'purge', c.a.user?.id ?? '-', c.actor.id, `${del.size} msgs (${label})`);
  return factCard({ tone: 'success', title: `${EM.moderation.purge} Messages Purged`, desc: 'Messages older than 14 days and pinned messages are skipped.', fields: [['Deleted', del.size], ['Filter', label], ['Channel', `<#${ch.id}>`], ['Moderator', c.actor.user.tag], ['Case', `#${k.n}`]], ephemeral: true });
}
async function setLock(c: Parameters<Handler>[0], open: boolean): Promise<Reply> {
  const need = botNeeds(c, P.ManageChannels); if (need) return need;
  const ch: any = c.a.channel ?? c.channel; if (ch?.type !== ChannelType.GuildText) return 'Pick a text channel.';
  const everyone = c.guild.roles.everyone, locked = !!ch.permissionOverwrites.cache.get(everyone.id)?.deny?.has?.(P.SendMessages);
  if (open ? !locked : locked) return factCard({ tone: 'neutral', title: open ? '🔓 Already unlocked' : '🔒 Already locked', desc: `${ch} is already ${open ? 'open' : 'locked'}. Nothing was changed.`, ephemeral: true });
  try { await ch.permissionOverwrites.edit(everyone, { SendMessages: open ? null : false }, { reason: auditReason(c) }); }
  catch { return modFailureCard({ action: open ? 'UNLOCK' : 'LOCK', targetLabel: `${ch}`, error: `Discord did not change ${ch}. Nothing was logged.`, guidance: 'Check the bot has Manage Channels for this channel.' }); }
  const k = addCase(c.store, c.guild.id, open ? 'unlock' : 'lock', '-', c.actor.id, `#${ch.name}: ${reasonOf(c)}`);
  return factCard({ tone: open ? 'success' : 'warn', title: open ? '🔓 Channel Unlocked' : '🔒 Channel Locked', fields: [['Channel', `${ch}`], ['Moderator', c.actor.user.tag], ['Reason', reasonOf(c)], ['Case', `#${k.n}`]], ephemeral: true });
}

export const jobs: NonNullable<Module['jobs']> = {
  async unban(j, d) { const g = d.client.guilds.cache.get(j.guildId); await g?.members.unban(j.data.userId, 'tempban expired').catch(() => {}); },
};
