-- Eclipse Discord Bot — Supabase Schema (run once in Supabase SQL Editor)
-- Row Level Security (RLS) is enabled on every table with zero anon/authenticated policies,
-- so ONLY the backend server using SUPABASE_SERVICE_ROLE_KEY can read or write data.

-- 1. Guild-level configurations (warnings, automod, logs, security, prefix, etc.)
CREATE TABLE IF NOT EXISTS public.guild_configs (
  guild_id   text        NOT NULL,
  section    text        NOT NULL,
  config     jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, section)
);

-- 2. Per-command overrides & settings per guild
CREATE TABLE IF NOT EXISTS public.command_settings (
  guild_id      text        NOT NULL,
  command_name  text        NOT NULL,
  enabled       boolean     NOT NULL DEFAULT true,
  cooldown_ms   integer     NOT NULL DEFAULT 0,
  allowed_roles jsonb       NOT NULL DEFAULT '[]'::jsonb,
  settings      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, command_name)
);

-- 3. Global bot runtime state (uptime, auto-recover toggle, scheduler metadata)
CREATE TABLE IF NOT EXISTS public.bot_state (
  state_key  text        PRIMARY KEY,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Full append-only action log database (stores EVERY command, mod action, security event, and operator action)
CREATE TABLE IF NOT EXISTS public.action_logs (
  id          bigserial   PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  guild_id    text        NOT NULL DEFAULT 'global',
  channel_id  text,
  actor_id    text        NOT NULL DEFAULT 'system',
  actor_tag   text,
  target_id   text,
  action_type text        NOT NULL DEFAULT 'command',
  category    text        NOT NULL DEFAULT 'server',
  source      text        NOT NULL DEFAULT 'bot',
  phase       text        NOT NULL DEFAULT 'ok',
  feature     text        NOT NULL DEFAULT 'unknown',
  detail      text,
  metadata    jsonb       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_action_logs_guild_created
  ON public.action_logs (guild_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_action_logs_actor_created
  ON public.action_logs (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_action_logs_type_created
  ON public.action_logs (action_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_action_logs_target_created
  ON public.action_logs (target_id, created_at DESC)
  WHERE target_id IS NOT NULL;

-- 5. Key-value store snapshot table used by Eclipse's synchronous module Store
CREATE TABLE IF NOT EXISTS public.eclipse_store (
  store_key  text        PRIMARY KEY,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security (RLS) on every table & revoke public/client access
ALTER TABLE public.guild_configs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.command_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_state        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.action_logs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eclipse_store    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.guild_configs    FROM anon, authenticated;
REVOKE ALL ON public.command_settings FROM anon, authenticated;
REVOKE ALL ON public.bot_state        FROM anon, authenticated;
REVOKE ALL ON public.action_logs      FROM anon, authenticated;
REVOKE ALL ON public.eclipse_store    FROM anon, authenticated;
