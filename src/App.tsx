import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  RefreshCw,
  Server,
  Terminal,
} from 'lucide-react';
import { CloudSetupPanel } from './components/CloudSetupPanel.tsx';
import { DiscordEmbedPreview } from './components/DiscordEmbedPreview.tsx';
import { LogsAndAudit } from './components/LogsAndAudit.tsx';
import { OperatorPanel } from './components/OperatorPanel.tsx';
import { RegistryExplorer } from './components/RegistryExplorer.tsx';
import { UptimeMonitor } from './components/UptimeMonitor.tsx';
import type {
  AuthStatusResponse,
  BotStatusResponse,
  CatalogOverview,
  HealthResponse,
} from './types.ts';

type NavTab = 'cloud' | 'overview' | 'uptime' | 'credentials' | 'registry' | 'logs';

interface SecretKeySpec {
  key: string;
  required: string;
  purpose: string;
}

const SECRET_KEYS: SecretKeySpec[] = [
  {
    key: 'DISCORD_TOKEN',
    required: 'Required',
    purpose: 'Discord Bot Token from Developer Portal (auto-starts the bot on server boot)',
  },
  {
    key: 'CLIENT_ID',
    required: 'Required for deploy',
    purpose: 'Discord Application ID used to register the 52 slash & context commands',
  },
  {
    key: 'ECLIPSE_ADMIN_SECRET',
    required: 'Recommended',
    purpose: 'Operator secret key that unlocks runtime token entry & slash command deployment',
  },
  {
    key: 'DEV_GUILD_ID',
    required: 'Optional',
    purpose: 'Target one Discord server ID for instant command registration instead of global',
  },
  {
    key: 'SUPABASE_URL',
    required: 'Required for cloud DB',
    purpose: 'Supabase project URL for persistent configs, state, and every-action logs',
  },
  {
    key: 'SUPABASE_SERVICE_ROLE_KEY',
    required: 'Required for cloud DB',
    purpose: 'Server-only Supabase service role key (never expose to browser code)',
  },
  {
    key: 'DAILY_PROCESS_RESTART',
    required: 'Optional',
    purpose: 'Set to 1 on auto-restarting hosts for a full clean process restart every 24h (0 = in-place GC reset)',
  },
  {
    key: 'AI_API_URL',
    required: 'Optional',
    purpose: 'OpenAI-compatible /chat/completions URL for Eclipse /ai commands',
  },
  {
    key: 'AI_API_KEY',
    required: 'Optional',
    purpose: 'Bearer key for the optional AI backend endpoint',
  },
  {
    key: 'AI_MODEL',
    required: 'Optional',
    purpose: 'Model identifier passed to the AI endpoint (e.g. gpt-4o-mini)',
  },
];

function formatUptime(ms: number | null): string {
  if (!ms || ms < 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('cloud');
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    envConfigured: false,
    claimed: false,
    authenticated: false,
  });
  const [botStatus, setBotStatus] = useState<BotStatusResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [statusFetchedAt, setStatusFetchedAt] = useState<number>(() => Date.now());
  const [catalog, setCatalog] = useState<CatalogOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchAll = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride !== undefined ? tokenOverride : sessionToken;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        const [authRes, statusRes, healthRes] = await Promise.all([
          fetch('/api/auth/status', { headers }).catch(() => null),
          fetch('/api/bot/status', { headers }).catch(() => null),
          fetch('/api/health').catch(() => null),
        ]);

        if (authRes && authRes.ok && authRes.headers.get('content-type')?.includes('application/json')) {
          const authData: AuthStatusResponse = await authRes.json();
          setAuthStatus(authData);
          if (token && !authData.authenticated) {
            setSessionToken(null);
          }
        }

        if (statusRes && statusRes.ok && statusRes.headers.get('content-type')?.includes('application/json')) {
          const statusData: BotStatusResponse = await statusRes.json();
          setBotStatus(statusData);
          setStatusFetchedAt(Date.now());
        }

        if (healthRes && healthRes.ok && healthRes.headers.get('content-type')?.includes('application/json')) {
          const healthData: HealthResponse = await healthRes.json();
          setHealth(healthData);
        }
      } catch (err) {
        console.warn('[app] Status fetch warning:', err);
      } finally {
        setLoading(false);
      }
    },
    [sessionToken],
  );

  useEffect(() => {
    void fetchAll();
    void fetch('/api/bot/catalog')
      .then((r) =>
        r.ok && r.headers.get('content-type')?.includes('application/json') ? r.json() : null,
      )
      .then((data) => {
        if (data) setCatalog(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      void fetchAll();
    }, 8000);
    return () => clearInterval(timer);
  }, [fetchAll]);

  async function handleLogout() {
    if (sessionToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setSessionToken(null);
    void fetchAll(null);
  }

  function handleAuthenticated(token: string) {
    setSessionToken(token);
    void fetchAll(token);
  }

  function copyKeyName(key: string) {
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  }

  const stateMeta = (() => {
    const s = botStatus?.state ?? 'awaiting_token';
    if (s === 'ready') {
      return {
        label: `Connected as ${botStatus?.tag ?? 'Eclipse'}`,
        tone: 'text-emerald-400',
        Icon: CheckCircle2,
      };
    }
    if (s === 'connecting') {
      return {
        label: 'Connecting to Discord Gateway',
        tone: 'text-amber-400',
        Icon: Clock,
      };
    }
    if (s === 'error') {
      return {
        label: 'Connection Error',
        tone: 'text-red-400',
        Icon: AlertCircle,
      };
    }
    if (s === 'stopped') {
      return {
        label: 'Disconnected',
        tone: 'text-slate-400',
        Icon: Clock,
      };
    }
    return {
      label: 'Awaiting Discord Token',
      tone: 'text-amber-400',
      Icon: KeyRound,
    };
  })();

  const StateIcon = stateMeta.Icon;

  return (
    <div className="min-h-screen bg-transparent text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-white/[0.04] backdrop-blur-xl border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col justify-between">
        <div>
          <div className="px-6 py-5 border-b border-white/[0.06]">
            <span className="text-base font-bold tracking-tight text-slate-100 font-display whitespace-nowrap">
              Eclipse Console
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Primary sections">
            {(
              [
                ['cloud', 'Cloud Setup'],
                ['overview', 'Overview'],
                ['uptime', 'Uptime Monitor'],
                ['credentials', 'Secrets & Connect'],
                ['registry', 'Registry Explorer'],
                ['logs', 'Logs & Audit'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`px-3.5 py-2.5 text-sm font-medium rounded-lg text-left transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === id
                    ? 'bg-indigo-500 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.08]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block p-6 border-t border-white/[0.06] text-xs text-slate-400 space-y-2">
          <div className="font-medium text-slate-300">Runtime Summary</div>
          <div className="flex justify-between">
            <span>Discord.js</span>
            <span className="font-mono tabular-nums text-slate-300">14.28</span>
          </div>
          <div className="flex justify-between">
            <span>Modules</span>
            <span className="font-mono tabular-nums text-slate-300">
              {botStatus?.moduleCount ?? 23}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Token Source</span>
            <span className="font-mono text-slate-300">
              {botStatus?.hasEnvToken
                ? 'Env Secret'
                : botStatus?.hasRuntimeToken
                  ? 'Runtime'
                  : 'Unset'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb / Links / 1 Primary Action */}
        <header className="bg-white/[0.04] backdrop-blur-xl border-b border-white/[0.08] px-6 py-4 flex items-center justify-between gap-8">
          <div className="text-sm font-medium text-slate-400 whitespace-nowrap shrink-0 truncate">
            Eclipse <span aria-hidden="true">/</span>{' '}
            <span className="text-slate-100">
              {activeTab === 'cloud'
                ? 'Cloud Setup'
                : activeTab === 'overview'
                  ? 'Bot Operations'
                  : activeTab === 'uptime'
                    ? 'Uptime Monitor'
                    : activeTab === 'credentials'
                      ? 'Secrets & Deployment'
                      : activeTab === 'registry'
                        ? 'Registry Explorer'
                        : 'Logs & Audit'}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-sm text-slate-400">
            <button
              type="button"
              onClick={() => setActiveTab('cloud')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Cloud Setup
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Status
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('uptime')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Uptime
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('credentials')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Token Setup
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('registry')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              75k Catalog
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Audit Trail
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {sessionToken ? (
              <button
                type="button"
                onClick={() => void fetchAll()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh Status</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('credentials');
                  setTimeout(() => {
                    const el =
                      document.getElementById('discord-token') ||
                      document.getElementById('operator-secret');
                    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    (el as HTMLInputElement | null)?.focus();
                  }, 50);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Enter Token</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {/* Hero + live status strip */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-xl p-6 lg:p-8">
            <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${botStatus?.state === 'ready' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-amber-500/30 bg-amber-500/10 text-amber-400'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${botStatus?.state === 'ready' ? 'bg-emerald-400' : 'bg-amber-400'}`} aria-hidden="true" />
              {loading ? 'Checking…' : botStatus?.state === 'ready' ? 'All Systems Operational' : 'Bot Offline'}
            </div>
            <h1 className="mt-4 text-3xl lg:text-4xl font-bold tracking-tight text-slate-100">Security that never sleeps.</h1>
            <p className="mt-2 max-w-xl text-sm text-slate-400">Anti-nuke, join gate, moderation and tickets, running as one modular bot with live telemetry.</p>
            <dl className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
              {([
                ['Servers', botStatus?.guildCount],
                ['Modules', botStatus?.moduleCount],
                ['Commands', botStatus?.commandCount],
                ['Latency', botStatus?.pingMs != null ? `${botStatus.pingMs} ms` : undefined],
              ] as [string, number | string | undefined][]).map(([k, v]) => (
                <div key={k} className="rounded-xl border border-white/[0.08] bg-black/20 px-4 py-3">
                  <dt className="text-xs text-slate-400">{k}</dt>
                  <dd className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">{v ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </section>
          {/* Status Header Card */}
          <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className={`inline-flex items-center gap-2 text-sm font-medium ${stateMeta.tone}`}>
                    <StateIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{loading ? 'Checking runtime...' : stateMeta.label}</span>
                  </div>
                  {!loading && botStatus?.state === 'ready' && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold font-mono tabular-nums text-emerald-800 bg-emerald-500/10 border border-emerald-500/30 rounded-md whitespace-nowrap shrink-0">
                      <Server className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>
                        {botStatus.guildCount.toLocaleString()}{' '}
                        {botStatus.guildCount === 1 ? 'Connected Guild' : 'Connected Guilds'}
                      </span>
                    </div>
                  )}
                </div>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-100">
                  Eclipse Modular Discord Bot
                </h1>
                <p className="mt-1 text-sm text-slate-400 max-w-2xl">
                  {(botStatus?.baseCount ?? 182).toLocaleString()} base handlers expanding into{' '}
                  {(botStatus?.entryCount ?? 75839).toLocaleString()} indexed preset entries — available via both slash commands and configurable prefix commands (`e.help`) — across full jail system, 5-category logs, giveaways, warning escalations, anti-nuke, anti-raid, verification, backups, AFK, moderation, economy, and AI workflows.
                </p>
              </div>

              {botStatus?.state !== 'ready' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('credentials');
                    setTimeout(() => {
                      const el =
                        document.getElementById('discord-token') ||
                        document.getElementById('operator-secret');
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      (el as HTMLInputElement | null)?.focus();
                    }, 50);
                  }}
                  className="px-4 py-2.5 text-sm font-medium text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-center"
                >
                  Enter Token &amp; Connect
                </button>
              )}
            </div>

            {botStatus?.lastError && (
              <div className="mt-4 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3">
                {botStatus.lastError}
              </div>
            )}

            {botStatus?.state === 'ready' && botStatus.privilegedIntentsEnabled === false && (
              <div className="mt-4 text-sm text-amber-800 bg-amber-500/10 border border-amber-500/30 rounded-lg px-4 py-3">
                Connected in Standard Intents mode (slash commands are active). Enable Server Members and Message Content intents in the Discord Developer Portal and reconnect to unlock message-content automod, triggers, and member events.
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-white/[0.06] grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <div className="text-xs text-slate-400">Indexed Entries</div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-100">
                  {botStatus ? botStatus.entryCount.toLocaleString() : '75,839'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Slash &amp; Prefix Commands</div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-100">
                  {botStatus ? botStatus.commandCount : 52}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Connected Guilds</div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-100">
                  {botStatus ? botStatus.guildCount : 0}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Gateway Ping / Uptime</div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-100">
                  {botStatus?.pingMs !== null && botStatus?.pingMs !== undefined
                    ? `${botStatus.pingMs}ms · ${formatUptime(botStatus.uptimeMs)}`
                    : 'Offline'}
                </div>
              </div>
            </div>
          </section>

          {activeTab === 'cloud' && (
            <CloudSetupPanel
              botStatus={botStatus}
              health={health}
              onRefresh={() => void fetchAll()}
              onOpenSecrets={() => setActiveTab('credentials')}
            />
          )}

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                    Discord Bot Dashboard Preview
                  </h3>
                  <span className="text-xs text-slate-400">Interactive preview matching Discord screenshot</span>
                </div>
                <DiscordEmbedPreview
                  botStatus={botStatus}
                  health={health}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                />
              </div>
            </div>
          )}

          {(activeTab === 'overview' || activeTab === 'uptime') && (
            <UptimeMonitor
              botStatus={botStatus}
              statusFetchedAt={statusFetchedAt}
              loading={loading}
              sessionToken={sessionToken}
              onRefreshStatus={() => void fetchAll()}
            />
          )}

          {(activeTab === 'overview' || activeTab === 'credentials') && (
            <>
              <OperatorPanel
                authStatus={authStatus}
                sessionToken={sessionToken}
                botStatus={
                  botStatus ?? {
                    state: 'awaiting_token',
                    tag: null,
                    userId: null,
                    avatarUrl: null,
                    pingMs: null,
                    startedAt: null,
                    uptimeMs: null,
                    guildCount: 0,
                    guilds: [],
                    entryCount: 75839,
                    baseCount: 182,
                    commandCount: 52,
                    moduleCount: 23,
                    hasEnvToken: false,
                    hasRuntimeToken: false,
                    hasToken: false,
                    hasClientId: false,
                    clientId: '',
                    devGuildId: '',
                    aiConfigured: false,
                    audioConfigured: false,
                    lastError: null,
                    logs: [],
                  }
                }
                onAuthenticated={handleAuthenticated}
                onLogout={handleLogout}
                onStatusUpdated={(next) => {
                  setBotStatus(next);
                  setStatusFetchedAt(Date.now());
                }}
              />

              {/* Environment Secret Keys Reference */}
              <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
                <div className="pb-4 border-b border-white/[0.06]">
                  <h2 className="text-lg font-semibold text-slate-100">
                    Environment Secret Keys Reference
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Configure these keys in AI Studio Settings → Secrets so the bot reconnects automatically on every restart. Remember to enable Server Members and Message Content intents in the Discord Developer Portal.
                  </p>
                </div>

                <div className="mt-4 overflow-x-auto border border-white/[0.08] rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-400">
                        <th className="py-2.5 px-3.5">Secret Key Name</th>
                        <th className="py-2.5 px-3.5">Requirement</th>
                        <th className="py-2.5 px-3.5">Purpose</th>
                        <th className="py-2.5 px-3.5 text-right">Copy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {SECRET_KEYS.map((item) => (
                        <tr key={item.key} className="hover:bg-white/[0.06]/80">
                          <td className="py-2.5 px-3.5 font-mono font-medium text-slate-100 whitespace-nowrap">
                            {item.key}
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-400 whitespace-nowrap">
                            {item.required}
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-400">{item.purpose}</td>
                          <td className="py-2.5 px-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => copyKeyName(item.key)}
                              aria-label={`Copy ${item.key}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 rounded transition-colors whitespace-nowrap"
                            >
                              {copiedKey === item.key ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {activeTab === 'overview' && (
            <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
                <div>
                  <h2 className="text-lg font-semibold text-slate-100">Connected Discord Servers</h2>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {sessionToken
                      ? 'Servers currently cached by the active Discord gateway session.'
                      : 'Unlock the Operator Console to view connected server names and member counts.'}
                  </p>
                </div>
                <Server className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
              </div>

              {!sessionToken ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  Server roster is hidden until you unlock the Operator Console.
                </div>
              ) : !botStatus || botStatus.guilds.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  {botStatus?.state === 'ready'
                    ? 'Bot is online, but has not been invited to any Discord servers yet.'
                    : 'Connect your Discord bot token above to see live servers here.'}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto border border-white/[0.08] rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-400">
                        <th className="py-2.5 px-3.5">Server Name</th>
                        <th className="py-2.5 px-3.5">Guild ID</th>
                        <th className="py-2.5 px-3.5 text-right tabular-nums">Members</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {botStatus.guilds.map((g) => (
                        <tr key={g.id} className="hover:bg-white/[0.06]/80">
                          <td className="py-2.5 px-3.5 font-medium text-slate-100">{g.name}</td>
                          <td className="py-2.5 px-3.5 font-mono text-xs text-slate-400 tabular-nums">
                            {g.id}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-300 tabular-nums">
                            {g.memberCount.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'registry' && <RegistryExplorer catalog={catalog} />}

          {activeTab === 'logs' && (
            <LogsAndAudit
              sessionToken={sessionToken}
              logs={botStatus?.logs ?? []}
              onRefreshStatus={() => void fetchAll()}
            />
          )}
        </main>

        <footer className="px-6 py-4 border-t border-white/[0.08] bg-white/[0.04] backdrop-blur-xl text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Eclipse Modular Discord Bot Console</span>
          </div>
          <span>
            {botStatus?.moduleCount ?? 23} modules · {botStatus?.baseCount ?? 182} handlers ·{' '}
            {(botStatus?.entryCount ?? 75839).toLocaleString()} indexed entries
          </span>
        </footer>
      </div>
    </div>
  );
}
