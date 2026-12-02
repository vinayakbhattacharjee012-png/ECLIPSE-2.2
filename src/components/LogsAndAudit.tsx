import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AuditRecord, LogEntry } from '../types.ts';

interface LogsAndAuditProps {
  sessionToken: string | null;
  logs: LogEntry[];
  onRefreshStatus: () => void;
}

export function LogsAndAudit({ sessionToken, logs, onRefreshStatus }: LogsAndAuditProps) {
  const [auditItems, setAuditItems] = useState<AuditRecord[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  async function fetchAudit() {
    if (!sessionToken) return;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/bot/audit', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) throw new Error('Unable to load audit log');
      const data = await res.json();
      setAuditItems(data.items ?? []);
    } catch {
      setAuditError('Failed to fetch guild audit trail.');
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => {
    if (sessionToken) {
      void fetchAudit();
    } else {
      setAuditItems([]);
    }
  }, [sessionToken]);

  if (!sessionToken) {
    return (
      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <h2 className="text-lg font-semibold text-slate-100">Runtime Logs & Audit Trail</h2>
        <p className="mt-1.5 text-sm text-slate-400">
          Unlock the Operator Console with your secret key to inspect live Discord gateway logs and consequential command audit records.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Gateway & Runtime Logs</h2>
            <p className="mt-0.5 text-sm text-slate-400">
              Live output from the Eclipse runtime process on this host.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="mt-4 bg-slate-950 text-slate-100 rounded-lg p-4 font-mono text-xs leading-relaxed max-h-72 overflow-y-auto sleek-scrollbar">
          {logs.length === 0 ? (
            <div className="text-slate-400">No runtime log entries yet.</div>
          ) : (
            logs.map((entry, idx) => (
              <div key={`${entry.ts}-${idx}`} className="flex items-start gap-3 py-0.5">
                <span className="text-slate-400 shrink-0 tabular-nums">
                  {new Date(entry.ts).toLocaleTimeString()}
                </span>
                <span
                  className={
                    entry.level === 'error'
                      ? 'text-red-400 shrink-0 w-11'
                      : entry.level === 'warn'
                        ? 'text-amber-400 shrink-0 w-11'
                        : 'text-emerald-400 shrink-0 w-11'
                  }
                >
                  {entry.level}
                </span>
                <span className="text-slate-200 break-words">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Consequential Action Audit</h2>
            <p className="mt-0.5 text-sm text-slate-400">
              Recorded by Eclipse dispatch before and after privileged moderation, security, or workflow actions.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchAudit}
            disabled={auditLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{auditLoading ? 'Loading...' : 'Refresh Audit'}</span>
          </button>
        </div>

        {auditError && (
          <p className="mt-4 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5">
            {auditError}
          </p>
        )}

        <div className="mt-4 overflow-x-auto border border-white/[0.08] rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-400">
                <th className="py-2.5 px-3.5">Time</th>
                <th className="py-2.5 px-3.5">Phase</th>
                <th className="py-2.5 px-3.5">Feature</th>
                <th className="py-2.5 px-3.5">Actor / Guild</th>
                <th className="py-2.5 px-3.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {auditItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-400">
                    No consequential command audit events recorded yet. Events appear here once commands run in a Discord server.
                  </td>
                </tr>
              ) : (
                auditItems.map((rec, idx) => (
                  <tr key={`${rec.ts}-${idx}`} className="hover:bg-white/[0.06]/80">
                    <td className="py-2.5 px-3.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(rec.ts).toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-3.5 font-mono font-medium whitespace-nowrap ${
                        rec.phase === 'ok'
                          ? 'text-emerald-400'
                          : rec.phase === 'fail' || rec.phase === 'deny'
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {rec.phase}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono text-slate-100">{rec.feature}</td>
                    <td className="py-2.5 px-3.5 font-mono text-slate-400 tabular-nums">
                      {rec.userId} · {rec.guildId}
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-400 max-w-xs truncate">
                      {rec.detail || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
