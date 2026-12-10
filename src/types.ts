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
  storage: 'supabase' | 'sqlite' | 'local' | 'memory';
  dbConnected: boolean;
  lastDailyRamReset: DailyRamResetSummary | null;
}

export type SqliteBackupType = 'manual' | 'scheduled' | 'pre-restore';
export type SqliteIntegrityStatus = 'verified' | 'failed' | 'unverified';
export type SqliteBackupStatus = 'completed' | 'failed' | 'missing';

export interface SqliteBackupRecord {
  id: string;
  filename: string;
  dbId: string;
  type: SqliteBackupType;
  status: SqliteBackupStatus;
  integrityStatus: SqliteIntegrityStatus;
  integrityDetail: string | null;
  integrityCheckedAt: number | null;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  sizeBytes: number;
  sha256: string;
  tableCount: number;
  rowCount: number;
  collectionCount: number;
  sqliteVersion: string | null;
  note: string;
  labels: string[];
}

export interface SqliteBackupSettings {
  prefix: string;
  namingPattern: string;
  retentionDays: number;
  maxBackups: number;
  scheduleEnabled: boolean;
  scheduleIntervalHours: number;
  autoIntegrityCheck: boolean;
  storageWarningMb: number;
}

export interface SqliteBackupOverview {
  dbId: string;
  storageLabel: string;
  sqliteAvailable: boolean;
  activeDbSizeBytes: number;
  activeRecordCount: number;
  activeCollectionCount: number;
  totalBackups: number;
  verifiedCount: number;
  failedCount: number;
  unverifiedCount: number;
  totalBackupBytes: number;
  storageWarningMb: number;
  storageWarningActive: boolean;
  latestBackup: SqliteBackupRecord | null;
  scheduleEnabled: boolean;
  scheduleIntervalHours: number;
  lastScheduledAt: number | null;
  nextScheduledAt: number | null;
  settings: SqliteBackupSettings;
  busy: boolean;
}

export interface SqliteBackupAuditEvent {
  id: string;
  ts: number;
  action: string;
  actor: string;
  backupId: string | null;
  filename: string | null;
  ok: boolean;
  detail: string;
}

export interface RetentionPreview {
  protectedBackupId: string | null;
  wouldDeleteCount: number;
  wouldReclaimBytes: number;
  candidates: { id: string; filename: string; createdAt: number; sizeBytes: number; type: SqliteBackupType }[];
}

export interface RestorePreview {
  backup: SqliteBackupRecord;
  targetDbId: string;
  canRestore: boolean;
  checksumMatch: boolean;
  integrity: {
    ok: boolean;
    detail: string;
    compatible: boolean;
    tableCount: number;
    rowCount: number;
    collectionCount: number;
    sqliteVersion: string | null;
    tables: string[];
  };
  safetyBackupRequired: boolean;
  currentDatabase: {
    engine: string;
    fileSizeBytes: number;
    totalRecords: number;
    collectionCount: number;
    tableCount: number;
  };
  warnings: string[];
  confirmationToken: string;
}

export interface NebulaProviderStatus {
  id: string;
  name: string;
  category: string;
  supported: boolean;
  configured: boolean;
  status: string;
  detail: string;
}

export interface NebulaOverview {
  generatedAt: number;
  version: string;
  storageBackend: 'supabase' | 'sqlite' | 'memory';
  database: {
    id: string;
    name: string;
    engine: string;
    available: boolean;
    sqliteVersion: string | null;
    journalMode: string | null;
    pageSize: number;
    pageCount: number;
    fileSizeBytes: number;
    walSizeBytes: number;
    approxMemoryBytes: number;
    totalRecords: number;
    tableCount: number;
    collectionCount: number;
    tables: {
      name: string;
      rowCount: number;
      columns: { name: string; type: string; pk: boolean; notnull: boolean }[];
    }[];
    collections: { name: string; count: number }[];
  };
  backups: SqliteBackupOverview;
  sync: {
    primaryBackend: string;
    supabaseConfigured: boolean;
    supabaseConnected: boolean;
    pendingWrites: number;
    mode: string;
  };
  providers: NebulaProviderStatus[];
  monitoring: {
    processUptimeSec: number;
    nodeVersion: string;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    externalMb: number;
    botState: BotState;
    wsPingMs: number | null;
    guildCount: number;
    moduleCount: number;
    commandCount: number;
    lastDailyRamReset: DailyRamResetSummary | null;
  };
}


