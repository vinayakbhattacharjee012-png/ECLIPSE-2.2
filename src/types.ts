export type BotState = 'awaiting_token' | 'connecting' | 'ready' | 'error' | 'stopped' | 'standby';

export interface GuildSummary {
  id: string;
  name: string;
  memberCount: number;
}

export interface LogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface UptimeSession {
  startedAt: number;
  stoppedAt: number | null;
  durationMs: number;
  reason: string | null;
}

export interface UptimeMonitorData {
  online: boolean;
  state: BotState;
  onlineSince: number | null;
  currentUptimeMs: number;
  lastStoppedAt: number | null;
  lastStopReason: string | null;
  downtimeSinceStopMs: number | null;
  cumulativeOnlineMs: number;
  longestStreakMs: number;
  totalStops: number;
  totalSessions: number;
  availabilityPct: number | null;
  firstTrackedAt: number | null;
  recentSessions: UptimeSession[];
}

export interface BotStatusResponse {
  state: BotState;
  tag: string | null;
  userId: string | null;
  avatarUrl: string | null;
  pingMs: number | null;
  startedAt: number | null;
  uptimeMs: number | null;
  uptimeMonitor?: UptimeMonitorData;
  guildCount: number;
  guilds: GuildSummary[];
  entryCount: number;
  baseCount: number;
  commandCount: number;
  moduleCount: number;
  hasEnvToken: boolean;
  hasRuntimeToken: boolean;
  hasToken: boolean;
  hasClientId: boolean;
  clientId: string;
  fullClientId?: string;
  inviteUrl?: string | null;
  devGuildId: string;
  aiConfigured: boolean;
  audioConfigured: boolean;
  privilegedIntentsEnabled?: boolean;
  autoRecover?: boolean;
  dailyProcessRestart?: boolean;
  autoRecoverPending?: boolean;
  reconnectAttempts?: number;
  lastError: string | null;
  logs: LogEntry[];
}

export interface AuthStatusResponse {
  envConfigured: boolean;
  claimed: boolean;
  authenticated: boolean;
}

export interface CatalogCommand {
  name: string;
  description: string;
  subcommandCount: number;
}

export interface CatalogOverview {
  totalEntries: number;
  baseHandlers: number;
  commandCount: number;
  perModule: Record<string, number>;
  hookModules: string[];
  allModules: string[];
  commands: CatalogCommand[];
}

export interface SearchEntry {
  id: number;
  name: string;
  path: string;
  module: string;
  handlerKey: string;
  desc: string;
  cooldownMs: number;
  risk: boolean;
  vars: Record<string, string | number | boolean>;
}

export interface AuditRecord {
  ts: number;
  guildId: string;
  userId: string;
  feature: string;
  phase: 'intent' | 'ok' | 'fail' | 'deny';
  detail?: string;
}

export type WarnAction = 'timeout' | 'jail' | 'kick' | 'ban';

export interface WarnThreshold {
  at: number;
  action: WarnAction;
  minutes?: number;
}

export interface WarnConfig {
  expireDays: number;
  dmUser: boolean;
  thresholds: WarnThreshold[];
}

export interface WarningPanelGuild {
  id: string;
  name: string;
  connected: boolean;
}

export interface WarningPanelData {
  guildId: string;
  guilds: WarningPanelGuild[];
  config: WarnConfig;
  isCustom: boolean;
  jailSummary: {
    configured: boolean;
    roleId?: string;
    channelId?: string;
    activeJails: number;
  };
  stats: {
    trackedUsers: number;
    activeWarnings: number;
    totalWarnings: number;
  };
}

export interface DailyRamResetSummary {
  ts: number;
  beforeRssMb: number;
  afterRssMb: number;
  beforeHeapMb: number;
  afterHeapMb: number;
  sweptMessages: number;
  sweptUsers: number;
  sweptMembers: number;
  clearedTransientEntries: number;
  staleRecordsRemoved: number;
  gcTriggered: boolean;
}

export interface HealthResponse {
  ok: boolean;
  status: string;
  botState: BotState;
  uptimeSec: number;
  guilds: number;
  pingMs: number | null;
  rssMb: number;
  storage: 'supabase' | 'local' | 'memory';
  dbConnected: boolean;
  lastDailyRamReset: DailyRamResetSummary | null;
}

