import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  Check,
  Cloud,
  Coins,
  Copy,
  Database,
  ExternalLink,
  Gavel,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette as PaletteIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Server,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  Terminal,
  Ticket,
  Trophy,
  Wrench,
  X,
} from 'lucide-react';
import { CloudSetupPanel } from './components/CloudSetupPanel.tsx';
import { DiscordEmbedPreview } from './components/DiscordEmbedPreview.tsx';
import { LogsAndAudit } from './components/LogsAndAudit.tsx';
import {
  NebulaDatabasesPanel,
  NebulaDataExplorerPanel,
  NebulaOverviewPanel,
  NebulaProvidersPanel,
  NebulaSyncMonitoringHeader,
} from './components/NebulaPanels.tsx';
import { OperatorPanel } from './components/OperatorPanel.tsx';
import { Palette } from './components/Palette.tsx';
import { RegistryExplorer } from './components/RegistryExplorer.tsx';
import { SqliteBackupCenter } from './components/SqliteBackupCenter.tsx';
import { TicketBuilderPanel } from './components/TicketBuilderPanel.tsx';
import { TicketManagerPanel } from './components/TicketManagerPanel.tsx';
import { UptimeMonitor } from './components/UptimeMonitor.tsx';
import { SecurityCommandCenter } from './components/security5/SecurityCommandCenter.tsx';
import { Progression2Suite } from './components/nebula2/Progression2Suite.tsx';
import { Moderation2Suite } from './components/nebula2/Moderation2Suite.tsx';
import type {
  AuthStatusResponse,
  BotStatusResponse,
  CatalogOverview,
  HealthResponse,
  NebulaOverview,
} from './types.ts';

type NavTab =
  | 'overview'
  | 'security-center'
  | 'security-automod'
  | 'security-antinuke'
  | 'prog2-overview'
  | 'prog2-economy'
  | 'prog2-studio'
  | 'mod2-center'
  | 'databases'
  | 'providers'
  | 'explorer'
  | 'backups'
  | 'monitoring'
  | 'cloud'
  | 'credentials'
  | 'tickets-builder'
  | 'tickets-manager'
  | 'registry'
  | 'logs';

interface NavGroup {
  group: string;
  items: { id: NavTab; label: string; Icon: typeof LayoutDashboard }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Infrastructure',
    items: [
      { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
      { id: 'databases', label: 'Databases', Icon: Database },
      { id: 'providers', label: 'Providers', Icon: Layers },
      { id: 'explorer', label: 'Data Explorer', Icon: Table2 },
      { id: 'backups', label: 'SQLite Backups', Icon: Archive },
      { id: 'monitoring', label: 'Sync & Monitoring', Icon: Activity },
    ],
  },
  {
    group: 'Security 5.0',
    items: [
      { id: 'security-center', label: 'Security Center', Icon: Shield },
      { id: 'security-automod', label: 'Auto Moderation 5.0', Icon: SlidersHorizontal },
      { id: 'security-antinuke', label: 'Anti-Nuke 5.0', Icon: ShieldAlert },
    ],
  },
  {
    group: 'NEBULA 2.0 Suites',
    items: [
      { id: 'prog2-overview', label: 'Leveling & XP 2.0', Icon: Trophy },
      { id: 'prog2-economy', label: 'Nebula Coins & Shop', Icon: Coins },
      { id: 'prog2-studio', label: 'Rank & Welcome Studio', Icon: PaletteIcon },
      { id: 'mod2-center', label: 'Moderation 2.0', Icon: Gavel },
    ],
  },
  {
    group: 'Bot Operations',
    items: [
      { id: 'credentials', label: 'Secrets & Access', Icon: KeyRound },
      { id: 'cloud', label: 'Cloud Setup', Icon: Cloud },
      { id: 'tickets-builder', label: 'Ticket Builder', Icon: Wrench },
      { id: 'tickets-manager', label: 'Ticket Queue', Icon: Ticket },
      { id: 'registry', label: 'Command Registry', Icon: Terminal },
      { id: 'logs', label: 'Audit & Runtime Logs', Icon: Shield },
    ],
  },
];

interface SecretKeySpec {
  key: string;
  required: string;
  purpose: string;
}

const SECRET_KEYS: SecretKeySpec[] = [
  { key: 'DISCORD_TOKEN', required: 'Required', purpose: 'Discord Bot Token from Developer Portal (auto-starts the bot on server boot)' },
  { key: 'CLIENT_ID', required: 'Required for deploy', purpose: 'Discord Application ID used to register slash & context commands' },
  { key: 'ECLIPSE_ADMIN_SECRET', required: 'Recommended', purpose: 'Operator secret key unlocking SQLite backups, explorer, and bot runtime controls' },
  { key: 'DEV_GUILD_ID', required: 'Optional', purpose: 'Target one Discord server ID for instant command registration instead of global' },
  { key: 'BACKUP_DIR', required: 'Optional', purpose: 'Private directory for SQLite backups (must stay outside public/ and dist/)' },
  { key: 'SUPABASE_URL', required: 'Optional cloud sync', purpose: 'Supabase project URL for remote state sync and persistent action logs' },
  { key: 'SUPABASE_SERVICE_ROLE_KEY', required: 'Optional cloud sync', purpose: 'Server-only Supabase service role key (never expose to browser code)' },
  { key: 'DISCORD_CLIENT_SECRET', required: 'Optional OAuth', purpose: 'Discord OAuth2 client secret for /#/dashboard guild sign-in' },
  { key: 'DASHBOARD_URL', required: 'Optional OAuth', purpose: 'Public URL used for Discord OAuth callback and /ping Dashboard button' },
  { key: 'DAILY_PROCESS_RESTART', required: 'Optional', purpose: 'Set to 1 on auto-restarting hosts for a clean 24h process restart (0 = in-place GC)' },
  { key: 'AI_API_URL', required: 'Optional', purpose: 'OpenAI-compatible /chat/completions URL for /ai commands' },
  { key: 'AI_API_KEY', required: 'Optional', purpose: 'Bearer key for the optional AI backend endpoint' },
  { key: 'AI_MODEL', required: 'Optional', purpose: 'Model identifier passed to the AI endpoint (e.g. gpt-4o-mini)' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    envConfigured: false,
    claimed: false,
    authenticated: false,
  });
  const [botStatus, setBotStatus] = useState<BotStatusResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [nebula, setNebula] = useState<NebulaOverview | null>(null);
  const [statusFetchedAt, setStatusFetchedAt] = useState<number>(() => Date.now());
  const [catalog, setCatalog] = useState<CatalogOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [secGuildId, setSecGuildId] = useState<string>('default');

  const secWorkspaces = useMemo(() => {
    const list = (botStatus?.guilds ?? []).map((g) => ({ id: g.id, name: `${g.name} (${g.id})` }));
    return [...list, { id: 'default', name: 'Default Security Workspace' }];
  }, [botStatus?.guilds]);

  const secApi = useCallback(
    async (subpath: string, init?: RequestInit) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...(init?.headers ? (init.headers as Record<string, string>) : {}),
      };
      const r = await fetch(`/api/nebula/security5/${encodeURIComponent(secGuildId)}${subpath}`, {
        ...init,
        headers,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Security API failed (${r.status})`);
      return j;
    },
    [sessionToken, secGuildId],
  );

  const prog2Api = useCallback(
    async (subpath: string, init?: RequestInit) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...(init?.headers ? (init.headers as Record<string, string>) : {}),
      };
      const r = await fetch(`/api/nebula/prog2/${encodeURIComponent(secGuildId)}${subpath}`, {
        ...init,
        headers,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Progression API failed (${r.status})`);
      return j;
    },
    [sessionToken, secGuildId],
  );

  const mod2Api = useCallback(
    async (subpath: string, init?: RequestInit) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...(init?.headers ? (init.headers as Record<string, string>) : {}),
      };
      const r = await fetch(`/api/nebula/mod2/${encodeURIComponent(secGuildId)}${subpath}`, {
        ...init,
        headers,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Moderation API failed (${r.status})`);
      return j;
    },
    [sessionToken, secGuildId],
  );

  const fetchAll = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride !== undefined ? tokenOverride : sessionToken;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        const requests: Promise<Response | null>[] = [
          fetch('/api/auth/status', { headers }).catch(() => null),
          fetch('/api/bot/status', { headers }).catch(() => null),
          fetch('/api/health').catch(() => null),
          token ? fetch('/api/nebula/overview', { headers }).catch(() => null) : Promise.resolve(null),
        ];

        const [authRes, statusRes, healthRes, nebulaRes] = await Promise.all(requests);

        if (authRes?.ok && authRes.headers.get('content-type')?.includes('application/json')) {
          const authData: AuthStatusResponse = await authRes.json();
          setAuthStatus(authData);
          if (token && !authData.authenticated) {
            setSessionToken(null);
            setNebula(null);
          }
        }

        if (statusRes?.ok && statusRes.headers.get('content-type')?.includes('application/json')) {
          const statusData: BotStatusResponse = await statusRes.json();
          setBotStatus(statusData);
          setStatusFetchedAt(Date.now());
        }

        if (healthRes?.ok && healthRes.headers.get('content-type')?.includes('application/json')) {
          const healthData: HealthResponse = await healthRes.json();
          setHealth(healthData);
        }

        if (nebulaRes?.ok && nebulaRes.headers.get('content-type')?.includes('application/json')) {
          const nebulaData: NebulaOverview = await nebulaRes.json();
          setNebula(nebulaData);
        } else if (!token) {
          setNebula(null);
        }
      } catch (err) {
        console.warn('[nebula] Status fetch warning:', err);
      } finally {
        setLoading(false);
      }
    },
    [sessionToken],
  );

  useEffect(() => {
    void fetchAll();
    void fetch('/api/bot/catalog')
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('application/json') ? r.json() : null))
      .then((data) => { if (data) setCatalog(data); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      void fetchAll();
    }, 10_000);
    return () => clearInterval(timer);
  }, [fetchAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleLogout() {
    if (sessionToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setSessionToken(null);
    setNebula(null);
    void fetchAll(null);
  }

  function handleAuthenticated(token: string) {
    setSessionToken(token);
    void fetchAll(token);
  }

  function goToUnlock() {
    setActiveTab('credentials');
    setSidebarOpen(false);
    setTimeout(() => {
      const el = document.getElementById('operator-secret') || document.getElementById('discord-token');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el as HTMLInputElement | null)?.focus();
    }, 60);
  }

  function copyKeyName(key: string) {
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  }

  const activeNavMeta = useMemo(() => {
    for (const g of NAV_GROUPS) {
      const item = g.items.find((i) => i.id === activeTab);
      if (item) return { group: g.group, label: item.label };
    }
    return { group: 'Infrastructure', label: 'Overview' };
  }, [activeTab]);

  const paletteItems = useMemo(
    () => [
      ...NAV_GROUPS.flatMap((g) =>
        g.items.map((item) => ({
          id: item.id,
          label: item.label,
          hint: g.group,
          run: () => {
            setActiveTab(item.id);
            setSidebarOpen(false);
          },
        })),
      ),
      {
        id: '_guild_dash',
        label: 'Open Discord Guild Dashboard',
        hint: 'Route',
        run: () => { window.location.hash = '#/dashboard'; },
      },
      {
        id: '_refresh',
        label: 'Refresh Live Telemetry',
        hint: 'Action',
        run: () => void fetchAll(),
      },
    ],
    [fetchAll],
  );

  const botOnline = botStatus?.state === 'ready';

  return (
    <div className="min-h-screen bg-[#080A12] text-[#F8FAFC] flex">
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />

      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Sidebar */}
      <aside
        aria-label="NEBULA primary navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[#252D40] bg-[#0B0E18] transition-[transform,width] duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          collapsed ? 'lg:w-[70px]' : 'lg:w-64'
        } w-64 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="h-16 px-4 border-b border-[#252D40] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4 text-[#8B5CF6]" aria-hidden="true" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[#F8FAFC] truncate">NEBULA</div>
                <div className="font-mono text-[10px] text-[#A1AABD] truncate">Eclipse Control Plane</div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden rounded-md p-1.5 text-[#A1AABD] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.group} className="space-y-1">
              {!collapsed && (
                <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B758A]">
                  {group.group}
                </div>
              )}
              {group.items.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    title={collapsed ? label : undefined}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setActiveTab(id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                      collapsed ? 'lg:justify-center' : ''
                    } ${
                      active
                        ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/40'
                        : 'text-[#A1AABD] hover:bg-[#151B2B] hover:text-[#F8FAFC] border border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#8B5CF6]' : 'text-[#A1AABD]'}`} aria-hidden="true" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Sidebar Footer */}
        <div className="p-3 border-t border-[#252D40] space-y-2 shrink-0">
          {!collapsed && (
            <div className="rounded-lg border border-[#252D40] bg-[#101421] p-3 text-[11px] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[#A1AABD]">Gateway</span>
                <span className={`font-mono font-medium ${botOnline ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
                  {botOnline ? `${botStatus?.pingMs ?? 0}ms` : 'Offline'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1AABD]">Storage</span>
                <span className="font-mono text-[#22D3EE]">{health?.storage ?? '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1AABD]">Memory</span>
                <span className="font-mono tabular-nums text-[#F8FAFC]">
                  {health ? `${health.rssMb.toFixed(1)} MB` : '—'}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex w-full items-center justify-center gap-2 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] py-2 text-xs text-[#A1AABD] hover:text-[#F8FAFC] transition-colors"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-20 h-16 border-b border-[#252D40] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-[#252D40] bg-[#101421] p-2 text-[#A1AABD] hover:text-white"
            >
              <Menu className="w-4 h-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs min-w-0">
              <span className="font-semibold text-[#A1AABD] hidden sm:inline">NEBULA</span>
              <span className="text-[#6B758A] hidden sm:inline">/</span>
              <span className="text-[#A1AABD] hidden md:inline">{activeNavMeta.group}</span>
              <span className="text-[#6B758A] hidden md:inline">/</span>
              <span className="font-semibold text-[#F8FAFC] truncate">{activeNavMeta.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick jump palette"
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-1.5 text-xs text-[#A1AABD] hover:text-[#F8FAFC] transition-colors"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Quick jump…</span>
              <kbd className="rounded border border-[#252D40] px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
            </button>

            <a
              href="#/dashboard"
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-1.5 text-xs font-medium text-[#A1AABD] hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>Guild Dashboard</span>
            </a>

            {sessionToken ? (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-[#A1AABD]" aria-hidden="true" />
                <span>Lock Session</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={goToUnlock}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Unlock Console</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
          {botStatus?.lastError && (
            <div role="alert" className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {botStatus.lastError}
            </div>
          )}

          {activeTab === 'overview' && (
            <NebulaOverviewPanel
              botStatus={botStatus}
              health={health}
              nebula={nebula}
              sessionToken={sessionToken}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              onRefresh={() => void fetchAll()}
            />
          )}

          {(activeTab === 'security-center' || activeTab === 'security-automod' || activeTab === 'security-antinuke') && (
            <SecurityCommandCenter
              secApi={secApi}
              initialSection={
                activeTab === 'security-automod'
                  ? 'automod'
                  : activeTab === 'security-antinuke'
                    ? 'antinuke'
                    : 'center'
              }
              workspaces={secWorkspaces}
              selectedWorkspace={secGuildId}
              onSelectWorkspace={setSecGuildId}
              locked={!sessionToken}
              onUnlock={goToUnlock}
            />
          )}

          {(activeTab === 'prog2-overview' || activeTab === 'prog2-economy' || activeTab === 'prog2-studio') && (
            <Progression2Suite
              api={prog2Api}
              initialTab={
                activeTab === 'prog2-economy'
                  ? 'economy'
                  : activeTab === 'prog2-studio'
                    ? 'welcome'
                    : 'overview'
              }
              workspaces={secWorkspaces}
              selectedWorkspace={secGuildId}
              onSelectWorkspace={setSecGuildId}
              locked={!sessionToken}
              onUnlock={goToUnlock}
            />
          )}

          {activeTab === 'mod2-center' && (
            <Moderation2Suite
              api={mod2Api}
              workspaces={secWorkspaces}
              selectedWorkspace={secGuildId}
              onSelectWorkspace={setSecGuildId}
              locked={!sessionToken}
              onUnlock={goToUnlock}
            />
          )}

          {activeTab === 'databases' && (
            <NebulaDatabasesPanel
              sessionToken={sessionToken}
              nebula={nebula}
              onUnlock={goToUnlock}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
            />
          )}

          {activeTab === 'providers' && (
            <NebulaProvidersPanel
              sessionToken={sessionToken}
              nebula={nebula}
              onUnlock={goToUnlock}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
            />
          )}

          {activeTab === 'explorer' && (
            <NebulaDataExplorerPanel
              sessionToken={sessionToken}
              nebula={nebula}
              onUnlock={goToUnlock}
            />
          )}

          {activeTab === 'backups' && (
            <SqliteBackupCenter
              sessionToken={sessionToken}
              onUnlockClick={goToUnlock}
              onDatabaseRestored={() => void fetchAll()}
            />
          )}

          {activeTab === 'monitoring' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Sync &amp; Monitoring</h1>
                <p className="mt-1 text-sm text-[#A1AABD]">Live memory usage, SQLite/Supabase sync status, and bot availability history.</p>
              </div>
              <NebulaSyncMonitoringHeader nebula={nebula} health={health} />
              <UptimeMonitor
                botStatus={botStatus}
                statusFetchedAt={statusFetchedAt}
                loading={loading}
                sessionToken={sessionToken}
                onRefreshStatus={() => void fetchAll()}
              />
            </div>
          )}

          {activeTab === 'cloud' && (
            <div className="space-y-6">
              <CloudSetupPanel
                botStatus={botStatus}
                health={health}
                onRefresh={() => void fetchAll()}
                onOpenSecrets={() => setActiveTab('credentials')}
              />
              <DiscordEmbedPreview
                botStatus={botStatus}
                health={health}
                onNavigateTab={(tab) => {
                  const map: Record<string, NavTab> = {
                    cloud: 'cloud',
                    overview: 'overview',
                    uptime: 'monitoring',
                    credentials: 'credentials',
                    registry: 'registry',
                    logs: 'logs',
                    'tickets-builder': 'tickets-builder',
                    'tickets-manager': 'tickets-manager',
                  };
                  setActiveTab(map[tab] ?? 'overview');
                }}
              />
            </div>
          )}

          {activeTab === 'credentials' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Secrets &amp; Operator Access</h1>
                <p className="mt-1 text-sm text-[#A1AABD]">
                  Unlock operator sessions, connect the Discord bot runtime, and deploy slash commands.
                </p>
              </div>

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
                    entryCount: 0,
                    baseCount: 0,
                    commandCount: 0,
                    moduleCount: 0,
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

              <section className="nebula-surface rounded-xl overflow-hidden">
                <div className="p-5 border-b border-[#252D40]">
                  <h2 className="text-base font-semibold text-[#F8FAFC]">Environment Variables Reference</h2>
                  <p className="mt-1 text-xs text-[#A1AABD]">
                    Configure these secrets on the host runtime so credentials remain strictly server-side.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#252D40]">
                        <th className="py-2.5 px-4">Key</th>
                        <th className="py-2.5 px-4">Requirement</th>
                        <th className="py-2.5 px-4">Purpose</th>
                        <th className="py-2.5 px-4 text-right">Copy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252D40] text-xs">
                      {SECRET_KEYS.map((item) => (
                        <tr key={item.key}>
                          <td className="py-2.5 px-4 font-mono font-medium text-[#F8FAFC] whitespace-nowrap">{item.key}</td>
                          <td className="py-2.5 px-4 text-[#A1AABD] whitespace-nowrap">{item.required}</td>
                          <td className="py-2.5 px-4 text-[#A1AABD]">{item.purpose}</td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => copyKeyName(item.key)}
                              aria-label={`Copy ${item.key}`}
                              className="inline-flex items-center gap-1 rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-2.5 py-1 text-xs text-[#F8FAFC] transition-colors"
                            >
                              {copiedKey === item.key ? (
                                <>
                                  <Check className="w-3 h-3 text-[#22C55E]" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-[#A1AABD]" aria-hidden="true" />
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
            </div>
          )}

          {activeTab === 'tickets-builder' && <TicketBuilderPanel botStatus={botStatus} sessionToken={sessionToken} />}
          {activeTab === 'tickets-manager' && <TicketManagerPanel sessionToken={sessionToken} />}
          {activeTab === 'registry' && <RegistryExplorer catalog={catalog} />}
          {activeTab === 'logs' && (
            <LogsAndAudit
              sessionToken={sessionToken}
              logs={botStatus?.logs ?? []}
              onRefreshStatus={() => void fetchAll()}
            />
          )}
        </main>

        <footer className="px-6 py-3.5 border-t border-[#252D40] bg-[#0B0E18] text-xs text-[#A1AABD] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-3.5 h-3.5 text-[#8B5CF6]" aria-hidden="true" />
            <span>NEBULA Infrastructure &amp; Eclipse Control Plane</span>
          </div>
          <span className="font-mono tabular-nums text-[11px]">
            {botStatus
              ? `${botStatus.moduleCount} modules · ${botStatus.commandCount} commands · ${botStatus.guildCount} guilds`
              : 'Loading runtime metadata…'}
          </span>
        </footer>
      </div>
    </div>
  );
}
