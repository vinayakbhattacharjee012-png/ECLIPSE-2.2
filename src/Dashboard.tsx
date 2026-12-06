import { useEffect, useState } from 'react';
import { Analytics, Logs } from './DashboardInsights';
import { Giveaways, Jail, Leveling, Quarantine, Shield, card as darkCard, type Meta } from './DashboardModules';
import { EIcon } from './components/EIcon';
import GiveawaysPolished from './components/GiveawaysPolished';
import InvitesPanel from './components/InvitesPanel';
import CommunityPanel from './components/CommunityPanel';
import { CaseManagement, EventCenter } from './components/EventsCases';
import { AiModCenter, ControlCenter, InsightsPanel, SuspiciousPanel } from './components/AdminPanels';
import MessageTrackerPanel from './components/MessageTrackerPanel';
import HoneypotPanel from './components/HoneypotPanel';
import { TicketBuilderPanel } from './components/TicketBuilderPanel';
import { TicketManagerPanel } from './components/TicketManagerPanel';

interface Me {
  configured: boolean;
  user: { id: string; name: string; avatar: string | null } | null;
}

interface G {
  id: string;
  name: string;
  icon: string | null;
  members: number;
}

interface S {
  guild: G;
  rank: { tier: number; owner: boolean; security: boolean };
  prefix: string;
  antinuke: { on: boolean; beast: boolean; recovery: boolean; autoLock: boolean; autoRestore: boolean; punish: string; whitelisted: number };
  antiraid: { on: boolean; active: boolean };
  automod: Record<string, boolean>;
  backups: { hours: number; snapshots: number; latest: number | null; dmMe: boolean };
  incidents: { ts: number; guard: string; by: string; note: string }[];
  counts: { autoresponders: number; tags: number };
}

let csrf = '';

const api = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-eclipse-dash': '1', 'x-eclipse-csrf': csrf, ...(init?.headers ?? {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

const card = darkCard;

type NavTab =
  | 'overview'
  | 'analytics'
  | 'logs'
  | 'shield'
  | 'antiraid'
  | 'access'
  | 'moderation'
  | 'verification'
  | 'giveaways'
  | 'invites'
  | 'control'
  | 'cases'
  | 'aimod'
  | 'suspicious'
  | 'reports'
  | 'engage'
  | 'onboarding'
  | 'events'
  | 'polls'
  | 'recruitment'
  | 'messagetracker'
  | 'tickets-builder'
  | 'tickets-manager'
  | 'honeypot'
  | 'leveling'
  | 'jail'
  | 'quarantine';

const CATEGORIES = [
  { name: 'Overview', icon: 'settings', items: [{ label: 'Control Center', id: 'control' }] },
  { name: 'Moderation', icon: 'gavel', items: [{ label: 'Moderation Tools', id: 'moderation' }, { label: 'Case Management', id: 'cases' }, { label: 'Jail System', id: 'jail' }, { label: 'Quarantine', id: 'quarantine' }, { label: 'Mod & Audit Logs', id: 'logs' }] },
  { name: 'AI Intelligence', icon: 'bot', items: [{ label: 'AI Moderation Center', id: 'aimod' }, { label: 'Suspicious Activity', id: 'suspicious' }] },
  { name: 'Tickets', icon: 'archive', items: [{ label: 'Ticket Panel Builder', id: 'tickets-builder' }, { label: 'Manage Tickets', id: 'tickets-manager' }] },
  { name: 'Reports', icon: 'logs', items: [{ label: 'Moderation Reports', id: 'reports' }] },
  { name: 'Member Engagement', icon: 'star', items: [{ label: 'Quests & Achievements', id: 'engage' }, { label: 'Onboarding', id: 'onboarding' }, { label: 'XP & Leaderboards', id: 'leveling' }, { label: 'Giveaways', id: 'giveaways' }, { label: 'Invites Tracker', id: 'invites' }, { label: 'Message Activity', id: 'messagetracker' }] },
  { name: 'Events', icon: 'gift', items: [{ label: 'Events', id: 'events' }, { label: 'Polls', id: 'polls' }] },
  { name: 'Staff Management', icon: 'lock', items: [{ label: 'Recruitment', id: 'recruitment' }, { label: 'Anti-Nuke & Command Access', id: 'shield' }] },
  { name: 'Analytics', icon: 'logs', items: [{ label: 'Server Analytics', id: 'analytics' }] },
  { name: 'Automation', icon: 'shield', items: [{ label: 'Anti-Raid', id: 'antiraid' }, { label: 'Honeypot Shield', id: 'honeypot' }, { label: 'Verification Gate', id: 'verification' }] },
  { name: 'System Settings', icon: 'settings', items: [{ label: 'Server Settings & Prefix', id: 'overview' }] },
];

const ServerIcon = ({ g, size = 'w-9 h-9' }: { g: G; size?: string }) =>
  g.icon ? (
    <img src={g.icon} alt="" className={`${size} rounded-xl object-cover border border-[#292929]`} />
  ) : (
    <div className={`${size} rounded-xl bg-violet-600/20 border border-violet-500/30 text-violet-300 grid place-items-center font-bold text-xs`}>
      {g.name.slice(0, 1)}
    </div>
  );

function Toggle({ label, hint, on, disabled, lock, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; lock?: string; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-[#292929] last:border-0">
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="text-xs text-[#A1A1AA] mt-0.5">{disabled && lock ? `🔒 ${lock}` : hint}</div>
      </div>
      <button
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-violet-500/50 ${
          on ? 'bg-violet-600' : 'bg-[#292929]'
        }`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all shadow-md ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

export function Dashboard() {
  const [me, setMe] = useState<Me | null>(null);
  const [guilds, setGuilds] = useState<G[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [s, setS] = useState<S | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [prefix, setPrefix] = useState('');
  const [tab, setTab] = useState<NavTab>('control');
  const [meta, setMeta] = useState<Meta | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({ Overview: true });

  const loginError = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('error');

  useEffect(() => {
    api('/api/dash/me')
      .then((d) => {
        setMe(d);
        if (d.csrf) csrf = d.csrf;
        if (d.user) {
          api('/api/dash/guilds')
            .then((g) => setGuilds(g.guilds))
            .catch((e) => setErr(e.message));
        }
      })
      .catch((e) => setErr(e.message));
  }, []);

  useEffect(() => {
    if (!sel) {
      setS(null);
      setMeta(null);
      return;
    }
    setBusy(true);
    setErr('');
    Promise.all([
      api(`/api/dash/guild/${sel}`).catch((e) => {
        setErr(e.message);
        return null;
      }),
      api(`/api/dash/guild/${sel}/meta`).catch(() => null),
    ]).then(([st, mt]) => {
      if (st) {
        setS(st);
        setPrefix(st.prefix);
      }
      if (mt) setMeta(mt);
      setBusy(false);
    });
  }, [sel]);

  const save = async (patch: any) => {
    if (!sel || !s) return;
    setBusy(true);
    try {
      const next = await api(`/api/dash/guild/${sel}`, { method: 'PATCH', body: JSON.stringify(patch) });
      setS(next);
      setPrefix(next.prefix);
      setErr('');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const banner = err && (
    <div role="alert" className="mb-6 rounded-2xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-300 flex items-center gap-3">
      <EIcon n="warning" size={18} />
      <span>{err}</span>
    </div>
  );

  if (loginError) {
    return (
      <div className="min-h-screen bg-[#080810] text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#121220] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-red-500/20 text-red-400">
            <EIcon n="warning" size={24} />
          </div>
          <h1 className="text-xl font-bold text-white mb-2">Authentication Failed</h1>
          <p className="text-sm text-[#9292A8] mb-6">Unable to authenticate with Discord. Please ensure your session is valid and try again.</p>
          <a href="/#/dashboard" className="rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500 transition-all">
            Return to Dashboard
          </a>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="min-h-screen bg-[#080810] text-white flex items-center justify-center">
        <div className="flex items-center gap-3 text-[#9292A8] font-mono text-sm">
          <div className="h-4 w-4 rounded-full border-2 border-[#8B5CF6] border-t-transparent animate-spin" />
          Loading ECLIPSE 3.0 Enterprise Dashboard...
        </div>
      </div>
    );
  }

  if (!me.user) {
    return (
      <div className="min-h-screen bg-[#080810] text-white flex flex-col justify-center items-center p-6">
        <div className="w-full max-w-lg rounded-3xl border border-white/[0.08] bg-[#121220] p-10 text-center shadow-2xl relative overflow-hidden">
          <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 h-64 w-64 rounded-full bg-[#8B5CF6]/10 blur-3xl pointer-events-none" />
          <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-[#8B5CF6]/20 border border-[#8B5CF6]/30 text-[#A78BFA] shadow-xl">
            <EIcon n="shield" size={32} />
          </div>
          <h1 className="text-2xl font-bold text-white mb-3">ECLIPSE 3.0 Control Centre</h1>
          <p className="text-sm text-[#9292A8] mb-8 leading-relaxed">
            Enterprise Discord bot management ecosystem. Log in with your Discord account to secure your servers with Anti-Nuke, automated moderation, and real-time security analytics.
          </p>
          <a
            href="/api/dash/login"
            className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#8B5CF6] px-6 py-3 text-sm font-medium text-white hover:bg-violet-500 transition-all shadow-xl shadow-violet-600/30"
          >
            <span>Authenticate with Discord</span>
          </a>
        </div>
      </div>
    );
  }

  if (!sel) {
    return (
      <div className="min-h-screen bg-[#080810] text-white flex flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.08] bg-[#080810]/90 px-6 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#8B5CF6]/20 border border-[#8B5CF6]/30 text-[#A78BFA]">
              <EIcon n="shield" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white tracking-tight">ECLIPSE</span>
                <span className="rounded-md bg-[#8B5CF6]/10 border border-[#8B5CF6]/20 px-1.5 py-0.5 font-mono text-[10px] text-[#A78BFA]">3.0</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#121220] py-1.5 pl-2 pr-3">
              {me.user.avatar ? (
                <img src={me.user.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : (
                <div className="h-6 w-6 rounded-full bg-[#8B5CF6]/30 text-[#A78BFA] grid place-items-center text-xs font-bold">
                  {me.user.name.slice(0, 1)}
                </div>
              )}
              <span className="text-sm font-medium text-slate-200">{me.user.name}</span>
              <button
                onClick={() => api('/api/dash/logout', { method: 'POST' }).then(() => window.location.reload())}
                className="ml-2 text-xs text-[#9292A8] hover:text-red-400 transition-colors"
              >
                Sign out
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12">
          {banner}
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-white tracking-tight">Select Discord Server</h1>
            <p className="mt-1 text-sm text-[#9292A8]">Choose a server where you are the owner or have Manage Server permissions.</p>
            <div className="mt-6 max-w-md">
              <input
                type="text"
                placeholder="Search servers..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-white/[0.08] bg-[#121220] px-4 py-2.5 text-sm text-white placeholder-[#9292A8] focus:border-[#8B5CF6] focus:outline-none"
              />
            </div>
          </div>

          {!guilds ? (
            <div className="flex items-center gap-3 text-[#9292A8] font-mono text-sm py-12">
              <div className="h-4 w-4 rounded-full border-2 border-[#8B5CF6] border-t-transparent animate-spin" />
              Loading servers...
            </div>
          ) : !guilds.length ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#121220] p-12 text-center">
              <p className="text-[#9292A8] mb-4">No servers found where you have management permissions and Eclipse is present.</p>
              <a
                href="https://discord.com/oauth2/authorize?client_id=123456789012345678&permissions=8&scope=bot%20applications.commands"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500"
              >
                Add Eclipse to Server
              </a>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {guilds
                .filter((g) => !searchQuery || g.name.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setSel(g.id)}
                    className="group rounded-2xl border border-white/[0.08] bg-[#121220] p-5 text-left hover:border-[#8B5CF6]/50 hover:bg-[#191929] transition-all flex items-center gap-4 shadow-lg"
                  >
                    <ServerIcon g={g} size="w-12 h-12" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-white truncate group-hover:text-[#A78BFA]">{g.name}</div>
                      <div className="text-xs text-[#9292A8] mt-0.5">{g.members.toLocaleString()} members</div>
                    </div>
                    <span className="text-[#A78BFA] font-medium text-sm group-hover:translate-x-1 transition-transform">→</span>
                  </button>
                ))}
            </div>
          )}
        </main>
      </div>
    );
  }

  if (!s || busy) {
    return (
      <div className="min-h-screen bg-[#080810] text-white flex flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.08] bg-[#080810]/90 px-6 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#8B5CF6]/20 border border-[#8B5CF6]/30 text-[#A78BFA]">
              <EIcon n="shield" size={20} />
            </div>
            <span className="font-semibold text-white">ECLIPSE 3.0</span>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-[#9292A8] font-mono text-sm">
            <div className="h-4 w-4 rounded-full border-2 border-[#8B5CF6] border-t-transparent animate-spin" />
            Loading server environment & security modules...
          </div>
        </main>
      </div>
    );
  }

  const a = s.antinuke;
  const secLock = 'Owner or Extra Owner only';
  const ownLock = 'Server owner only';
  const pct = Object.values(s.automod).filter(Boolean).length;

  return (
    <div className="min-h-screen bg-[#080810] text-white flex flex-col selection:bg-[#8B5CF6] selection:text-white">
      {/* Top Header */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.08] bg-[#080810]/90 px-6 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.08] bg-[#121220] text-[#9292A8] hover:text-white transition-colors lg:hidden"
          >
            ☰
          </button>
          
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#8B5CF6]/20 border border-[#8B5CF6]/30 text-[#A78BFA] shadow-sm">
              <EIcon n="shield" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white tracking-tight">ECLIPSE</span>
                <span className="rounded-md bg-[#8B5CF6]/10 border border-[#8B5CF6]/20 px-1.5 py-0.5 font-mono text-[10px] text-[#A78BFA]">3.0</span>
              </div>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 pl-4 border-l border-white/[0.08]">
            <ServerIcon g={s.guild} size="w-6 h-6" />
            <span className="text-sm font-medium text-slate-200">{s.guild.name}</span>
            <span className="text-xs text-[#9292A8] font-mono">({s.guild.members.toLocaleString()} members)</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative">
            <button
              onClick={() => setNotificationsOpen(!notificationsOpen)}
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.08] bg-[#121220] text-[#9292A8] hover:bg-[#191929] transition-colors"
              title="Notifications"
            >
              <EIcon n="info" size={16} />
            </button>
            {notificationsOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/[0.08] bg-[#121220] p-4 shadow-2xl text-xs text-[#9292A8]">
                <div className="font-semibold text-white mb-2 flex items-center justify-between">
                  <span>Security & System Feed</span>
                  <span className="text-[#A78BFA] font-mono text-[10px]">Live</span>
                </div>
                <p className="text-[#9292A8] mb-3">All systems operational. Anti-nuke shield fully active across registered servers.</p>
                <div className="border-t border-white/[0.08] pt-2 text-right">
                  <button onClick={() => setNotificationsOpen(false)} className="text-[#A78BFA] hover:underline">Close</button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#121220] py-1.5 pl-2 pr-3">
            {me.user.avatar ? (
              <img src={me.user.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : (
              <div className="h-6 w-6 rounded-full bg-[#8B5CF6]/30 text-[#A78BFA] grid place-items-center text-xs font-bold">
                {me.user.name.slice(0, 1)}
              </div>
            )}
            <span className="text-sm font-medium text-slate-200">{me.user.name}</span>
            <button
              onClick={() => api('/api/dash/logout', { method: 'POST' }).then(() => window.location.reload())}
              className="ml-2 text-xs text-[#9292A8] hover:text-red-400 transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout with Sidebar */}
      <div className="flex-1 flex">
        {/* Sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-20 w-64 border-r border-white/[0.08] bg-[#0D0D18] pt-16 lg:static lg:block transition-transform overflow-y-auto ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="p-4">
            <button
              onClick={() => {
                setSel(null);
                setS(null);
              }}
              className="w-full mb-6 rounded-xl border border-white/[0.08] bg-[#121220] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#191929] flex items-center justify-between"
            >
              <span className="truncate">{s.guild.name}</span>
              <span className="text-[#A78BFA]">Switch ↕</span>
            </button>

            {/* Expandable Categories Navigation */}
            <div className="space-y-3">
              {CATEGORIES.map((cat) => {
                const isOpen = openCats[cat.name] ?? false;
                return (
                  <div key={cat.name} className="rounded-xl border border-white/[0.06] bg-[#121220]/40 overflow-hidden">
                    <button
                      onClick={() => setOpenCats((prev) => ({ ...prev, [cat.name]: !isOpen }))}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <EIcon n={cat.icon as any} size={14} />
                        <span>{cat.name}</span>
                      </div>
                      <span className="text-slate-500 font-mono">{isOpen ? '▲' : '▼'}</span>
                    </button>
                    {isOpen && (
                      <div className="px-2 pb-2 space-y-1 border-t border-white/[0.06] pt-1">
                        {cat.items.map((item, idx) => {
                          const active = tab === item.id;
                          return (
                            <button
                              key={`${item.id}-${idx}`}
                              onClick={() => { setTab(item.id as NavTab); setSidebarOpen(false); }}
                              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                                active ? 'bg-[#8B5CF6] text-white shadow-md shadow-violet-600/20 font-semibold' : 'text-[#9292A8] hover:bg-white/[0.06] hover:text-white'
                              }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[#A78BFA]/50" />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Content Area */}
        <main className="flex-1 min-w-0 px-6 py-8 max-w-7xl mx-auto">
          {banner}

          {/* Panel Views */}
          {tab === 'analytics' && <Analytics gid={sel} api={api} onError={setErr} />}
          {tab === 'logs' && <Logs gid={sel} api={api} onError={setErr} />}
          {tab === 'shield' && <Shield gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'giveaways' && <GiveawaysPolished gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'control' && <ControlCenter gid={sel} api={api} onError={setErr} go={(t) => setTab(t as NavTab)} />}
          {tab === 'aimod' && <AiModCenter gid={sel} api={api} onError={setErr} />}
          {tab === 'suspicious' && <SuspiciousPanel gid={sel} api={api} onError={setErr} />}
          {(tab === 'reports' || tab === 'engage' || tab === 'onboarding') && <InsightsPanel gid={sel} api={api} onError={setErr} view={tab} />}
          {tab === 'cases' && <CaseManagement gid={sel} api={api} onError={setErr} />}
          {tab === 'events' && <EventCenter gid={sel} api={api} onError={setErr} />}
          {(tab === 'polls' || tab === 'recruitment') && <CommunityPanel gid={sel} api={api} onError={setErr} view={tab} />}
          {tab === 'invites' && <InvitesPanel gid={sel} api={api} meta={meta} onError={setErr} />}
          {tab === 'messagetracker' && <MessageTrackerPanel gid={sel} api={api} meta={meta} onError={setErr} />}
          {tab === 'honeypot' && <HoneypotPanel gid={sel} api={api} meta={meta} onError={setErr} />}
          {tab === 'tickets-builder' && <TicketBuilderPanel botStatus={null} sessionToken={null} />}
          {tab === 'tickets-manager' && <TicketManagerPanel sessionToken={null} />}
          {tab === 'leveling' && <Leveling gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'jail' && <Jail gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'quarantine' && <Quarantine gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} server={s.guild.name} />}

          {tab === 'antiraid' && (
            <div className="space-y-6">
              <div className="rounded-3xl border border-white/[0.08] bg-[#121220] p-6 shadow-xl">
                <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                  <EIcon n="lock" size={18} /> Anti-Raid Protection
                </h2>
                <p className="text-sm text-[#9292A8] mb-6">Configure automated join surge detection and account age restrictions to protect your community.</p>
                <Toggle label="Anti-Raid Shield" hint="Detect and mitigate join floods and automated raid bots" on={s.antiraid.on} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antiraid: { on: v } })} />
              </div>
            </div>
          )}

          {tab === 'moderation' && (
            <div className="space-y-6">
              <div className="rounded-3xl border border-white/[0.08] bg-[#121220] p-6 shadow-xl">
                <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                  <EIcon n="gavel" size={18} /> Moderation Center
                </h2>
                <p className="text-sm text-[#9292A8] mb-6">Manage automated moderation filters, warnings, and infraction thresholds.</p>
                <div className="space-y-3">
                  {Object.entries(s.automod).map(([k, v]) => (
                    <Toggle key={k} label={k[0].toUpperCase() + k.slice(1)} hint={`Filter rule for ${k}`} on={v} onChange={(x) => save({ automod: { [k]: x } })} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'verification' && (
            <div className="space-y-6">
              <div className="rounded-3xl border border-white/[0.08] bg-[#121220] p-6 shadow-xl">
                <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                  <EIcon n="approved" size={18} /> Verification Gate
                </h2>
                <p className="text-sm text-[#9292A8] mb-6">Configure member verification challenges before access is granted to server channels.</p>
                <div className="rounded-2xl border border-white/[0.08] bg-[#191929] p-6">
                  <div className="text-xs font-mono text-[#A78BFA] mb-1">Discord Message Preview</div>
                  <div className="rounded-xl bg-[#080810] border border-white/[0.08] p-4 text-sm text-slate-200">
                    <div className="font-bold text-white mb-1">🛡️ Server Verification Required</div>
                    <p className="text-xs text-[#9292A8]">Click the button below to verify your account and unlock server channels.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-3xl border border-white/[0.08] bg-[#121220] p-8 shadow-xl relative overflow-hidden">
                <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 h-64 w-64 rounded-full bg-[#8B5CF6]/10 blur-3xl pointer-events-none" />
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 mb-3">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Server Connected &amp; Protected
                    </div>
                    <h1 className="text-3xl font-extrabold text-white tracking-tight">
                      Welcome to ECLIPSE 3.0
                    </h1>
                    <p className="mt-2 text-sm text-[#9292A8] max-w-xl">
                      Managing <span className="text-white font-semibold">{s.guild.name}</span> with enterprise-grade anti-nuke shielding, automated moderation, tickets, and real-time security analytics.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setTab('shield')}
                      className="px-5 py-2.5 text-xs font-semibold text-white bg-[#8B5CF6] hover:bg-violet-500 rounded-xl transition-all shadow-lg shadow-violet-600/30"
                    >
                      Configure Anti-Nuke
                    </button>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs text-[#9292A8]">Total Members</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{s.guild.members.toLocaleString()}</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs text-[#9292A8]">Anti-Nuke Shield</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">{a.on ? 'Active' : 'Disabled'}</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs text-[#9292A8]">Active AutoMod Filters</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-violet-400 tabular-nums">{pct} Rules</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs text-[#9292A8]">Command Prefix</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">{prefix}</div>
                  </div>
                </div>
              </div>

              {/* Quick Settings Card */}
              <div className="rounded-3xl border border-white/[0.08] bg-[#121220] p-6 shadow-xl">
                <h3 className="text-base font-bold text-white mb-4">Core Server Prefix &amp; Settings</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#9292A8] mb-1.5">Prefix Command Character</label>
                    <div className="flex gap-3 max-w-xs">
                      <input
                        type="text"
                        value={prefix}
                        onChange={(e) => setPrefix(e.target.value)}
                        className="w-full rounded-xl border border-white/[0.08] bg-[#080810] px-3.5 py-2 text-sm text-white focus:border-[#8B5CF6] focus:outline-none"
                      />
                      <button
                        onClick={() => save({ prefix })}
                        disabled={busy}
                        className="px-4 py-2 bg-[#8B5CF6] hover:bg-violet-500 text-white rounded-xl text-xs font-medium transition-all"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
