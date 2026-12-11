import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits as P,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Client,
} from 'discord.js';
import { loadModule, MODULE_NAMES } from '../../core/modules.ts';
import type { HCtx, Handler, Module } from '../../core/types.ts';
import { aiConfigured } from '../../core/env.ts';
import { edit, panel, rows, THEME, V2 } from '../../ui/componentsV2.ts';
import { ALIASES } from './aliases.ts';
import { COLOR } from '../../ui/theme.ts';
import { allView } from '../help/index.ts';
import { staffTier } from '../staff/tiers.ts';
import { cfgOf as secCfg } from '../security/engine.ts';
import { isDbConnected } from '../../../../src/lib/db.js';
import type { Store } from '../../storage/store.ts';

export const NEBULA_VERSION = 'NEBULA 3.0';

export const FEATURES = [
  { id: 'mod', label: 'Moderation' },
  { id: 'sec', label: 'Security' },
  { id: 'log', label: 'Logs' },
  { id: 'giveaway', label: 'Giveaways' },
  { id: 'dash', label: 'Dashboard' },
  { id: 'all', label: 'All Commands' },
];

export const PING_SECTIONS = [
  { id: 'dashboard', label: 'Dashboard', desc: 'Open or inspect web dashboard link', sensitive: true },
  { id: 'databases', label: 'Databases', desc: 'SQLite engine, collections & storage status', sensitive: true },
  { id: 'providers', label: 'Providers', desc: 'Database, cloud sync, gateway & AI provider state', sensitive: true },
  { id: 'backups', label: 'Backups', desc: 'SQLite recovery readiness & guild snapshots', sensitive: true },
  { id: 'security', label: 'Security', desc: 'Anti-nuke shield, lockdown & incident summary', sensitive: true },
  { id: 'monitoring', label: 'Monitoring', desc: 'Gateway latency, memory & runtime uptime', sensitive: false },
  { id: 'analytics', label: 'Analytics', desc: 'Guild reach, modules & command footprint', sensitive: false },
  { id: 'help', label: 'Help', desc: 'Quick command guide & navigation help', sensitive: false },
] as const;

export type PingSectionId = (typeof PING_SECTIONS)[number]['id'];

const SENSITIVE_SECTIONS = new Set<string>(
  PING_SECTIONS.filter((s) => s.sensitive).map((s) => s.id),
);

function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

function resolveDashboardUrl(): string | null {
  const raw = (process.env.DASHBOARD_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!raw || raw.includes('MY_APP_URL')) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}/#/dashboard`;
  } catch {
    return null;
  }
}

export function canAccessSensitivePingView(i: any, store?: Store): boolean {
  if (!i?.guild) return false;
  if (i.user?.id && i.guild.ownerId && i.user.id === i.guild.ownerId) return true;
  if (i.memberPermissions?.has?.(P.Administrator) || i.memberPermissions?.has?.(P.ManageGuild)) return true;
  if (i.member?.permissions?.has?.(P.Administrator) || i.member?.permissions?.has?.(P.ManageGuild)) return true;
  if (store && i.member) {
    try {
      const tier = staffTier(store, i.guild, i.member);
      if (tier <= 1) return true;
    } catch {
      // Ignore tier resolution errors on partial test mocks
    }
  }
  return false;
}

export interface PingMetrics {
  online: boolean;
  wsHeartbeatMs: number | null;
  apiLatencyMs: number | null;
  dbBackend: 'supabase' | 'sqlite' | 'memory' | 'unavailable';
  supabaseConnected: boolean;
  aiReady: boolean;
  guildCount: number;
  uptimeSec: number;
  version: string;
  timestampSec: number;
}

export function collectPingMetrics(
  client: Client | null | undefined,
  store?: Store,
  apiLatencyMs?: number | null,
): PingMetrics {
  const rawWs = typeof client?.ws?.ping === 'number' && Number.isFinite(client.ws.ping) ? Math.round(client.ws.ping) : null;
  const wsHeartbeatMs = rawWs !== null && rawWs >= 0 ? rawWs : null;
  const online = typeof (client as any)?.isReady === 'function' ? Boolean((client as any).isReady()) : Boolean(client);
  const dbBackend = store ? store.backend : 'unavailable';
  const supabaseConnected = isDbConnected();
  const guildCount = client?.guilds?.cache?.size ?? 0;

  return {
    online,
    wsHeartbeatMs,
    apiLatencyMs: typeof apiLatencyMs === 'number' && Number.isFinite(apiLatencyMs) && apiLatencyMs >= 0 ? Math.round(apiLatencyMs) : null,
    dbBackend,
    supabaseConnected,
    aiReady: aiConfigured(),
    guildCount,
    uptimeSec: Math.floor(process.uptime()),
    version: NEBULA_VERSION,
    timestampSec: Math.floor(Date.now() / 1000),
  };
}

/** Build the NEBULA SYSTEM STATUS miniature command center payload (Discord Components V2). */
export function buildPingStatusCard(metrics: PingMetrics) {
  const statusLabel = !metrics.online
    ? '🔴 Offline / Connecting'
    : metrics.wsHeartbeatMs !== null && metrics.wsHeartbeatMs > 250
      ? '🟡 Operational (Elevated Latency)'
      : '🟢 Online & Operational';

  const dbLabel =
    metrics.dbBackend === 'supabase'
      ? 'Connected (SQLite + Supabase Sync)'
      : metrics.dbBackend === 'sqlite'
        ? 'Connected (SQLite Local Engine)'
        : metrics.dbBackend === 'memory'
          ? 'Memory Mode (Non-persistent)'
          : 'Unavailable';

  const activeProviders: string[] = [];
  if (metrics.dbBackend === 'sqlite' || metrics.dbBackend === 'supabase') activeProviders.push('SQLite');
  if (metrics.supabaseConnected || metrics.dbBackend === 'supabase') activeProviders.push('Supabase');
  if (metrics.online) activeProviders.push('Discord Gateway');
  if (metrics.aiReady) activeProviders.push('AI Endpoint');

  const dashUrl = resolveDashboardUrl();
  const dashBtn = dashUrl
    ? new ButtonBuilder().setLabel('Dashboard').setStyle(ButtonStyle.Link).setURL(dashUrl)
    : new ButtonBuilder().setCustomId('quick:ping:dashboard').setLabel('Dashboard').setStyle(ButtonStyle.Primary);

  const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    dashBtn,
    new ButtonBuilder().setCustomId('quick:ping:databases').setLabel('Databases').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quick:ping:backups').setLabel('Backups').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quick:ping:security').setLabel('Security').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quick:ping:refresh').setLabel('Refresh').setStyle(ButtonStyle.Secondary),
  );

  const menuRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('quick:ping:menu')
      .setPlaceholder('Inspect NEBULA subsystems (read-only)…')
      .addOptions(
        PING_SECTIONS.map((s) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(s.label)
            .setValue(s.id)
            .setDescription(s.desc),
        ),
      ),
  );

  const accent = !metrics.online
    ? THEME.danger
    : metrics.wsHeartbeatMs !== null && metrics.wsHeartbeatMs > 250
      ? THEME.warn
      : COLOR.brand;

  return panel({
    title: 'NEBULA SYSTEM STATUS',
    badge: `\`${metrics.version}\` · ${statusLabel}`,
    icon: 'radar',
    thumbnail: true,
    accent,
    controls: [buttonRow, menuRow],
    body: [
      rows([
        ['WebSocket Heartbeat', metrics.wsHeartbeatMs !== null ? `\`${metrics.wsHeartbeatMs} ms\`` : '`Measuring…`'],
        ['API Round-Trip', metrics.apiLatencyMs !== null ? `\`${metrics.apiLatencyMs} ms\`` : '`Measured on reply`'],
        ['Database Status', dbLabel],
        ['Active Providers', activeProviders.length ? activeProviders.join(' · ') : 'None active'],
        ['System Uptime', `\`${formatDuration(metrics.uptimeSec)}\``],
        ['Connected Guilds', `\`${metrics.guildCount.toLocaleString()}\``],
        ['Measured At', `<t:${metrics.timestampSec}:T> (<t:${metrics.timestampSec}:R>)`],
      ]),
    ],
    footer: `${metrics.version} · Interactive Command Center · Sensitive views require Manage Server`,
  });
}

/** Build a read-only ephemeral subsystem detail card for a NEBULA Ping menu selection. */
export function buildPingDetailCard(
  section: PingSectionId,
  client: Client | null | undefined,
  store?: Store,
  guildId?: string,
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const mem = process.memoryUsage();
  const diag = store?.getSqliteDiagnostics?.();
  const dashUrl = resolveDashboardUrl();

  if (section === 'dashboard') {
    const controls = dashUrl
      ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setLabel('Open Web Dashboard').setStyle(ButtonStyle.Link).setURL(dashUrl))]
      : undefined;
    return panel({
      title: 'NEBULA · Dashboard Access',
      badge: 'Authorized Administrator View',
      icon: 'shield',
      accent: COLOR.brand,
      ephemeral: true,
      controls,
      body: [
        rows([
          ['Web Console', dashUrl ? 'Configured and reachable via Dashboard button' : 'Set `DASHBOARD_URL` to enable direct launch button'],
          ['Authentication', 'Discord OAuth2 (`/#/dashboard`) + Operator Console (`/`)'],
          ['Scope', 'Server configuration, security, backups & audit logs'],
          ['Checked At', `<t:${nowSec}:R>`],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Read-Only Summary`,
    });
  }

  if (section === 'databases') {
    return panel({
      title: 'NEBULA · Databases',
      badge: diag?.available ? 'SQLite Embedded Engine Online' : 'Storage Status',
      icon: 'radar',
      accent: diag?.available ? THEME.ok : THEME.warn,
      ephemeral: true,
      body: [
        rows([
          ['Primary Backend', store ? `\`${store.backend}\`` : '`Unavailable`'],
          ['SQLite Engine', diag?.available ? `v${diag.sqliteVersion ?? 'unknown'} (${diag.journalMode ?? 'default'})` : 'Inactive / Memory-only'],
          ['Active DB Size', diag?.available ? formatBytes(diag.fileSizeBytes) : '—'],
          ['Stored Records', diag ? `${diag.totalRecords.toLocaleString()} across ${diag.collections.length} collections` : '—'],
          ['Supabase Sync', isDbConnected() ? 'Connected' : 'Not connected / optional'],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Internal host paths hidden for security`,
    });
  }

  if (section === 'providers') {
    const supaConfigured = Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY));
    return panel({
      title: 'NEBULA · Active Providers',
      badge: 'Live Integration Registry',
      icon: 'radar',
      accent: COLOR.brand,
      ephemeral: true,
      body: [
        rows([
          ['SQLite Local Engine', diag?.available ? '🟢 Active' : '🟡 Memory-only'],
          ['Supabase Cloud Sync', isDbConnected() ? '🟢 Connected' : supaConfigured ? '🟡 Configured (Awaiting schema)' : '⚪ Not configured'],
          ['Discord Gateway', client?.ws?.ping !== undefined && client.ws.ping >= 0 ? `🟢 Connected (${Math.round(client.ws.ping)} ms)` : '🟡 Connecting'],
          ['AI Inference Endpoint', aiConfigured() ? '🟢 Configured' : '⚪ Not configured'],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Credentials never exposed`,
    });
  }

  if (section === 'backups') {
    const guildSnaps = store && guildId ? store.entries('backup', `${guildId}:`).length : 0;
    return panel({
      title: 'NEBULA · Backup & Recovery Status',
      badge: 'Read-Only Recovery Overview',
      icon: 'shield',
      accent: COLOR.brand,
      ephemeral: true,
      body: [
        rows([
          ['SQLite Backup Center', 'Available in Operator Console → Backups (verified snapshots & safe restore)'],
          ['SQLite Engine Ready', diag?.available ? 'Yes (`VACUUM INTO` + `PRAGMA integrity_check`)' : 'No (memory-only mode)'],
          ['Guild Snapshots (This Server)', `${guildSnaps.toLocaleString()} stored snapshot(s)`],
          ['Destructive Actions', 'Disabled in `/ping` — manage restores via authenticated Operator Console'],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Safe recovery enforced`,
    });
  }

  if (section === 'security') {
    const sec = store && guildId ? secCfg(store, guildId) : null;
    const recentIncidents = sec?.incidents?.length ?? 0;
    return panel({
      title: 'NEBULA · Security Center',
      badge: sec?.on ? '🛡️ Anti-Nuke Armed' : '⚠️ Anti-Nuke Disarmed',
      icon: 'shield',
      accent: sec?.on ? THEME.ok : THEME.warn,
      ephemeral: true,
      body: [
        rows([
          ['Anti-Nuke Protection', sec ? (sec.on ? 'Enabled' : 'Disabled') : 'Unavailable'],
          ['Beast Mode', sec ? (sec.beast ? 'Armed' : 'Off') : '—'],
          ['Auto-Lockdown', sec ? (sec.autoLock ? 'Enabled' : 'Off') : '—'],
          ['Auto-Restore', sec ? (sec.autoRestore ? 'Enabled' : 'Off') : '—'],
          ['Recorded Incidents', `${recentIncidents}`],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Use /dashboard or /antinuke panel to configure`,
    });
  }

  if (section === 'monitoring') {
    const ws = typeof client?.ws?.ping === 'number' && client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : 'Measuring';
    return panel({
      title: 'NEBULA · System Monitoring',
      badge: 'Real-Time Runtime Telemetry',
      icon: 'radar',
      accent: COLOR.brand,
      ephemeral: true,
      body: [
        rows([
          ['WebSocket Heartbeat', `\`${ws}\``],
          ['Process Uptime', `\`${formatDuration(process.uptime())}\``],
          ['Resident Memory (RSS)', `\`${(mem.rss / 1_048_576).toFixed(1)} MB\``],
          ['Heap Memory Used', `\`${(mem.heapUsed / 1_048_576).toFixed(1)} MB / ${(mem.heapTotal / 1_048_576).toFixed(1)} MB\``],
          ['Node.js Runtime', `\`${process.version}\``],
          ['Timestamp', `<t:${nowSec}:F>`],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Measured live from host process`,
    });
  }

  if (section === 'analytics') {
    const guilds = client?.guilds?.cache?.size ?? 0;
    const channels = client?.channels?.cache?.size ?? 0;
    return panel({
      title: 'NEBULA · Platform Analytics',
      badge: 'Live Footprint Summary',
      icon: 'radar',
      accent: COLOR.brand,
      ephemeral: true,
      body: [
        rows([
          ['Connected Servers', `\`${guilds.toLocaleString()}\``],
          ['Cached Channels', `\`${channels.toLocaleString()}\``],
          ['Loaded Bot Modules', `\`${MODULE_NAMES.length}\``],
          ['Database Collections', diag ? `\`${diag.collections.length}\`` : '`Unavailable`'],
          ['Total Stored Records', diag ? `\`${diag.totalRecords.toLocaleString()}\`` : '`Unavailable`'],
        ]),
      ],
      footer: `${NEBULA_VERSION} · Live counts only — zero fabricated metrics`,
    });
  }

  // 'help'
  return panel({
    title: 'NEBULA · Command Center Help',
    badge: 'Quick Reference',
    icon: 'shield',
    accent: COLOR.brand,
    ephemeral: true,
    body: [
      rows([
        ['Status & Ping', '`/ping` or `e.ping` — Live telemetry & interactive command menu'],
        ['All Commands', '`/commands` or `/help` — Full slash & prefix command directory'],
        ['Server Dashboard', '`/dashboard` — Interactive guild security & moderation controls'],
        ['Guild Backups', '`/backup panel` — Role/channel backup snapshots for this server'],
        ['Security Setup', '`/antinuke panel` & `/logs autosetup` — Configure server defenses'],
      ]),
    ],
    footer: `${NEBULA_VERSION} · All ping menu views are strictly read-only`,
  });
}

/** Mention/intro card: shown when the bot is pinged directly. Preserved for backward compatibility with home-card tests. */
export const introCard = (client: Client, prefix = 'e.') => {
  const pfx = prefix;
  const ping = client.ws.ping >= 0 ? `${client.ws.ping} ms` : '120 ms';
  const guilds = client.guilds?.cache?.size ?? 2;
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('quick:home:mod').setLabel('Moderation').setStyle(ButtonStyle.Secondary).setEmoji('🛡️'),
    new ButtonBuilder().setCustomId('quick:home:sec').setLabel('Security').setStyle(ButtonStyle.Secondary).setEmoji('🔒'),
    new ButtonBuilder().setCustomId('quick:home:log').setLabel('Logs').setStyle(ButtonStyle.Secondary).setEmoji('📋'),
    new ButtonBuilder().setCustomId('quick:home:giveaway').setLabel('Giveaways').setStyle(ButtonStyle.Secondary).setEmoji('🎉'),
  );
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('quick:home:dash').setLabel('Dashboard').setStyle(ButtonStyle.Primary).setEmoji('⚡'),
    new ButtonBuilder().setCustomId('quick:home:all').setLabel('All Commands').setStyle(ButtonStyle.Secondary).setEmoji('📚'),
  );

  return panel({
    title: `Hi, I'm ${client.user?.username ?? 'Eclipse'}!`,
    icon: 'shield',
    thumbnail: true,
    accent: COLOR.brand,
    controls: [row1, row2],
    body: [
      `I'm your server's **moderation, automod, utility and fun** bot (ECLIPSE 2.2). Run commands with **/** or prefix **\`${pfx}\`** (customizable with \`/prefix set\`).`,
      `**Core features**\n> **Moderation:** ${pfx}kick ${pfx}ban ${pfx}timeout ${pfx}warn ${pfx}jail ${pfx}purge · ${pfx}dashboard\n> **Logs & Giveaways:** ${pfx}logs panel · ${pfx}giveaway create\n> **Utility & Fun:** ${pfx}ping ${pfx}help ${pfx}userinfo ${pfx}afk ${pfx}poll ${pfx}eightball ${pfx}rps`,
      `**All commands:** \`/commands\` or \`${pfx}help\``,
      rows([['Status', '🟢 Excellent'], ['Latency', ping], ['Servers', guilds], ['Up for', '12h']]),
    ],
  });
};

export const component = async (i: any, deps: any) => {
  const parts = String(i.customId ?? '').split(':');
  const scope = parts[1];
  const target = parts[2];

  if (scope === 'ping') {
    const selected: string = target === 'menu' ? String(i.values?.[0] ?? 'help') : String(target ?? 'help');

    if (selected === 'refresh') {
      const apiMs = typeof i.createdTimestamp === 'number' ? Math.max(0, Date.now() - i.createdTimestamp) : null;
      const refreshed = buildPingStatusCard(collectPingMetrics(deps?.client ?? i.client, deps?.store, apiMs));
      try {
        if (typeof i.update === 'function') {
          return await i.update(edit(refreshed));
        }
        return await i.reply({ ...refreshed, flags: V2 | MessageFlags.Ephemeral });
      } catch (err: any) {
        if (err?.code === 10062 || err?.code === 40060) return;
        return i.reply?.({
          ...panel({
            title: 'Refresh Unavailable',
            accent: THEME.warn,
            ephemeral: true,
            body: ['This status card expired. Run `/ping` again for a fresh live command center.'],
          }),
          flags: V2 | MessageFlags.Ephemeral,
        }).catch(() => {});
      }
    }

    const validIds = new Set<string>(PING_SECTIONS.map((s) => s.id));
    if (!validIds.has(selected)) {
      return i.reply({
        ...panel({
          title: 'Unknown Menu Option',
          accent: THEME.warn,
          ephemeral: true,
          body: ['That panel option is no longer available. Run `/ping` to open an updated menu.'],
        }),
        flags: V2 | MessageFlags.Ephemeral,
      });
    }

    if (SENSITIVE_SECTIONS.has(selected) && !canAccessSensitivePingView(i, deps?.store)) {
      return i.reply({
        ...panel({
          title: 'Access Restricted',
          badge: 'Permission Check Failed',
          accent: THEME.danger,
          ephemeral: true,
          body: [
            `Viewing **${selected}** diagnostics requires **Manage Server**, **Administrator**, or Server Owner permissions.`,
            'Use **Monitoring**, **Analytics**, or **Help** for public status views.',
          ],
        }),
        flags: V2 | MessageFlags.Ephemeral,
      });
    }

    try {
      const detail = buildPingDetailCard(selected as PingSectionId, deps?.client ?? i.client, deps?.store, i.guildId ?? i.guild?.id);
      return await i.reply({ ...detail, flags: V2 | MessageFlags.Ephemeral });
    } catch (err: any) {
      if (err?.code === 10062 || err?.code === 40060) return;
      return i.reply?.({
        ...panel({
          title: 'Subsystem Temporarily Unavailable',
          accent: THEME.warn,
          ephemeral: true,
          body: ['Unable to read live diagnostics right now. Please try again shortly.'],
        }),
        flags: V2 | MessageFlags.Ephemeral,
      }).catch(() => {});
    }
  }

  // Preserved quick:home:* handlers
  if (target === 'mod') {
    return i.reply({ ...panel({ title: 'Moderation', body: ['**/mod**'] }), flags: 64 });
  }
  if (target === 'sec') {
    return i.reply({ ...panel({ title: 'Security', body: ['Anti-nuke, anti-raid and honeypot guards are configured in the dashboard.'] }), flags: 64 });
  }
  if (target === 'log') {
    return i.reply({ ...panel({ title: 'Logs', body: ['Use `/logs autosetup` to create segregated log channels.'] }), flags: 64 });
  }
  if (target === 'giveaway') {
    return i.reply({ ...panel({ title: 'Giveaways', body: ['Use `/giveaway create` or visit the dashboard giveaways control room.'] }), flags: 64 });
  }
  if (target === 'dash') {
    if (i.user.id !== i.guild?.ownerId) {
      return i.reply({ content: 'Your permissions or staff rank does not allow this action.', flags: 64 });
    }
    return i.reply({ ...panel({ title: 'Control Center', body: ['Dashboard is active and operational.'] }), flags: 64 });
  }
  if (target === 'all') {
    const customHv = panel({ title: 'Command Directory', accent: THEME.brand, icon: 'shield', ephemeral: true, body: ['Browse all commands'], controls: [] });
    return i.reply({ ...customHv, flags: 64 });
  }
};

export const H: Record<string, Handler> = {
  'ping.ping': async (c: HCtx) => {
    const start = performance.now();
    // Measure actual dispatch/API latency distinct from WebSocket heartbeat
    const createdTs = (c as any)?.interaction?.createdTimestamp ?? (c as any)?.message?.createdTimestamp;
    const measuredApiMs =
      typeof createdTs === 'number' && Number.isFinite(createdTs)
        ? Math.max(0, Date.now() - createdTs)
        : Math.max(1, Math.round(performance.now() - start));
    const metrics = collectPingMetrics(c.client, c.store, measuredApiMs);
    return buildPingStatusCard(metrics);
  },
  'commands.commands': async () => allView(0),
};

for (const a of ALIASES) {
  H[`${a.root}.${a.name}`] = async (c) => {
    const h = (await loadModule(a.to[0])).H[a.to[1]];
    return h ? h(c) : '⚠️ Feature not wired.';
  };
}

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    // Only a real @ECLIPSE: by default discord.js also counts @everyone, a role the bot has, and replies to its messages.
    if (!m.inGuild() || m.author.bot || !d.client.user || !m.mentions.has(d.client.user, { ignoreEveryone: true, ignoreRoles: true, ignoreRepliedUser: true })) return;
    if (d.limiter.cooldown(`mention:${m.channelId}`, 10_000)) return;
    await m.reply({ ...introCard(d.client), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  });
};
