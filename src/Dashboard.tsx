import { TicketOps } from './components/TicketOps';
import { AutomationStudio } from './components/AutomationStudio';
import { DoomsdayPanel } from './components/DoomsdayPanel';
import { Palette } from './components/Palette';
import { ToastHost, toast } from './components/Toast';
import { useEffect, useState } from 'react';
import { Analytics, Logs } from './DashboardInsights';
import { Giveaways, Jail, Leveling, Quarantine, Shield, card as darkCard, type Meta } from './DashboardModules';
import { EIcon } from './components/EIcon';
import GiveawaysPolished from './components/GiveawaysPolished';
import SetupWizard from './components/SetupWizard';
import ModerationCenter from './components/ModerationCenter';
import InvitesPanel from './components/InvitesPanel';
import CommunityPanel from './components/CommunityPanel';
import { CaseManagement, EventCenter } from './components/EventsCases';
import { AiModCenter, ControlCenter, InsightsPanel, SuspiciousPanel } from './components/AdminPanels';
import MessageTrackerPanel from './components/MessageTrackerPanel';
import HoneypotPanel from './components/HoneypotPanel';
import { TicketBuilderPanel } from './components/TicketBuilderPanel';
import { TicketManagerPanel } from './components/TicketManagerPanel';
import { SecurityCommandCenter } from './components/security5/SecurityCommandCenter';
import { Progression2Suite } from './components/nebula2/Progression2Suite';
import { Moderation2Suite } from './components/nebula2/Moderation2Suite';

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
  | 'quarantine'
  | 'doomsday'
  | 'secoverview'
  | 'ticketops'
  | 'automation'
  | 'setup'
  | 'modcenter'
  | 'automod5'
  | 'antinuke5'
  | 'prog2'
  | 'economy2'
  | 'welcome2'
  | 'mod2';

const CATEGORIES = [
  { name: 'Overview', icon: 'settings', items: [{ label: 'Control Center', id: 'control' }, { label: 'Auto Setup', id: 'setup' }, { label: 'Server Analytics', id: 'analytics' }, { label: 'Message Activity', id: 'messagetracker' }] },
  { name: 'Security 5.0', icon: 'shield', items: [{ label: 'Security Command Center', id: 'secoverview' }, { label: 'Auto Moderation 5.0', id: 'automod5' }, { label: 'Anti-Nuke 5.0', id: 'antinuke5' }] },
  { name: 'Community', icon: 'star', items: [{ label: 'Leveling & Economy 2.0', id: 'prog2' }, { label: 'Nebula Coins & Shop', id: 'economy2' }, { label: 'Welcome & Rank Studio', id: 'welcome2' }, { label: 'Onboarding', id: 'onboarding' }, { label: 'Verification Gate', id: 'verification' }, { label: 'XP & Leaderboards (Legacy)', id: 'leveling' }, { label: 'Quests & Achievements', id: 'engage' }, { label: 'Invites Tracker', id: 'invites' }] },
  { name: 'Moderation', icon: 'gavel', items: [{ label: 'Moderation 2.0', id: 'mod2' }, { label: 'Moderation Center', id: 'modcenter' }, { label: 'Moderation Filters', id: 'moderation' }, { label: 'Case Management', id: 'cases' }, { label: 'AI Moderation Center', id: 'aimod' }, { label: 'Suspicious Activity', id: 'suspicious' }, { label: 'Moderation Reports', id: 'reports' }, { label: 'Jail System', id: 'jail' }, { label: 'Quarantine', id: 'quarantine' }, { label: 'Mod & Audit Logs', id: 'logs' }] },
  { name: 'Tickets & Support', icon: 'archive', items: [{ label: 'Ticket Operations', id: 'ticketops' }, { label: 'Manage Tickets', id: 'tickets-manager' }, { label: 'Ticket Panel Builder', id: 'tickets-builder' }] },
  { name: 'Automation', icon: 'settings', items: [{ label: 'Automation Studio', id: 'automation' }] },
  { name: 'Staff', icon: 'lock', items: [{ label: 'Recruitment', id: 'recruitment' }, { label: 'Legacy Shield & Access', id: 'shield' }] },
  { name: 'Events & Engagement', icon: 'gift', items: [{ label: 'Events', id: 'events' }, { label: 'Polls', id: 'polls' }, { label: 'Giveaways', id: 'giveaways' }] },
  { name: 'Protection', icon: 'shield', items: [{ label: 'Anti-Raid', id: 'antiraid' }, { label: 'Honeypot Shield', id: 'honeypot' }, { label: 'Doomsday Control Center', id: 'doomsday' }] },
  { name: 'Server Tools', icon: 'settings', items: [{ label: 'Server Settings & Prefix', id: 'overview' }] },
];

const ServerIcon = ({ g, size = 'w-9 h-9' }: { g: G; size?: string }) =>
  g.icon ? (
    <img src={g.icon} alt="" className={`${size} rounded-xl object-cover border `} />
  ) : (
    <div className={`${size} rounded-xl bg-violet-600/20 border border-violet-500/30 text-violet-300 grid place-items-center font-bold text-xs`}>
      {g.name.slice(0, 1)}
    </div>
  );

function Toggle({ label, hint, on, disabled, lock, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; lock?: string; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b  last:border-0">
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="text-xs  mt-0.5">{disabled && lock ? `🔒 ${lock}` : hint}</div>
      </div>
      <button
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-violet-500/50 ${
          on ? 'bg-violet-600' : ''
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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [railed, setRailed] = useState(() => { try { return localStorage.getItem('eclipse.rail') === '1'; } catch { return false; } });
  const [navQ, setNavQ] = useState('');
  const [pal, setPal] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPal((v) => !v); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  useEffect(() => { if (err) toast('err', err); }, [err]);
  const [attn, setAttn] = useState<any>(null);
  useEffect(() => { try { localStorage.setItem('eclipse.rail', railed ? '1' : '0'); } catch { /* optional */ } }, [railed]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSidebarOpen(false); setNotificationsOpen(false); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  useEffect(() => { if (notificationsOpen && sel) { setAttn(null); api(`/api/dash/guild/${sel}/control`).then(setAttn).catch(() => setAttn({ error: true })); } }, [notificationsOpen, sel]);
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({ Overview: true, 'Security 5.0': true });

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
      <div className="min-h-screen bg-[var(--ecl-bg)] text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[var(--ecl-panel)] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-red-500/20 text-red-400">
            <EIcon n="warning" size={24} />
          </div>
          <h1 className="text-xl font-bold text-white mb-2">Authentication Failed</h1>
          <p className="text-sm  mb-6">Unable to authenticate with Discord. Please ensure your session is valid and try again.</p>
          <a href="/#/dashboard" className="rounded-xl bg-[var(--ecl-accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500 transition-all">
            Return to Dashboard
          </a>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="min-h-screen bg-[var(--nebula-bg)] text-[var(--nebula-text)] flex items-center justify-center">
        <div className="flex items-center gap-3 font-mono text-sm text-[var(--nebula-text-muted)]">
          <div className="h-4 w-4 rounded-full border-2 border-[var(--nebula-primary)] border-t-transparent animate-spin" />
          Loading NEBULA Guild Control Plane…
        </div>
      </div>
    );
  }

  if (!me.user) {
    return (
      <div className="min-h-screen bg-[var(--nebula-bg)] text-[var(--nebula-text)] flex flex-col justify-center items-center p-6">
        <div className="w-full max-w-lg rounded-2xl border border-[var(--nebula-border)] bg-[var(--nebula-surface)] p-9 text-center relative overflow-hidden">
          <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-xl bg-[var(--nebula-primary)]/15 border border-[var(--nebula-primary)]/30">
            <EIcon n="shield" size={28} />
          </div>
          <h1 className="text-2xl font-bold text-white mb-2.5 tracking-tight">NEBULA Guild Dashboard</h1>
          <p className="text-sm text-[var(--nebula-text-muted)] mb-7 leading-relaxed">
            Sign in with your Discord account to manage Anti-Nuke protection, moderation, ticketing, giveaways, and server audit logs.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href="/api/dash/login"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--nebula-primary)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#7C3AED] transition-colors"
            >
              <span>Authenticate with Discord</span>
            </a>
            <a
              href="#/"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--nebula-border)] bg-[var(--nebula-surface-2)] px-4 py-2.5 text-sm font-medium text-[var(--nebula-text-muted)] hover:text-white transition-colors"
            >
              Operator Console
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!sel) {
    return (
      <div className="min-h-screen bg-[var(--nebula-bg)] text-[var(--nebula-text)] flex flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--nebula-border)] bg-[var(--nebula-bg)]/95 px-6 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--nebula-primary)]/15 border border-[var(--nebula-primary)]/30">
              <EIcon n="shield" size={18} />
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-white tracking-tight">NEBULA</span>
              <span className="rounded bg-[var(--nebula-surface-2)] border border-[var(--nebula-border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--nebula-text-muted)]">GUILD</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="#/"
              className="rounded-lg border border-[var(--nebula-border)] bg-[var(--nebula-surface)] px-3 py-1.5 text-xs font-medium text-[var(--nebula-text-muted)] hover:text-white transition-colors"
            >
              Operator Console
            </a>
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--nebula-border)] bg-[var(--nebula-surface)] py-1.5 pl-2 pr-3">
              {me.user.avatar ? (
                <img src={me.user.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : (
                <div className="h-6 w-6 rounded-full bg-[var(--nebula-primary)]/25 grid place-items-center text-xs font-bold">
                  {me.user.name.slice(0, 1)}
                </div>
              )}
              <span className="text-sm font-medium text-slate-200">{me.user.name}</span>
              <button
                onClick={() => api('/api/dash/logout', { method: 'POST' }).then(() => window.location.reload())}
                className="ml-2 text-xs text-[var(--nebula-text-muted)] hover:text-red-400 transition-colors"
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
            <p className="mt-1 text-sm ">Choose a server where you are the owner or have Manage Server permissions.</p>
            <div className="mt-6 max-w-md">
              <input
                type="text"
                placeholder="Search servers..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)] px-4 py-2.5 text-sm text-white  focus:border-[var(--ecl-accent)] focus:outline-none"
              />
            </div>
          </div>

          {!guilds ? (
            <div className="flex items-center gap-3  font-mono text-sm py-12">
              <div className="h-4 w-4 rounded-full border-2 border-[var(--ecl-accent)] border-t-transparent animate-spin" />
              Loading servers...
            </div>
          ) : !guilds.length ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[var(--ecl-panel)] p-12 text-center">
              <p className=" mb-4">No servers found where you have management permissions and Eclipse is present.</p>
              <a
                href="https://discord.com/oauth2/authorize?client_id=123456789012345678&permissions=8&scope=bot%20applications.commands"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--ecl-accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500"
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
                    className="group rounded-2xl border border-white/[0.08] bg-[var(--ecl-panel)] p-5 text-left hover:border-[var(--ecl-accent)]/50 hover:bg-[var(--ecl-elevated)] transition-all flex items-center gap-4 shadow-lg"
                  >
                    <ServerIcon g={g} size="w-12 h-12" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-white truncate group-hover:">{g.name}</div>
                      <div className="text-xs  mt-0.5">{g.members.toLocaleString()} members</div>
                    </div>
                    <span className=" font-medium text-sm group-hover:translate-x-1 transition-transform">→</span>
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
      <div className="min-h-screen bg-[var(--ecl-bg)] text-white flex flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.08] bg-[var(--ecl-bg)]/90 px-6 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--ecl-accent)]/20 border border-[var(--ecl-accent)]/30 ">
              <EIcon n="shield" size={20} />
            </div>
            <span className="font-semibold text-white">ECLIPSE 3.0</span>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="flex items-center gap-3  font-mono text-sm">
            <div className="h-4 w-4 rounded-full border-2 border-[var(--ecl-accent)] border-t-transparent animate-spin" />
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
    <div className="min-h-screen bg-[var(--ecl-bg)] text-white flex flex-col selection:bg-[var(--ecl-accent)] selection:text-white">
      <ToastHost />
      <Palette open={pal} onClose={() => setPal(false)} items={[
        ...CATEGORIES.flatMap((c) => c.items.map((i) => ({ id: i.id, label: i.label, hint: c.name, run: () => setTab(i.id as NavTab) }))),
        { id: '_rail', label: 'Collapse / expand sidebar', hint: 'Action', run: () => setRailed((v) => !v) },
        { id: '_switch', label: 'Switch server', hint: 'Action', run: () => { setSel(null); setS(null); } },
      ]} />
      {/* Top Header */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.08] bg-[var(--ecl-bg)]/90 px-6 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button
            onClick={() => (window.matchMedia('(min-width:1024px)').matches ? setRailed(!railed) : setSidebarOpen(!sidebarOpen))}
            aria-label="Toggle navigation" aria-expanded={sidebarOpen || !railed}
            className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)]  hover:text-white transition-colors"
          >
            ☰
          </button>
          
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--ecl-accent)]/20 border border-[var(--ecl-accent)]/30  shadow-sm">
              <EIcon n="shield" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white tracking-tight">ECLIPSE</span>
                <span className="rounded-md bg-[var(--ecl-accent)]/10 border border-[var(--ecl-accent)]/20 px-1.5 py-0.5 font-mono text-[10px] ">3.0</span>
              </div>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 pl-4 border-l border-white/[0.08]">
            <ServerIcon g={s.guild} size="w-6 h-6" />
            <span className="text-sm font-medium text-slate-200">{s.guild.name}</span>
            <span className="text-xs  font-mono">({s.guild.members.toLocaleString()} members)</span>
          </div>
          {(() => { const c = CATEGORIES.find((x) => x.items.some((i) => i.id === tab)), it = c?.items.find((i) => i.id === tab); return it ? <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 border-l border-white/[0.08] pl-4 text-xs  md:flex"><span>{c!.name}</span><span aria-hidden>›</span><span className="font-medium text-white" aria-current="page">{it.label}</span></nav> : null; })()}
        </div>

        <div className="flex items-center gap-4">
          <button onClick={() => setPal(true)} aria-label="Open command palette" className="hidden items-center gap-3 rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)] px-3 py-2 text-xs  transition-colors hover:text-white sm:flex"><span>Search…</span><kbd className="rounded border border-white/10 px-1.5 font-mono text-[10px]">Ctrl K</kbd></button>
          <div className="relative">
            <button
              onClick={() => setNotificationsOpen(!notificationsOpen)}
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)]  hover:bg-[var(--ecl-elevated)] transition-colors"
              title="Notifications"
            >
              <EIcon n="info" size={16} />
            </button>
            {notificationsOpen && (
              <div role="dialog" aria-label="Needs attention" className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/[0.08] bg-[var(--ecl-panel)] p-4 shadow-2xl text-xs ">
                <div className="mb-2 font-semibold text-white">Needs attention</div>
                {!attn ? <p>Loading…</p> : attn.error ? <p className="text-rose-400">Could not load the current counts.</p> : (() => {
                  const rows: [string, number, NavTab][] = [['AI moderation items to review', attn.aiPending, 'aimod'], ['Suspicious accounts', attn.suspiciousOpen, 'suspicious'], ['Pending staff applications', attn.pendingApps, 'recruitment'], ['Open tickets', attn.openTickets, 'tickets-manager']];
                  const hot = rows.filter((r) => r[1] > 0);
                  return hot.length ? <ul className="space-y-1">{hot.map(([l, n, t]) => <li key={t}><button onClick={() => { setTab(t); setNotificationsOpen(false); }} className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-slate-200 hover:bg-white/[0.06]"><span>{l}</span><span className="rounded-md bg-[var(--ecl-accent)]/20 px-1.5 font-mono ">{n}</span></button></li>)}</ul> : <p>Nothing is waiting for review.</p>;
                })()}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)] py-1.5 pl-2 pr-3">
            {me.user.avatar ? (
              <img src={me.user.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : (
              <div className="h-6 w-6 rounded-full bg-[var(--ecl-accent)]/30  grid place-items-center text-xs font-bold">
                {me.user.name.slice(0, 1)}
              </div>
            )}
            <span className="text-sm font-medium text-slate-200">{me.user.name}</span>
            <button
              onClick={() => api('/api/dash/logout', { method: 'POST' }).then(() => window.location.reload())}
              className="ml-2 text-xs  hover:text-red-400 transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout with Sidebar */}
      <div className="flex-1 flex">
        {/* Sidebar */}
        {sidebarOpen && <div className="fixed inset-0 z-10 bg-black/60 lg:hidden" onClick={() => setSidebarOpen(false)} aria-hidden />}
        <aside
          aria-label="Main navigation"
          className={`fixed inset-y-0 left-0 z-20 w-64 border-r border-white/[0.08]  pt-16 transition-[transform,width] duration-200 overflow-y-auto lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:translate-x-0 lg:pt-0 ${railed ? 'lg:w-[68px]' : 'lg:w-64'} ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <div className={`p-3 ${railed ? 'lg:px-2' : 'lg:p-4'}`}>
            <button
              onClick={() => { setSel(null); setS(null); }}
              title="Switch server"
              className="mb-3 flex w-full items-center justify-between rounded-xl border border-white/[0.08] bg-[var(--ecl-panel)] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[var(--ecl-elevated)]"
            >
              <span className={`truncate ${railed ? 'lg:hidden' : ''}`}>{s.guild.name}</span>
              <span className={` ${railed ? 'lg:mx-auto' : ''}`}>{railed ? '⇄' : 'Switch ↕'}</span>
            </button>
            <input
              aria-label="Search pages" value={navQ} onChange={(e) => setNavQ(e.target.value)} placeholder="Search pages"
              className={`mb-3 w-full rounded-xl border border-white/[0.08]  px-3 py-2 text-xs text-white outline-none focus:border-violet-400 ${railed ? 'lg:hidden' : ''}`}
            />
            <div className="space-y-2">
              {navQ.trim() ? (() => {
                const q = navQ.trim().toLowerCase(), hits = CATEGORIES.flatMap((c) => c.items.map((i) => ({ ...i, cat: c.name }))).filter((i) => i.label.toLowerCase().includes(q) || i.cat.toLowerCase().includes(q));
                return hits.length ? hits.map((i) => (
                  <button key={i.id + i.cat} onClick={() => { setTab(i.id as NavTab); setNavQ(''); setSidebarOpen(false); }} className="flex w-full flex-col rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.06]"><span>{i.label}</span><span className="text-[10px] text-slate-500">{i.cat}</span></button>
                )) : <div className="px-2 text-xs text-slate-500">No page matches.</div>;
              })() : CATEGORIES.map((cat) => {
                const holds = cat.items.some((i) => i.id === tab), isOpen = !railed && (openCats[cat.name] ?? holds);
                return (
                  <div key={cat.name} className={railed ? '' : 'overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--ecl-panel)]/40'}>
                    <button
                      onClick={() => { if (railed) { setRailed(false); setOpenCats((p) => ({ ...p, [cat.name]: true })); } else setOpenCats((p) => ({ ...p, [cat.name]: !isOpen })); }}
                      aria-expanded={isOpen} title={cat.name}
                      className={`flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider transition-colors hover:text-white ${holds ? 'text-white' : 'text-slate-400'} ${railed ? 'lg:justify-center lg:rounded-xl lg:px-0 lg:hover:bg-white/[0.06]' : ''}`}
                    >
                      <div className="flex items-center gap-2"><EIcon n={cat.icon as any} size={railed ? 18 : 14} /><span className={railed ? 'lg:hidden' : ''}>{cat.name}</span></div>
                      <span aria-hidden className={`font-mono text-slate-500 ${railed ? 'lg:hidden' : ''}`}>{isOpen ? '▲' : '▼'}</span>
                    </button>
                    {isOpen && (
                      <div className="space-y-1 border-t border-white/[0.06] px-2 pb-2 pt-1">
                        {cat.items.map((item) => {
                          const active = tab === item.id;
                          return (
                            <button
                              key={item.id}
                              aria-current={active ? 'page' : undefined}
                              onClick={() => { setTab(item.id as NavTab); setSidebarOpen(false); }}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${active ? 'bg-[var(--ecl-accent)] font-semibold text-white shadow-md shadow-violet-600/20' : ' hover:bg-white/[0.06] hover:text-white'}`}
                            >
                              <span className="h-1.5 w-1.5 rounded-full /50" />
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
          {tab === 'modcenter' && <ModerationCenter gid={sel} api={api} onError={setErr} />}
          {tab === 'setup' && <SetupWizard gid={sel} api={api} onError={setErr} />}
          {tab === 'automation' && <AutomationStudio gid={sel} api={api} onError={setErr} />}
          {tab === 'ticketops' && <TicketOps gid={sel} api={api} onError={setErr} />}
          {tab === 'secoverview' && (
            <SecurityCommandCenter
              secApi={(sub, init) => api(`/api/dash/guild/${sel}/sec5${sub}`, init)}
              initialSection="center"
              onOpenLegacyShield={() => setTab('shield')}
            />
          )}
          {tab === 'automod5' && (
            <SecurityCommandCenter
              secApi={(sub, init) => api(`/api/dash/guild/${sel}/sec5${sub}`, init)}
              initialSection="automod"
              onOpenLegacyShield={() => setTab('shield')}
            />
          )}
          {tab === 'antinuke5' && (
            <SecurityCommandCenter
              secApi={(sub, init) => api(`/api/dash/guild/${sel}/sec5${sub}`, init)}
              initialSection="antinuke"
              onOpenLegacyShield={() => setTab('shield')}
            />
          )}
          {tab === 'doomsday' && <DoomsdayPanel gid={sel} api={api} onError={setErr} />}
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
          {(tab === 'prog2' || tab === 'economy2' || tab === 'welcome2') && (
            <Progression2Suite
              api={(sub, init) => api(`/api/dash/guild/${sel}/prog2${sub}`, init)}
              guildLabel={s.guild.name}
              initialTab={tab === 'economy2' ? 'economy' : tab === 'welcome2' ? 'welcome' : 'overview'}
            />
          )}
          {tab === 'mod2' && (
            <Moderation2Suite
              api={(sub, init) => api(`/api/dash/guild/${sel}/mod2${sub}`, init)}
              guildLabel={s.guild.name}
            />
          )}
          {tab === 'leveling' && <Leveling gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'jail' && <Jail gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
          {tab === 'quarantine' && <Quarantine gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} server={s.guild.name} />}

          {tab === 'antiraid' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6">
                <h2 className="text-lg font-semibold text-[#F8FAFC] mb-2 flex items-center gap-2">
                  <EIcon n="lock" size={18} /> Anti-Raid Protection
                </h2>
                <p className="text-sm text-[#A1AABD] mb-6">Configure automated join surge detection and account age restrictions to protect your community.</p>
                <Toggle label="Anti-Raid Shield" hint="Detect and mitigate join floods and automated raid bots" on={s.antiraid.on} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antiraid: { on: v } })} />
              </div>
            </div>
          )}

          {tab === 'moderation' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6">
                <h2 className="text-lg font-semibold text-[#F8FAFC] mb-2 flex items-center gap-2">
                  <EIcon n="gavel" size={18} /> Moderation Center
                </h2>
                <p className="text-sm text-[#A1AABD] mb-6">Manage automated moderation filters, warnings, and infraction thresholds.</p>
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
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6">
                <h2 className="text-lg font-semibold text-[#F8FAFC] mb-2 flex items-center gap-2">
                  <EIcon n="approved" size={18} /> Verification Gate
                </h2>
                <p className="text-sm text-[#A1AABD] mb-6">Configure member verification challenges before access is granted to server channels.</p>
                <div className="rounded-xl border border-[#252D40] bg-[#151B2B] p-5">
                  <div className="text-xs font-mono text-[#A1AABD] mb-2">Discord Message Preview</div>
                  <div className="rounded-lg bg-[#080A12] border border-[#252D40] p-4 text-sm text-[#F8FAFC]">
                    <div className="font-semibold text-[#F8FAFC] mb-1">Server Verification Required</div>
                    <p className="text-xs text-[#A1AABD]">Click the button below to verify your account and unlock server channels.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div>
                    <div className="text-xs font-mono font-medium text-[#22C55E] mb-2">
                      CONNECTED · {s.guild.name.toUpperCase()}
                    </div>
                    <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">
                      NEBULA Server Settings &amp; Security
                    </h1>
                    <p className="mt-1.5 text-sm text-[#A1AABD] max-w-xl">
                      Managing <span className="text-[#F8FAFC] font-medium">{s.guild.name}</span> with anti-nuke shielding, automated moderation, tickets, and real-time audit logs.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <a
                      href="#/"
                      className="px-3.5 py-2 text-xs font-medium text-[#F8FAFC] border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] rounded-lg transition-colors whitespace-nowrap"
                    >
                      SQLite Backups &amp; Console
                    </a>
                    <button
                      onClick={() => setTab('shield')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#8B5CF6] hover:bg-[#7C3AED] rounded-lg transition-colors whitespace-nowrap"
                    >
                      Configure Anti-Nuke
                    </button>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs ">Total Members</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{s.guild.members.toLocaleString()}</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs ">Anti-Nuke Shield</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">{a.on ? 'Active' : 'Disabled'}</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs ">Active AutoMod Filters</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-violet-400 tabular-nums">{pct} Rules</div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                    <div className="text-xs ">Command Prefix</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">{prefix}</div>
                  </div>
                </div>
              </div>

              {/* Quick Settings Card */}
              <div className="rounded-3xl border border-white/[0.08] bg-[var(--ecl-panel)] p-6 shadow-xl">
                <h3 className="text-base font-bold text-white mb-4">Core Server Prefix &amp; Settings</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium  mb-1.5">Prefix Command Character</label>
                    <div className="flex gap-3 max-w-xs">
                      <input
                        type="text"
                        value={prefix}
                        onChange={(e) => setPrefix(e.target.value)}
                        className="w-full rounded-xl border border-white/[0.08] bg-[var(--ecl-bg)] px-3.5 py-2 text-sm text-white focus:border-[var(--ecl-accent)] focus:outline-none"
                      />
                      <button
                        onClick={() => save({ prefix })}
                        disabled={busy}
                        className="px-4 py-2 bg-[var(--ecl-accent)] hover:bg-violet-500 text-white rounded-xl text-xs font-medium transition-all"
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
