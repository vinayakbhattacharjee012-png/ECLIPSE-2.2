import { createClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/db.js is server-only and must never be imported in browser code.');
}

const DEBOUNCE_MS = 4_000;
const ACTION_FLUSH_BATCH = 25;
const MAX_PENDING_ACTIONS = 500;
const FALLBACK_ACTION_RING_MAX = 100;
const MAX_PAYLOAD_BYTES = 64 * 1024;

let supabase = null;
let initialized = false;
let warnedMissing = false;
let tablesMissing = false;
let warnedTablesMissing = false;
let flushTimer = null;
let flushingPromise = null;
let flushAgain = false;

// Small write-coalescing queues (never cache full tables in RAM).
const pendingGuildConfigs = new Map();
const pendingCommandSettings = new Map();
const pendingBotState = new Map();
const pendingActions = [];

// Lightweight fallback-only storage used ONLY when Supabase env vars are missing or tables are not created.
const fallbackGuildConfigs = new Map();
const fallbackCommandSettings = new Map();
const fallbackBotState = new Map();
const fallbackActions = [];

function resolveSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  return { url, key };
}

function validateUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function checkTableError(err, tableName) {
  const msg = err?.message || String(err);
  const code = err?.code;
  if (code === '42P01' || /Could not find the table|does not exist|relation .* does not exist/i.test(msg)) {
    if (!warnedTablesMissing) {
      warnedTablesMissing = true;
      console.warn(
        `[db] ⚠️ Supabase tables (including '${tableName}') are not created in your Supabase project yet. Please run the SQL script from supabase/schema.sql in your Supabase SQL Editor. Temporarily falling back to in-memory/local storage.`
      );
    }
    tablesMissing = true;
    return true;
  }
  return false;
}

function clampString(value, maxLen = 400) {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\u0000/g, '').trim();
  return s ? s.slice(0, maxLen) : null;
}

function sanitizeJsonPayload(payload, fallback = {}) {
  try {
    const serialized = JSON.stringify(payload ?? fallback);
    if (!serialized) return fallback;
    if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
      return { truncated: true, preview: serialized.slice(0, 2000) };
    }
    return JSON.parse(serialized);
  } catch {
    return fallback;
  }
}

/**
 * Initialize the server-only Supabase client.
 * Logs one clear warning and falls back cleanly if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.
 */
export function initDb(customClient) {
  if (customClient !== undefined) {
    supabase = customClient;
    initialized = true;
    return supabase;
  }
  if (initialized) return supabase;
  initialized = true;

  const { url, key } = resolveSupabaseEnv();
  if (!url || !key) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.warn(
        '[db] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing; falling back to lightweight in-memory mode (set both in environment secrets for persistent Supabase storage).',
      );
    }
    supabase = null;
    return null;
  }

  if (!validateUrl(url)) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.warn('[db] SUPABASE_URL is not a valid http(s) URL; falling back without Supabase.');
    }
    supabase = null;
    return null;
  }

  supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return supabase;
}

export function getSupabaseClient() {
  return initialized ? supabase : initDb();
}

export function isDbConnected() {
  return Boolean(getSupabaseClient()) && !tablesMissing;
}

/** Reset module state (used by unit tests). */
export function resetDbForTests() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  supabase = null;
  initialized = false;
  warnedMissing = false;
  tablesMissing = false;
  warnedTablesMissing = false;
  flushingPromise = null;
  flushAgain = false;
  pendingGuildConfigs.clear();
  pendingCommandSettings.clear();
  pendingBotState.clear();
  pendingActions.length = 0;
  fallbackGuildConfigs.clear();
  fallbackCommandSettings.clear();
  fallbackBotState.clear();
  fallbackActions.length = 0;
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPendingWrites();
  }, DEBOUNCE_MS);
  flushTimer.unref?.();
}

export function getPendingWriteCount() {
  return (
    pendingGuildConfigs.size +
    pendingCommandSettings.size +
    pendingBotState.size +
    pendingActions.length
  );
}

/**
 * Select one guild config section or all sections for a guild directly from Supabase (no full-table RAM cache).
 */
export async function getGuildConfig(guildId, section) {
  const gid = clampString(guildId, 64);
  if (!gid) return section ? null : {};
  const sec = section ? clampString(section, 64) : null;

  // Serve unsent local pending write first if present.
  if (sec && pendingGuildConfigs.has(`${gid}:${sec}`)) {
    return pendingGuildConfigs.get(`${gid}:${sec}`).config;
  }

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    if (sec) return fallbackGuildConfigs.get(`${gid}:${sec}`) ?? null;
    const out = {};
    for (const [k, v] of fallbackGuildConfigs.entries()) {
      if (k.startsWith(`${gid}:`)) out[k.slice(gid.length + 1)] = v;
    }
    return out;
  }

  try {
    if (sec) {
      const { data, error } = await client
        .from('guild_configs')
        .select('config')
        .eq('guild_id', gid)
        .eq('section', sec)
        .maybeSingle();
      if (error) throw error;
      return data?.config ?? null;
    }

    const { data, error } = await client
      .from('guild_configs')
      .select('section, config')
      .eq('guild_id', gid);
    if (error) throw error;
    const result = {};
    for (const row of data ?? []) {
      result[row.section] = row.config;
    }
    for (const [k, row] of pendingGuildConfigs.entries()) {
      if (k.startsWith(`${gid}:`)) result[row.section] = row.config;
    }
    return result;
  } catch (err) {
    if (checkTableError(err, 'guild_configs')) {
      return sec ? (fallbackGuildConfigs.get(`${gid}:${sec}`) ?? null) : {};
    }
    console.error('[db] getGuildConfig failed:', err?.message || err);
    return sec ? (fallbackGuildConfigs.get(`${gid}:${sec}`) ?? null) : {};
  }
}

/**
 * Queue (debounced 4s) or immediately upsert a guild config section into `guild_configs`.
 */
export async function upsertGuildConfig(guildId, section, config, { immediate = false } = {}) {
  const gid = clampString(guildId, 64);
  const sec = clampString(section, 64);
  if (!gid || !sec) return false;

  const row = {
    guild_id: gid,
    section: sec,
    config: sanitizeJsonPayload(config, {}),
    updated_at: new Date().toISOString(),
  };

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    fallbackGuildConfigs.set(`${gid}:${sec}`, row.config);
    return true;
  }

  pendingGuildConfigs.set(`${gid}:${sec}`, row);
  if (immediate) {
    await flushPendingWrites();
  } else {
    scheduleFlush();
  }
  return true;
}

/**
 * Select command settings for one command or all commands in a guild.
 */
export async function getCommandSettings(guildId, commandName) {
  const gid = clampString(guildId, 64);
  if (!gid) return commandName ? null : [];
  const cmd = commandName ? clampString(commandName, 80) : null;

  if (cmd && pendingCommandSettings.has(`${gid}:${cmd}`)) {
    return pendingCommandSettings.get(`${gid}:${cmd}`);
  }

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    if (cmd) return fallbackCommandSettings.get(`${gid}:${cmd}`) ?? null;
    const out = [];
    for (const [k, v] of fallbackCommandSettings.entries()) {
      if (k.startsWith(`${gid}:`)) out.push(v);
    }
    return out;
  }

  try {
    if (cmd) {
      const { data, error } = await client
        .from('command_settings')
        .select('guild_id, command_name, enabled, cooldown_ms, allowed_roles, settings, updated_at')
        .eq('guild_id', gid)
        .eq('command_name', cmd)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    }

    const { data, error } = await client
      .from('command_settings')
      .select('guild_id, command_name, enabled, cooldown_ms, allowed_roles, settings, updated_at')
      .eq('guild_id', gid)
      .order('command_name', { ascending: true });
    if (error) throw error;
    return data ?? [];
  } catch (err) {
    if (checkTableError(err, 'command_settings')) {
      return cmd ? null : [];
    }
    console.error('[db] getCommandSettings failed:', err?.message || err);
    return cmd ? null : [];
  }
}

/**
 * Queue (debounced 4s) or immediately upsert a command setting into `command_settings`.
 */
export async function upsertCommandSetting(guildId, commandName, patch = {}, { immediate = false } = {}) {
  const gid = clampString(guildId, 64);
  const cmd = clampString(commandName, 80);
  if (!gid || !cmd) return false;

  const row = {
    guild_id: gid,
    command_name: cmd,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : true,
    cooldown_ms: Number.isFinite(Number(patch.cooldown_ms ?? patch.cooldownMs))
      ? Math.max(0, Math.round(Number(patch.cooldown_ms ?? patch.cooldownMs)))
      : 0,
    allowed_roles: Array.isArray(patch.allowed_roles ?? patch.allowedRoles)
      ? (patch.allowed_roles ?? patch.allowedRoles).map((r) => String(r)).slice(0, 50)
      : [],
    settings: sanitizeJsonPayload(patch.settings ?? {}, {}),
    updated_at: new Date().toISOString(),
  };

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    fallbackCommandSettings.set(`${gid}:${cmd}`, row);
    return true;
  }

  pendingCommandSettings.set(`${gid}:${cmd}`, row);
  if (immediate) {
    await flushPendingWrites();
  } else {
    scheduleFlush();
  }
  return true;
}

/**
 * Read a single bot state record directly from `bot_state`.
 */
export async function getBotState(stateKey) {
  const key = clampString(stateKey, 80);
  if (!key) return null;

  if (pendingBotState.has(key)) {
    return pendingBotState.get(key).payload;
  }

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    return fallbackBotState.get(key) ?? null;
  }

  try {
    const { data, error } = await client
      .from('bot_state')
      .select('payload')
      .eq('state_key', key)
      .maybeSingle();
    if (error) throw error;
    return data?.payload ?? null;
  } catch (err) {
    if (checkTableError(err, 'bot_state')) {
      return fallbackBotState.get(key) ?? null;
    }
    console.error('[db] getBotState failed:', err?.message || err);
    return fallbackBotState.get(key) ?? null;
  }
}

/**
 * Queue (debounced 4s) or immediately upsert a bot state record into `bot_state`.
 */
export async function upsertBotState(stateKey, payload, { immediate = false } = {}) {
  const key = clampString(stateKey, 80);
  if (!key) return false;

  const row = {
    state_key: key,
    payload: sanitizeJsonPayload(payload, {}),
    updated_at: new Date().toISOString(),
  };

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    fallbackBotState.set(key, row.payload);
    return true;
  }

  pendingBotState.set(key, row);
  if (immediate) {
    await flushPendingWrites();
  } else {
    scheduleFlush();
  }
  return true;
}

/**
 * Record ANY bot/operator/moderation/command action into `action_logs`.
 * Uses a small debounced write batch so every action is stored durably in Supabase without bloating RAM.
 */
export function recordAction(entry) {
  if (!entry || typeof entry !== 'object') return;

  const row = {
    created_at: entry.createdAt ? new Date(entry.createdAt).toISOString() : new Date().toISOString(),
    guild_id: clampString(entry.guildId ?? 'global', 64) || 'global',
    channel_id: clampString(entry.channelId, 64),
    actor_id: clampString(entry.actorId ?? 'system', 64) || 'system',
    actor_tag: clampString(entry.actorTag, 80),
    target_id: clampString(entry.targetId, 64),
    action_type: clampString(entry.actionType ?? 'command', 48) || 'command',
    category: clampString(entry.category ?? 'server', 32) || 'server',
    source: clampString(entry.source ?? 'bot', 32) || 'bot',
    phase: clampString(entry.phase ?? 'ok', 16) || 'ok',
    feature: clampString(entry.feature ?? 'unknown', 120) || 'unknown',
    detail: clampString(entry.detail, 500),
    metadata: sanitizeJsonPayload(entry.metadata ?? {}, {}),
  };

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    fallbackActions.push(row);
    if (fallbackActions.length > FALLBACK_ACTION_RING_MAX) {
      fallbackActions.splice(0, fallbackActions.length - FALLBACK_ACTION_RING_MAX);
    }
    return;
  }

  pendingActions.push(row);
  if (pendingActions.length > MAX_PENDING_ACTIONS) {
    pendingActions.splice(0, pendingActions.length - MAX_PENDING_ACTIONS);
  }

  if (pendingActions.length >= ACTION_FLUSH_BATCH) {
    void flushPendingWrites();
  } else {
    scheduleFlush();
  }
}

/**
 * Query stored actions directly from Supabase (`action_logs`) using parameterized filters.
 */
export async function listActions(filters = {}) {
  const limitRaw = Number(filters.limit ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 50;
  const guildId = clampString(filters.guildId, 64);
  const actorId = clampString(filters.actorId, 64);
  const targetId = clampString(filters.targetId, 64);
  const actionType = clampString(filters.actionType, 48);
  const category = clampString(filters.category, 32);
  const before = clampString(filters.before, 64);
  const since = clampString(filters.since, 64);
  const q = clampString(filters.q, 80)?.replace(/[^\p{L}\p{N} _.:#@-]/gu, '').trim().toLowerCase() || null; // strip PostgREST syntax characters
  const hit = (a) => !q || `${a.feature} ${a.detail ?? ''} ${a.actor_tag ?? ''}`.toLowerCase().includes(q);

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) {
    let items = [...fallbackActions];
    if (guildId) items = items.filter((a) => a.guild_id === guildId);
    if (actorId) items = items.filter((a) => a.actor_id === actorId);
    if (targetId) items = items.filter((a) => a.target_id === targetId);
    if (actionType) items = items.filter((a) => a.action_type === actionType);
    if (category) items = items.filter((a) => a.category === category);
    if (before) items = items.filter((a) => a.created_at < before);
    if (since) items = items.filter((a) => a.created_at >= since);
    return items.filter(hit).slice(-limit).reverse();
  }

  try {
    let query = client
      .from('action_logs')
      .select('id, created_at, guild_id, channel_id, actor_id, actor_tag, target_id, action_type, category, source, phase, feature, detail, metadata')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (guildId) query = query.eq('guild_id', guildId);
    if (actorId) query = query.eq('actor_id', actorId);
    if (targetId) query = query.eq('target_id', targetId);
    if (actionType) query = query.eq('action_type', actionType);
    if (category) query = query.eq('category', category);
    if (before) query = query.lt('created_at', before);
    if (since) query = query.gte('created_at', since);
    if (q) query = query.or(`feature.ilike.%${q}%,detail.ilike.%${q}%,actor_tag.ilike.%${q}%`);

    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  } catch (err) {
    if (checkTableError(err, 'action_logs')) {
      let items = [...fallbackActions];
      if (guildId) items = items.filter((a) => a.guild_id === guildId);
      if (actorId) items = items.filter((a) => a.actor_id === actorId);
      if (targetId) items = items.filter((a) => a.target_id === targetId);
      if (actionType) items = items.filter((a) => a.action_type === actionType);
      if (category) items = items.filter((a) => a.category === category);
      if (before) items = items.filter((a) => a.created_at < before);
      if (since) items = items.filter((a) => a.created_at >= since);
      return items.filter(hit).slice(-limit).reverse();
    }
    console.error('[db] listActions failed:', err?.message || err);
    return [];
  }
}

/** Light rows (time, category, phase, feature, actor) for charts. Pages through Supabase 1000 at a time, capped at `max`. */
export async function actionsSince(guildId, since, max = 5000) {
  const gid = clampString(guildId, 64), from = clampString(since, 64);
  const client = tablesMissing ? null : getSupabaseClient();
  const local = () => fallbackActions.filter((a) => a.guild_id === gid && a.created_at >= from).slice(-max);
  if (!client) return local();
  const out = [];
  try {
    for (let off = 0; off < max; off += 1000) {
      const { data, error } = await client.from('action_logs').select('created_at, category, phase, feature, actor_id')
        .eq('guild_id', gid).gte('created_at', from).order('created_at', { ascending: false }).range(off, Math.min(off + 999, max - 1));
      if (error) throw error;
      out.push(...(data ?? [])); if (!data || data.length < 1000) break;
    }
    return out;
  } catch (err) {
    if (checkTableError(err, 'action_logs')) return local();
    console.error('[db] actionsSince failed:', err?.message || err); return out;
  }
}

/**
 * Flush all pending debounced writes (guild configs, command settings, bot state, and action logs) to Supabase.
 * Safe to call inside SIGTERM / SIGINT shutdown handlers before process.exit(0).
 */
export async function flushPendingWrites() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  const client = tablesMissing ? null : getSupabaseClient();
  if (!client) return { flushed: 0, connected: false };

  if (flushingPromise) {
    flushAgain = true;
    return flushingPromise;
  }

  let totalFlushed = 0;

  flushingPromise = (async () => {
    try {
      do {
        flushAgain = false;

        if (pendingGuildConfigs.size > 0) {
          const entries = [...pendingGuildConfigs.entries()];
          pendingGuildConfigs.clear();
          const rows = entries.map(([, row]) => row);
          const { error } = await client
            .from('guild_configs')
            .upsert(rows, { onConflict: 'guild_id,section' });
          if (error) {
            if (checkTableError(error, 'guild_configs')) {
              for (const [k, row] of entries) fallbackGuildConfigs.set(k, row.config);
            } else {
              for (const [k, row] of entries) {
                if (!pendingGuildConfigs.has(k)) pendingGuildConfigs.set(k, row);
              }
              console.error('[db] guild_configs upsert failed:', error.message);
            }
          } else {
            totalFlushed += rows.length;
          }
        }

        if (pendingCommandSettings.size > 0) {
          const entries = [...pendingCommandSettings.entries()];
          pendingCommandSettings.clear();
          const rows = entries.map(([, row]) => row);
          const { error } = await client
            .from('command_settings')
            .upsert(rows, { onConflict: 'guild_id,command_name' });
          if (error) {
            if (checkTableError(error, 'command_settings')) {
              for (const [k, row] of entries) fallbackCommandSettings.set(k, row);
            } else {
              for (const [k, row] of entries) {
                if (!pendingCommandSettings.has(k)) pendingCommandSettings.set(k, row);
              }
              console.error('[db] command_settings upsert failed:', error.message);
            }
          } else {
            totalFlushed += rows.length;
          }
        }

        if (pendingBotState.size > 0) {
          const entries = [...pendingBotState.entries()];
          pendingBotState.clear();
          const rows = entries.map(([, row]) => row);
          const { error } = await client
            .from('bot_state')
            .upsert(rows, { onConflict: 'state_key' });
          if (error) {
            if (checkTableError(error, 'bot_state')) {
              for (const [k, row] of entries) fallbackBotState.set(k, row.payload);
            } else {
              for (const [k, row] of entries) {
                if (!pendingBotState.has(k)) pendingBotState.set(k, row);
              }
              console.error('[db] bot_state upsert failed:', error.message);
            }
          } else {
            totalFlushed += rows.length;
          }
        }

        if (pendingActions.length > 0) {
          const batch = pendingActions.splice(0, pendingActions.length);
          const { error } = await client.from('action_logs').insert(batch);
          if (error) {
            if (checkTableError(error, 'action_logs')) {
              fallbackActions.push(...batch);
              if (fallbackActions.length > FALLBACK_ACTION_RING_MAX) {
                fallbackActions.splice(0, fallbackActions.length - FALLBACK_ACTION_RING_MAX);
              }
            } else {
              const combined = [...batch, ...pendingActions];
              pendingActions.length = 0;
              pendingActions.push(...combined.slice(-MAX_PENDING_ACTIONS));
              console.error('[db] action_logs insert failed:', error.message);
            }
          } else {
            totalFlushed += batch.length;
          }
        }
      } while (flushAgain && !tablesMissing);

      return { flushed: totalFlushed, connected: !tablesMissing };
    } finally {
      flushingPromise = null;
    }
  })();

  return flushingPromise;
}
