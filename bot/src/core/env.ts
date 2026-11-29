// All secrets/config come from process.env or explicit in-memory runtime overrides, read lazily.
try { process.loadEnvFile('.env'); } catch { /* no .env file: rely on real environment */ }

export interface BotRuntimeConfig {
  token?: string;
  clientId?: string;
  devGuildId?: string;
  aiUrl?: string;
  aiKey?: string;
  aiModel?: string;
  audioUrl?: string;
}

let runtimeOverrides: BotRuntimeConfig = {};

export function setRuntimeEnv(next: BotRuntimeConfig) {
  runtimeOverrides = { ...runtimeOverrides, ...next };
}

export function clearRuntimeEnv() {
  runtimeOverrides = {};
}

export function hasRuntimeToken() {
  return Boolean(runtimeOverrides.token);
}

export function hasEnvToken() {
  return Boolean(process.env.DISCORD_TOKEN);
}

function sanitizeDiscordToken(raw?: string): string {
  if (!raw) return '';
  let t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    t = t.slice(1, -1).trim();
  }
  if (/^bot\s+/i.test(t)) {
    t = t.replace(/^bot\s+/i, '').trim();
  }
  return t;
}

export const getEnv = () => ({
  token: sanitizeDiscordToken(runtimeOverrides.token || process.env.DISCORD_TOKEN),
  clientId: (runtimeOverrides.clientId || process.env.CLIENT_ID || '').trim(),
  devGuildId: (runtimeOverrides.devGuildId ?? process.env.DEV_GUILD_ID ?? '').trim(),
  dataDir: process.env.DATA_DIR || './data',
  aiUrl: (runtimeOverrides.aiUrl || process.env.AI_API_URL || '').trim(),
  aiKey: (runtimeOverrides.aiKey || process.env.AI_API_KEY || '').trim(),
  aiModel: (runtimeOverrides.aiModel || process.env.AI_MODEL || '').trim(),
  audioUrl: (runtimeOverrides.audioUrl || process.env.AUDIO_STREAM_URL || '').trim(),
});

export const aiConfigured = () => { const e = getEnv(); return !!(e.aiUrl && e.aiKey && e.aiModel); };
export const AI_SETUP_NOTICE =
  '⚙️ **AI is not configured.** Set `AI_API_URL`, `AI_API_KEY` and `AI_MODEL` (OpenAI-compatible endpoint) in the bot environment and restart. No reply was generated.';

