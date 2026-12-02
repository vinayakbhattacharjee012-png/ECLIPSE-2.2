import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type Role,
} from 'discord.js';
import { audit, resolveLogChannelId } from '../../core/audit.ts';
import { done, gate, refuse } from '../../core/guard.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Lite, Module } from '../../core/types.ts';
import type { Store } from '../../storage/store.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { emitLog } from '../logs/index.ts';
import { addCase, botNeeds, fmtDur, parseDurationMinutes, target } from '../util.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { COLOR } from '../../ui/theme.ts';

export interface JailConfig {
  roleId?: string;
  channelId?: string;
  allowedChannels?: string[];
  logChannelId?: string;
  dmUser: boolean;
}

export interface JailRecord {
  userId: string;
  modId: string;
  modTag?: string;
  roles: string[];
  reason: string;
  jailedAt: number;
  releaseAt?: number;
  jobId?: string;
}

export interface JailHistoryItem {
  modId: string;
  reason: string;
  jailedAt: number;
  releasedAt?: number;
  releasedBy?: string;
  releaseReason?: string;
}

export function jailCfg(store: Store, gid: string): JailConfig {
  const raw = store.get<JailConfig>('cfg:jail', gid);
  if (!raw) return { dmUser: true, allowedChannels: [] };
  const allowed = new Set<string>(raw.allowedChannels ?? []);
  if (raw.channelId) allowed.add(raw.channelId);
  return {
    ...raw,
    allowedChannels: [...allowed],
    dmUser: raw.dmUser !== false,
  };
}

export function saveJailCfg(store: Store, gid: string, cfg: JailConfig) {
  const allowed = new Set<string>(cfg.allowedChannels ?? []);
  if (cfg.channelId) allowed.add(cfg.channelId);
  store.set('cfg:jail', gid, { ...cfg, allowedChannels: [...allowed] });
}

export function allowedChannelIds(cfg: JailConfig): string[] {
  const allowed = new Set<string>(cfg.allowedChannels ?? []);
  if (cfg.channelId) allowed.add(cfg.channelId);
  return [...allowed];
}

export function activeJails(store: Store, gid: string): JailRecord[] {
  return store.entries<JailRecord>('jail', `${gid}:`).map(([, v]) => v).sort((a, b) => b.jailedAt - a.jailedAt);
}

/** Sync overwrites across every channel so jailed members can ONLY access allowedChannels. */
export async function syncJailOverwrites(
  guild: Guild,
  roleId: string,
  allowed: string | string[] | undefined,
): Promise<number> {
  const allowSet = new Set(Array.isArray(allowed) ? allowed.filter(Boolean) : allowed ? [allowed] : []);
  let updated = 0;
  for (const ch of guild.channels.cache.values()) {
    if (!('permissionOverwrites' in ch) || typeof (ch as any).permissionOverwrites?.edit !== 'function') continue;
    try {
      if (allowSet.has(ch.id)) {
        await (ch as any).permissionOverwrites.edit(
          roleId,
          {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true,
            AddReactions: true,
            Connect: true,
            Speak: true,
          },
          { reason: 'Eclipse jail sync: allowed jail channel' },
        );
      } else {
        await (ch as any).permissionOverwrites.edit(
          roleId,
          {
            ViewChannel: false,
            SendMessages: false,
            SendMessagesInThreads: false,
            CreatePublicThreads: false,
            CreatePrivateThreads: false,
            Connect: false,
            Speak: false,
            AddReactions: false,
          },
          { reason: 'Eclipse jail sync: restrict non-jail channel' },
        );
      }
      updated++;
    } catch {
      /* skip channels the bot cannot edit */
    }
  }
  return updated;
}

export async function setupJailSystem(
  guild: Guild,
  store: Store,
  opts: { role?: Role; channel?: any; logChannel?: any; dmUser?: boolean } = {},
): Promise<{ ok: true; cfg: JailConfig; synced: number } | { ok: false; error: string }> {
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(P.ManageRoles) || !me.permissions.has(P.ManageChannels)) {
    return { ok: false, error: 'I need **ManageRoles** and **ManageChannels** permissions to configure the jail system.' };
  }

  const cfg = jailCfg(store, guild.id);
  let role = opts.role ?? (cfg.roleId ? guild.roles.cache.get(cfg.roleId) : undefined);
  if (role) {
    if (role.managed || isDangerous(role) || role.id === guild.id) {
      return { ok: false, error: 'Jail role must be unmanaged, non-@everyone, and have no dangerous permissions.' };
    }
    if (role.position >= me.roles.highest.position) {
      return { ok: false, error: 'Jail role is at or above my highest role.' };
    }
  } else {
    role =
      guild.roles.cache.find((r) => r.name.toLowerCase() === 'jail' && !r.managed && !isDangerous(r)) ??
      guild.roles.cache.find((r) => r.name.toLowerCase() === 'jailed' && !r.managed && !isDangerous(r)) ??
      (await guild.roles.create({
        name: 'jail',
        color: COLOR.neutral,
        permissions: [],
        reason: 'Eclipse jail system setup',
      }));
  }

  let ch = opts.channel ?? (cfg.channelId ? guild.channels.cache.get(cfg.channelId) : undefined);
  if (!ch) {
    ch =
      guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.toLowerCase() === 'jail') ??
      (await guild.channels.create({
        name: 'jail',
        type: ChannelType.GuildText,
        topic: 'Restricted holding channel for jailed members.',
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
          { id: role.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AddReactions] },
          { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels, P.ManageMessages] },
        ],
        reason: 'Eclipse jail system setup',
      }));
  } else if ('permissionOverwrites' in ch) {
    await ch.permissionOverwrites
      .edit(guild.roles.everyone.id, { ViewChannel: false }, { reason: 'Eclipse jail setup' })
      .catch(() => {});
  }

  cfg.roleId = role.id;
  cfg.channelId = ch.id;
  const allowSet = new Set(cfg.allowedChannels ?? []);
  allowSet.add(ch.id);
  cfg.allowedChannels = [...allowSet];
  if (opts.logChannel) cfg.logChannelId = opts.logChannel.id;
  if (opts.dmUser !== undefined) cfg.dmUser = opts.dmUser;
  saveJailCfg(store, guild.id, cfg);

  const synced = await syncJailOverwrites(guild, role.id, cfg.allowedChannels);
  return { ok: true, cfg: jailCfg(store, guild.id), synced };
}

async function postDedicatedJailLog(
  d: Lite,
  guild: Guild,
  cfg: JailConfig,
  title: string,
  fields: [string, string | number][],
  accent: number,
) {
  const modLogCh = resolveLogChannelId(d.store, guild.id, 'moderation');
  if (!cfg.logChannelId || cfg.logChannelId === modLogCh) return;
  const ch: any = guild.channels.cache.get(cfg.logChannelId) ?? d.client.channels.cache.get(cfg.logChannelId);
  if (!ch?.isSendable?.()) return;
  const card = panel({
    title,
    badge: 'Jail Action Log',
    accent,
    icon: 'shield',
    thumbnail: false,
    body: [rows([...fields, ['Timestamp', `<t:${Math.floor(Date.now() / 1000)}:F>`]])],
  });
  await ch.send({ ...card, allowedMentions: { parse: [] } }).catch(() => {});
}

export async function jailMember(
  d: Lite,
  guild: Guild,
  modId: string,
  member: GuildMember,
  reason: string,
  minutes?: number,
  modTag?: string,
): Promise<{ ok: true; record: JailRecord } | { ok: false; error: string }> {
  const cfg = jailCfg(d.store, guild.id);
  if (!cfg.roleId || !guild.roles.cache.has(cfg.roleId)) {
    return { ok: false, error: 'Jail system is not configured yet. Run `/jail setup` or `!jail setup` first.' };
  }
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(P.ManageRoles)) {
    return { ok: false, error: 'I am missing the **ManageRoles** permission.' };
  }
  if (member.id === guild.ownerId || me.roles.highest.position <= member.roles.highest.position) {
    return { ok: false, error: 'Target is above my role hierarchy.' };
  }

  const staffActorLabel = modTag ? `${modTag} (<@${modId}>)` : `<@${modId}>`;
  const cleanReason = (reason || 'No reason given').slice(0, 400);

  const existing = d.store.get<JailRecord>('jail', `${guild.id}:${member.id}`);
  if (existing?.jobId) d.store.del('jobs', existing.jobId);

  const removable = member.roles.cache.filter(
    (r) => !r.managed && r.id !== guild.id && r.id !== cfg.roleId && r.position < me.roles.highest.position,
  );
  const savedRoles = existing?.roles.length ? existing.roles : [...removable.keys()];
  const durMin = minutes && minutes > 0 ? Math.min(43200, Math.max(1, Math.round(minutes))) : undefined;
  const releaseAt = durMin ? Date.now() + durMin * 60_000 : undefined;

  const auditText = `${cleanReason} | Staff: ${modTag ?? modId}`.slice(0, 512);
  await member.roles.remove(removable, auditText).catch(() => {});
  await member.roles.add(cfg.roleId, auditText);

  let jobId: string | undefined;
  if (releaseAt) {
    jobId = schedule({ client: d.client, store: d.store } as Deps, {
      at: releaseAt,
      kind: 'unjail',
      module: 'jail',
      guildId: guild.id,
      data: { userId: member.id, reason: 'Timed jail sentence expired' },
    });
  }

  const record: JailRecord = {
    userId: member.id,
    modId,
    modTag,
    roles: savedRoles,
    reason: cleanReason,
    jailedAt: Date.now(),
    releaseAt,
    jobId,
  };
  d.store.set('jail', `${guild.id}:${member.id}`, record);
  d.store.upd<JailHistoryItem[]>('jailHist', `${guild.id}:${member.id}`, () => [], (h) => {
    h.push({ modId, reason: record.reason, jailedAt: record.jailedAt });
    if (h.length > 25) h.splice(0, h.length - 25);
  });

  const allowed = allowedChannelIds(cfg);
  addCase(d.store, guild.id, 'jail', member.id, modId, `${record.reason}${durMin ? ` (${fmtDur(durMin * 60_000)})` : ''}`);
  audit(d.store, null, {
    guildId: guild.id,
    userId: modId,
    feature: 'jail.user',
    phase: 'ok',
    detail: `Jailed ${member.user.tag} (<@${member.id}>)${durMin ? ` for ${fmtDur(durMin * 60_000)}` : ''} — Reason: ${record.reason}`,
  });

  if (cfg.dmUser) {
    await member
      .send(
        `🔒 You have been jailed in **${guild.name}**${durMin ? ` for **${fmtDur(durMin * 60_000)}**` : ''}.\n**Staff Actor:** ${modTag ?? `<@${modId}>`}\n**Reason:** ${record.reason}`,
      )
      .catch(() => {});
  }

  if (cfg.channelId) {
    const jCh: any = guild.channels.cache.get(cfg.channelId);
    if (jCh?.isSendable?.()) {
      await jCh
        .send({
          content: `🔒 <@${member.id}> has been jailed by ${staffActorLabel}${releaseAt ? ` (auto-release <t:${Math.floor(releaseAt / 1000)}:R>)` : ''}.\n**Reason:** ${record.reason}`,
          allowedMentions: { users: [member.id] },
        })
        .catch(() => {});
    }
  }

  const logFields: [string, string | number][] = [
    ['Member', `${member.user.tag} (<@${member.id}>)`],
    ['Staff Actor', staffActorLabel],
    ['Duration', durMin ? fmtDur(durMin * 60_000) : 'Manual release'],
    ['Allowed Channels', allowed.length ? allowed.map((id) => `<#${id}>`).join(', ') : 'All restricted'],
    ['Saved Roles', savedRoles.length],
    ['Reason', record.reason],
  ];
  await emitLog(d, guild, 'moderation', `${EM.security.lock} Member Jailed`, logFields, 0xef4444);
  await postDedicatedJailLog(d, guild, cfg, `${EM.security.lock} Member Jailed`, logFields, 0xef4444);

  return { ok: true, record };
}

export async function unjailMember(
  d: Lite,
  guild: Guild,
  modId: string,
  member: GuildMember,
  reason = 'Released from jail',
  modTag?: string,
): Promise<{ ok: true; restored: number; skipped: number } | { ok: false; error: string }> {
  const cfg = jailCfg(d.store, guild.id);
  const rec = d.store.get<JailRecord>('jail', `${guild.id}:${member.id}`);
  if (!rec && (!cfg.roleId || !member.roles.cache.has(cfg.roleId))) {
    return { ok: false, error: `${member.user.tag} is not currently jailed.` };
  }
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(P.ManageRoles)) {
    return { ok: false, error: 'I am missing the **ManageRoles** permission.' };
  }

  const staffActorLabel = modTag ? `${modTag} (<@${modId}>)` : `<@${modId}>`;
  const cleanReason = (reason || 'Released from jail').slice(0, 350);

  if (rec?.jobId) d.store.del('jobs', rec.jobId);
  // Delete store record first so guildMemberUpdate anti-tamper hook will not re-apply the jail role
  d.store.del('jail', `${guild.id}:${member.id}`);

  const auditText = `${cleanReason} | Staff: ${modTag ?? modId}`.slice(0, 512);
  if (cfg.roleId && member.roles.cache.has(cfg.roleId)) {
    await member.roles.remove(cfg.roleId, auditText).catch(() => {});
  }

  const saved = rec?.roles ?? [];
  const restorable = saved
    .map((id) => guild.roles.cache.get(id))
    .filter((r): r is Role => Boolean(r && !r.managed && !isDangerous(r) && r.position < me.roles.highest.position));
  if (restorable.length) {
    await member.roles.add(restorable, auditText).catch(() => {});
  }

  d.store.upd<JailHistoryItem[]>('jailHist', `${guild.id}:${member.id}`, () => [], (h) => {
    const last = [...h].reverse().find((x) => !x.releasedAt);
    if (last) {
      last.releasedAt = Date.now();
      last.releasedBy = modId;
      last.releaseReason = cleanReason;
    }
  });

  addCase(d.store, guild.id, 'unjail', member.id, modId, cleanReason);
  audit(d.store, null, {
    guildId: guild.id,
    userId: modId,
    feature: 'jail.release',
    phase: 'ok',
    detail: `Unjailed ${member.user.tag} (<@${member.id}>) — Reason: ${cleanReason}`,
  });

  const logFields: [string, string | number][] = [
    ['Member', `${member.user.tag} (<@${member.id}>)`],
    ['Staff Actor', staffActorLabel],
    ['Roles Restored', `${restorable.length}/${saved.length}`],
    ['Reason', cleanReason],
  ];
  await emitLog(d, guild, 'moderation', '🔓 Member Unjailed', logFields, 0x10b981);
  await postDedicatedJailLog(d, guild, cfg, '🔓 Member Unjailed', logFields, 0x10b981);

  return { ok: true, restored: restorable.length, skipped: saved.length - restorable.length };
}

export function renderJailPanel(store: Store, guild: Guild, ephemeral = true) {
  const cfg = jailCfg(store, guild.id);
  const inmates = activeJails(store, guild.id);
  const roleOk = Boolean(cfg.roleId && guild.roles.cache.has(cfg.roleId));
  const allowed = allowedChannelIds(cfg).filter((id) => guild.channels.cache.has(id));
  const chOk = allowed.length > 0;

  const inmateLines = inmates
    .slice(0, 8)
    .map(
      (j) =>
        `> <@${j.userId}> · by <@${j.modId}> — ${j.reason.slice(0, 70)}${j.releaseAt ? ` (ends <t:${Math.floor(j.releaseAt / 1000)}:R>)` : ''}`,
    )
    .join('\n');

  const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('jail:setup').setLabel(roleOk && chOk ? 'Re-Sync Setup' : 'Auto-Setup Jail').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('jail:sync').setLabel('Lock Other Channels').setStyle(ButtonStyle.Secondary).setDisabled(!roleOk),
    new ButtonBuilder().setCustomId('jail:dm').setLabel(`DM Notice: ${cfg.dmUser ? 'On' : 'Off'}`).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('jail:refresh').setLabel('Refresh').setStyle(ButtonStyle.Secondary),
  );

  return panel({
    title: 'Jail System Control Panel',
    badge: `${guild.name} · ${inmates.length} Active Inmate(s)`,
    accent: roleOk && chOk ? COLOR.brand : 0xf59e0b,
    icon: 'shield',
    ephemeral,
    body: [
      rows([
        ['Status', roleOk && chOk ? '🟢 Ready' : '🟡 Setup Required'],
        ['Jail Role', roleOk ? `<@&${cfg.roleId}>` : 'Not configured'],
        ['Allowed Channels', chOk ? allowed.slice(0, 6).map((id) => `<#${id}>`).join(', ') : 'Not configured'],
        ['Jail Action Logs', cfg.logChannelId ? `<#${cfg.logChannelId}>` : 'Uses Moderation Logs'],
        ['DM on Jail', cfg.dmUser ? 'Enabled' : 'Disabled'],
      ]),
      `**Currently Jailed (${inmates.length})**\n${inmateLines || '> No members are currently jailed.'}`,
    ],
    controls: [controls],
    footer: 'Commands: /jail setup · /jail allow · /jail logchannel · /jail user · /unjail',
  });
}

export const H: Record<string, Handler> = {
  async 'jail.setup'(c) {
    const need = botNeeds(c, P.ManageRoles) ?? botNeeds(c, P.ManageChannels);
    if (need) return need;
    if (c.a.role) {
      const err = checkRole(c.guild, c.actor, c.a.role);
      if (err) return `⛔ ${err}`;
    }
    const res = await setupJailSystem(c.guild, c.store, {
      role: c.a.role,
      channel: c.a.channel,
      logChannel: c.a.log_channel,
      dmUser: c.a.dm_user,
    });
    if (!res.ok) return `⛔ ${res.error}`;
    const allowed = allowedChannelIds(res.cfg);
    return panel({
      title: 'Jail System Configured',
      badge: `Synced ${res.synced} channel overwrites`,
      accent: 0x10b981,
      icon: 'shield',
      ephemeral: true,
      body: [
        rows([
          ['Jail Role', `<@&${res.cfg.roleId}>`],
          ['Allowed Channels', allowed.map((id) => `<#${id}>`).join(', ')],
          ['Jail Logs Channel', res.cfg.logChannelId ? `<#${res.cfg.logChannelId}>` : 'Moderation Log Channel'],
          ['DM Notice', res.cfg.dmUser ? 'Enabled' : 'Disabled'],
        ]),
      ],
    });
  },
  async 'jail.allow'(c) {
    const need = botNeeds(c, P.ManageChannels);
    if (need) return need;
    const cfg = jailCfg(c.store, c.guild.id);
    if (!cfg.roleId || !c.guild.roles.cache.has(cfg.roleId)) {
      return 'Jail role is not configured yet. Run `/jail setup` or `!jail setup` first.';
    }
    const ch = c.a.channel;
    const set = new Set(allowedChannelIds(cfg));
    const allow = c.a.allow !== undefined ? !!c.a.allow : !set.has(ch.id);
    if (allow) set.add(ch.id);
    else {
      set.delete(ch.id);
      if (cfg.channelId === ch.id) cfg.channelId = [...set][0];
    }
    cfg.allowedChannels = [...set];
    saveJailCfg(c.store, c.guild.id, cfg);
    await syncJailOverwrites(c.guild, cfg.roleId, cfg.allowedChannels);
    return allow
      ? `✅ Jailed members can now access ${ch}. Active allowed channels: ${cfg.allowedChannels.map((id) => `<#${id}>`).join(', ') || 'none'}.`
      : `🔒 Restricted jailed members from accessing ${ch}.`;
  },
  async 'jail.logchannel'(c) {
    const cfg = jailCfg(c.store, c.guild.id);
    cfg.logChannelId = c.a.channel.id;
    saveJailCfg(c.store, c.guild.id, cfg);
    return `✅ Dedicated jail/unjail action logs set to ${c.a.channel}.`;
  },
  async 'jail.user'(c) {
    const t = await target(c, c.a.user);
    if (t.err) return `⛔ ${t.err}`;
    if (!t.member) return 'That user is not in this server.';
    const reason = String(c.a.reason ?? 'No reason given');
    const minutes = c.a.minutes !== undefined ? parseDurationMinutes(c.a.minutes) : undefined;
    const res = await jailMember(c, c.guild, c.actor.id, t.member, reason, minutes, c.actor.user.tag);
    if (!res.ok) return `⚠️ ${res.error}`;
    return `🔒 Jailed ${t.member} (by **${c.actor.user.tag}**)${res.record.releaseAt ? ` until <t:${Math.floor(res.record.releaseAt / 1000)}:R>` : ''} — **Reason:** ${res.record.reason}`;
  },
  async 'jail.release'(c) {
    const m = await c.member(c.a.user.id);
    const reason = String(c.a.reason ?? 'Released by staff');
    if (!m) {
      const rec = c.store.get<JailRecord>('jail', `${c.guild.id}:${c.a.user.id}`);
      if (rec?.jobId) c.store.del('jobs', rec.jobId);
      c.store.del('jail', `${c.guild.id}:${c.a.user.id}`);
      if (!rec) return 'That user is not jailed.';
      const cfg = jailCfg(c.store, c.guild.id);
      const fields: [string, string | number][] = [
        ['Member', `<@${c.a.user.id}> (left server)`],
        ['Staff Actor', `${c.actor.user.tag} (<@${c.actor.id}>)`],
        ['Reason', reason.slice(0, 350)],
      ];
      await emitLog(c, c.guild, 'moderation', '🔓 Jail Record Cleared', fields, 0x10b981);
      await postDedicatedJailLog(c, c.guild, cfg, '🔓 Jail Record Cleared', fields, 0x10b981);
      return `🔓 Cleared jail record for <@${c.a.user.id}> (user is no longer in server).`;
    }
    const res = await unjailMember(c, c.guild, c.actor.id, m, reason, c.actor.user.tag);
    if (!res.ok) return `⚠️ ${res.error}`;
    return `🔓 Released ${m} (by **${c.actor.user.tag}**) — restored **${res.restored}** role(s)${res.skipped ? ` (${res.skipped} dangerous/unavailable role(s) skipped)` : ''}.`;
  },
  'unjail.unjail': async (c) => H['jail.release'](c),
  async 'jail.panel'(c) {
    return renderJailPanel(c.store, c.guild, true);
  },
  async 'jail.list'(c) {
    const list = activeJails(c.store, c.guild.id);
    return panel({
      title: 'Jailed Members',
      badge: `${list.length} active`,
      accent: 0xef4444,
      icon: 'shield',
      ephemeral: true,
      body: [
        list
          .slice(0, 15)
          .map(
            (j) =>
              `> <@${j.userId}> · staff <@${j.modId}> · ${j.reason.slice(0, 80)}${j.releaseAt ? ` · ends <t:${Math.floor(j.releaseAt / 1000)}:R>` : ''}`,
          )
          .join('\n') || '> No active jailed members.',
      ],
    });
  },
  async 'jail.status'(c) {
    const u = c.a.user ?? c.actor.user;
    const rec = c.store.get<JailRecord>('jail', `${c.guild.id}:${u.id}`);
    const hist = c.store.get<JailHistoryItem[]>('jailHist', `${c.guild.id}:${u.id}`) ?? [];
    return panel({
      title: `Jail Status · ${u.tag}`,
      accent: rec ? 0xef4444 : 0x10b981,
      icon: 'shield',
      ephemeral: true,
      body: [
        rec
          ? rows([
              ['Status', `${EM.security.lock} Currently Jailed`],
              ['Staff Actor', rec.modTag ? `${rec.modTag} (<@${rec.modId}>)` : `<@${rec.modId}>`],
              ['Reason', rec.reason],
              ['Since', `<t:${Math.floor(rec.jailedAt / 1000)}:R>`],
              ['Release', rec.releaseAt ? `<t:${Math.floor(rec.releaseAt / 1000)}:R>` : 'Manual release'],
              ['Saved Roles', rec.roles.length],
            ])
          : '🟢 Not currently jailed.',
        `**Past Jail Records (${hist.length})**\n${hist.slice(-5).reverse().map((h) => `> <t:${Math.floor(h.jailedAt / 1000)}:R> by <@${h.modId}>: ${h.reason.slice(0, 90)}${h.releasedBy ? ` (unjailed by <@${h.releasedBy}>)` : ''}`).join('\n') || '> None.'}`,
      ],
    });
  },
  async 'jail.sync'(c) {
    const cfg = jailCfg(c.store, c.guild.id);
    if (!cfg.roleId || !c.guild.roles.cache.has(cfg.roleId)) return 'Jail role not configured yet (`/jail setup`).';
    const need = botNeeds(c, P.ManageChannels);
    if (need) return need;
    const allowed = allowedChannelIds(cfg);
    const n = await syncJailOverwrites(c.guild, cfg.roleId, allowed);
    return `✅ Synced jail overwrites across **${n}** channel(s) (allowed: ${allowed.map((id) => `<#${id}>`).join(', ') || 'none'}).`;
  },
};

export const jobs: NonNullable<Module['jobs']> = {
  async unjail(j, d) {
    const g = d.client.guilds.cache.get(j.guildId);
    if (!g) return;
    const m = await g.members.fetch(j.data.userId).catch(() => null);
    if (!m) {
      d.store.del('jail', `${j.guildId}:${j.data.userId}`);
      return;
    }
    await unjailMember(d, g, d.client.user?.id ?? 'system', m, j.data.reason ?? 'Timed jail expired', d.client.user?.tag ?? 'Eclipse Scheduler');
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind] = i.customId.split(':');
  const why = gate(d, i, {
    feature: `jail.${kind}`,
    module: 'jail',
    perms: P.ModerateMembers,
    grant: 2,
    risk: kind === 'setup' || kind === 'sync',
    ms: 700,
  });
  if (why) return void refuse(i, why);
  const g = i.guild as Guild;

  if (kind === 'refresh') return void i.update(edit(renderJailPanel(d.store, g, true)));
  if (kind === 'dm') {
    const cfg = jailCfg(d.store, g.id);
    cfg.dmUser = !cfg.dmUser;
    saveJailCfg(d.store, g.id, cfg);
    done(d, i, 'jail.dm');
    return void i.update(edit(renderJailPanel(d.store, g, true)));
  }
  if (kind === 'setup') {
    await i.deferUpdate().catch(() => {});
    const res = await setupJailSystem(g, d.store);
    if (!res.ok) return void refuse(i, `⚠️ ${res.error}`);
    done(d, i, 'jail.setup');
    return void i.editReply(edit(renderJailPanel(d.store, g, true)));
  }
  if (kind === 'sync') {
    const cfg = jailCfg(d.store, g.id);
    if (!cfg.roleId) return void refuse(i, 'Run Auto-Setup Jail first.');
    await i.deferUpdate().catch(() => {});
    await syncJailOverwrites(g, cfg.roleId, allowedChannelIds(cfg));
    done(d, i, 'jail.sync');
    return void i.editReply(edit(renderJailPanel(d.store, g, true)));
  }
};

export const hook: Module['hook'] = (d) => {
  const c = d.client;
  // Anti-evasion: re-apply jail role if a jailed member leaves & rejoins
  c.on('guildMemberAdd', async (m) => {
    const rec = d.store.get<JailRecord>('jail', `${m.guild.id}:${m.id}`);
    if (!rec) return;
    if (rec.releaseAt && rec.releaseAt <= Date.now()) {
      d.store.del('jail', `${m.guild.id}:${m.id}`);
      return;
    }
    const cfg = jailCfg(d.store, m.guild.id);
    if (!cfg.roleId || !m.guild.roles.cache.has(cfg.roleId)) return;
    await m.roles.add(cfg.roleId, 'Jail evasion guard: re-applied on rejoin').catch(() => {});
    void emitLog(d, m.guild, 'security', `${EM.security.warning} Jail Evasion Blocked`, [
      ['Member', `${m.user.tag} (<@${m.id}>)`],
      ['Action', 'Re-applied jail role after rejoin'],
    ], 0xf59e0b);
  });

  // Anti-tamper: re-apply jail role if manually removed while actively jailed
  c.on('guildMemberUpdate', async (oldM, newM) => {
    const cfg = jailCfg(d.store, newM.guild.id);
    if (!cfg.roleId || !newM.guild.roles.cache.has(cfg.roleId)) return;
    if (!oldM.roles.cache.has(cfg.roleId) || newM.roles.cache.has(cfg.roleId)) return;
    const rec = d.store.get<JailRecord>('jail', `${newM.guild.id}:${newM.id}`);
    if (!rec) return;
    if (rec.releaseAt && rec.releaseAt <= Date.now()) {
      d.store.del('jail', `${newM.guild.id}:${newM.id}`);
      return;
    }
    await newM.roles.add(cfg.roleId, 'Jail anti-tamper: member still actively jailed').catch(() => {});
    void emitLog(d, newM.guild, 'security', `${EM.security.shield} Jail Role Tamper Reverted`, [
      ['Member', `${newM.user.tag} (<@${newM.id}>)`],
      ['Original Staff', `<@${rec.modId}>`],
      ['Action', 'Re-applied jail role until official unjail'],
    ], 0xf59e0b);
  });

  // Lock newly created channels automatically for the jail role unless explicitly allowed
  c.on('channelCreate', async (ch) => {
    if (!('guild' in ch) || !ch.guild || !('permissionOverwrites' in ch)) return;
    const cfg = jailCfg(d.store, ch.guild.id);
    if (!cfg.roleId || !ch.guild.roles.cache.has(cfg.roleId)) return;
    if (allowedChannelIds(cfg).includes(ch.id)) return;
    await (ch as any).permissionOverwrites
      ?.edit(
        cfg.roleId,
        {
          ViewChannel: false,
          SendMessages: false,
          SendMessagesInThreads: false,
          CreatePublicThreads: false,
          CreatePrivateThreads: false,
          Connect: false,
          Speak: false,
          AddReactions: false,
        },
        { reason: 'Auto-lock new channel from jail role' },
      )
      .catch(() => {});
  });
};
