import React, { useCallback, useEffect, useState } from 'react';
import { EmptyPanel, LoadingPanel, MetricTile, NoticeBanner, SecPanelHeader } from '../security5/SecurityPrimitives';

export type Nebula2ApiFn = (path: string, init?: RequestInit) => Promise<any>;

export type Prog2Tab = 'overview' | 'leaderboard' | 'economy' | 'welcome';

interface Row {
  userId: string;
  name?: string;
  xp?: number;
  coins?: number;
  level?: number;
  prestige?: number;
  score?: number;
}

const TABS: { id: Prog2Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'economy', label: 'Economy' },
  { id: 'welcome', label: 'Welcome & Rank' },
];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString() : '—');

// Read-only view over the progression endpoints. Every figure comes from the bot's store; nothing is placeholder data.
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
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setTab(initialTab), [initialTab]);

  const load = useCallback(async () => {
    if (locked) return;
    setLoading(true);
    setError(null);
    try {
      const path =
        tab === 'overview' ? '/overview'
        : tab === 'leaderboard' ? '/leaderboards?tab=all&mode=all&pageSize=20'
        : tab === 'economy' ? '/economy'
        : '/welcome';
      const res = await api(path);
      if (res?.error) throw new Error(res.error);
      setData(res);
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'Could not load progression data.');
    } finally {
      setLoading(false);
    }
  }, [api, tab, locked]);

  useEffect(() => {
    void load();
  }, [load]);

  if (locked) {
    return (
      <EmptyPanel
        title="Sign in to view progression"
        description="Progression data is available after you unlock the dashboard."
        action={onUnlock ? <button onClick={onUnlock} className="px-3 py-1.5 rounded-lg bg-[#8B5CF6] text-white text-sm">Unlock</button> : undefined}
      />
    );
  }

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Leveling & Economy"
        subtitle={guildLabel ? `Read-only view for ${guildLabel}` : 'Read-only progression view'}
        actions={
          workspaces && workspaces.length > 0 ? (
            <select
              value={selectedWorkspace ?? ''}
              onChange={(e) => onSelectWorkspace?.(e.target.value)}
              className="bg-[#101421] border border-[#252D40] rounded-lg px-2 py-1 text-sm text-[#E7EAF3]"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          ) : undefined
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-sm border ${
              tab === t.id ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]' : 'border-[#252D40] text-[#A1AABD]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <NoticeBanner tone="danger" message={error} />}
      {loading && <LoadingPanel label="Loading progression data…" />}

      {!loading && !error && data && tab === 'overview' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <MetricTile label="Members tracked" value={num(data.membersCount)} />
          <MetricTile label="Total XP" value={num(data.totalXp)} />
          <MetricTile label="Coins in circulation" value={num(data.totalCoins)} />
          <MetricTile label="XP earned (24h)" value={num(data.xp24h)} />
        </div>
      )}

      {!loading && !error && data && tab === 'leaderboard' && <RowsTable rows={data.items ?? []} symbol={data.currencySymbol} />}

      {!loading && !error && data && tab === 'economy' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <MetricTile label="Circulation" value={num(data.circulation)} />
            <MetricTile label="Active wallets" value={num(data.activeWallets)} />
            <MetricTile label="Transactions (24h)" value={num(data.tx24h)} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#E7EAF3] mb-2">Top holders</h3>
            <RowsTable rows={data.topHolders ?? []} symbol={data.config?.currencySymbol} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#E7EAF3] mb-2">Recent ledger</h3>
            {(data.ledger ?? []).length === 0 ? (
              <EmptyPanel title="No transactions yet" description="Coin movements will appear here." />
            ) : (
              <ul className="text-sm text-[#A1AABD] space-y-1">
                {(data.ledger as any[]).slice(0, 50).map((e) => (
                  <li key={e.txId} className="flex justify-between gap-3">
                    <span>{e.type}</span>
                    <span>{num(e.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {!loading && !error && data && tab === 'welcome' && (
        <pre className="text-xs text-[#A1AABD] bg-[#101421] border border-[#252D40] rounded-xl p-4 overflow-auto">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  );
}

function RowsTable({ rows, symbol = '' }: { rows: Row[]; symbol?: string }) {
  if (rows.length === 0) {
    return <EmptyPanel title="No members yet" description="Members appear here once they earn XP or coins." />;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-[#252D40]">
      <table className="w-full text-sm text-left">
        <thead className="text-[#A1AABD] bg-[#101421]">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Member</th>
            <th className="px-3 py-2">Level</th>
            <th className="px-3 py-2">XP</th>
            <th className="px-3 py-2">Coins</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.userId} className="border-t border-[#252D40] text-[#E7EAF3]">
              <td className="px-3 py-2">{i + 1}</td>
              <td className="px-3 py-2">{r.name ?? r.userId}</td>
              <td className="px-3 py-2">{num(r.level)}</td>
              <td className="px-3 py-2">{num(r.xp)}</td>
              <td className="px-3 py-2">{symbol}{num(r.coins)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
