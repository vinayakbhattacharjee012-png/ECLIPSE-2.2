import { useMemo, useState } from 'react';
import { Activity, Database, RefreshCw, Search, Shield, Terminal } from 'lucide-react';
import type { AuditRecord, LogEntry } from '../types.ts';

interface LogCenterProps {
  sessionToken: string | null;
  logs: LogEntry[];
  onRefreshStatus: () => void;
  auditItems: AuditRecord[];
  onRefreshAudit: () => void;
}

type TabType = 'summary' | 'events' | 'runtime';

export function LogCenter({ sessionToken, logs, onRefreshStatus, auditItems, onRefreshAudit }: LogCenterProps) {
  const [activeTab, setActiveTab] = useState<TabType>('summary');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPhase, setSelectedPhase] = useState<string>('all');

  const filteredAudit = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditItems.filter((item) => {
      const matchesSearch =
        !q
        || item.feature.toLowerCase().includes(q)
        || item.userId.toLowerCase().includes(q)
        || Boolean(item.detail && item.detail.toLowerCase().includes(q));
      const matchesPhase =
        selectedPhase === 'all'
        || (selectedPhase === 'ok' && item.phase === 'ok')
        || (selectedPhase === 'fail' && (item.phase === 'fail' || item.phase === 'deny'));
      return matchesSearch && matchesPhase;
    });
  }, [auditItems, searchQuery, selectedPhase]);

  const okCount = auditItems.filter((i) => i.phase === 'ok').length;
  const failCount = auditItems.filter((i) => i.phase === 'fail' || i.phase === 'deny').length;
  const modCount = auditItems.filter((i) => i.feature.startsWith('mod.')).length;

  return (
    <div className="space-y-6">
      <div className="nebula-surface rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#F8FAFC] tracking-tight">Security &amp; Audit Log Center</h1>
          <p className="text-xs text-[#A1AABD] mt-1">
            Real audit trail and runtime log entries{sessionToken ? '' : ' (operator authentication required for protected feeds)'}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onRefreshStatus();
            onRefreshAudit();
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white transition-colors self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-[#252D40]">
        {(
          [
            { id: 'summary', label: 'Summary', Icon: Shield },
            { id: 'events', label: 'Audit Events', Icon: Database },
            { id: 'runtime', label: 'Runtime Output', Icon: Terminal },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab === id ? 'border-[#8B5CF6] text-[#F8FAFC]' : 'border-transparent text-[#A1AABD] hover:text-[#F8FAFC]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {activeTab === 'summary' && (
        <section className="nebula-surface rounded-xl p-5">
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            <div>
              <dt className="text-xs text-[#A1AABD]">Recorded Audit Events</dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]">
                {auditItems.length.toLocaleString()}
              </dd>
            </div>
            <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
              <dt className="text-xs text-[#A1AABD]">Successful Actions</dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#22C55E]">
                {okCount.toLocaleString()}
              </dd>
            </div>
            <div className="lg:border-l lg:border-[#252D40] lg:pl-5">
              <dt className="text-xs text-[#A1AABD]">Denied / Failed</dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#EF4444]">
                {failCount.toLocaleString()}
              </dd>
            </div>
            <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
              <dt className="text-xs text-[#A1AABD]">Moderation Actions</dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#22D3EE]">
                {modCount.toLocaleString()}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {activeTab === 'events' && (
        <section className="nebula-surface rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#252D40] flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#A1AABD] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search feature, actor ID, or detail…"
                className="w-full rounded-lg border border-[#252D40] pl-8 pr-3 py-2 text-xs"
              />
            </div>
            <select
              value={selectedPhase}
              onChange={(e) => setSelectedPhase(e.target.value)}
              className="rounded-lg border border-[#252D40] px-3 py-2 text-xs"
            >
              <option value="all">All Phases</option>
              <option value="ok">Success (ok)</option>
              <option value="fail">Fail / Deny</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#252D40]">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Phase</th>
                  <th className="py-2.5 px-4">Feature</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252D40] text-xs">
                {filteredAudit.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#A1AABD]">
                      No audit events match your filters.
                    </td>
                  </tr>
                ) : (
                  filteredAudit.map((rec, idx) => (
                    <tr key={`${rec.ts}-${idx}`}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#A1AABD] whitespace-nowrap">
                        {new Date(rec.ts).toLocaleString()}
                      </td>
                      <td className={`py-2.5 px-4 font-mono whitespace-nowrap ${rec.phase === 'ok' ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                        {rec.phase}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#F8FAFC]">{rec.feature}</td>
                      <td className="py-2.5 px-4 font-mono text-[#A1AABD]">{rec.userId}</td>
                      <td className="py-2.5 px-4 text-[#F8FAFC] max-w-md truncate">{rec.detail || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'runtime' && (
        <section className="nebula-surface rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A1AABD]">
            <Activity className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Runtime Output ({logs.length} entries)</span>
          </div>
          <div className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-4 font-mono text-xs max-h-72 overflow-y-auto space-y-1">
            {logs.length === 0 ? (
              <div className="text-[#A1AABD]">No runtime log entries captured yet.</div>
            ) : (
              logs.map((l, idx) => (
                <div key={`${l.ts}-${idx}`} className="flex gap-3">
                  <span className="text-[#6B758A] tabular-nums shrink-0">{new Date(l.ts).toLocaleTimeString()}</span>
                  <span className={l.level === 'error' ? 'text-[#EF4444]' : l.level === 'warn' ? 'text-[#F59E0B]' : 'text-[#22C55E]'}>
                    [{l.level}]
                  </span>
                  <span className="text-[#F8FAFC] break-words">{l.message}</span>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
