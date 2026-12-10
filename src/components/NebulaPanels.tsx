import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  ExternalLink,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Search,
  Server,
  Shield,
  Table2,
  XCircle,
} from 'lucide-react';
import type { BotStatusResponse, HealthResponse, NebulaOverview } from '../types.ts';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${r}s`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}

function LockedNotice({ title, description, onUnlock }: { title: string; description: string; onUnlock: () => void }) {
  return (
    <section className="nebula-surface rounded-xl p-8 text-center max-w-2xl mx-auto">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 text-[#8B5CF6]">
        <Lock className="w-5 h-5" aria-hidden="true" />
      </div>
      <h2 className="text-lg font-semibold text-[#F8FAFC]">{title}</h2>
      <p className="mt-2 text-sm text-[#A1AABD] max-w-md mx-auto">{description}</p>
      <button
        type="button"
        onClick={onUnlock}
        className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition-colors"
      >
        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Unlock Operator Console</span>
      </button>
    </section>
  );
}

/* ── OVERVIEW PANEL ─────────────────────────────────────────────────────── */
export function NebulaOverviewPanel({
  botStatus,
  health,
  nebula,
  sessionToken,
  onNavigate,
  onRefresh,
}: {
  botStatus: BotStatusResponse | null;
  health: HealthResponse | null;
  nebula: NebulaOverview | null;
  sessionToken: string | null;
  onNavigate: (tab: string) => void;
  onRefresh: () => void;
}) {
  const botOnline = botStatus?.state === 'ready';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Infrastructure Overview</h1>
          <p className="mt-1 text-sm text-[#A1AABD]">
            Real-time database engine health, SQLite recovery readiness, Discord gateway telemetry, and connected server footprint.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <a
            href="#/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-2 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Guild Dashboard</span>
          </a>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh Telemetry</span>
          </button>
        </div>
      </div>

      {/* Key Operational Metrics (Real values only) */}
      <section className="nebula-surface rounded-xl p-5">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <dt className="text-xs font-medium text-[#A1AABD]">Discord Gateway</dt>
            <dd className={`mt-1.5 text-xl font-semibold font-mono tabular-nums ${botOnline ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
              {botOnline ? `${botStatus?.pingMs ?? 0} ms` : (botStatus?.state ?? 'Checking')}
            </dd>
            <div className="mt-1 text-xs text-[#A1AABD] truncate">
              {botOnline ? botStatus?.tag : 'Awaiting gateway connection'}
            </div>
          </div>

          <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
            <dt className="text-xs font-medium text-[#A1AABD]">Storage Engine</dt>
            <dd className="mt-1.5 text-xl font-semibold font-mono text-[#F8FAFC]">
              {nebula ? nebula.storageBackend.toUpperCase() : (health?.storage?.toUpperCase() ?? '—')}
            </dd>
            <div className="mt-1 text-xs text-[#A1AABD] font-mono tabular-nums">
              {nebula
                ? `${formatBytes(nebula.database.fileSizeBytes)} · ${nebula.database.totalRecords.toLocaleString()} records`
                : 'Unlock for DB diagnostics'}
            </div>
          </div>

          <div className="lg:border-l lg:border-[#252D40] lg:pl-5">
            <dt className="text-xs font-medium text-[#A1AABD]">SQLite Backups</dt>
            <dd className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
              {nebula ? `${nebula.backups.verifiedCount} verified` : 'Locked'}
            </dd>
            <div className="mt-1 text-xs text-[#A1AABD] font-mono tabular-nums">
              {nebula
                ? `${nebula.backups.totalBackups} total · ${formatBytes(nebula.backups.totalBackupBytes)}`
                : 'Operator auth required'}
            </div>
          </div>

          <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
            <dt className="text-xs font-medium text-[#A1AABD]">Host Process RAM / Uptime</dt>
            <dd className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
              {health ? `${health.rssMb.toFixed(1)} MB` : '—'}
            </dd>
            <div className="mt-1 text-xs text-[#A1AABD] font-mono tabular-nums">
              {health ? `Up ${formatDuration(health.uptimeSec)}` : '—'}
            </div>
          </div>
        </dl>
      </section>

      {/* Quick Actions & Provider Status Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 nebula-surface rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#252D40] pb-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Provider &amp; Storage Readiness</h2>
            <button
              type="button"
              onClick={() => onNavigate('providers')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Inspect Providers →
            </button>
          </div>
          {!sessionToken || !nebula ? (
            <div className="py-6 text-xs text-[#A1AABD] flex items-center justify-between gap-4">
              <span>Unlock the Operator Console to view live SQLite engine stats, provider status, and backup diagnostics.</span>
              <button
                type="button"
                onClick={() => onNavigate('credentials')}
                className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white shrink-0"
              >
                Unlock
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#252D40]">
              {nebula.providers.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F8FAFC]">{p.name}</div>
                    <div className="text-xs text-[#A1AABD] truncate">{p.detail}</div>
                  </div>
                  <span
                    className={`font-mono text-xs font-medium shrink-0 ${
                      p.status === 'connected' || p.status === 'configured'
                        ? 'text-[#22C55E]'
                        : p.status === 'degraded' || p.status === 'connecting'
                          ? 'text-[#F59E0B]'
                          : p.status === 'error'
                            ? 'text-[#EF4444]'
                            : 'text-[#A1AABD]'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="nebula-surface rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#F8FAFC] border-b border-[#252D40] pb-3">Quick Workflows</h2>
          <div className="space-y-2">
            {[
              { id: 'backups', label: 'SQLite Backup & Recovery', sub: 'Create snapshots, verify, restore', Icon: Archive },
              { id: 'databases', label: 'Databases & Schema', sub: 'Inspect SQLite storage & tables', Icon: Database },
              { id: 'explorer', label: 'Data Explorer', sub: 'Browse KV collections safely', Icon: Table2 },
              { id: 'credentials', label: 'Secrets & Bot Connect', sub: 'Gateway token & command deploy', Icon: KeyRound },
              { id: 'logs', label: 'Runtime & Audit Logs', sub: 'Live output & action history', Icon: Shield },
            ].map(({ id, label, sub, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                className="w-full flex items-center gap-3 rounded-lg border border-[#252D40] bg-[#0B0F1A] hover:border-[#8B5CF6]/60 px-3.5 py-2.5 text-left transition-colors"
              >
                <Icon className="w-4 h-4 text-[#8B5CF6] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F8FAFC]">{label}</div>
                  <div className="text-[11px] text-[#A1AABD] truncate">{sub}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Connected Discord Servers */}
      <section className="nebula-surface rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#252D40] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Connected Discord Servers</h2>
            <p className="mt-0.5 text-xs text-[#A1AABD]">
              {sessionToken
                ? `${botStatus?.guildCount ?? 0} server(s) cached in the active Discord gateway session.`
                : 'Unlock the Operator Console to view connected server names and member counts.'}
            </p>
          </div>
          <Server className="w-4 h-4 text-[#A1AABD] shrink-0" aria-hidden="true" />
        </div>
        {!sessionToken ? (
          <div className="py-8 text-center text-xs text-[#A1AABD]">
            Server roster is protected behind Operator authentication.
          </div>
        ) : !botStatus || botStatus.guilds.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#A1AABD]">
            {botOnline ? 'Bot is connected, but has not joined any Discord servers yet.' : 'Connect your Discord bot token in Secrets & Connect.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#252D40]">
                  <th className="py-2.5 px-4">Server Name</th>
                  <th className="py-2.5 px-4">Guild ID</th>
                  <th className="py-2.5 px-4 text-right">Members</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252D40] text-xs">
                {botStatus.guilds.map((g) => (
                  <tr key={g.id}>
                    <td className="py-2.5 px-4 font-medium text-[#F8FAFC]">{g.name}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#A1AABD]">{g.id}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#F8FAFC]">
                      {g.memberCount.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ── DATABASES PANEL ────────────────────────────────────────────────────── */
export function NebulaDatabasesPanel({
  sessionToken,
  nebula,
  onUnlock,
  onNavigate,
}: {
  sessionToken: string | null;
  nebula: NebulaOverview | null;
  onUnlock: () => void;
  onNavigate: (tab: string) => void;
}) {
  if (!sessionToken) {
    return (
      <LockedNotice
        title="Databases & Storage Diagnostics"
        description="Unlock the Operator Console to inspect the embedded SQLite database schema, page metrics, WAL size, and Supabase sync state."
        onUnlock={onUnlock}
      />
    );
  }

  if (!nebula) {
    return <div className="nebula-surface rounded-xl p-8 text-center text-xs text-[#A1AABD]">Loading database diagnostics…</div>;
  }

  const db = nebula.database;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Databases</h1>
          <p className="mt-1 text-sm text-[#A1AABD]">Live storage engine metadata, SQLite schema inspection, and persistence configuration.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-2 text-xs font-medium text-[#F8FAFC]"
          >
            Open Data Explorer
          </button>
          <button
            type="button"
            onClick={() => onNavigate('backups')}
            className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white"
          >
            Manage Backups
          </button>
        </div>
      </div>

      <section className="nebula-surface rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252D40] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 text-[#8B5CF6]">
              <Database className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[#F8FAFC]">{db.name}</div>
              <div className="font-mono text-xs text-[#A1AABD]">{db.id} · SQLite {db.sqliteVersion ?? 'unavailable'}</div>
            </div>
          </div>
          <span className={`font-mono text-xs font-semibold ${db.available ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
            {db.available ? 'ACTIVE' : 'MEMORY-ONLY'}
          </span>
        </div>

        <dl className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
          <div>
            <dt className="text-[#A1AABD]">File Size</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">{formatBytes(db.fileSizeBytes)}</dd>
          </div>
          <div>
            <dt className="text-[#A1AABD]">WAL Sidecar</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">{formatBytes(db.walSizeBytes)}</dd>
          </div>
          <div>
            <dt className="text-[#A1AABD]">Journal Mode</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-[#22D3EE]">{db.journalMode ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-[#A1AABD]">Page Size / Count</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">
              {db.pageSize ? `${db.pageSize}B × ${db.pageCount}` : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[#A1AABD]">KV Records</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">{db.totalRecords.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-[#A1AABD]">Collections</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">{db.collectionCount}</dd>
          </div>
        </dl>
      </section>

      {/* Schema Table Inspector */}
      <section className="nebula-surface rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#252D40]">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">SQLite Tables &amp; Schema</h2>
        </div>
        <div className="divide-y divide-[#252D40]">
          {db.tables.length === 0 ? (
            <div className="p-6 text-xs text-[#A1AABD]">No SQLite tables reported.</div>
          ) : (
            db.tables.map((t) => (
              <div key={t.name} className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-[#F8FAFC]">{t.name}</span>
                  <span className="font-mono text-xs text-[#22D3EE] tabular-nums">{t.rowCount.toLocaleString()} rows</span>
                </div>
                <div className="overflow-x-auto border border-[#252D40] rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#252D40]">
                        <th className="py-2 px-3">Column</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Constraints</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252D40] font-mono">
                      {t.columns.map((c) => (
                        <tr key={c.name}>
                          <td className="py-2 px-3 text-[#F8FAFC]">{c.name}</td>
                          <td className="py-2 px-3 text-[#A1AABD]">{c.type}</td>
                          <td className="py-2 px-3 text-[#A1AABD]">
                            {[c.pk ? 'PRIMARY KEY' : '', c.notnull ? 'NOT NULL' : ''].filter(Boolean).join(' · ') || 'NULLABLE'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

/* ── DATA EXPLORER PANEL ────────────────────────────────────────────────── */
export function NebulaDataExplorerPanel({
  sessionToken,
  nebula,
  onUnlock,
}: {
  sessionToken: string | null;
  nebula: NebulaOverview | null;
  onUnlock: () => void;
}) {
  const collections = nebula?.database.collections ?? [];
  const [selectedCol, setSelectedCol] = useState<string>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{
    collection: string;
    redacted: boolean;
    total: number;
    page: number;
    pageSize: number;
    items: { key: string; preview: string; sizeBytes: number }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedCol && collections.length > 0) {
      setSelectedCol(collections[0].name);
    }
  }, [collections, selectedCol]);

  const loadRecords = useCallback(async () => {
    if (!sessionToken || !selectedCol) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ collection: selectedCol, search, page: String(page), pageSize: '20' });
      const res = await fetch(`/api/nebula/explorer/records?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to read collection records.');
      setData(json);
    } catch (err) {
      setError((err as Error).message || 'Failed to read records.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, selectedCol, search, page]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  if (!sessionToken) {
    return (
      <LockedNotice
        title="SQLite Data Explorer"
        description="Unlock the Operator Console to browse stored collections and records safely (authentication and session collections are automatically redacted)."
        onUnlock={onUnlock}
      />
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Data Explorer</h1>
        <p className="mt-1 text-sm text-[#A1AABD]">
          Read-only paginated inspection of SQLite KV collections. Sensitive auth/session tables and secret keys are automatically redacted.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <aside className="nebula-surface rounded-xl p-3 space-y-1 max-h-[540px] overflow-y-auto">
          <div className="px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#A1AABD]">
            Collections ({collections.length})
          </div>
          {collections.length === 0 ? (
            <div className="px-2.5 py-4 text-xs text-[#A1AABD]">No collections stored yet.</div>
          ) : (
            collections.map((c) => {
              const active = selectedCol === c.name;
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    setSelectedCol(c.name);
                    setPage(1);
                  }}
                  className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-mono transition-colors ${
                    active ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/40' : 'text-[#A1AABD] hover:bg-[#151B2B] hover:text-[#F8FAFC]'
                  }`}
                >
                  <span className="truncate">{c.name}</span>
                  <span className="tabular-nums text-[11px] opacity-80">{c.count}</span>
                </button>
              );
            })
          )}
        </aside>

        <section className="lg:col-span-3 nebula-surface rounded-xl overflow-hidden flex flex-col">
          <div className="p-4 border-b border-[#252D40] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="font-mono text-sm font-semibold text-[#F8FAFC]">
              {selectedCol || 'Select a collection'}
              {data && <span className="ml-2 text-xs font-normal text-[#A1AABD] tabular-nums">({data.total} records)</span>}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#A1AABD] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter keys or values…"
                aria-label="Filter collection records"
                className="w-full rounded-lg border border-[#252D40] pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {error && <div className="p-4 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border-b border-[#EF4444]/30">{error}</div>}

          {data?.redacted ? (
            <div className="p-10 text-center space-y-2">
              <Lock className="w-6 h-6 text-[#F59E0B] mx-auto" aria-hidden="true" />
              <div className="text-sm font-semibold text-[#F8FAFC]">Protected Collection Redacted</div>
              <p className="text-xs text-[#A1AABD]">
                Collection <code className="font-mono">{data.collection}</code> contains credentials or session hashes ({data.total} entries) and cannot be displayed in the browser.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#252D40]">
                    <th className="py-2.5 px-4">Key</th>
                    <th className="py-2.5 px-4">Value Preview</th>
                    <th className="py-2.5 px-4 text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252D40] text-xs font-mono">
                  {loading ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-[#A1AABD]">Loading records…</td>
                    </tr>
                  ) : !data || data.items.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-[#A1AABD]">No matching records in this collection.</td>
                    </tr>
                  ) : (
                    data.items.map((item) => (
                      <tr key={item.key}>
                        <td className="py-2.5 px-4 text-[#22D3EE] whitespace-nowrap align-top">{item.key}</td>
                        <td className="py-2.5 px-4 text-[#F8FAFC] break-all max-w-md">{item.preview}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-[#A1AABD] whitespace-nowrap align-top">
                          {formatBytes(item.sizeBytes)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {data && !data.redacted && data.total > data.pageSize && (
            <div className="px-4 py-3 border-t border-[#252D40] flex items-center justify-between text-xs text-[#A1AABD]">
              <span className="font-mono tabular-nums">Page {data.page} of {totalPages}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-[#252D40] px-2.5 py-1 hover:bg-[#151B2B] disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-[#252D40] px-2.5 py-1 hover:bg-[#151B2B] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ── PROVIDERS PANEL ────────────────────────────────────────────────────── */
export function NebulaProvidersPanel({
  sessionToken,
  nebula,
  onUnlock,
  onNavigate,
}: {
  sessionToken: string | null;
  nebula: NebulaOverview | null;
  onUnlock: () => void;
  onNavigate: (tab: string) => void;
}) {
  if (!sessionToken) {
    return (
      <LockedNotice
        title="Providers & Integrations"
        description="Unlock the Operator Console to view live connectivity across SQLite, Supabase, Discord Gateway, and optional AI endpoints."
        onUnlock={onUnlock}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">Providers</h1>
          <p className="mt-1 text-sm text-[#A1AABD]">
            Real integration status from the running backend. Credentials remain server-only in environment secrets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('credentials')}
          className="rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] self-start"
        >
          Manage Environment Keys
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(nebula?.providers ?? []).map((p) => {
          const healthy = p.status === 'connected' || p.status === 'configured';
          return (
            <section key={p.id} className="nebula-surface rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#A1AABD]">{p.category}</div>
                  <h2 className="mt-0.5 text-base font-semibold text-[#F8FAFC]">{p.name}</h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-xs font-medium ${
                    healthy
                      ? 'text-[#22C55E]'
                      : p.status === 'error'
                        ? 'text-[#EF4444]'
                        : p.status === 'degraded' || p.status === 'connecting'
                          ? 'text-[#F59E0B]'
                          : 'text-[#A1AABD]'
                  }`}
                >
                  {healthy ? <CheckCircle2 className="w-3.5 h-3.5" /> : p.status === 'error' ? <XCircle className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                  <span>{p.status}</span>
                </span>
              </div>
              <p className="text-xs text-[#A1AABD]">{p.detail}</p>
            </section>
          );
        })}
      </div>

      <section className="nebula-surface rounded-xl p-5">
        <div className="flex items-start gap-3">
          <Layers className="w-4 h-4 text-[#A1AABD] mt-0.5 shrink-0" aria-hidden="true" />
          <div className="text-xs text-[#A1AABD] space-y-1">
            <div className="font-semibold text-[#F8FAFC]">Unsupported External Engines</div>
            <p>
              Direct standalone PostgreSQL, MongoDB, and Redis connectors are not bundled in this backend runtime. Only the active SQLite embedded engine, optional Supabase sync, Discord Gateway, and OpenAI-compatible AI endpoint are displayed above.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ── SYNC & MONITORING SUMMARY ──────────────────────────────────────────── */
export function NebulaSyncMonitoringHeader({
  nebula,
  health,
}: {
  nebula: NebulaOverview | null;
  health: HealthResponse | null;
}) {
  const m = nebula?.monitoring;
  const sync = nebula?.sync;

  return (
    <section className="nebula-surface rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-[#252D40] pb-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Runtime Telemetry &amp; Sync Status</h2>
        </div>
        <span className="font-mono text-xs text-[#A1AABD]">{m?.nodeVersion ?? 'Node.js'}</span>
      </div>

      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-5 text-xs">
        <div>
          <dt className="text-[#A1AABD] flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-[#8B5CF6]" aria-hidden="true" />
            <span>RSS / Heap Memory</span>
          </dt>
          <dd className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F8FAFC]">
            {m ? `${m.rssMb} MB` : health ? `${health.rssMb} MB` : '—'}
          </dd>
          <div className="mt-0.5 font-mono text-[11px] text-[#A1AABD] tabular-nums">
            {m ? `Heap ${m.heapUsedMb} / ${m.heapTotalMb} MB` : 'Unlock for heap breakdown'}
          </div>
        </div>

        <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
          <dt className="text-[#A1AABD] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Sync Topology</span>
          </dt>
          <dd className="mt-1.5 font-mono text-lg font-semibold text-[#F8FAFC]">
            {sync ? sync.mode : (health?.storage ?? '—')}
          </dd>
          <div className="mt-0.5 font-mono text-[11px] text-[#A1AABD] tabular-nums">
            {sync ? `${sync.pendingWrites} pending remote write(s)` : '—'}
          </div>
        </div>

        <div className="lg:border-l lg:border-[#252D40] lg:pl-5">
          <dt className="text-[#A1AABD] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#22C55E]" aria-hidden="true" />
            <span>Host Process Uptime</span>
          </dt>
          <dd className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F8FAFC]">
            {health ? formatDuration(health.uptimeSec) : '—'}
          </dd>
          <div className="mt-0.5 font-mono text-[11px] text-[#A1AABD]">
            {m?.lastDailyRamReset
              ? `Last RAM reset: ${new Date(m.lastDailyRamReset.ts).toLocaleDateString()}`
              : '24h RAM hygiene active'}
          </div>
        </div>

        <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
          <dt className="text-[#A1AABD]">Bot Footprint</dt>
          <dd className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F8FAFC]">
            {m ? `${m.commandCount} cmds · ${m.moduleCount} mods` : '—'}
          </dd>
          <div className="mt-0.5 font-mono text-[11px] text-[#A1AABD] tabular-nums">
            {m ? `${m.guildCount} connected guild(s)` : '—'}
          </div>
        </div>
      </dl>
    </section>
  );
}
