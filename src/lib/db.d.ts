import type { SupabaseClient } from '@supabase/supabase-js';

export interface ActionLogInput {
  createdAt?: number | string | Date;
  guildId?: string | null;
  channelId?: string | null;
  actorId?: string | null;
  actorTag?: string | null;
  targetId?: string | null;
  actionType?: string;
  category?: string;
  source?: string;
  phase?: 'intent' | 'ok' | 'fail' | 'deny' | string;
  feature?: string;
  detail?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ActionLogRow {
  id?: number;
  created_at: string;
  guild_id: string;
  channel_id: string | null;
  actor_id: string;
  actor_tag: string | null;
  target_id: string | null;
  action_type: string;
  category: string;
  source: string;
  phase: string;
  feature: string;
  detail: string | null;
  metadata: Record<string, unknown>;
}

export interface ActionListFilters {
  guildId?: string;
  actorId?: string;
  targetId?: string;
  actionType?: string;
  category?: string;
  before?: string;
  since?: string;
  q?: string;
  limit?: number;
}

export interface CommandSettingPatch {
  enabled?: boolean;
  cooldown_ms?: number;
  cooldownMs?: number;
  allowed_roles?: string[];
  allowedRoles?: string[];
  settings?: Record<string, unknown>;
}

export function initDb(customClient?: SupabaseClient | null): SupabaseClient | null;
export function getSupabaseClient(): SupabaseClient | null;
export function isDbConnected(): boolean;
export function resetDbForTests(): void;
export function getPendingWriteCount(): number;

export function getGuildConfig<T = Record<string, unknown>>(guildId: string, section: string): Promise<T | null>;
export function getGuildConfig(guildId: string): Promise<Record<string, unknown>>;
export function upsertGuildConfig(
  guildId: string,
  section: string,
  config: unknown,
  opts?: { immediate?: boolean },
): Promise<boolean>;

export function getCommandSettings(guildId: string, commandName: string): Promise<Record<string, unknown> | null>;
export function getCommandSettings(guildId: string): Promise<Record<string, unknown>[]>;
export function upsertCommandSetting(
  guildId: string,
  commandName: string,
  patch?: CommandSettingPatch,
  opts?: { immediate?: boolean },
): Promise<boolean>;

export function getBotState<T = Record<string, unknown>>(stateKey: string): Promise<T | null>;
export function upsertBotState(
  stateKey: string,
  payload: unknown,
  opts?: { immediate?: boolean },
): Promise<boolean>;

export function recordAction(entry: ActionLogInput): void;
export function listActions(filters?: ActionListFilters): Promise<ActionLogRow[]>;
export function actionsSince(guildId: string, since: string, max?: number): Promise<Pick<ActionLogRow, 'created_at' | 'category' | 'phase' | 'feature' | 'actor_id'>[]>;
export function flushPendingWrites(): Promise<{ flushed: number; connected: boolean }>;
