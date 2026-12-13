/** Read-only view of the services this deployment really uses. It reports only whether each one is configured and working, never a secret value. */
export type IntegrationStatus = 'connected' | 'connecting' | 'stopped' | 'not_configured' | 'error';

export interface Integration {
  id: string;
  name: string;
  description: string;
  status: IntegrationStatus;
  detail: string;
  permissions: string[];
  /** When it last became healthy, if the server knows (only the bot connection does). */
  since: number | null;
  error: string | null;
  /** The operator tab where it is configured, or null when it is set in the host's environment. */
  manageTab: 'credentials' | null;
}

export interface IntegrationFacts {
  botState: string;
  lastError: string | null;
  startedAt: number | null;
  guilds: number | null;
  clientId: boolean;
  clientSecret: boolean;
  storage: 'supabase' | 'sqlite' | 'memory';
  supabaseEnv: boolean;
  ai: boolean;
  aiModel: string;
}

const missing = (pairs: [string, boolean][]) => pairs.filter(([, ok]) => !ok).map(([n]) => n);

export function integrationsView(f: IntegrationFacts): Integration[] {
  const botStatus: IntegrationStatus = f.botState === 'ready' ? 'connected' : f.botState === 'connecting' ? 'connecting' : f.botState === 'error' ? 'error' : f.botState === 'stopped' ? 'stopped' : 'not_configured';
  const bot: Integration = {
    id: 'discord-bot', name: 'Discord bot', description: 'The gateway connection that receives events and runs commands.',
    status: botStatus,
    detail: botStatus === 'connected' ? `Online in ${f.guilds ?? 0} server${f.guilds === 1 ? '' : 's'}.` : botStatus === 'connecting' ? 'Connecting to Discord.' : botStatus === 'stopped' ? 'Stopped by an operator.' : botStatus === 'error' ? 'The last connection attempt failed.' : 'No bot token has been entered yet.',
    permissions: ['Guilds', 'Guild members', 'Guild messages and message content', 'Direct messages', 'Moderation, webhooks, invites, reactions, voice states'],
    since: botStatus === 'connected' ? f.startedAt : null,
    error: botStatus === 'error' ? (f.lastError ?? 'Unknown error').slice(0, 200) : null,
    manageTab: 'credentials',
  };
  const lacking = missing([['CLIENT_ID', f.clientId], ['DISCORD_CLIENT_SECRET', f.clientSecret]]);
  const oauth: Integration = {
    id: 'discord-oauth', name: 'Discord login (OAuth2)', description: 'Lets server admins sign in to the dashboard with Discord.',
    status: lacking.length ? 'not_configured' : 'connected',
    detail: lacking.length ? `Missing: ${lacking.join(', ')}.` : 'Dashboard sign-in is enabled.',
    permissions: ['identify: your Discord user ID, name and avatar'],
    since: null, error: null, manageTab: 'credentials',
  };
  const storageStatus: IntegrationStatus = f.storage === 'supabase' ? 'connected' : f.supabaseEnv ? 'error' : 'not_configured';
  const storage: Integration = {
    id: 'supabase', name: 'Supabase storage', description: 'Keeps settings and data safe across restarts and deploys.',
    status: storageStatus,
    detail: storageStatus === 'connected' ? 'Settings are saved to Supabase and survive restarts and deploys.' : storageStatus === 'error' ? 'Supabase is configured but could not be reached, so the local database is in use.' : 'Using a local database file. On hosts with a temporary disk, it is lost on each deploy.',
    permissions: ['Reads and writes the bot’s settings and data'],
    since: null, error: storageStatus === 'error' ? 'Check SUPABASE_URL, the service key and that supabase/schema.sql was applied.' : null, manageTab: null,
  };
  const ai: Integration = {
    id: 'ai', name: 'AI provider', description: 'An OpenAI-compatible endpoint used by the AI features.',
    status: f.ai ? 'connected' : 'not_configured',
    detail: f.ai ? `Model: ${f.aiModel}.` : 'Set AI_API_URL, AI_API_KEY and AI_MODEL to enable the AI features.',
    permissions: ['Receives only the prompts that members or staff trigger'],
    since: null, error: null, manageTab: 'credentials',
  };
  return [bot, oauth, storage, ai];
}
