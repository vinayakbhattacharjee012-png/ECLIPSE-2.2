import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  FileText,
  Gavel,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  UserSearch,
  Users,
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
import type { Nebula2ApiFn } from './Progression2Suite';

export type Mod2Tab =
  | 'overview'
  | 'policies'
  | 'warnings'
  | 'cases'
  | 'member'
  | 'scheduled'
  | 'staff';

const TABS: { id: Mod2Tab; label: string }[] = [
  { id: 'overview', label: 'Moderation Overview' },
  { id: 'policies', label: 'Command Policies' },
  { id: 'warnings', label: 'Warning Escalation' },
  { id: 'cases', label: 'Cases & Audit Drawer' },
  { id: 'member', label: 'Member History' },
  { id: 'scheduled', label: 'Scheduled Actions' },
  { id: 'staff', label: 'Staff Activity & Audit' },
];

const CMD_DESCRIPTIONS: Record<string, string> = {
  ban: 'Permanently ban a user with optional message deletion window',
  unban: 'Revoke an active guild ban by user ID',
  tempban: 'Temporarily ban a user and schedule automatic unban',
  softban: 'Ban and immediately unban to purge recent messages',
  kick: 'Remove a member from the server',
  timeout: 'Apply Discord communication timeout for a set duration',
  untimeout: 'Remove an active communication timeout early',
  warn: 'Record an official warning and evaluate escalation thresholds',
  purge: 'Bulk delete channel messages within configured safety limits',
  slowmode: 'Set channel rate-limit cooldown per member',
  lock: 'Restrict @everyone SendMessages in a channel',
  unlock: 'Restore @everyone SendMessages in a channel',
  nick: 'Update or reset a member nickname',
  role: 'Assign or remove a role with hierarchy validation',
  massban: 'High-impact multi-user ban with mandatory audit reason',
};

const ACTION_FILTERS = [
  'all',
  'ban',
  'tempban',
  'softban',
  'unban',
  'kick',
  'timeout',
  'untimeout',
  'warn',
  'purge',
  'lock',
  'unlock',
  'slowmode',
  'nick',
  'role',
  'massban',
];

function toneForAction(kind: string): 'ok' | 'warn' | 'danger' | 'info' | 'muted' {
  const k = String(kind ?? '').toLowerCase();
  if (k.includes('ban') || k === 'kick') return 'danger';
  if (k.includes('timeout') || k.includes('warn') || k === 'lock' || k === 'purge') return 'warn';
  if (k.includes('unban') || k.includes('untimeout') || k === 'unlock') return 'ok';
  return 'muted';
}

function formatRemaining(runAt: number): string {
  const diff = runAt - Date.now();
  if (!runAt) return 'Unscheduled';
  if (diff <= 0) return 'Due now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `in ${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `in ${days}d ${hrs % 24}h`;
}

export function Moderation2Suite({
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
  initialTab?: Mod2Tab;
  workspaces?: { id: string; name: string }[];
  selectedWorkspace?: string;
  onSelectWorkspace?: (id: string) => void;
  locked?: boolean;
  onUnlock?: () => void;
}) {
  const [tab, setTab] = useState<Mod2Tab>(initialTab);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'danger' | 'info'; message: string } | null>(null);
  const [inspectCaseNum, setInspectCaseNum] = useState<number | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  if (locked) {
    return (
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-8 text-center">
        <Lock className="mx-auto h-7 w-7 text-[#8B5CF6]" />
        <h2 className="mt-3 text-lg font-semibold text-[#F8FAFC]">Operator Authentication Required</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-[#A1AABD]">
          Sign in with your Operator Secret to configure Moderation 2.0 command policies, warning escalations, and case audit logs.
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
            NEBULA Moderation 2.0 {guildLabel ? `· ${guildLabel}` : ''}
          </div>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Moderation Policies, Cases & Staff Accountability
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
          <span className="text-xs text-[#A1AABD]">Immutable case revisions · Shared NEBULA embeds</span>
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
          {tab === 'overview' && (
            <ModOverviewPanel
              api={api}
              onNavigate={setTab}
              onInspectCase={(n) => setInspectCaseNum(n)}
              onNotice={setNotice}
            />
          )}
          {tab === 'policies' && <ModPoliciesPanel api={api} onNotice={setNotice} />}
          {tab === 'warnings' && <ModWarningsPanel api={api} onNotice={setNotice} />}
          {tab === 'cases' && (
            <ModCasesPanel
              api={api}
              onInspectCase={(n) => setInspectCaseNum(n)}
              onNotice={setNotice}
            />
          )}
          {tab === 'member' && (
            <ModMemberHistoryPanel
              api={api}
              onInspectCase={(n) => setInspectCaseNum(n)}
              onNotice={setNotice}
            />
          )}
          {tab === 'scheduled' && <ModScheduledPanel api={api} onNotice={setNotice} />}
          {tab === 'staff' && <ModStaffAuditPanel api={api} onNotice={setNotice} />}
        </div>
      </div>

      {inspectCaseNum !== null && (
        <CaseInspectorDrawer
          api={api}
          caseNum={inspectCaseNum}
          onClose={() => setInspectCaseNum(null)}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}

// ── 1. MODERATION OVERVIEW ────────────────────────────────────────────────────
function ModOverviewPanel({
  api,
  onNavigate,
  onInspectCase,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onNavigate: (t: Mod2Tab) => void;
  onInspectCase: (n: number) => void;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/overview');
      setData(res);
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load moderation overview.' });
    } finally {
      setLoading(false);
    }
  }, [api, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingPanel label="Loading Moderation 2.0 telemetry..." />;
  if (!data) return <EmptyPanel title="No moderation overview available" description="Unable to read moderation records for this server." />;

  const breakdownEntries = Object.entries(data.breakdown ?? {})
    .map(([label, value]) => ({
      label,
      value: Number(value) || 0,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const enabledCmds = Object.values(data.config?.commands ?? {}).filter((c: any) => c?.enabled).length;
  const totalCmds = (data.commandKeys ?? []).length || 15;

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Moderation Command Overview"
        subtitle="Verified cases, active warnings, scheduled expirations, and staff actions persisted in this guild."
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

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <MetricTile label="Total Cases" value={String(data.totalCases ?? 0)} sub={`${data.cases7d ?? 0} in last 7 days`} />
        <MetricTile label="Cases (24h)" value={String(data.cases24h ?? 0)} tone={data.cases24h > 0 ? 'warn' : 'ok'} sub="Recorded in last 24h" />
        <MetricTile label="Active Warnings" value={String(data.activeWarnings ?? 0)} tone={data.activeWarnings > 0 ? 'warn' : 'ok'} sub="Unremoved member strikes" />
        <MetricTile label="Scheduled Jobs" value={String(data.activeScheduled ?? 0)} tone="accent" sub="Auto-unbans & timers" />
        <MetricTile label="Active Commands" value={`${enabledCmds}/${totalCmds}`} tone="ok" sub={data.config?.logChannelId ? 'Log channel linked' : 'No log channel set'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Action Breakdown</h3>
              <p className="text-xs text-[#A1AABD]">Distribution across all recorded guild cases</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('policies')}
              className="text-xs font-medium text-[#8B5CF6] hover:text-[#A78BFA]"
            >
              Configure policies →
            </button>
          </div>
          {breakdownEntries.length === 0 ? (
            <EmptyPanel title="No cases recorded yet" description="Moderation actions executed via Discord or API will appear here." />
          ) : (
            <MiniBarChart data={breakdownEntries} valueLabel="cases" />
          )}
        </div>

        <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Top Moderators (30d)</h3>
              <p className="text-xs text-[#A1AABD]">Staff accountability ranked by recorded cases</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="text-xs font-medium text-[#8B5CF6] hover:text-[#A78BFA]"
            >
              Full analytics →
            </button>
          </div>
          {(data.topModerators ?? []).length === 0 ? (
            <EmptyPanel title="No moderator activity in last 30 days" description="Staff actions will populate automatically when cases are logged." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#252D40] text-[#7D879C]">
                    <th className="pb-2 font-medium">Moderator</th>
                    <th className="pb-2 font-medium text-right">Total</th>
                    <th className="pb-2 font-medium text-right">Bans</th>
                    <th className="pb-2 font-medium text-right">Timeouts</th>
                    <th className="pb-2 font-medium text-right">Warns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2538]">
                  {(data.topModerators ?? []).slice(0, 6).map((m: any) => (
                    <tr key={m.modId} className="hover:bg-[#151B2B]/60">
                      <td className="py-2.5 text-[#F8FAFC] font-medium">
                        {m.name || m.modId}
                        <span className="ml-1.5 font-mono text-[10px] text-[#7D879C]">{m.modId}</span>
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-[#F8FAFC]">{m.total}</td>
                      <td className="py-2.5 text-right font-mono text-[#FCA5A5]">{m.bans}</td>
                      <td className="py-2.5 text-right font-mono text-[#FCD34D]">{m.timeouts}</td>
                      <td className="py-2.5 text-right font-mono text-[#A1AABD]">{m.warns}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[#F8FAFC]">Recent Moderation Cases</h3>
            <p className="text-xs text-[#A1AABD]">Select any case to inspect full details, edit reason history, or add private staff notes</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cases')}
            className="text-xs font-medium text-[#8B5CF6] hover:text-[#A78BFA]"
          >
            Browse all cases →
          </button>
        </div>

        {(data.recentCases ?? []).length === 0 ? (
          <EmptyPanel title="No moderation cases yet" description="Cases created by /mod and /warn will appear here in chronological order." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#252D40] text-[#7D879C]">
                  <th className="pb-2.5 font-medium">Case</th>
                  <th className="pb-2.5 font-medium">Action</th>
                  <th className="pb-2.5 font-medium">Target</th>
                  <th className="pb-2.5 font-medium">Moderator</th>
                  <th className="pb-2.5 font-medium">Reason</th>
                  <th className="pb-2.5 font-medium text-right">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2538]">
                {(data.recentCases ?? []).map((c: any) => (
                  <tr
                    key={c.n}
                    onClick={() => onInspectCase(c.n)}
                    className="cursor-pointer hover:bg-[#151B2B] transition-colors"
                  >
                    <td className="py-2.5 font-mono font-semibold text-[#22D3EE]">#{c.n}</td>
                    <td className="py-2.5">
                      <StatusText tone={toneForAction(c.kind)} label={String(c.kind).toUpperCase()} />
                    </td>
                    <td className="py-2.5 text-[#F8FAFC]">
                      {c.targetName || c.target}
                      <span className="ml-1.5 font-mono text-[10px] text-[#7D879C]">{c.target}</span>
                    </td>
                    <td className="py-2.5 text-[#A1AABD]">{c.modName || c.mod}</td>
                    <td className="py-2.5 max-w-xs truncate text-[#CBD5E1]">{c.reason || '—'}</td>
                    <td className="py-2.5 text-right font-mono text-[#7D879C]">{formatAgo(c.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── 2. COMMAND POLICIES ───────────────────────────────────────────────────────
function ModPoliciesPanel({
  api,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [orig, setOrig] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [meta, setMeta] = useState<{ channels: any[]; roles: any[]; commandKeys: string[] }>({ channels: [], roles: [], commandKeys: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/config');
      setOrig(res.config);
      setDraft(JSON.parse(JSON.stringify(res.config)));
      setMeta({ channels: res.channels ?? [], roles: res.roles ?? [], commandKeys: res.commandKeys ?? [] });
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load moderation command policies.' });
    } finally {
      setLoading(false);
    }
  }, [api, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !draft) return <LoadingPanel label="Loading command policies..." />;
  if (!draft) return <EmptyPanel title="Configuration unavailable" description="Could not load Moderation 2.0 configuration." />;

  const dirty = JSON.stringify(orig) !== JSON.stringify(draft);

  const setCmdField = (key: string, field: string, val: boolean) => {
    setDraft((prev: any) => ({
      ...prev,
      commands: {
        ...prev.commands,
        [key]: { ...prev.commands[key], [field]: val },
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api('/config', { method: 'PUT', body: JSON.stringify(draft) });
      setOrig(res.config);
      setDraft(JSON.parse(JSON.stringify(res.config)));
      onNotice({ tone: 'ok', message: 'Moderation 2.0 command policies saved and applied.' });
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to save policies.' });
    } finally {
      setSaving(false);
    }
  };

  const textChannels = meta.channels.filter((c) => c.type === 'text');

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Global Settings & Command Policies"
        subtitle="Control moderation logging, purge limits, exempt roles, and per-command reason/DM/confirmation policies."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <SlidersHorizontal className="h-4 w-4 text-[#8B5CF6]" /> Global Moderation Defaults
          </div>

          {textChannels.length > 0 ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#CBD5E1]">Moderation Log Channel</span>
              <select
                value={draft.logChannelId ?? ''}
                onChange={(e) => setDraft({ ...draft, logChannelId: e.target.value })}
                className="w-full rounded-lg border border-[#252D40] bg-[#0B0F1A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
              >
                <option value="">Not configured</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <TextField
              label="Moderation Log Channel ID"
              value={draft.logChannelId ?? ''}
              onChange={(v) => setDraft({ ...draft, logChannelId: v })}
              placeholder="Discord channel ID for case logs"
            />
          )}

          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Purge Max Limit"
              value={draft.purgeMaxLimit ?? 100}
              min={1}
              max={100}
              onChange={(v) => setDraft({ ...draft, purgeMaxLimit: v })}
            />
            <NumberField
              label="Purge Confirm Threshold"
              value={draft.purgeConfirmThreshold ?? 50}
              min={10}
              max={100}
              onChange={(v) => setDraft({ ...draft, purgeConfirmThreshold: v })}
            />
          </div>

          <TextField
            label="Ban Appeal URL (http/https only)"
            value={draft.appealUrl ?? ''}
            onChange={(v) => setDraft({ ...draft, appealUrl: v })}
            placeholder="https://appeals.example.com"
          />

          <TextField
            label="Embed Footer Branding"
            value={draft.footerText ?? ''}
            onChange={(v) => setDraft({ ...draft, footerText: v })}
            placeholder="NEBULA Moderation 2.0"
          />
        </div>

        <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <ShieldAlert className="h-4 w-4 text-[#22D3EE]" /> Protected Roles & Channels
          </div>
          <p className="text-xs text-[#A1AABD]">
            Members holding any Exempt Role are protected from standard moderation actions. Channels listed below are protected from lock/purge overrides.
          </p>
          <StringListEditor
            label="Exempt Role IDs"
            items={draft.exemptRoles ?? []}
            onChange={(items) => setDraft({ ...draft, exemptRoles: items })}
            placeholder="Paste Role ID..."
          />
          <StringListEditor
            label="Exempt Channel IDs"
            items={draft.exemptChannels ?? []}
            onChange={(items) => setDraft({ ...draft, exemptChannels: items })}
            placeholder="Paste Channel ID..."
          />
        </div>
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F8FAFC]">Per-Command Enforcement Matrix</h3>
            <p className="text-xs text-[#A1AABD]">Granular toggles enforced live on every Discord /mod and /warn invocation</p>
          </div>
          <div className="text-xs font-mono text-[#7D879C]">{(meta.commandKeys ?? []).length} commands configured</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#252D40] text-[#7D879C]">
                <th className="pb-2.5 font-medium">Command</th>
                <th className="pb-2.5 font-medium text-center">Enabled</th>
                <th className="pb-2.5 font-medium text-center">Require Reason</th>
                <th className="pb-2.5 font-medium text-center">DM Member</th>
                <th className="pb-2.5 font-medium text-center">Confirm High-Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2538]">
              {(meta.commandKeys ?? Object.keys(draft.commands ?? {})).map((key) => {
                const c = draft.commands?.[key] ?? { enabled: true, requireReason: false, dmOnAction: false, confirmHighImpact: false };
                return (
                  <tr key={key} className="hover:bg-[#151B2B]/50">
                    <td className="py-3 pr-4">
                      <div className="font-mono font-semibold text-[#F8FAFC]">/mod {key}</div>
                      <div className="text-[11px] text-[#7D879C]">{CMD_DESCRIPTIONS[key] ?? 'Moderation action'}</div>
                    </td>
                    <td className="py-3 text-center">
                      <div className="inline-flex justify-center">
                        <ProtectionSwitch checked={!!c.enabled} onChange={(v) => setCmdField(key, 'enabled', v)} label={`Enable ${key}`} />
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      <div className="inline-flex justify-center">
                        <ProtectionSwitch checked={!!c.requireReason} onChange={(v) => setCmdField(key, 'requireReason', v)} label={`Require reason for ${key}`} />
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      <div className="inline-flex justify-center">
                        <ProtectionSwitch checked={!!c.dmOnAction} onChange={(v) => setCmdField(key, 'dmOnAction', v)} label={`DM member on ${key}`} />
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      <div className="inline-flex justify-center">
                        <ProtectionSwitch checked={!!c.confirmHighImpact} onChange={(v) => setCmdField(key, 'confirmHighImpact', v)} label={`Confirm high impact ${key}`} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <SaveBar
        dirty={dirty}
        saving={saving}
        onSave={() => void handleSave()}
        onReset={() => setDraft(JSON.parse(JSON.stringify(orig)))}
      />
    </div>
  );
}

// ── 3. WARNING ESCALATION ─────────────────────────────────────────────────────
function ModWarningsPanel({
  api,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [orig, setOrig] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/config');
      setOrig(res.warnConfig);
      setDraft(JSON.parse(JSON.stringify(res.warnConfig)));
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load warning configuration.' });
    } finally {
      setLoading(false);
    }
  }, [api, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !draft) return <LoadingPanel label="Loading warning escalation rules..." />;
  if (!draft) return <EmptyPanel title="Warning configuration unavailable" description="Could not read cfg:warn." />;

  const dirty = JSON.stringify(orig) !== JSON.stringify(draft);

  const addThreshold = () => {
    const used = new Set((draft.thresholds ?? []).map((t: any) => Number(t.at)));
    let nextAt = 3;
    while (used.has(nextAt) && nextAt < 50) nextAt += 1;
    setDraft({
      ...draft,
      thresholds: [...(draft.thresholds ?? []), { at: nextAt, action: 'timeout', minutes: 30 }],
    });
  };

  const updateThreshold = (idx: number, patch: any) => {
    const list = [...(draft.thresholds ?? [])];
    list[idx] = { ...list[idx], ...patch };
    setDraft({ ...draft, thresholds: list });
  };

  const removeThreshold = (idx: number) => {
    setDraft({ ...draft, thresholds: (draft.thresholds ?? []).filter((_: any, i: number) => i !== idx) });
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api('/warnings', { method: 'PUT', body: JSON.stringify(draft) });
      setOrig(res.warnConfig);
      setDraft(JSON.parse(JSON.stringify(res.warnConfig)));
      onNotice({ tone: 'ok', message: 'Warning escalation thresholds updated.' });
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to save warning configuration.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Warning Points & Auto-Escalation"
        subtitle="Automatically escalate repeat offenders to timeout, jail, kick, or ban when active warning counts hit configured thresholds."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <NumberField
          label="Auto-Expire Warnings After (Days, 0 = Never)"
          value={draft.expireDays ?? 0}
          min={0}
          max={365}
          onChange={(v) => setDraft({ ...draft, expireDays: v })}
        />
        <div className="rounded-lg border border-[#252D40] bg-[#0B0F1A] px-4 py-1">
          <ProtectionSwitch
            label="DM Member on Warning"
            description="Send a NEBULA warning notice with reason and active count"
            checked={!!draft.dmUser}
            onChange={(v) => setDraft({ ...draft, dmUser: v })}
          />
        </div>
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#F8FAFC]">Escalation Thresholds</h3>
            <p className="text-xs text-[#A1AABD]">Up to 15 unique active-warning milestones</p>
          </div>
          <button
            type="button"
            onClick={addThreshold}
            disabled={(draft.thresholds ?? []).length >= 15}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-40 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" /> Add Threshold
          </button>
        </div>

        {(draft.thresholds ?? []).length === 0 ? (
          <EmptyPanel title="No escalation thresholds configured" description="Add a threshold to automatically enforce penalties when members accumulate warnings." />
        ) : (
          <div className="space-y-2.5">
            {(draft.thresholds ?? []).map((t: any, idx: number) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[120px_1fr_140px_44px] gap-3 items-end rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3">
                <NumberField
                  label="At Warnings"
                  value={t.at}
                  min={1}
                  max={50}
                  onChange={(v) => updateThreshold(idx, { at: v })}
                />
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#CBD5E1]">Escalation Action</span>
                  <select
                    value={t.action}
                    onChange={(e) => updateThreshold(idx, { action: e.target.value })}
                    className="w-full rounded-lg border border-[#252D40] bg-[#101421] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                  >
                    <option value="timeout">Timeout</option>
                    <option value="jail">Jail</option>
                    <option value="kick">Kick</option>
                    <option value="ban">Ban</option>
                  </select>
                </label>
                {t.action === 'timeout' || t.action === 'jail' ? (
                  <NumberField
                    label="Minutes"
                    value={t.minutes ?? 30}
                    min={1}
                    max={40320}
                    onChange={(v) => updateThreshold(idx, { minutes: v })}
                  />
                ) : (
                  <div className="pb-2 text-xs text-[#7D879C]">Permanent / Instant</div>
                )}
                <button
                  type="button"
                  onClick={() => removeThreshold(idx)}
                  aria-label="Remove threshold"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#252D40] text-[#FCA5A5] hover:bg-[#EF4444]/15 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <SaveBar
        dirty={dirty}
        saving={saving}
        onSave={() => void save()}
        onReset={() => setDraft(JSON.parse(JSON.stringify(orig)))}
      />
    </div>
  );
}

// ── 4. CASES BROWSER ──────────────────────────────────────────────────────────
function ModCasesPanel({
  api,
  onInspectCase,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onInspectCase: (n: number) => void;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        kind,
        page: String(page),
        pageSize: '20',
        ...(q.trim() ? { q: q.trim() } : {}),
      });
      const res = await api(`/cases?${params.toString()}`);
      setData(res);
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load cases.' });
    } finally {
      setLoading(false);
    }
  }, [api, kind, q, page, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <SecPanelHeader
        title="Moderation Cases & Reason History"
        subtitle="Search every case by number, user ID, moderator, or reason. Click any row to edit reason with full revision history or add staff notes."
      />

      <div className="flex flex-col sm:flex-row gap-3 rounded-xl border border-[#252D40] bg-[#101421] p-4">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D879C]" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search case #, user ID, moderator, or reason..."
            className="w-full rounded-lg border border-[#252D40] bg-[#0B0F1A] py-2 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by moderation action"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#252D40] bg-[#0B0F1A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
        >
          {ACTION_FILTERS.map((k) => (
            <option key={k} value={k}>
              {k === 'all' ? 'All Actions' : k.toUpperCase()}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] hover:bg-[#1E263D]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        {loading && !data ? (
          <LoadingPanel label="Loading moderation cases..." />
        ) : (data?.items ?? []).length === 0 ? (
          <EmptyPanel title="No matching cases" description="Try broadening your search query or switching the action filter." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#252D40] text-[#7D879C]">
                    <th className="pb-2.5 font-medium">Case</th>
                    <th className="pb-2.5 font-medium">Action</th>
                    <th className="pb-2.5 font-medium">Target</th>
                    <th className="pb-2.5 font-medium">Moderator</th>
                    <th className="pb-2.5 font-medium">Reason</th>
                    <th className="pb-2.5 font-medium text-center">Revisions / Notes</th>
                    <th className="pb-2.5 font-medium text-right">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2538]">
                  {(data.items ?? []).map((c: any) => (
                    <tr
                      key={c.n}
                      onClick={() => onInspectCase(c.n)}
                      className="cursor-pointer hover:bg-[#151B2B] transition-colors"
                    >
                      <td className="py-2.5 font-mono font-semibold text-[#22D3EE]">#{c.n}</td>
                      <td className="py-2.5">
                        <StatusText tone={toneForAction(c.kind)} label={String(c.kind).toUpperCase()} />
                      </td>
                      <td className="py-2.5 text-[#F8FAFC]">
                        {c.targetName || c.target}
                        <div className="font-mono text-[10px] text-[#7D879C]">{c.target}</div>
                      </td>
                      <td className="py-2.5 text-[#A1AABD]">{c.modName || c.mod}</td>
                      <td className="py-2.5 max-w-xs truncate text-[#CBD5E1]">{c.reason || '—'}</td>
                      <td className="py-2.5 text-center font-mono text-[#A1AABD]">
                        {(c.reasonHistory ?? []).length}r / {(c.notes ?? []).length}n
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#7D879C]">{formatAgo(c.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#252D40] pt-3 text-xs text-[#A1AABD]">
              <span>
                Showing page <strong className="text-[#F8FAFC]">{data.page}</strong> of{' '}
                <strong className="text-[#F8FAFC]">{data.totalPages}</strong> ({data.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= (data.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── CASE INSPECTOR DRAWER ─────────────────────────────────────────────────────
function CaseInspectorDrawer({
  api,
  caseNum,
  onClose,
  onNotice,
}: {
  api: Nebula2ApiFn;
  caseNum: number;
  onClose: () => void;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [newReason, setNewReason] = useState('');
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api(`/cases/${caseNum}`);
      setData(res);
      setNewReason(res.reason ?? '');
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || `Failed to load Case #${caseNum}.` });
    } finally {
      setLoading(false);
    }
  }, [api, caseNum, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newReason.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await api(`/cases/${caseNum}/reason`, {
        method: 'POST',
        body: JSON.stringify({ reason: newReason.trim() }),
      });
      setData(res.caseData);
      onNotice({ tone: 'ok', message: `Case #${caseNum} reason updated and revision logged.` });
    } catch (err: any) {
      onNotice({ tone: 'danger', message: err.message || 'Failed to update case reason.' });
    } finally {
      setBusy(false);
    }
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteText.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await api(`/cases/${caseNum}/note`, {
        method: 'POST',
        body: JSON.stringify({ text: noteText.trim() }),
      });
      setData(res.caseData);
      setNoteText('');
      onNotice({ tone: 'ok', message: `Staff note attached to Case #${caseNum}.` });
    } catch (err: any) {
      onNotice({ tone: 'danger', message: err.message || 'Failed to add staff note.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DetailDrawer open={true} onClose={onClose} title={`Case #${caseNum}`} subtitle={data ? `${String(data.kind).toUpperCase()} · ${formatTime(data.at)}` : 'Loading...'}>
      {loading && !data ? (
        <LoadingPanel label={`Loading Case #${caseNum}...`} />
      ) : !data ? (
        <EmptyPanel title="Case not found" description="This case record may not exist in the current workspace." />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#252D40] bg-[#0B0F1A] p-4 text-xs">
            <div>
              <div className="text-[#7D879C]">Target Member</div>
              <div className="mt-1 font-medium text-[#F8FAFC]">{data.targetName || data.target}</div>
              <div className="font-mono text-[10px] text-[#7D879C]">{data.target}</div>
            </div>
            <div>
              <div className="text-[#7D879C]">Moderator</div>
              <div className="mt-1 font-medium text-[#F8FAFC]">{data.modName || data.mod}</div>
              <div className="font-mono text-[10px] text-[#7D879C]">{data.mod}</div>
            </div>
            <div>
              <div className="text-[#7D879C]">Action</div>
              <div className="mt-1">
                <StatusText tone={toneForAction(data.kind)} label={String(data.kind).toUpperCase()} />
              </div>
            </div>
            <div>
              <div className="text-[#7D879C]">Member DM Status</div>
              <div className="mt-1 text-[#CBD5E1]">
                {data.dmDelivered === true ? 'Delivered' : data.dmDelivered === false ? 'Not delivered' : 'Not recorded'}
              </div>
            </div>
          </div>

          <form onSubmit={submitReason} className="space-y-2.5 rounded-xl border border-[#252D40] bg-[#0B0F1A] p-4">
            <div className="text-xs font-semibold text-[#F8FAFC]">Case Reason (Audited Revisions)</div>
            <textarea
              rows={3}
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              className="w-full rounded-lg border border-[#252D40] bg-[#101421] p-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || newReason.trim() === String(data.reason ?? '').trim() || newReason.trim().length < 2}
              className="rounded-lg bg-[#8B5CF6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-40"
            >
              Save Reason Revision
            </button>
          </form>

          {(data.reasonHistory ?? []).length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#7D879C]">Reason Edit History</div>
              <div className="space-y-2">
                {[...(data.reasonHistory ?? [])].reverse().map((rev: any, idx: number) => (
                  <div key={idx} className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-[#7D879C]">
                      <span>Edited by {rev.editedBy}</span>
                      <span className="font-mono">{formatTime(rev.at)}</span>
                    </div>
                    <div className="mt-1.5 text-[#FCA5A5] line-through">{rev.prevReason || '(empty)'}</div>
                    <div className="mt-0.5 text-[#86EFAC]">{rev.nextReason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-[#252D40] bg-[#0B0F1A] p-4">
            <div className="text-xs font-semibold text-[#F8FAFC]">Private Staff Notes ({(data.notes ?? []).length})</div>
            {(data.notes ?? []).length === 0 ? (
              <div className="text-xs text-[#7D879C]">No internal staff notes attached to this case yet.</div>
            ) : (
              <div className="space-y-2">
                {(data.notes ?? []).map((n: any) => (
                  <div key={n.id} className="rounded-lg border border-[#252D40] bg-[#101421] p-2.5 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-[#7D879C]">
                      <span className="font-mono">{n.by}</span>
                      <span className="font-mono">{formatTime(n.at)}</span>
                    </div>
                    <div className="mt-1 text-[#E2E8F0]">{n.text}</div>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={submitNote} className="flex gap-2">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Add private staff note..."
                className="flex-1 rounded-lg border border-[#252D40] bg-[#101421] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || noteText.trim().length < 2}
                className="rounded-lg bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-40"
              >
                Add Note
              </button>
            </form>
          </div>
        </div>
      )}
    </DetailDrawer>
  );
}

// ── 5. MEMBER MODERATION HISTORY ──────────────────────────────────────────────
function ModMemberHistoryPanel({
  api,
  onInspectCase,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onInspectCase: (n: number) => void;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [userId, setUserId] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const lookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = userId.trim();
    if (!clean) return;
    setLoading(true);
    try {
      const res = await api(`/member/${encodeURIComponent(clean)}`);
      setData(res);
    } catch (err: any) {
      onNotice({ tone: 'danger', message: err.message || 'Member lookup failed.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Member Moderation History"
        subtitle="Inspect any Discord member ID for verified cases, active warnings, staff notes, and scheduled timers."
      />

      <form onSubmit={lookup} className="flex flex-col sm:flex-row gap-3 rounded-xl border border-[#252D40] bg-[#101421] p-4">
        <div className="relative flex-1">
          <UserSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D879C]" />
          <input
            type="text"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            placeholder="Enter Discord User ID (e.g. 123456789012345678)..."
            className="w-full rounded-lg border border-[#252D40] bg-[#0B0F1A] py-2 pl-9 pr-3 text-sm font-mono text-[#F8FAFC] placeholder-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !userId.trim()}
          className="rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-40"
        >
          {loading ? 'Searching...' : 'Lookup Member'}
        </button>
      </form>

      {data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile label="Cases" value={String(data.summary?.totalCases ?? 0)} sub={data.name || data.userId} />
            <MetricTile label="Active Warnings" value={String(data.summary?.activeWarnings ?? 0)} tone={data.summary?.activeWarnings > 0 ? 'warn' : 'ok'} sub="Unremoved strikes" />
            <MetricTile label="Staff Notes" value={String(data.summary?.staffNotes ?? 0)} sub="Internal records" />
            <MetricTile label="Scheduled Jobs" value={String(data.summary?.scheduledActions ?? 0)} tone="accent" sub="Pending expirations" />
          </div>

          <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
            <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Case History</h3>
            {(data.cases ?? []).length === 0 ? (
              <EmptyPanel title="Clean case record" description="No moderation cases are recorded for this user ID." />
            ) : (
              <div className="divide-y divide-[#1E2538]">
                {(data.cases ?? []).map((c: any) => (
                  <button
                    key={c.n}
                    type="button"
                    onClick={() => onInspectCase(c.n)}
                    className="w-full flex items-center justify-between gap-4 py-2.5 text-left hover:bg-[#151B2B] px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#22D3EE]">#{c.n}</span>
                        <StatusText tone={toneForAction(c.kind)} label={String(c.kind).toUpperCase()} />
                        <span className="text-[#7D879C]">by {c.modName || c.mod}</span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#CBD5E1]">{c.reason || 'No reason provided'}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#7D879C]">{formatAgo(c.at)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
              <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Active Warnings</h3>
              {(data.activeWarnings ?? []).length === 0 ? (
                <EmptyPanel title="No active warnings" description="This user has no active warning points." />
              ) : (
                <div className="space-y-2">
                  {(data.activeWarnings ?? []).map((w: any, idx: number) => (
                    <div key={w.id ?? idx} className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3 text-xs">
                      <div className="flex justify-between text-[#7D879C]">
                        <span className="font-mono">Warn #{w.id ?? idx + 1} · by {w.modId ?? w.by ?? 'mod'}</span>
                        <span className="font-mono">{formatAgo(w.ts ?? w.at ?? 0)}</span>
                      </div>
                      <div className="mt-1 text-[#F8FAFC]">{w.reason || 'No reason'}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
              <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Member Staff Notes</h3>
              {(data.staffNotes ?? []).length === 0 ? (
                <EmptyPanel title="No staff notes" description="Use /modcenter note to attach private member context." />
              ) : (
                <div className="space-y-2">
                  {(data.staffNotes ?? []).map((n: any, idx: number) => (
                    <div key={n.id ?? idx} className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3 text-xs">
                      <div className="flex justify-between text-[#7D879C]">
                        <span className="font-mono">{n.by ?? 'staff'}</span>
                        <span className="font-mono">{formatAgo(n.at ?? n.ts ?? 0)}</span>
                      </div>
                      <div className="mt-1 text-[#F8FAFC]">{n.text ?? n.note}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── 6. SCHEDULED ACTIONS ──────────────────────────────────────────────────────
function ModScheduledPanel({
  api,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/scheduled');
      setItems(res.items ?? []);
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load scheduled actions.' });
    } finally {
      setLoading(false);
    }
  }, [api, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <SecPanelHeader
        title="Scheduled Temporary Moderation Actions"
        subtitle="Pending automated unbans, jail releases, and timed moderation expirations stored across restarts."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#1E263D]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        }
      />

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        {loading ? (
          <LoadingPanel label="Loading scheduled jobs..." />
        ) : items.length === 0 ? (
          <EmptyPanel title="No scheduled moderation jobs" description="Temporary bans and timed releases will appear here with live countdowns." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#252D40] text-[#7D879C]">
                  <th className="pb-2.5 font-medium">Job Type</th>
                  <th className="pb-2.5 font-medium">Target</th>
                  <th className="pb-2.5 font-medium">Scheduled For</th>
                  <th className="pb-2.5 font-medium text-right">Countdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2538]">
                {items.map((j) => (
                  <tr key={j.id} className="hover:bg-[#151B2B]/50">
                    <td className="py-2.5 font-mono font-semibold text-[#8B5CF6]">{String(j.kind).toUpperCase()}</td>
                    <td className="py-2.5 text-[#F8FAFC]">
                      {j.targetName || j.targetId || '—'}
                      {j.targetId && <span className="ml-1.5 font-mono text-[10px] text-[#7D879C]">{j.targetId}</span>}
                    </td>
                    <td className="py-2.5 font-mono text-[#A1AABD]">{formatTime(j.runAt)}</td>
                    <td className="py-2.5 text-right font-mono text-[#22D3EE]">
                      <Clock className="mr-1 inline h-3 w-3" />
                      {formatRemaining(j.runAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── 7. STAFF ACTIVITY & AUDIT LOGS ────────────────────────────────────────────
function ModStaffAuditPanel({
  api,
  onNotice,
}: {
  api: Nebula2ApiFn;
  onNotice: (n: { tone: 'ok' | 'warn' | 'danger' | 'info'; message: string }) => void;
}) {
  const [days, setDays] = useState<number>(30);
  const [staff, setStaff] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, aRes] = await Promise.all([api(`/staff?days=${days}`), api('/audit')]);
      setStaff(sRes.staff ?? []);
      setAudit(aRes.items ?? []);
    } catch (e: any) {
      onNotice({ tone: 'danger', message: e.message || 'Failed to load staff analytics.' });
    } finally {
      setLoading(false);
    }
  }, [api, days, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <SecPanelHeader
        title="Staff Activity & Moderation Audit Trail"
        subtitle="Real moderation workload by staff member and immutable configuration/case audit records."
        actions={
          <div className="flex items-center gap-1 rounded-lg border border-[#252D40] bg-[#0B0F1A] p-1">
            {[
              { label: '7d', v: 7 },
              { label: '30d', v: 30 },
              { label: '90d', v: 90 },
              { label: 'All', v: 0 },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setDays(opt.v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  days === opt.v ? 'bg-[#8B5CF6] text-white' : 'text-[#A1AABD] hover:text-[#F8FAFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Users className="h-4 w-4 text-[#8B5CF6]" /> Moderator Breakdown ({days === 0 ? 'All-time' : `Last ${days} days`})
        </div>
        {loading ? (
          <LoadingPanel label="Computing moderator breakdown..." />
        ) : staff.length === 0 ? (
          <EmptyPanel title="No moderator actions in selected window" description="Switch the time window or execute moderation commands to populate metrics." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#252D40] text-[#7D879C]">
                  <th className="pb-2.5 font-medium">Moderator</th>
                  <th className="pb-2.5 font-medium text-right">Total</th>
                  <th className="pb-2.5 font-medium text-right">Bans</th>
                  <th className="pb-2.5 font-medium text-right">Kicks</th>
                  <th className="pb-2.5 font-medium text-right">Timeouts</th>
                  <th className="pb-2.5 font-medium text-right">Warns</th>
                  <th className="pb-2.5 font-medium text-right">Purges</th>
                  <th className="pb-2.5 font-medium text-right">Other</th>
                  <th className="pb-2.5 font-medium text-right">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2538]">
                {staff.map((m) => (
                  <tr key={m.modId} className="hover:bg-[#151B2B]/50">
                    <td className="py-2.5 text-[#F8FAFC] font-medium">
                      {m.name || m.modId}
                      <span className="ml-1.5 font-mono text-[10px] text-[#7D879C]">{m.modId}</span>
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold text-[#F8FAFC]">{m.total}</td>
                    <td className="py-2.5 text-right font-mono text-[#FCA5A5]">{m.bans}</td>
                    <td className="py-2.5 text-right font-mono text-[#FCA5A5]">{m.kicks}</td>
                    <td className="py-2.5 text-right font-mono text-[#FCD34D]">{m.timeouts}</td>
                    <td className="py-2.5 text-right font-mono text-[#FCD34D]">{m.warns}</td>
                    <td className="py-2.5 text-right font-mono text-[#22D3EE]">{m.purges}</td>
                    <td className="py-2.5 text-right font-mono text-[#A1AABD]">{m.other}</td>
                    <td className="py-2.5 text-right font-mono text-[#7D879C]">{formatAgo(m.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <FileText className="h-4 w-4 text-[#22D3EE]" /> Moderation Audit Trail
        </div>
        {audit.length === 0 ? (
          <EmptyPanel title="No moderation audit events yet" description="Policy updates, case reason edits, and staff notes are recorded here." />
        ) : (
          <div className="divide-y divide-[#1E2538]">
            {audit.map((a, idx) => (
              <div key={idx} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-2.5 text-xs">
                <div>
                  <span className="font-mono font-semibold text-[#8B5CF6]">{a.feature}</span>
                  <span className="mx-2 text-[#475569]">·</span>
                  <span className="text-[#E2E8F0]">{a.detail}</span>
                </div>
                <div className="font-mono text-[11px] text-[#7D879C]">
                  {a.actorId || a.userId} · {formatTime(a.ts ?? a.at ?? 0)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export { Gavel };
