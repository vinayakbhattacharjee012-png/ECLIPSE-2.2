import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits as P,
  StringSelectMenuBuilder,
  type Guild,
} from 'discord.js';
import {
  resolveLogChannelId,
  type LogCategory,
  type LogsConfig,
  type LogsMode,
} from '../../core/audit.ts';
import { done, gate, refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import type { Store } from '../../storage/store.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { botNeeds } from '../util.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { COLOR, sig } from '../../ui/theme.ts';

export const LOG_CATEGORIES: { key: LogCategory; label: string; channelName: string; desc: string; accent: number }[] = [
  { key: 'moderation', label: 'Moderation', channelName: 'mod-logs', desc: 'Bans, kicks, timeouts, warns, jails & purges', accent: 0xef4444 },
  { key: 'messages', label: 'Messages', channelName: 'message-logs', desc: 'Message edits, deletes & bulk purges', accent: COLOR.brand },
  { key: 'members', label: 'Members', channelName: 'member-logs', desc: 'Joins, leaves, nicknames, roles & giveaways', accent: 0x10b981 },
  { key: 'server', label: 'Server & Channels', channelName: 'server-logs', desc: 'Channel, role, voice & server structure updates', accent: 0xf59e0b },
  { key: 'security', label: 'Security & Anti-Nuke', channelName: 'security-logs', desc: 'Anti-nuke, anti-raid, invites, webhooks & denies', accent: 0xf59e0b },
];

const CAT_MAP = Object.fromEntries(LOG_CATEGORIES.map((c) => [c.key, c])) as Record<LogCategory, (typeof LOG_CATEGORIES)[number]>;
const CAT_ICON: Record<LogCategory, string> = { moderation: EM.moderation.gavel, messages: EM.information.logs, members: EM.community.member, server: EM.information.settings, security: EM.security.shield };
/** Severity shown on every log, taken from the colour the caller chose for the event. No colour means a routine event. */
export const severityOf = (accent?: number) => accent === COLOR.danger ? { dot: '🔴', name: 'Critical' } : accent === COLOR.warn ? { dot: '🟡', name: 'Warning' }
  : accent === COLOR.success ? { dot: '🟢', name: 'Resolved' } : { dot: '🔵', name: 'Info' };

export function defaultLogsCfg(): LogsConfig {
  return {
    mode: 'off',
    channels: {},
    enabled: { moderation: true, messages: true, members: true, server: true, security: true },
    ignoredChannels: [],
    ignoreBots: true,
  };
}

export function logsCfg(store: Store, gid: string): LogsConfig {
  const cur = store.get<LogsConfig>('cfg:logs', gid);
  if (!cur) return defaultLogsCfg();
  return {
    mode: cur.mode ?? 'off',
    singleChannel: cur.singleChannel,
    channels: { ...(cur.channels ?? {}) },
    enabled: { ...defaultLogsCfg().enabled, ...(cur.enabled ?? {}) },
    ignoredChannels: [...new Set(cur.ignoredChannels ?? [])],
    ignoreBots: cur.ignoreBots !== false,
  };
}

export function saveLogsCfg(store: Store, gid: string, cfg: LogsConfig) {
  store.set('cfg:logs', gid, cfg);
}

/** Resolve the recent audit-log actor & optional reason for a Discord event when permitted. */
async function resolveAuditActor(
  guild: Guild,
  type: AuditLogEvent,
  targetId?: string,
): Promise<{ executorId: string; executorTag: string; reason?: string | null } | null> {
  try {
    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!me?.permissions.has(P.ViewAuditLog)) return null;
    const fetched = await guild.fetchAuditLogs({ type, limit: 4 }).catch(() => null);
    if (!fetched?.entries?.size) return null;
    const cutoff = Date.now() - 10_000;
    const entry = fetched.entries.find((e) => {
      if (e.createdTimestamp < cutoff) return false;
      if (targetId && (e.target as any)?.id && (e.target as any).id !== targetId) return false;
      return true;
    });
    if (!entry?.executor) return null;
    return {
      executorId: entry.executor.id,
      executorTag: entry.executor.tag ?? entry.executor.username ?? entry.executor.id,
      reason: entry.reason,
    };
  } catch {
    return null;
  }
}

/** Post a structured log event into the matching segregated (or single/legacy) channel. */
export async function emitLog(
  deps: Pick<Deps, 'store' | 'client'>,
  guild: Guild,
  category: LogCategory,
  title: string,
  fields: [string, string | number][],
  accent?: number,
): Promise<boolean> {
  const chId = resolveLogChannelId(deps.store, guild.id, category);
  if (!chId) return false;
  const ch: any = guild.channels.cache.get(chId) ?? deps.client.channels.cache.get(chId);
  if (!ch?.isSendable?.()) return false;
  const meta = CAT_MAP[category], sev = severityOf(accent), now = Math.floor(Date.now() / 1000);
  const payload = panel({
    title,
    badge: `-# ${CAT_ICON[category]} ${meta.label} Logs · ${sev.dot} ${sev.name}`,
    accent: accent ?? meta.accent,
    icon: category === 'security' ? 'radar' : 'shield',
    thumbnail: false,
    body: [rows([...fields, ['When', `<t:${now}:f> · <t:${now}:R>`]])],
    footer: sig(`${meta.label} Logs`),
  });
  await ch.send({ ...payload, allowedMentions: { parse: [] } }).catch(() => {});
  return true;
}

export function renderLogsPanel(store: Store, guild: Guild, selectedCat: LogCategory = 'moderation', ephemeral = true) {
  const cfg = logsCfg(store, guild.id);
  const modeLabel =
    cfg.mode === 'segregated'
      ? '🟢 Segregated (5 Categories)'
      : cfg.mode === 'single'
        ? '🟡 Single Channel'
        : '⚫ Off';

  const catLines = LOG_CATEGORIES.map((c) => {
    const on = cfg.enabled[c.key] !== false;
    const chId = cfg.mode === 'single' ? cfg.singleChannel : cfg.channels[c.key];
    const chText = chId ? `<#${chId}>` : '_not set_';
    return `${c.key === selectedCat ? '▸ ' : ''}${on ? '🟢' : '⚫'} **${c.label}** → ${chText}`;
  }).join('\n');

  const sel = CAT_MAP[selectedCat];
  const selOn = cfg.enabled[selectedCat] !== false;
  const ignored = cfg.ignoredChannels ?? [];

  const row1 = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('logs:cat')
      .setPlaceholder('Select a log category to configure')
      .addOptions(
        LOG_CATEGORIES.map((c) => ({
          label: `${c.label} (${cfg.enabled[c.key] !== false ? 'On' : 'Off'})`,
          description: c.desc.slice(0, 100),
          value: c.key,
          default: c.key === selectedCat,
        })),
      ),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`logs:mode:segregated:${selectedCat}`)
      .setLabel('Segregated')
      .setStyle(cfg.mode === 'segregated' ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`logs:mode:single:${selectedCat}`)
      .setLabel('Single')
      .setStyle(cfg.mode === 'single' ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`logs:mode:off:${selectedCat}`)
      .setLabel('Off')
      .setStyle(cfg.mode === 'off' ? ButtonStyle.Danger : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`logs:toggle:${selectedCat}`)
      .setLabel(`${selOn ? 'Disable' : 'Enable'} ${sel.label}`.slice(0, 80))
      .setStyle(selOn ? ButtonStyle.Secondary : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`logs:autosetup:${selectedCat}`)
      .setLabel('Auto-Setup 5 Channels')
      .setStyle(ButtonStyle.Primary),
  );

  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`logs:test:${selectedCat}`)
      .setLabel(`Test ${sel.label}`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`logs:bots:${selectedCat}`)
      .setLabel(`Bots: ${cfg.ignoreBots !== false ? 'Ignored' : 'Logged'}`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`logs:refresh:${selectedCat}`)
      .setLabel('Refresh')
      .setStyle(ButtonStyle.Secondary),
  );

  return panel({
    title: 'Server Logs Control Panel',
    badge: `${guild.name} · 5-Category Segregated Logging`,
    accent: sel.accent,
    icon: 'radar',
    ephemeral,
    body: [
      rows([
        ['Mode', modeLabel],
        ['Selected Category', `${sel.label} — ${sel.desc}`],
        ['Fallback Channel', cfg.singleChannel ? `<#${cfg.singleChannel}>` : 'None'],
        ['Bot Messages', cfg.ignoreBots !== false ? 'Ignored' : 'Logged'],
        ['Ignored Channels', ignored.length ? ignored.slice(0, 6).map((id) => `<#${id}>`).join(', ') : 'None'],
      ]),
      `**5 Log Categories**\n${catLines}`,
    ],
    controls: [row1, row2, row3],
    footer: 'Commands: /logs set · /logs ignore · /logs test · !logs panel',
  });
}

async function autoSetupLogs(guild: Guild, store: Store): Promise<{ ok: true; created: number; cfg: LogsConfig } | { ok: false; error: string }> {
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(P.ManageChannels)) {
    return { ok: false, error: 'I am missing the **ManageChannels** permission to auto-create log channels.' };
  }
  const cfg = logsCfg(store, guild.id);
  let cat = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === 'eclipse logs');
  if (!cat) {
    cat = await guild.channels.create({
      name: 'Eclipse Logs',
      type: ChannelType.GuildCategory,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
        { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks] },
      ],
      reason: 'Eclipse 5-category logs auto-setup',
    });
  }

  let created = 0;
  for (const spec of LOG_CATEGORIES) {
    const existingId = cfg.channels[spec.key];
    const existing = existingId ? guild.channels.cache.get(existingId) : null;
    if (existing) {
      cfg.enabled[spec.key] = true;
      continue;
    }
    const byName = guild.channels.cache.find(
      (c) => c.parentId === cat!.id && c.type === ChannelType.GuildText && c.name === spec.channelName,
    );
    if (byName) {
      cfg.channels[spec.key] = byName.id;
      cfg.enabled[spec.key] = true;
      continue;
    }
    const ch = await guild.channels.create({
      name: spec.channelName,
      type: ChannelType.GuildText,
      parent: cat.id,
      topic: `Eclipse ${spec.label} Logs — ${spec.desc}`,
      reason: 'Eclipse 5-category logs auto-setup',
    });
    cfg.channels[spec.key] = ch.id;
    cfg.enabled[spec.key] = true;
    created++;
  }
  cfg.mode = 'segregated';
  saveLogsCfg(store, guild.id, cfg);
  return { ok: true, created, cfg };
}

export const H: Record<string, Handler> = {
  async 'logs.panel'(c) {
    return renderLogsPanel(c.store, c.guild, 'moderation', true);
  },
  async 'logs.mode'(c) {
    const m = String(c.a.mode).toLowerCase() as LogsMode;
    if (!['off', 'single', 'segregated'].includes(m)) return 'Mode must be `segregated`, `single`, or `off`.';
    const cfg = logsCfg(c.store, c.guild.id);
    cfg.mode = m;
    if (c.a.channel) cfg.singleChannel = c.a.channel.id;
    saveLogsCfg(c.store, c.guild.id, cfg);
    return `✅ Logs mode set to **${m}**${cfg.singleChannel && m === 'single' ? ` → <#${cfg.singleChannel}>` : ''}.`;
  },
  async 'logs.set'(c) {
    const cat = String(c.a.category).toLowerCase() as LogCategory;
    if (!CAT_MAP[cat]) return `Category must be one of: ${LOG_CATEGORIES.map((x) => x.key).join(', ')}.`;
    const cfg = logsCfg(c.store, c.guild.id);
    cfg.channels[cat] = c.a.channel.id;
    cfg.enabled[cat] = true;
    if (cfg.mode === 'off') cfg.mode = 'segregated';
    saveLogsCfg(c.store, c.guild.id, cfg);
    return `✅ **${CAT_MAP[cat].label}** logs → ${c.a.channel} (mode: **${cfg.mode}**).`;
  },
  async 'logs.toggle'(c) {
    const cat = String(c.a.category).toLowerCase() as LogCategory;
    if (!CAT_MAP[cat]) return `Category must be one of: ${LOG_CATEGORIES.map((x) => x.key).join(', ')}.`;
    const cfg = logsCfg(c.store, c.guild.id);
    cfg.enabled[cat] = !!c.a.enabled;
    saveLogsCfg(c.store, c.guild.id, cfg);
    return `${cfg.enabled[cat] ? '🟢 Enabled' : '⚫ Disabled'} **${CAT_MAP[cat].label}** logs.`;
  },
  async 'logs.ignore'(c) {
    const ch = c.a.channel;
    const cfg = logsCfg(c.store, c.guild.id);
    const list = new Set(cfg.ignoredChannels ?? []);
    const shouldIgnore = c.a.ignore !== undefined ? !!c.a.ignore : !list.has(ch.id);
    if (shouldIgnore) list.add(ch.id);
    else list.delete(ch.id);
    cfg.ignoredChannels = [...list];
    saveLogsCfg(c.store, c.guild.id, cfg);
    return shouldIgnore
      ? `🔇 ${ch} added to **ignored log channels** (${cfg.ignoredChannels.length} total).`
      : `🔔 ${ch} removed from ignored log channels.`;
  },
  async 'logs.test'(c) {
    const requested = c.a.category ? (String(c.a.category).toLowerCase() as LogCategory) : null;
    if (requested && !CAT_MAP[requested]) return `Category must be one of: ${LOG_CATEGORIES.map((x) => x.key).join(', ')}.`;
    const cats = requested ? [requested] : LOG_CATEGORIES.map((x) => x.key);
    const sent: string[] = [];
    for (const cat of cats) {
      const ok = await emitLog(c, c.guild, cat, '🧪 Log Pipeline Test', [
        ['Category', CAT_MAP[cat].label],
        ['Triggered By', `${c.actor.user.tag} (<@${c.actor.id}>)`],
        ['Result', 'Delivery verified'],
      ]);
      if (ok) sent.push(`**${CAT_MAP[cat].label}** → <#${resolveLogChannelId(c.store, c.guild.id, cat)}>`);
    }
    if (!sent.length) return '⚠️ No test logs could be delivered. Run `/logs autosetup` or `/logs set` and make sure logging mode is not Off.';
    return `✅ Delivered test log(s):\n${sent.map((x) => `• ${x}`).join('\n')}`;
  },
  async 'logs.autosetup'(c) {
    const need = botNeeds(c, P.ManageChannels);
    if (need) return need;
    const res = await autoSetupLogs(c.guild, c.store);
    if (!res.ok) return `⚠️ ${res.error}`;
    return panel({
      title: '5-Category Logs Ready',
      badge: `Created ${res.created} new channel(s) · Segregated Mode Active`,
      accent: 0x10b981,
      icon: 'radar',
      ephemeral: true,
      body: [
        LOG_CATEGORIES.map((cat) => `> **${cat.label}:** <#${res.cfg.channels[cat.key]}>`).join('\n'),
      ],
    });
  },
  async 'logs.status'(c) {
    return renderLogsPanel(c.store, c.guild, 'moderation', true);
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, arg, catArg] = i.customId.split(':');
  const why = gate(d, i, {
    feature: `logs.${kind}`,
    module: 'logs',
    perms: P.ManageGuild,
    grant: 1,
    risk: kind === 'autosetup' || kind === 'mode',
    ms: 700,
  });
  if (why) return void refuse(i, why);
  const g = i.guild as Guild;
  const selected = (CAT_MAP[catArg as LogCategory] ? catArg : CAT_MAP[arg as LogCategory] ? arg : 'moderation') as LogCategory;

  if (kind === 'cat') {
    const chosen = (i.values?.[0] as LogCategory) ?? 'moderation';
    return void i.update(edit(renderLogsPanel(d.store, g, chosen, true)));
  }
  if (kind === 'refresh') {
    return void i.update(edit(renderLogsPanel(d.store, g, selected, true)));
  }
  if (kind === 'mode') {
    const cfg = logsCfg(d.store, g.id);
    cfg.mode = arg as LogsMode;
    saveLogsCfg(d.store, g.id, cfg);
    done(d, i, `logs.mode.${arg}`);
    return void i.update(edit(renderLogsPanel(d.store, g, selected, true)));
  }
  if (kind === 'toggle') {
    const cat = arg as LogCategory;
    const cfg = logsCfg(d.store, g.id);
    cfg.enabled[cat] = cfg.enabled[cat] === false;
    saveLogsCfg(d.store, g.id, cfg);
    done(d, i, `logs.toggle.${cat}`);
    return void i.update(edit(renderLogsPanel(d.store, g, cat, true)));
  }
  if (kind === 'bots') {
    const cfg = logsCfg(d.store, g.id);
    cfg.ignoreBots = cfg.ignoreBots === false;
    saveLogsCfg(d.store, g.id, cfg);
    done(d, i, 'logs.bots');
    return void i.update(edit(renderLogsPanel(d.store, g, selected, true)));
  }
  if (kind === 'test') {
    const ok = await emitLog(d, g, selected, '🧪 Panel Test Log', [
      ['Category', CAT_MAP[selected].label],
      ['Triggered By', `${i.user.tag} (<@${i.user.id}>)`],
    ]);
    return void refuse(
      i,
      ok
        ? `✅ Sent test log to **${CAT_MAP[selected].label}** (<#${resolveLogChannelId(d.store, g.id, selected)}>).`
        : `⚠️ **${CAT_MAP[selected].label}** has no active destination channel (or logs mode is Off).`,
    );
  }
  if (kind === 'autosetup') {
    await i.deferUpdate().catch(() => {});
    const res = await autoSetupLogs(g, d.store);
    if (!res.ok) return void refuse(i, `⚠️ ${res.error}`);
    done(d, i, 'logs.autosetup');
    return void i.editReply(edit(renderLogsPanel(d.store, g, selected, true)));
  }
};

export const hook: Module['hook'] = (d) => {
  const c = d.client;
  const activeCfg = (gid: string) => {
    const cfg = logsCfg(d.store, gid);
    return cfg.mode !== 'off' ? cfg : null;
  };
  const isIgnoredCh = (cfg: LogsConfig, chId?: string | null) => {
    if (!chId) return false;
    if (cfg.ignoredChannels?.includes(chId)) return true;
    // Also skip logging self-deletes/edits in dedicated log channels to avoid noise loops
    if (chId === cfg.singleChannel || Object.values(cfg.channels).includes(chId)) return true;
    return false;
  };

  c.on('messageDelete', (m) => {
    if (!m.guild) return;
    const cfg = activeCfg(m.guild.id);
    if (!cfg || isIgnoredCh(cfg, m.channelId)) return;
    if (cfg.ignoreBots !== false && m.author?.bot) return;
    const content = m.content ? m.content.slice(0, 600) : '_uncached or empty_';
    const fields: [string, string | number][] = [
      ['Author', m.author ? `${m.author.tag} (<@${m.author.id}>)` : 'Unknown'],
      ['Channel', `<#${m.channelId}>`],
      ['Content', content],
    ];
    if (m.attachments?.size) {
      fields.push(['Attachments', [...m.attachments.values()].slice(0, 5).map((a) => a.name ?? 'file').join(', ')]);
    }
    void emitLog(d, m.guild, 'messages', '🗑️ Message Deleted', fields, 0xef4444);
  });

  c.on('messageDeleteBulk', (msgs, ch) => {
    const guild = (ch as any).guild as Guild | undefined;
    if (!guild) return;
    const cfg = activeCfg(guild.id);
    if (!cfg || isIgnoredCh(cfg, ch.id)) return;
    void emitLog(d, guild, 'messages', `${EM.moderation.purge} Bulk Message Delete`, [
      ['Channel', `<#${ch.id}>`],
      ['Messages Deleted', msgs.size],
    ], 0xef4444);
  });

  c.on('messageUpdate', (oldM, newM) => {
    if (!newM.guild) return;
    const cfg = activeCfg(newM.guild.id);
    if (!cfg || isIgnoredCh(cfg, newM.channelId)) return;
    if (cfg.ignoreBots !== false && newM.author?.bot) return;
    if (oldM.content === newM.content) return;
    void emitLog(d, newM.guild, 'messages', '✏️ Message Edited', [
      ['Author', newM.author ? `${newM.author.tag} (<@${newM.author.id}>)` : 'Unknown'],
      ['Channel', `<#${newM.channelId}>`],
      ['Before', (oldM.content || '_uncached_').slice(0, 350)],
      ['After', (newM.content || '_empty_').slice(0, 350)],
      ...(newM.url ? [['Jump', `[View Message](${newM.url})`] as [string, string]] : []),
    ], COLOR.brand);
  });

  c.on('guildMemberAdd', (m) => {
    if (!activeCfg(m.guild.id)) return;
    const ageDays = Math.floor((Date.now() - m.user.createdTimestamp) / 86_400_000);
    const fields: [string, string | number][] = [
      ['Member', `${m.user.tag} (<@${m.id}>)`],
      ['Account Age', `${ageDays} day(s)${ageDays < 3 ? ' ⚠️ New account' : ''}`],
      ['Member Count', m.guild.memberCount],
    ];
    void emitLog(d, m.guild, 'members', '📥 Member Joined', fields, ageDays < 3 ? 0xf59e0b : 0x10b981);
  });

  c.on('guildMemberRemove', async (m) => {
    if (!activeCfg(m.guild.id)) return;
    const kickAudit = await resolveAuditActor(m.guild, AuditLogEvent.MemberKick, m.id);
    const rolesList = m.roles?.cache
      ? [...m.roles.cache.values()].filter((r) => r.id !== m.guild.id).slice(0, 8).map((r) => `<@&${r.id}>`).join(', ')
      : '';
    if (kickAudit) {
      await emitLog(d, m.guild, 'moderation', `${EM.moderation.kick} Member Kicked`, [
        ['Member', `${m.user?.tag ?? m.id} (<@${m.id}>)`],
        ['Staff Actor', `${kickAudit.executorTag} (<@${kickAudit.executorId}>)`],
        ['Reason', kickAudit.reason ?? 'No reason provided'],
        ['Member Count', m.guild.memberCount],
      ], 0xf59e0b);
      return;
    }
    const fields: [string, string | number][] = [
      ['Member', `${m.user?.tag ?? m.id} (<@${m.id}>)`],
      ['Member Count', m.guild.memberCount],
    ];
    if (rolesList) fields.push(['Previous Roles', rolesList.slice(0, 350)]);
    await emitLog(d, m.guild, 'members', '📤 Member Left', fields, 0xf59e0b);
  });

  c.on('guildMemberUpdate', async (oldM, newM) => {
    if (!activeCfg(newM.guild.id)) return;
    const added = newM.roles.cache.filter((r) => !oldM.roles.cache.has(r.id));
    const removed = oldM.roles.cache.filter((r) => !newM.roles.cache.has(r.id));
    const nickChanged = oldM.nickname !== newM.nickname;
    const oldTimeout = oldM.communicationDisabledUntilTimestamp ?? 0;
    const newTimeout = newM.communicationDisabledUntilTimestamp ?? 0;
    const timeoutChanged = oldTimeout !== newTimeout;

    if (timeoutChanged) {
      const actor = await resolveAuditActor(newM.guild, AuditLogEvent.MemberUpdate, newM.id);
      const isActive = newTimeout > Date.now();
      await emitLog(
        d,
        newM.guild,
        'moderation',
        isActive ? '⏱️ Member Timed Out' : '🔊 Timeout Removed',
        [
          ['Member', `${newM.user.tag} (<@${newM.id}>)`],
          ['Staff Actor', actor ? `${actor.executorTag} (<@${actor.executorId}>)` : 'Unknown / System'],
          ...(isActive ? [['Expires', `<t:${Math.floor(newTimeout / 1000)}:R>`] as [string, string]] : []),
          ...(actor?.reason ? [['Reason', actor.reason] as [string, string]] : []),
        ],
        isActive ? 0xf59e0b : 0x10b981,
      );
    }

    if (!added.size && !removed.size && !nickChanged) return;
    const fields: [string, string | number][] = [['Member', `${newM.user.tag} (<@${newM.id}>)`]];
    if (added.size || removed.size) {
      const actor = await resolveAuditActor(newM.guild, AuditLogEvent.MemberRoleUpdate, newM.id);
      if (actor) fields.push(['Updated By', `${actor.executorTag} (<@${actor.executorId}>)`]);
    }
    if (nickChanged) fields.push(['Nickname', `${oldM.nickname ?? '_none_'} → ${newM.nickname ?? '_none_'}`]);
    if (added.size) fields.push(['Roles Added', [...added.values()].map((r) => `<@&${r.id}>`).join(', ').slice(0, 400)]);
    if (removed.size) fields.push(['Roles Removed', [...removed.values()].map((r) => `<@&${r.id}>`).join(', ').slice(0, 400)]);
    void emitLog(d, newM.guild, 'members', '🪪 Member Updated', fields, COLOR.brand);
  });

  c.on('channelCreate', async (ch) => {
    if (!('guild' in ch) || !ch.guild || !activeCfg(ch.guild.id)) return;
    const actor = await resolveAuditActor(ch.guild, AuditLogEvent.ChannelCreate, ch.id);
    await emitLog(d, ch.guild, 'server', '➕ Channel Created', [
      ['Channel', `<#${ch.id}> (#${ch.name})`],
      ['Type', ChannelType[ch.type] ?? String(ch.type)],
      ...(actor ? [['Created By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0x10b981);
  });

  c.on('channelDelete', async (ch) => {
    if (!('guild' in ch) || !ch.guild || !activeCfg(ch.guild.id)) return;
    const actor = await resolveAuditActor(ch.guild, AuditLogEvent.ChannelDelete, ch.id);
    await emitLog(d, ch.guild, 'server', '➖ Channel Deleted', [
      ['Channel', `#${ch.name} (${ch.id})`],
      ['Type', ChannelType[ch.type] ?? String(ch.type)],
      ...(actor ? [['Deleted By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0xef4444);
  });

  c.on('channelUpdate', async (oldCh, newCh) => {
    if (!('guild' in newCh) || !newCh.guild || !activeCfg(newCh.guild.id)) return;
    const changes: string[] = [];
    if ('name' in oldCh && 'name' in newCh && oldCh.name !== newCh.name) changes.push(`Name: #${oldCh.name} → #${newCh.name}`);
    if ('topic' in oldCh && 'topic' in newCh && oldCh.topic !== newCh.topic) changes.push('Topic updated');
    if ('rateLimitPerUser' in oldCh && 'rateLimitPerUser' in newCh && oldCh.rateLimitPerUser !== newCh.rateLimitPerUser) {
      changes.push(`Slowmode: ${oldCh.rateLimitPerUser}s → ${newCh.rateLimitPerUser}s`);
    }
    if ('nsfw' in oldCh && 'nsfw' in newCh && oldCh.nsfw !== newCh.nsfw) changes.push(`NSFW: ${newCh.nsfw ? 'On' : 'Off'}`);
    if (!changes.length) return;
    const actor = await resolveAuditActor(newCh.guild, AuditLogEvent.ChannelUpdate, newCh.id);
    await emitLog(d, newCh.guild, 'server', '🔧 Channel Updated', [
      ['Channel', `<#${newCh.id}>`],
      ['Changes', changes.join(' · ').slice(0, 400)],
      ...(actor ? [['Updated By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0xf59e0b);
  });

  c.on('roleCreate', async (r) => {
    if (!activeCfg(r.guild.id)) return;
    const actor = await resolveAuditActor(r.guild, AuditLogEvent.RoleCreate, r.id);
    await emitLog(d, r.guild, 'server', '🏷️ Role Created', [
      ['Role', `<@&${r.id}> (${r.name})`],
      ['Color', r.hexColor],
      ...(actor ? [['Created By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0x10b981);
  });

  c.on('roleDelete', async (r) => {
    if (!activeCfg(r.guild.id)) return;
    const actor = await resolveAuditActor(r.guild, AuditLogEvent.RoleDelete, r.id);
    await emitLog(d, r.guild, 'server', '🗑️ Role Deleted', [
      ['Role', `${r.name} (${r.id})`],
      ...(actor ? [['Deleted By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0xef4444);
  });

  c.on('roleUpdate', async (oldR, newR) => {
    if (!activeCfg(newR.guild.id)) return;
    const diffs: string[] = [];
    if (oldR.name !== newR.name) diffs.push(`Name: ${oldR.name} → ${newR.name}`);
    if (oldR.hexColor !== newR.hexColor) diffs.push(`Color: ${oldR.hexColor} → ${newR.hexColor}`);
    if (oldR.hoist !== newR.hoist) diffs.push(`Hoist: ${newR.hoist ? 'On' : 'Off'}`);
    if (oldR.permissions.bitfield !== newR.permissions.bitfield) diffs.push('Permissions modified');
    if (!diffs.length) return;
    const actor = await resolveAuditActor(newR.guild, AuditLogEvent.RoleUpdate, newR.id);
    await emitLog(d, newR.guild, 'server', '🛠️ Role Updated', [
      ['Role', `<@&${newR.id}>`],
      ['Changes', diffs.join(' · ').slice(0, 400)],
      ...(actor ? [['Updated By', `${actor.executorTag} (<@${actor.executorId}>)`] as [string, string]] : []),
    ], 0xf59e0b);
  });

  c.on('voiceStateUpdate', (oldS, newS) => {
    const guild = newS.guild ?? oldS.guild;
    if (!guild) return;
    const cfg = activeCfg(guild.id);
    if (!cfg) return;
    if (oldS.channelId === newS.channelId) return;
    if (isIgnoredCh(cfg, oldS.channelId) && isIgnoredCh(cfg, newS.channelId)) return;
    const who = newS.member ? `${newS.member.user.tag} (<@${newS.id}>)` : `<@${newS.id}>`;
    if (!oldS.channelId && newS.channelId) {
      void emitLog(d, guild, 'server', '🔊 Joined Voice', [['Member', who], ['Channel', `<#${newS.channelId}>`]], 0x10b981);
    } else if (oldS.channelId && !newS.channelId) {
      void emitLog(d, guild, 'server', '🔇 Left Voice', [['Member', who], ['Channel', `<#${oldS.channelId}>`]], 0xf59e0b);
    } else if (oldS.channelId && newS.channelId) {
      void emitLog(d, guild, 'server', '🔁 Moved Voice', [['Member', who], ['From', `<#${oldS.channelId}>`], ['To', `<#${newS.channelId}>`]], COLOR.brand);
    }
  });

  c.on('inviteCreate', (inv) => {
    const guild = inv.guild as Guild | null;
    if (!guild || !activeCfg(guild.id)) return;
    void emitLog(d, guild, 'security', '🔗 Invite Created', [
      ['Code', inv.code],
      ['Channel', inv.channelId ? `<#${inv.channelId}>` : 'Unknown'],
      ['Creator', inv.inviter ? `${inv.inviter.tag} (<@${inv.inviter.id}>)` : 'Unknown'],
      ['Max Uses', inv.maxUses ? String(inv.maxUses) : 'Unlimited'],
    ], 0xf59e0b);
  });

  c.on('webhooksUpdate', (ch) => {
    if (!('guild' in ch) || !ch.guild || !activeCfg(ch.guild.id)) return;
    void emitLog(d, ch.guild, 'security', '🪝 Webhooks Updated', [
      ['Channel', `<#${ch.id}>`],
    ], 0xf59e0b);
  });

  c.on('guildBanAdd', async (b) => {
    if (!activeCfg(b.guild.id)) return;
    const actor = await resolveAuditActor(b.guild, AuditLogEvent.MemberBanAdd, b.user.id);
    await emitLog(d, b.guild, 'moderation', `${EM.moderation.ban} Member Banned`, [
      ['User', `${b.user.tag} (<@${b.user.id}>)`],
      ['Staff Actor', actor ? `${actor.executorTag} (<@${actor.executorId}>)` : 'Unknown'],
      ['Reason', b.reason ?? actor?.reason ?? 'No reason provided'],
    ], 0xef4444);
  });

  c.on('guildBanRemove', async (b) => {
    if (!activeCfg(b.guild.id)) return;
    const actor = await resolveAuditActor(b.guild, AuditLogEvent.MemberBanRemove, b.user.id);
    await emitLog(d, b.guild, 'moderation', '🔓 Member Unbanned', [
      ['User', `${b.user.tag} (<@${b.user.id}>)`],
      ['Staff Actor', actor ? `${actor.executorTag} (<@${actor.executorId}>)` : 'Unknown'],
    ], 0x10b981);
  });
};
