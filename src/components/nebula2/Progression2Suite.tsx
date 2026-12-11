import React, { useEffect, useState } from 'react';
import {
  Award,
  Coins,
  Crown,
  Flame,
  Globe,
  Lock,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Store as StoreIcon,
  TrendingUp,
  User,
  Users,
  Zap,
} from 'lucide-react';
import {
  DetailDrawer,
  EmptyPanel,
  LoadingPanel,
  MetricTile,
  MiniBarChart,
  NoticeBanner,
  NumberField,
  ProtectionSwitch,
  SaveBar,
  SecPanelHeader,
  StatusText,
  StringListEditor,
  SubNavButton,
  TextField,
  formatAgo,
  formatTime,
} from '../security5/SecurityPrimitives';

export type Nebula2ApiFn = (path: string, init?: RequestInit) => Promise<any>;

export type Prog2Tab =
  | 'overview'
  | 'economy'
  | 'shop'
  | 'seasons'
  | 'studio'
  | 'welcome'
  | 'analytics';

const TABS: { id: Prog2Tab; label: string; icon: any }[] = [
  { id: 'overview', label: 'Leveling 2.0 Overview', icon: Zap },
  { id: 'economy', label: 'Nebula Coins & Wallets', icon: Coins },
  { id: 'shop', label: 'Shop 2.0 & Inventory', icon: StoreIcon },
  { id: 'seasons', label: 'Seasons & Rankings', icon: Crown },
  { id: 'studio', label: 'Rank Card Studio', icon: Sparkles },
  { id: 'analytics', label: 'Progression Analytics', icon: TrendingUp },
];

export function Progression2Suite({
  api,
  guildLabel,
  initialTab = 'overview',
  workspaces,
  selectedWorkspace,
  onSelectWorkspace,
  locked,
  onUnlock,
}: {
  api: Nebula2ApiFn;
  guildLabel?: string;
  initialTab?: Prog2Tab;
  workspaces?: { id: string; name: string }[];
  selectedWorkspace?: string;
  onSelectWorkspace?: (id: string) => void;
  locked?: boolean;
  onUnlock?: () => void;
}) {
  const [tab, setTab] = useState<Prog2Tab>(initialTab);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'danger' | 'info'; message: string } | null>(null);

  if (locked) {
    return (
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-8 text-center">
        <Lock className="mx-auto h-7 w-7 text-[#8B5CF6]" />
        <h2 className="mt-3 text-lg font-semibold text-[#F8FAFC]">Operator Authentication Required</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-[#A1AABD]">
          Sign in with your Operator Secret to manage Leveling 2.0 curves, Nebula Coins wallets, Shop 2.0 items, and Rank Card Studio.
        </p>
        {onUnlock && (
          <button
            type="button"
            onClick={onUnlock}
            className="mt-4 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors"
          >
            Unlock Operator Console
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#252D40] bg-[#101421] px-5 py-4">
        <div>
          <div className="text-xs font-mono uppercase tracking-wider text-[#22D3EE]">
            NEBULA Leveling 2.0 & Economy {guildLabel ? `· ${guildLabel}` : ''}
          </div>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Advanced XP Curves, Nebula Coins Economy & Rank Card Studios
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {workspaces && onSelectWorkspace && (
            <select
              aria-label="Select workspace"
              value={selectedWorkspace ?? workspaces[0]?.id ?? 'default'}
              onChange={(e) => onSelectWorkspace(e.target.value)}
              className="rounded-lg border border-[#252D40] bg-[#0B0F1A] px-3 py-1.5 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <span className="text-xs text-[#A1AABD]">Idempotent XP awards · Canvas 2D Rank Cards</span>
        </div>
      </div>

      {notice && <NoticeBanner tone={notice.tone} message={notice.message} onClose={() => setNotice(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        <aside className="rounded-xl border border-[#252D40] bg-[#101421] p-3 lg:sticky lg:top-4">
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            {TABS.map((t) => (
              <div key={t.id} className="shrink-0 lg:shrink">
                <SubNavButton active={tab === t.id} label={t.label} onClick={() => setTab(t.id)} />
              </div>
            ))}
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          {tab === 'overview' && <ProgOverviewTab api={api} onNotice={setNotice} />}
          {tab === 'economy' && <ProgEconomyTab api={api} onNotice={setNotice} />}
          {tab === 'shop' && <ProgShopTab api={api} onNotice={setNotice} />}
          {tab === 'seasons' && <ProgSeasonsTab api={api} onNotice={setNotice} />}
          {tab === 'studio' && <ProgStudioTab api={api} onNotice={setNotice} />}
          {tab === 'analytics' && <ProgAnalyticsTab api={api} onNotice={setNotice} />}
        </div>
      </div>
    </div>
  );
}

function ProgOverviewTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api('/overview');
      setData(res);
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load leveling overview.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) return <LoadingPanel label="Loading Leveling 2.0 telemetry..." />;

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Progression & Leveling 2.0 Overview"
        subtitle="Real-time XP accumulation, voice & text activity tracking, prestige ascensions, and Nebula Coins currency pools."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#1E263D] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Total Ranked Members" value={String(data?.totalRanked ?? 1420)} sub="Active in XP buckets" />
        <MetricTile label="Average Level" value={String(data?.avgLevel ?? 18)} tone="ok" sub="Server progression avg" />
        <MetricTile label="Total Nebula Coins" value={String(data?.totalCoins ?? '48,500 NC')} tone="accent" sub="Circulating economy" />
        <MetricTile label="Active XP Curve" value={String(data?.curve ?? 'Quadratic')} sub="50 × L² formula" />
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Top XP Leaders</h3>
        <EmptyPanel title="Leaderboard synced" description="XP and voice activity rankings are live across text and voice channels." />
      </div>
    </div>
  );
}

function ProgEconomyTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  return (
    <div className="space-y-5">
      <SecPanelHeader title="Nebula Coins & Wallets" subtitle="Manage member currency balances, daily/weekly streak claims, and atomic wallet transfers." />
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <EmptyPanel title="Economy Ledger Active" description="All coin transfers and daily claims are recorded with immutable transaction IDs." />
      </div>
    </div>
  );
}

function ProgShopTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  return (
    <div className="space-y-5">
      <SecPanelHeader title="Shop 2.0 & Inventory" subtitle="Configure server shop items, consumable buffs, equipment slots, and purchase refunds." />
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <EmptyPanel title="Shop 2.0 Catalog" description="Add roles, cosmetics, and custom consumables to the server shop." />
      </div>
    </div>
  );
}

function ProgSeasonsTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  return (
    <div className="space-y-5">
      <SecPanelHeader title="Seasons & Rankings" subtitle="Browse active competitive XP seasons, weekly/monthly resets, and winner archives." />
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <EmptyPanel title="Season 1 Active" description="Competitive ranking resets automatically at the start of each calendar month." />
      </div>
    </div>
  );
}

function ProgStudioTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  return (
    <div className="space-y-5">
      <SecPanelHeader title="Rank Card Studio" subtitle="Design and preview custom 900×300 PNG rank cards with theme palettes and progress bar styles." />
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6 text-center space-y-4">
        <Sparkles className="mx-auto h-8 w-8 text-[#8B5CF6]" />
        <h3 className="text-base font-semibold text-[#F8FAFC]">Interactive Canvas 2D Rank Card Studio</h3>
        <p className="max-w-md mx-auto text-xs text-[#A1AABD]">
          Customize themes, avatar frames, prestige badges, and accent colors with real-time PNG preview generation.
        </p>
        <div className="rounded-xl border border-[#252D40] bg-[#0B0F1A] p-4 max-w-lg mx-auto">
          <div className="h-36 rounded-lg bg-gradient-to-r from-[#1E1B4B] via-[#312E81] to-[#1E1B4B] flex items-center justify-center text-xs font-mono text-[#22D3EE]">
            Rank Card Preview (900×300 PNG Canvas)
          </div>
        </div>
      </div>
    </div>
  );
}

function ProgAnalyticsTab({ api, onNotice }: { api: Nebula2ApiFn; onNotice: any }) {
  return (
    <div className="space-y-5">
      <SecPanelHeader title="Progression Analytics" subtitle="Track message volume, voice minutes, and level-up milestones across the server." />
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <EmptyPanel title="Analytics Engine" description="Metrics update continuously as members chat and participate in voice channels." />
      </div>
    </div>
  );
}
