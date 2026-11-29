import { useEffect, useState } from 'react';
import { Activity, Clock, History, RefreshCw } from 'lucide-react';
import type { BotStatusResponse, UptimeMonitorData } from '../types.ts';

interface UptimeMonitorProps {
  botStatus: BotStatusResponse | null;
  statusFetchedAt: number;
  loading: boolean;
  onRefreshStatus: () => void;
  showHistoryTable?: boolean;
}

function formatDurationClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  return `${minutes}m ${pad(seconds)}s`;
}

function formatRelativeAgo(ts: number, now: number): string {
  const diff = Math.max(0, Math.floor((now - ts) / 1000));
  if (diff < 60) return `${diff}s ago`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h ago`;
}

function formatDateTime(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function UptimeMonitor({
  botStatus,
  statusFetchedAt,
  loading,
  onRefreshStatus,
  showHistoryTable = true,
}: UptimeMonitorProps) {
  const [now, setNow] = useState(() => Date.now());
  const monitor: UptimeMonitorData | undefined = botStatus?.uptimeMonitor;
  const isOnline = Boolean(monitor?.online ?? botStatus?.state === 'ready');

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [statusFetchedAt, isOnline]);

  const elapsedSinceFetch = Math.max(0, now - statusFetchedAt);
  const baseSessionMs = monitor?.currentUptimeMs ?? botStatus?.uptimeMs ?? 0;
  const liveSessionMs = isOnline ? baseSessionMs + elapsedSinceFetch : 0;

  const baseDowntimeMs = monitor?.downtimeSinceStopMs ?? null;
  const liveDowntimeMs =
    !isOnline && baseDowntimeMs !== null ? baseDowntimeMs + elapsedSinceFetch : null;

  const baseCumulativeMs = monitor?.cumulativeOnlineMs ?? baseSessionMs;
  const liveCumulativeMs = isOnline ? baseCumulativeMs + elapsedSinceFetch : baseCumulativeMs;
  const liveLongestMs = Math.max(monitor?.longestStreakMs ?? 0, liveSessionMs);

  const onlineSinceTs = monitor?.onlineSince ?? botStatus?.startedAt ?? null;
  const lastStoppedAt = monitor?.lastStoppedAt ?? null;
  const lastStopReason = monitor?.lastStopReason ?? null;
  const recentSessions = monitor?.recentSessions ?? [];

  return (
    <section
      aria-label="Uptime Monitor"
      className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">Uptime Monitor</h2>
          </div>
          <p className="mt-0.5 text-sm text-slate-600">
            Continuous online duration since the last stop, downtime tracking, and session history.
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-xs text-slate-600 flex items-center gap-2">
            <span
              className={
                isOnline
                  ? 'font-medium text-emerald-700'
                  : 'font-medium text-amber-700'
              }
            >
              {loading ? 'Checking...' : isOnline ? 'Online' : 'Offline'}
            </span>
            {isOnline && botStatus?.pingMs !== null && botStatus?.pingMs !== undefined && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {botStatus.pingMs} ms ping
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onRefreshStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Primary Uptime Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        <div>
          <div className="text-xs font-medium text-slate-500">Online Since Last Stop</div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              isOnline ? 'text-emerald-700' : 'text-slate-900'
            }`}
          >
            {isOnline ? formatDurationClock(liveSessionMs) : '0m 00s (Offline)'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {isOnline && onlineSinceTs
              ? `Started ${formatDateTime(onlineSinceTs)}`
              : liveDowntimeMs !== null
                ? `Down for ${formatDurationClock(liveDowntimeMs)}`
                : 'Awaiting first connection'}
          </div>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-500">Last Stop</div>
          <div className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900">
            {lastStoppedAt ? formatDateTime(lastStoppedAt) : 'No stops recorded'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {lastStoppedAt
              ? `${formatRelativeAgo(lastStoppedAt, now)}${lastStopReason ? ` · ${lastStopReason}` : ''}`
              : 'Continuous runtime since first start'}
          </div>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-500">Total Online Time</div>
          <div className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900">
            {liveCumulativeMs > 0 ? formatDurationClock(liveCumulativeMs) : '0m 00s'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Best streak: {liveLongestMs > 0 ? formatDurationClock(liveLongestMs) : '—'}
          </div>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-500">Availability &amp; Sessions</div>
          <div className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900">
            {monitor?.availabilityPct !== null && monitor?.availabilityPct !== undefined
              ? `${monitor.availabilityPct.toFixed(2)}%`
              : isOnline
                ? '100.00%'
                : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {monitor ? `${monitor.totalSessions} sessions · ${monitor.totalStops} stops` : '0 sessions · 0 stops'}
          </div>
        </div>
      </div>

      {/* Session History Table */}
      {showHistoryTable && (
        <div className="pt-5 border-t border-slate-100">
          <div className="flex items-center justify-between gap-4 mb-3">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <History className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>Recent Online Sessions</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {monitor?.firstTrackedAt
                  ? `Tracking since ${formatDateTime(monitor.firstTrackedAt)}`
                  : 'Tracking starts on connect'}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-3.5">Session</th>
                  <th className="py-2.5 px-3.5">Online From</th>
                  <th className="py-2.5 px-3.5">Stopped At</th>
                  <th className="py-2.5 px-3.5 text-right">Duration</th>
                  <th className="py-2.5 px-3.5">Stop Event</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {recentSessions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                      No session history recorded yet. Connect the bot to start live uptime monitoring.
                    </td>
                  </tr>
                ) : (
                  recentSessions.map((sess, idx) => {
                    const isCurrent = sess.stoppedAt === null;
                    const durMs = isCurrent ? liveSessionMs : sess.durationMs;
                    return (
                      <tr key={`${sess.startedAt}-${idx}`} className="hover:bg-slate-50/80">
                        <td
                          className={`py-2.5 px-3.5 font-medium whitespace-nowrap ${
                            isCurrent ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          {isCurrent ? 'Current (Online)' : 'Completed'}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {formatDateTime(sess.startedAt)}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {isCurrent ? 'Active now' : formatDateTime(sess.stoppedAt)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {formatDurationClock(durMs)}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-600">
                          {isCurrent ? 'Running since last stop' : sess.reason || 'Stopped'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
