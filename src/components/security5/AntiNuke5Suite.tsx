import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckSquare,
  FlaskConical,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import {
  ActionSelector,
  ANTINUKE_ACTIONS,
  ConfirmDialog,
  EmptyPanel,
  formatAgo,
  formatTime,
  LoadingPanel,
  MetricTile,
  NoticeBanner,
  NumberField,
  ProtectionSwitch,
  SaveBar,
  SecPanelHeader,
  StatusText,
  SubNavButton,
  TextField,
  type Sec5ApiFn,
} from './SecurityPrimitives.tsx';

export type AntiNukePanelId =
  | 'overview'
  | 'protection'
  | 'activity'
  | 'channel'
  | 'role'
  | 'permission'
  | 'webhook'
  | 'bots'
  | 'admins'
  | 'anomaly'
  | 'responses'
  | 'emergency'
  | 'incidents'
  | 'investigation'
  | 'audit'
  | 'settings';

const NAV_GROUPS: { group: string; items: { id: AntiNukePanelId; label: string }[] }[] = [
  {
    group: 'Command & Telemetry',
    items: [
      { id: 'overview', label: 'Anti-Nuke Overview' },
      { id: 'protection', label: 'Protection Configuration' },
      { id: 'activity', label: 'Admin Activity Monitor' },
      { id: 'anomaly', label: 'Suspicious Activity' },
    ],
  },
  {
    group: 'Resource Guards',
    items: [
      { id: 'channel', label: 'Channel Protection' },
      { id: 'role', label: 'Role Protection' },
      { id: 'permission', label: 'Permission Protection' },
      { id: 'webhook', label: 'Webhook Protection' },
      { id: 'bots', label: 'Bot Authorization' },
      { id: 'admins', label: 'Trusted Administrators' },
    ],
  },
  {
    group: 'Response & Forensics',
    items: [
      { id: 'responses', label: 'Response Policies' },
      { id: 'emergency', label: 'Emergency Security Mode' },
      { id: 'incidents', label: 'Security Incidents' },
      { id: 'investigation', label: 'Incident Investigation' },
      { id: 'audit', label: 'Security Audit Logs' },
      { id: 'settings', label: 'Anti-Nuke Settings' },
    ],
  },
];

const CATEGORY_KEYS = ['channel', 'role', 'permission', 'webhook', 'server', 'banKick', 'integration', 'botAdd'] as const;

function attributionTone(status: string): 'ok' | 'warn' | 'muted' {
  if (status === 'verified') return 'ok';
  if (status === 'uncertain') return 'warn';
  return 'muted';
}

function severityTone(sev: string): 'danger' | 'warn' | 'info' | 'muted' {
  if (sev === 'critical') return 'danger';
  if (sev === 'high') return 'warn';
  if (sev === 'medium') return 'info';
  return 'muted';
}

export function AntiNuke5Suite({
  secApi,
  initialPanel = 'overview',
}: {
  secApi: Sec5ApiFn;
  initialPanel?: AntiNukePanelId;
}) {
  const [panel, setPanel] = useState<AntiNukePanelId>(initialPanel);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'danger' | 'info'; message: string } | null>(null);

  const [savedConfig, setSavedConfig] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);

  // Investigation & search
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [noteText, setNoteText] = useState('');
  const [evLabel, setEvLabel] = useState('');
  const [evDetail, setEvDetail] = useState('');
  const [evUrl, setEvUrl] = useState('');

  // Protected access forms
  const [newAdminId, setNewAdminId] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');
  const [newAdminCap, setNewAdminCap] = useState(10);
  const [newRoleId, setNewRoleId] = useState('');
  const [newMemberId, setNewMemberId] = useState('');
  const [newBotId, setNewBotId] = useState('');

  // Emergency modal
  const [emergencyModal, setEmergencyModal] = useState<{ targetActive: boolean; reason: string } | null>(null);
  const [drillCategory, setDrillCategory] = useState<string>('channel');
  const [drillBusy, setDrillBusy] = useState(false);

  const dirty = useMemo(() => {
    if (!savedConfig || !draft) return false;
    return JSON.stringify(savedConfig) !== JSON.stringify(draft);
  }, [savedConfig, draft]);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await secApi('/antinuke');
      setSavedConfig(res.config);
      setDraft(structuredClone(res.config));
      setIncidents(res.incidents ?? []);
      setApprovals(res.approvals ?? []);
      setActivity(res.activity ?? []);
      setAudit(res.audit ?? []);
      if (!selectedIncidentId && res.incidents?.length > 0) {
        setSelectedIncidentId(res.incidents[0].id);
      }
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to load Anti-Nuke 5.0 telemetry.' });
    } finally {
      setLoading(false);
    }
  }, [secApi, selectedIncidentId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const saveConfig = async () => {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await secApi('/antinuke', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      setSavedConfig(res.config);
      setDraft(structuredClone(res.config));
      setNotice({ tone: 'ok', message: 'Anti-Nuke 5.0 configuration saved and written to immutable audit log.' });
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to save Anti-Nuke configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const patchCategory = (cat: string, patch: Record<string, any>) => {
    setDraft((prev: any) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [cat]: { ...prev.categories[cat], ...patch },
      },
    }));
  };

  const mutateProtected = async (payload: Record<string, any>, successMsg: string) => {
    setSaving(true);
    setNotice(null);
    try {
      await secApi('/antinuke/protected', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNotice({ tone: 'ok', message: successMsg });
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Protected access update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const decideApproval = async (approvalId: string, decision: 'approved' | 'rejected') => {
    setSaving(true);
    try {
      await secApi(`/antinuke/approvals/${approvalId}`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setNotice({ tone: 'ok', message: `High-impact action ${decision}.` });
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to record approval decision.' });
    } finally {
      setSaving(false);
    }
  };

  const confirmEmergencyToggle = async () => {
    if (!emergencyModal) return;
    setSaving(true);
    try {
      await secApi('/antinuke/emergency', {
        method: 'POST',
        body: JSON.stringify({
          active: emergencyModal.targetActive,
          confirmed: true,
          reason: emergencyModal.reason || (emergencyModal.targetActive ? 'Manual emergency lockdown' : 'Incident resolved'),
        }),
      });
      setNotice({
        tone: emergencyModal.targetActive ? 'warn' : 'ok',
        message: emergencyModal.targetActive
          ? 'Emergency Security Mode ACTIVATED. Sensitivity increased and high-impact approvals enforced.'
          : 'Emergency Security Mode DEACTIVATED.',
      });
      setEmergencyModal(null);
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Emergency mode update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const toggleChecklist = async (checklistItemId: string, done: boolean) => {
    try {
      await secApi('/antinuke/emergency', {
        method: 'POST',
        body: JSON.stringify({ checklistItemId, done }),
      });
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to update recovery checklist.' });
    }
  };

  const runIncidentAction = async (incidentId: string, payload: Record<string, any>, msg: string) => {
    setSaving(true);
    try {
      await secApi(`/antinuke/incidents/${incidentId}/action`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNotice({ tone: 'ok', message: msg });
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Incident update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const runDrill = async () => {
    setDrillBusy(true);
    setNotice(null);
    try {
      const res = await secApi('/antinuke/simulate', {
        method: 'POST',
        body: JSON.stringify({ category: drillCategory }),
      });
      setNotice({
        tone: 'info',
        message: res.result?.incident
          ? `Non-destructive drill created incident ${res.result.incident.id} (${res.result.incident.severity}).`
          : 'Drill executed cleanly (no threshold breached or cooldown active).',
      });
      await loadState();
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Drill failed.' });
    } finally {
      setDrillBusy(false);
    }
  };

  if (loading || !draft) {
    return <LoadingPanel label="Loading Anti-Nuke 5.0 protection engine…" />;
  }

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const openIncidents = incidents.filter((i) => ['open', 'investigating', 'escalated'].includes(i.status));
  const activeIncident = incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null;

  const renderCategoryPolicyEditor = (catKey: string, title: string, subtitle: string) => {
    const pol = draft.categories[catKey];
    if (!pol) return null;
    return (
      <div className="space-y-5">
        <SecPanelHeader title={title} subtitle={subtitle} />
        <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
          <ProtectionSwitch
            label={`Enable ${pol.label}`}
            description="Monitors Discord Gateway and Audit Log events for rapid destructive changes in this category."
            checked={pol.enabled}
            onChange={(v) => patchCategory(catKey, { enabled: v })}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NumberField
              label="Burst Threshold"
              hint="Number of actions inside the time window required to open an incident."
              value={pol.threshold}
              min={1}
              max={50}
              suffix="events"
              onChange={(v) => patchCategory(catKey, { threshold: v })}
            />
            <NumberField
              label="Detection Window"
              value={pol.windowSec}
              min={5}
              max={600}
              suffix="sec"
              onChange={(v) => patchCategory(catKey, { windowSec: v })}
            />
          </div>
          <ProtectionSwitch
            label="Single-Event Anti-False-Positive Protection"
            description="Prevents automated punishment on a single isolated administrative event."
            checked={pol.singleEventExempt}
            onChange={(v) => patchCategory(catKey, { singleEventExempt: v })}
          />
          <ProtectionSwitch
            label="Require Human Approval for High-Impact Responses"
            description="Queues permission strips or quarantines for explicit operator confirmation instead of acting blindly."
            checked={pol.requireHumanApprovalForHighImpact}
            onChange={(v) => patchCategory(catKey, { requireHumanApprovalForHighImpact: v })}
          />
          <ActionSelector
            label="Response Sequence"
            options={ANTINUKE_ACTIONS}
            selected={pol.responses ?? []}
            onChange={(responses) => patchCategory(catKey, { responses })}
          />
        </div>
        <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {notice && <NoticeBanner tone={notice.tone} message={notice.message} onClose={() => setNotice(null)} />}

      {draft.emergency.active && (
        <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="text-sm font-semibold text-[#FECACA]">EMERGENCY SECURITY MODE ACTIVE</div>
              <div className="text-xs text-[#FECACA]/85">
                {draft.emergency.reason || 'Manual emergency lockdown'} · Activated {formatAgo(draft.emergency.activatedAt)} by {draft.emergency.activatedBy}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPanel('emergency')}
            className="rounded-lg bg-[#EF4444] hover:bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white shrink-0"
          >
            Manage Emergency Mode
          </button>
        </div>
      )}

      {/* Mobile Panel Picker */}
      <div className="lg:hidden rounded-xl border border-[#252D40] bg-[#101421] p-3">
        <label className="block text-[11px] font-medium uppercase tracking-wider text-[#7D89A3] mb-1.5">
          Anti-Nuke 5.0 Panel
        </label>
        <select
          value={panel}
          onChange={(e) => setPanel(e.target.value as AntiNukePanelId)}
          className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
        >
          {NAV_GROUPS.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.items.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-5 items-start">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block rounded-xl border border-[#252D40] bg-[#101421] p-3 space-y-4 sticky top-20">
          {NAV_GROUPS.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <div className="px-3 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#7D89A3]">
                {grp.group}
              </div>
              {grp.items.map((item) => {
                let meta: string | undefined;
                if (item.id === 'incidents' && openIncidents.length > 0) meta = String(openIncidents.length);
                else if (item.id === 'emergency' && draft.emergency.active) meta = 'LIVE';
                else if (item.id === 'admins') meta = String(draft.protectedAccess.trustedAdmins.length);
                else if (item.id in draft.categories) meta = draft.categories[item.id]?.enabled ? 'ON' : 'OFF';
                return (
                  <SubNavButton
                    key={item.id}
                    active={panel === item.id}
                    label={item.label}
                    meta={meta}
                    onClick={() => setPanel(item.id)}
                  />
                );
              })}
            </div>
          ))}
        </aside>

        {/* Panel Body */}
        <div className="min-w-0 space-y-5">
          {/* 1. OVERVIEW */}
          {panel === 'overview' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Anti-Nuke 5.0 Overview"
                subtitle="Real-time administrative anomaly monitoring, honest Discord audit-log attribution, human-in-the-loop response gating, and immutable forensic logging."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadState()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
                <MetricTile
                  label="Anti-Nuke Status"
                  value={draft.emergency.active ? 'Emergency' : draft.enabled ? 'Armed' : 'Standby'}
                  tone={draft.emergency.active ? 'danger' : draft.enabled ? 'ok' : 'warn'}
                  sub={`${Object.values(draft.categories).filter((c: any) => c.enabled).length}/8 guards active`}
                />
                <MetricTile
                  label="Open Incidents"
                  value={openIncidents.length}
                  tone={openIncidents.length > 0 ? 'warn' : 'ok'}
                  sub={`${incidents.length} total recorded`}
                />
                <MetricTile
                  label="Pending Approvals"
                  value={pendingApprovals.length}
                  tone={pendingApprovals.length > 0 ? 'warn' : 'default'}
                  sub="High-impact response gates"
                />
                <MetricTile
                  label="Protected Access"
                  value={draft.protectedAccess.trustedAdmins.length}
                  tone="accent"
                  sub={`${draft.protectedAccess.protectedRoles.length} roles · ${draft.protectedAccess.authorizedBots.length} bots`}
                />
              </div>

              {/* Pending Human Approvals */}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">Pending High-Impact Response Approvals</h3>
                    <p className="text-xs text-[#A1AABD]">Automated permission strips or quarantines paused for operator authorization.</p>
                  </div>
                </div>
                {pendingApprovals.length === 0 ? (
                  <p className="text-xs text-[#7D89A3]">No pending high-impact approvals right now.</p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingApprovals.map((ap: any) => (
                      <div key={ap.id} className="rounded-lg border border-[#F59E0B]/35 bg-[#080A12] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs space-y-0.5">
                          <div className="font-semibold text-[#F8FAFC]">
                            {ap.requestedAction} · Incident <span className="font-mono">{ap.incidentId}</span>
                          </div>
                          <div className="text-[#A1AABD]">{ap.reason}</div>
                          <div className="font-mono text-[11px] text-[#7D89A3]">
                            Actor: {ap.actorId ?? 'Unattributed'} · {formatAgo(ap.ts)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void decideApproval(ap.id, 'approved')}
                            className="rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/40 hover:bg-[#22C55E]/25 px-3 py-1.5 text-xs font-medium text-[#BBF7D0]"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void decideApproval(ap.id, 'rejected')}
                            className="rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 hover:bg-[#EF4444]/25 px-3 py-1.5 text-xs font-medium text-[#FECACA]"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Safe Non-Destructive Drill */}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <FlaskConical className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                  <span>Controlled Non-Destructive Incident Drill</span>
                </div>
                <p className="text-xs text-[#A1AABD]">
                  Test the Anti-Nuke 5.0 detection pipeline, incident creation, approval gating, and hash-chained audit trail using simulated events without touching Discord channels, roles, or members.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={drillCategory}
                    onChange={(e) => setDrillCategory(e.target.value)}
                    className="rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    {CATEGORY_KEYS.map((k) => (
                      <option key={k} value={k}>{draft.categories[k]?.label ?? k}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={drillBusy}
                    onClick={() => void runDrill()}
                    className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white"
                  >
                    {drillBusy ? 'Running Drill…' : 'Run Safe Pipeline Drill'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. PROTECTION CONFIGURATION */}
          {panel === 'protection' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Anti-Nuke Protection Configuration"
                subtitle="Global arming controls, anti-false-positive safeguards, and per-category quick switches."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <ProtectionSwitch
                  label="Arm Anti-Nuke 5.0 Engine"
                  description="Synchronized with legacy Anti-Nuke shield so Discord event hooks and dashboard telemetry stay unified."
                  checked={draft.enabled}
                  onChange={(v) => setDraft({ ...draft, enabled: v })}
                />
                <ProtectionSwitch
                  label="Never Auto-Punish on a Single Isolated Event"
                  description="Hard safety rail preventing accidental moderation during normal single-click staff actions."
                  checked={draft.neverAutoPunishSingleEvent}
                  onChange={(v) => setDraft({ ...draft, neverAutoPunishSingleEvent: v })}
                />
                <div className="divide-y divide-[#252D40] pt-2">
                  {CATEGORY_KEYS.map((k) => {
                    const pol = draft.categories[k];
                    return (
                      <div key={k} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-[#F8FAFC]">{pol.label}</div>
                          <div className="text-xs text-[#A1AABD] font-mono">
                            Threshold {pol.threshold} / {pol.windowSec}s · Responses: {(pol.responses ?? []).join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => patchCategory(k, { enabled: !pol.enabled })}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                            pol.enabled
                              ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#BBF7D0]'
                              : 'border-[#252D40] bg-[#151B2B] text-[#A1AABD]'
                          }`}
                        >
                          {pol.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 3. ADMINISTRATIVE ACTIVITY MONITOR */}
          {panel === 'activity' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Administrative Activity Monitor"
                subtitle="Chronological stream of privileged guild changes with explicit Discord audit-log attribution transparency (verified, uncertain, or unavailable)."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadState()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              {activity.length === 0 ? (
                <EmptyPanel title="No Administrative Events Recorded" description="Channel, role, webhook, permission, ban/kick, and bot events monitored by Anti-Nuke 5.0 appear here." />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Category / Event</th>
                          <th className="py-3 px-4">Actor</th>
                          <th className="py-3 px-4">Attribution</th>
                          <th className="py-3 px-4">Burst</th>
                          <th className="py-3 px-4">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {activity.map((ev: any) => (
                          <tr key={ev.id} className={ev.anomalous ? 'bg-[#EF4444]/5' : ''}>
                            <td className="py-3 px-4 font-mono text-[#7D89A3] whitespace-nowrap">{formatAgo(ev.ts)}</td>
                            <td className="py-3 px-4">
                              <div className="font-mono text-[#F8FAFC]">{ev.category}</div>
                              <div className="text-[11px] text-[#7D89A3]">{ev.eventType}</div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[#CBD5E1]">{ev.actorId ?? 'Unattributed'}</td>
                            <td className="py-3 px-4">
                              <StatusText tone={attributionTone(ev.attribution)} label={ev.attribution} />
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#F8FAFC]">
                              {ev.burstCount} (x-cat {ev.crossCategoryBurst})
                            </td>
                            <td className="py-3 px-4 text-[#A1AABD] max-w-md truncate">{ev.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4-7. RESOURCE CATEGORY PANELS */}
          {panel === 'channel' && renderCategoryPolicyEditor('channel', 'Channel Protection', 'Monitors channel deletions, bulk creations, and destructive overwrites.')}
          {panel === 'role' && renderCategoryPolicyEditor('role', 'Role Protection', 'Monitors role deletions, sudden role spam, and protected role modifications.')}
          {panel === 'permission' && renderCategoryPolicyEditor('permission', 'Permission Protection', 'Tracks Administrator, Manage Guild, Manage Roles, and dangerous permission escalations.')}
          {panel === 'webhook' && renderCategoryPolicyEditor('webhook', 'Webhook Protection', 'Monitors rapid webhook creation/deletion that attackers use for mass spam or tokenless raids.')}

          {/* 8. BOT AUTHORIZATION */}
          {panel === 'bots' && (
            <div className="space-y-5">
              {renderCategoryPolicyEditor('botAdd', 'Bot Authorization Guard', 'Controls unauthorized bot additions and tracks explicitly authorized bot accounts.')}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">Authorized Bot Allowlist</h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newBotId}
                    onChange={(e) => setNewBotId(e.target.value)}
                    placeholder="Bot User Snowflake ID (16–22 digits)"
                    className="flex-1 min-w-[220px] rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="button"
                    disabled={saving || !newBotId.trim()}
                    onClick={async () => {
                      await mutateProtected({ action: 'add_bot', targetId: newBotId.trim() }, 'Authorized bot added.');
                      setNewBotId('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Authorize Bot
                  </button>
                </div>
                {draft.protectedAccess.authorizedBots.length === 0 ? (
                  <p className="text-xs text-[#7D89A3]">No explicitly authorized bots listed.</p>
                ) : (
                  <div className="divide-y divide-[#252D40]">
                    {draft.protectedAccess.authorizedBots.map((id: string) => (
                      <div key={id} className="py-2.5 flex items-center justify-between text-xs">
                        <span className="font-mono text-[#F8FAFC]">{id}</span>
                        <button
                          type="button"
                          onClick={() => void mutateProtected({ action: 'remove_bot', targetId: id }, 'Bot authorization revoked.')}
                          className="text-[#EF4444] hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 9. TRUSTED ADMINISTRATORS & PROTECTED ACCESS */}
          {panel === 'admins' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Trusted Administrators & Protected Access"
                subtitle="Trusted admins receive elevated per-minute action caps but remain continuously logged and audited — no blind bypasses."
              />

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">Trusted Administrators</h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <TextField label="User Snowflake ID" value={newAdminId} placeholder="123456789012345678" mono onChange={setNewAdminId} />
                  <TextField label="Label / Role" value={newAdminLabel} placeholder="Lead Operations Admin" onChange={setNewAdminLabel} />
                  <NumberField label="Max Actions / Min" value={newAdminCap} min={3} max={40} onChange={setNewAdminCap} />
                  <button
                    type="button"
                    disabled={saving || !newAdminId.trim()}
                    onClick={async () => {
                      await mutateProtected(
                        { action: 'add_admin', targetId: newAdminId.trim(), label: newAdminLabel.trim(), maxActionsPerMinute: newAdminCap },
                        'Trusted administrator recorded (still logged & monitored).',
                      );
                      setNewAdminId('');
                      setNewAdminLabel('');
                    }}
                    className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Add Trusted Admin
                  </button>
                </div>

                {draft.protectedAccess.trustedAdmins.length === 0 ? (
                  <p className="text-xs text-[#7D89A3]">No trusted administrators configured yet.</p>
                ) : (
                  <div className="divide-y divide-[#252D40]">
                    {draft.protectedAccess.trustedAdmins.map((a: any) => (
                      <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-medium text-[#F8FAFC]">{a.label}</div>
                          <div className="font-mono text-[#7D89A3]">
                            {a.id} · Cap {a.maxActionsPerMinute}/min · Added {formatAgo(a.addedAt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusText tone="info" label="Logged & Monitored" />
                          <button
                            type="button"
                            onClick={() => void mutateProtected({ action: 'remove_admin', targetId: a.id }, 'Trusted administrator removed.')}
                            className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#EF4444] p-1.5 text-[#EF4444]"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">Protected Roles</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newRoleId}
                      onChange={(e) => setNewRoleId(e.target.value)}
                      placeholder="Role Snowflake ID"
                      className="flex-1 rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
                    />
                    <button
                      type="button"
                      disabled={saving || !newRoleId.trim()}
                      onClick={async () => {
                        await mutateProtected({ action: 'add_role', targetId: newRoleId.trim() }, 'Protected role added.');
                        setNewRoleId('');
                      }}
                      className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-2 text-xs text-[#F8FAFC]"
                    >
                      Add
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {draft.protectedAccess.protectedRoles.map((id: string) => (
                      <div key={id} className="flex items-center justify-between text-xs font-mono text-[#CBD5E1] py-1">
                        <span>{id}</span>
                        <button type="button" onClick={() => void mutateProtected({ action: 'remove_role', targetId: id }, 'Protected role removed.')} className="text-[#EF4444]">Remove</button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">Protected Members</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMemberId}
                      onChange={(e) => setNewMemberId(e.target.value)}
                      placeholder="Member Snowflake ID"
                      className="flex-1 rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
                    />
                    <button
                      type="button"
                      disabled={saving || !newMemberId.trim()}
                      onClick={async () => {
                        await mutateProtected({ action: 'add_member', targetId: newMemberId.trim() }, 'Protected member added.');
                        setNewMemberId('');
                      }}
                      className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-2 text-xs text-[#F8FAFC]"
                    >
                      Add
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {draft.protectedAccess.protectedMembers.map((id: string) => (
                      <div key={id} className="flex items-center justify-between text-xs font-mono text-[#CBD5E1] py-1">
                        <span>{id}</span>
                        <button type="button" onClick={() => void mutateProtected({ action: 'remove_member', targetId: id }, 'Protected member removed.')} className="text-[#EF4444]">Remove</button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">Access Change History</h3>
                {(draft.protectedAccess.history ?? []).length === 0 ? (
                  <p className="text-xs text-[#7D89A3]">No protected-access modifications logged yet.</p>
                ) : (
                  <div className="divide-y divide-[#252D40] text-xs">
                    {draft.protectedAccess.history.slice(0, 20).map((h: any) => (
                      <div key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#CBD5E1]">{h.detail}</span>
                        <span className="font-mono text-[#7D89A3]">{h.actorId} · {formatAgo(h.ts)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 10. SUSPICIOUS ACTIVITY DETECTION */}
          {panel === 'anomaly' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Cross-Category Administrative Anomaly Detection"
                subtitle="Detects coordinated multi-category destructive velocity (e.g. role deletion + webhook creation + channel removal within one burst window)."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <NumberField
                    label="Cross-Category Burst Threshold"
                    hint="Total administrative events across all categories by one actor inside the anomaly window."
                    value={draft.anomalyCrossCategoryThreshold}
                    min={2}
                    max={30}
                    suffix="events"
                    onChange={(v) => setDraft({ ...draft, anomalyCrossCategoryThreshold: v })}
                  />
                  <NumberField
                    label="Anomaly Window"
                    value={draft.anomalyWindowSec}
                    min={5}
                    max={300}
                    suffix="sec"
                    onChange={(v) => setDraft({ ...draft, anomalyWindowSec: v })}
                  />
                </div>
                <ProtectionSwitch
                  label="Single-Event Safety Guard"
                  description="Ensures an isolated administrative change never triggers automated punishment."
                  checked={draft.neverAutoPunishSingleEvent}
                  onChange={(v) => setDraft({ ...draft, neverAutoPunishSingleEvent: v })}
                />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 11. RESPONSE POLICIES */}
          {panel === 'responses' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Response Policies Matrix"
                subtitle="Review configured response chains across all 8 monitored Discord categories. High-impact actions respect human-approval gates and unattributed events never auto-punish."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#252D40] text-[#A1AABD]">
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Threshold</th>
                        <th className="py-3 px-4">Human Approval Gate</th>
                        <th className="py-3 px-4">Configured Responses</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252D40]">
                      {CATEGORY_KEYS.map((k) => {
                        const pol = draft.categories[k];
                        return (
                          <tr key={k}>
                            <td className="py-3 px-4 font-medium text-[#F8FAFC]">{pol.label}</td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#CBD5E1]">{pol.threshold} / {pol.windowSec}s</td>
                            <td className="py-3 px-4">
                              <StatusText
                                tone={pol.requireHumanApprovalForHighImpact ? 'info' : 'warn'}
                                label={pol.requireHumanApprovalForHighImpact ? 'Approval Required' : 'Direct Policy'}
                              />
                            </td>
                            <td className="py-3 px-4 text-[#A1AABD]">{(pol.responses ?? []).join(', ')}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 12. EMERGENCY SECURITY MODE */}
          {panel === 'emergency' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Emergency Security Mode"
                subtitle="Manual high-alert posture that tightens burst thresholds, mandates human approvals for risky admin actions, and tracks a persistent operator recovery checklist."
                actions={
                  <button
                    type="button"
                    onClick={() =>
                      setEmergencyModal({
                        targetActive: !draft.emergency.active,
                        reason: '',
                      })
                    }
                    className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                      draft.emergency.active
                        ? 'bg-[#22C55E] hover:bg-[#16A34A]'
                        : 'bg-[#EF4444] hover:bg-[#DC2626]'
                    }`}
                  >
                    {draft.emergency.active ? 'Deactivate Emergency Mode' : 'Activate Emergency Mode'}
                  </button>
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <MetricTile
                  label="Emergency Posture"
                  value={draft.emergency.active ? 'ACTIVE' : 'Standby'}
                  tone={draft.emergency.active ? 'danger' : 'ok'}
                  sub={draft.emergency.active ? `Since ${formatAgo(draft.emergency.activatedAt)}` : 'Normal operations'}
                />
                <MetricTile
                  label="Sensitivity Multiplier"
                  value={`${draft.emergency.sensitivityMultiplier}x`}
                  tone="accent"
                  sub="Divides burst thresholds while active"
                />
                <MetricTile
                  label="Recovery Checklist"
                  value={`${(draft.emergency.checklist ?? []).filter((c: any) => c.done).length}/${(draft.emergency.checklist ?? []).length}`}
                  sub="Verified recovery items"
                />
              </div>

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">Persistent Recovery Checklist</h3>
                <p className="text-xs text-[#A1AABD]">
                  Note: Discord permanently removes deleted channels, messages, and webhooks; this checklist guides verified manual and snapshot-assisted recovery.
                </p>
                <div className="divide-y divide-[#252D40]">
                  {(draft.emergency.checklist ?? []).map((item: any) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void toggleChecklist(item.id, !item.done)}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#151B2B]/50 px-2 rounded-lg"
                    >
                      <div className="flex items-center gap-3">
                        {item.done ? (
                          <CheckSquare className="w-4 h-4 text-[#22C55E] shrink-0" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-[#7D89A3] shrink-0" aria-hidden="true" />
                        )}
                        <span className={`text-xs ${item.done ? 'line-through text-[#7D89A3]' : 'text-[#F8FAFC]'}`}>
                          {item.label}
                        </span>
                      </div>
                      {item.completedAt && (
                        <span className="font-mono text-[11px] text-[#7D89A3] shrink-0">
                          {item.completedBy} · {formatAgo(item.completedAt)}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">Emergency Activation History</h3>
                {(draft.emergency.history ?? []).length === 0 ? (
                  <p className="text-xs text-[#7D89A3]">Emergency Security Mode has never been triggered.</p>
                ) : (
                  <div className="divide-y divide-[#252D40] text-xs">
                    {draft.emergency.history.slice(0, 15).map((h: any) => (
                      <div key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-[#F8FAFC] uppercase">{h.action}</span>
                          <span className="ml-2 text-[#A1AABD]">{h.reason}</span>
                        </div>
                        <span className="font-mono text-[#7D89A3]">{h.actorId} · {formatAgo(h.ts)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 13. SECURITY INCIDENTS */}
          {panel === 'incidents' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Security Incidents"
                subtitle="Unified Anti-Nuke 5.0 and legacy security incidents with full attribution honesty and direct handoff to Investigation."
              />
              <div className="flex flex-wrap gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-[#7D89A3] absolute left-3 top-2.5" aria-hidden="true" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Filter incidents by ID, category, actor, or reason…"
                    className="w-full rounded-lg border border-[#252D40] bg-[#101421] pl-9 pr-3 py-2 text-xs text-[#F8FAFC]"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-[#252D40] bg-[#101421] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="all">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="investigating">Investigating</option>
                  <option value="acknowledged">Acknowledged</option>
                  <option value="escalated">Escalated</option>
                  <option value="resolved">Resolved</option>
                  <option value="false_positive">False Positive</option>
                </select>
              </div>
              {incidents.length === 0 ? (
                <EmptyPanel title="No Security Incidents" description="Anomalous administrative bursts and Anti-Nuke triggers appear here." />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Incident ID</th>
                          <th className="py-3 px-4">Severity</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4">Actor &amp; Attribution</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {incidents
                          .filter((i) => (statusFilter === 'all' ? true : i.status === statusFilter))
                          .filter((i) => {
                            if (!searchQ.trim()) return true;
                            const q = searchQ.toLowerCase();
                            return (
                              i.id.toLowerCase().includes(q) ||
                              i.category.toLowerCase().includes(q) ||
                              String(i.actorId ?? '').includes(q) ||
                              i.detectionReason.toLowerCase().includes(q)
                            );
                          })
                          .map((inc: any) => (
                            <tr key={inc.id} className="hover:bg-[#151B2B]/60">
                              <td className="py-3 px-4 font-mono text-[#F8FAFC]">{inc.id}</td>
                              <td className="py-3 px-4">
                                <StatusText tone={severityTone(inc.severity)} label={inc.severity} />
                              </td>
                              <td className="py-3 px-4 font-mono text-[#CBD5E1]">{inc.category}</td>
                              <td className="py-3 px-4">
                                <div className="font-mono text-[#F8FAFC]">{inc.actorId ?? 'Unattributed'}</div>
                                <div className="text-[11px] text-[#7D89A3]">{inc.attribution}</div>
                              </td>
                              <td className="py-3 px-4 font-mono text-[#CBD5E1]">{inc.status}</td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedIncidentId(inc.id);
                                    setPanel('investigation');
                                  }}
                                  className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-2.5 py-1 text-[#F8FAFC]"
                                >
                                  Investigate
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 14. INCIDENT INVESTIGATION WORKBENCH */}
          {panel === 'investigation' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Incident Investigation Workbench"
                subtitle="Inspect forensic attribution, transition incident status, attach verified evidence links, and record moderator notes."
              />
              {!activeIncident ? (
                <EmptyPanel title="No Incident Selected" description="Trigger a safe pipeline drill from Anti-Nuke Overview or select an incident from the Incidents list." />
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[#F8FAFC]">{activeIncident.id}</span>
                          <StatusText tone={severityTone(activeIncident.severity)} label={activeIncident.severity} />
                          <StatusText tone={attributionTone(activeIncident.attribution)} label={`attribution: ${activeIncident.attribution}`} />
                        </div>
                        <p className="mt-1.5 text-xs text-[#CBD5E1]">{activeIncident.detectionReason}</p>
                      </div>
                      <select
                        value={activeIncident.id}
                        onChange={(e) => setSelectedIncidentId(e.target.value)}
                        className="rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-1.5 font-mono text-xs text-[#F8FAFC]"
                      >
                        {incidents.map((i: any) => (
                          <option key={i.id} value={i.id}>{i.id} ({i.status})</option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#252D40] bg-[#080A12] p-3.5 text-xs">
                      <div><div className="text-[#7D89A3]">Status</div><div className="font-mono text-[#F8FAFC] mt-0.5">{activeIncident.status}</div></div>
                      <div><div className="text-[#7D89A3]">Actor ID</div><div className="font-mono text-[#F8FAFC] mt-0.5">{activeIncident.actorId ?? 'Unattributed'}</div></div>
                      <div><div className="text-[#7D89A3]">Audit Log ID</div><div className="font-mono text-[#F8FAFC] mt-0.5">{activeIncident.auditLogId ?? 'Unavailable'}</div></div>
                      <div><div className="text-[#7D89A3]">Recorded</div><div className="font-mono text-[#F8FAFC] mt-0.5">{formatTime(activeIncident.ts)}</div></div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(['investigate', 'acknowledge', 'escalate', 'resolve', 'false_positive'] as const).map((act) => (
                        <button
                          key={act}
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void runIncidentAction(
                              activeIncident.id,
                              { action: act },
                              `Incident status updated via "${act.replace('_', ' ')}".`,
                            )
                          }
                          className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] capitalize"
                        >
                          {act.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Notes */}
                    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F8FAFC]">Moderator Investigation Notes</h3>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Add forensic finding or staff handover note…"
                          className="flex-1 rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
                        />
                        <button
                          type="button"
                          disabled={saving || !noteText.trim()}
                          onClick={async () => {
                            await runIncidentAction(activeIncident.id, { action: 'note', note: noteText.trim() }, 'Note added to incident.');
                            setNoteText('');
                          }}
                          className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-3 py-2 text-xs font-semibold text-white"
                        >
                          Add
                        </button>
                      </div>
                      <div className="divide-y divide-[#252D40] text-xs">
                        {(activeIncident.notes ?? []).length === 0 ? (
                          <p className="text-[#7D89A3] py-2">No notes yet.</p>
                        ) : (
                          activeIncident.notes.map((n: any) => (
                            <div key={n.id} className="py-2 space-y-0.5">
                              <div className="text-[#F8FAFC]">{n.text}</div>
                              <div className="font-mono text-[11px] text-[#7D89A3]">{n.by} · {formatAgo(n.ts)}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Evidence */}
                    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F8FAFC]">Attached Evidence</h3>
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={evLabel}
                          onChange={(e) => setEvLabel(e.target.value)}
                          placeholder="Evidence label (e.g. Audit Log Snapshot)"
                          className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
                        />
                        <input
                          type="text"
                          value={evDetail}
                          onChange={(e) => setEvDetail(e.target.value)}
                          placeholder="Summary detail"
                          className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
                        />
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={evUrl}
                            onChange={(e) => setEvUrl(e.target.value)}
                            placeholder="Optional https:// reference URL"
                            className="flex-1 rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC]"
                          />
                          <button
                            type="button"
                            disabled={saving || !evLabel.trim()}
                            onClick={async () => {
                              await runIncidentAction(
                                activeIncident.id,
                                { action: 'evidence', evidenceLabel: evLabel.trim(), evidenceDetail: evDetail.trim(), evidenceUrl: evUrl.trim() || undefined },
                                'Evidence attached.',
                              );
                              setEvLabel('');
                              setEvDetail('');
                              setEvUrl('');
                            }}
                            className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-3 py-2 text-xs font-semibold text-white"
                          >
                            Attach
                          </button>
                        </div>
                      </div>
                      <div className="divide-y divide-[#252D40] text-xs">
                        {(activeIncident.evidence ?? []).length === 0 ? (
                          <p className="text-[#7D89A3] py-2">No evidence attached yet.</p>
                        ) : (
                          activeIncident.evidence.map((ev: any) => (
                            <div key={ev.id} className="py-2 space-y-0.5">
                              <div className="font-medium text-[#F8FAFC]">{ev.label}</div>
                              {ev.detail && <div className="text-[#A1AABD]">{ev.detail}</div>}
                              {ev.url && <div className="font-mono text-[11px] text-[#22D3EE] truncate">{ev.url}</div>}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 15. IMMUTABLE SECURITY AUDIT LOGS */}
          {panel === 'audit' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Immutable Security Audit Logs"
                subtitle="Append-only SHA-256 hash-chained ledger of every Security 5.0 configuration change, protected-access update, emergency toggle, approval decision, and incident action."
              />
              {audit.length === 0 ? (
                <EmptyPanel title="No Audit Entries Yet" description="All Security 5.0 administrative actions write cryptographic hash-chained entries here." />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4">Action</th>
                          <th className="py-3 px-4">Actor</th>
                          <th className="py-3 px-4">Detail</th>
                          <th className="py-3 px-4 text-right">Chain Hash</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {audit.map((row: any) => (
                          <tr key={row.id}>
                            <td className="py-3 px-4 font-mono text-[#7D89A3] whitespace-nowrap">{formatAgo(row.ts)}</td>
                            <td className="py-3 px-4 font-mono text-[#22D3EE]">{row.category}</td>
                            <td className="py-3 px-4 font-mono text-[#F8FAFC]">{row.action}</td>
                            <td className="py-3 px-4 font-mono text-[#CBD5E1]">{row.actorId}</td>
                            <td className="py-3 px-4 text-[#A1AABD] max-w-md truncate">{row.detail}</td>
                            <td className="py-3 px-4 text-right font-mono text-[11px] text-[#7D89A3]">
                              {String(row.immutableHash ?? '').slice(0, 12)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 16. ANTI-NUKE SETTINGS */}
          {panel === 'settings' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Anti-Nuke 5.0 Engine Settings & Reliability"
                subtitle="Configure Discord audit-log retry timing, event deduplication, response cooldown lock, and security alert destination."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField
                    label="Audit Log Retry Delay"
                    hint="Waits briefly when Discord Audit Logs lag behind Gateway events."
                    value={draft.auditRetryDelayMs}
                    min={100}
                    max={3000}
                    step={50}
                    suffix="ms"
                    onChange={(v) => setDraft({ ...draft, auditRetryDelayMs: v })}
                  />
                  <NumberField
                    label="Event Deduplication Window"
                    hint="Suppresses duplicate Gateway/Audit deliveries for the same event."
                    value={draft.dedupeWindowSec}
                    min={5}
                    max={120}
                    suffix="sec"
                    onChange={(v) => setDraft({ ...draft, dedupeWindowSec: v })}
                  />
                  <NumberField
                    label="Response Cooldown Lock"
                    hint="Prevents duplicate automated enforcement loops on the same actor."
                    value={draft.responseCooldownSec}
                    min={5}
                    max={300}
                    suffix="sec"
                    onChange={(v) => setDraft({ ...draft, responseCooldownSec: v })}
                  />
                </div>
                <div className="max-w-md">
                  <TextField
                    label="Security Alert Channel ID"
                    value={draft.alertChannelId}
                    placeholder="Discord Channel Snowflake ID"
                    mono
                    onChange={(v) => setDraft({ ...draft, alertChannelId: v })}
                  />
                </div>
                <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-4 text-xs text-[#A1AABD] space-y-1.5">
                  <div className="font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                    <span>Platform Honesty &amp; Discord Constraints</span>
                  </div>
                  <p>
                    1. Discord Gateway events arrive before Audit Logs settle; when an Audit Log entry is delayed or missing permissions, NEBULA marks attribution as <span className="font-mono text-[#F8FAFC]">unavailable</span> and never fabricates an actor or auto-punishes.
                  </p>
                  <p>
                    2. Discord cannot restore permanently deleted message histories or webhooks once removed; use SQLite Backups and the Emergency Recovery Checklist for structured recovery.
                  </p>
                  <p>
                    3. Bot role hierarchy strictly bounds what Discord permits the bot to quarantine or strip.
                  </p>
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}
        </div>
      </div>

      {/* Emergency Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(emergencyModal)}
        title={emergencyModal?.targetActive ? 'Activate Emergency Security Mode?' : 'Deactivate Emergency Security Mode?'}
        description={
          emergencyModal?.targetActive
            ? 'This immediately increases Anti-Nuke sensitivity, enforces human approvals for high-impact administrative responses, and records an immutable audit event.'
            : 'Returns Anti-Nuke 5.0 to standard configured thresholds while preserving the recovery checklist and audit log.'
        }
        confirmLabel={emergencyModal?.targetActive ? 'Confirm Emergency Activation' : 'Confirm Deactivation'}
        danger={Boolean(emergencyModal?.targetActive)}
        busy={saving}
        onConfirm={() => void confirmEmergencyToggle()}
        onCancel={() => setEmergencyModal(null)}
      >
        {emergencyModal && (
          <TextField
            label="Operator Reason"
            value={emergencyModal.reason}
            placeholder={emergencyModal.targetActive ? 'e.g. Suspected compromised admin account' : 'e.g. Threat contained and verified'}
            onChange={(reason) => setEmergencyModal({ ...emergencyModal, reason })}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
