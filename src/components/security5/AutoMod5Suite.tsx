import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ActionSelector,
  AUTOMOD_ACTIONS,
  ConfirmDialog,
  DetailDrawer,
  EmptyPanel,
  formatAgo,
  formatTime,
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
  type Sec5ApiFn,
} from './SecurityPrimitives.tsx';

export type AutoModPanelId =
  | 'overview'
  | 'spam'
  | 'mentions'
  | 'links'
  | 'invites'
  | 'words'
  | 'ads'
  | 'capsEmoji'
  | 'raid'
  | 'suspicious'
  | 'ai'
  | 'rules'
  | 'escalation'
  | 'allowlist'
  | 'cases'
  | 'falsePositives'
  | 'appeals'
  | 'responses'
  | 'analytics'
  | 'logs'
  | 'settings';

const NAV_GROUPS: { group: string; items: { id: AutoModPanelId; label: string }[] }[] = [
  {
    group: 'Overview & Engine',
    items: [
      { id: 'overview', label: 'Overview' },
      { id: 'rules', label: 'Rule Builder' },
      { id: 'escalation', label: 'Escalation Policies' },
      { id: 'allowlist', label: 'Allowlist Manager' },
    ],
  },
  {
    group: 'Detection Modules',
    items: [
      { id: 'spam', label: 'Spam Protection' },
      { id: 'mentions', label: 'Mention Protection' },
      { id: 'links', label: 'Link Protection' },
      { id: 'invites', label: 'Invite Protection' },
      { id: 'words', label: 'Restricted Words' },
      { id: 'ads', label: 'Advertisement Protection' },
      { id: 'capsEmoji', label: 'Caps & Emoji' },
      { id: 'raid', label: 'Raid Protection' },
      { id: 'suspicious', label: 'Suspicious Activity' },
      { id: 'ai', label: 'AI Moderation' },
    ],
  },
  {
    group: 'Operations & Insights',
    items: [
      { id: 'cases', label: 'Moderation Cases' },
      { id: 'falsePositives', label: 'False Positive Review' },
      { id: 'appeals', label: 'Appeals Center' },
      { id: 'responses', label: 'Custom Responses' },
      { id: 'analytics', label: 'Moderation Analytics' },
      { id: 'logs', label: 'Moderation Logs' },
      { id: 'settings', label: 'Moderation Settings' },
    ],
  },
];

const CATEGORIES = [
  { id: 'spam', label: 'Spam' },
  { id: 'mentions', label: 'Mentions' },
  { id: 'links', label: 'Links' },
  { id: 'invites', label: 'Invites' },
  { id: 'words', label: 'Restricted Words' },
  { id: 'ads', label: 'Advertisements' },
  { id: 'capsEmoji', label: 'Caps & Emoji' },
  { id: 'raid', label: 'Raid' },
  { id: 'suspicious', label: 'Suspicious Activity' },
  { id: 'ai', label: 'AI Assistant' },
] as const;

export function AutoMod5Suite({
  secApi,
  initialPanel = 'overview',
}: {
  secApi: Sec5ApiFn;
  initialPanel?: AutoModPanelId;
}) {
  const [panel, setPanel] = useState<AutoModPanelId>(initialPanel);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'danger' | 'info'; message: string } | null>(null);

  const [savedConfig, setSavedConfig] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [conflicts, setConflicts] = useState<{ severity: 'warning' | 'error'; ruleIds: string[]; message: string }[]>([]);
  const [aiConfigured, setAiConfigured] = useState(false);

  // Operational panel states
  const [analytics, setAnalytics] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [appeals, setAppeals] = useState<any[]>([]);
  const [fpData, setFpData] = useState<{ pending: any[]; falsePositives: any[]; recent: any[] }>({
    pending: [],
    falsePositives: [],
    recent: [],
  });
  const [opsLoading, setOpsLoading] = useState(false);

  // Rule Builder states
  const [editingRule, setEditingRule] = useState<any | null>(null);
  const [deleteRuleTarget, setDeleteRuleTarget] = useState<any | null>(null);
  const [sandboxText, setSandboxText] = useState('');
  const [sandboxMentions, setSandboxMentions] = useState(0);
  const [sandboxChannel, setSandboxChannel] = useState('');
  const [sandboxResult, setSandboxResult] = useState<any | null>(null);
  const [sandboxBusy, setSandboxBusy] = useState(false);

  // AI Sandbox states
  const [aiInput, setAiInput] = useState('');
  const [aiVerdict, setAiVerdict] = useState<any | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  // Search / filters / drawers
  const [searchQ, setSearchQ] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [selectedLog, setSelectedLog] = useState<any | null>(null);
  const [appealDecision, setAppealDecision] = useState<{ appeal: any; decision: 'approved' | 'denied'; note: string } | null>(null);

  const dirty = useMemo(() => {
    if (!savedConfig || !draft) return false;
    return JSON.stringify(savedConfig) !== JSON.stringify(draft);
  }, [savedConfig, draft]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await secApi('/automod');
      setSavedConfig(res.config);
      setDraft(structuredClone(res.config));
      setConflicts(res.conflicts ?? []);
      setAiConfigured(Boolean(res.aiConfigured));
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to load Auto Moderation 5.0 configuration.' });
    } finally {
      setLoading(false);
    }
  }, [secApi]);

  const loadOperationalData = useCallback(
    async (target: AutoModPanelId) => {
      if (!['overview', 'cases', 'falsePositives', 'appeals', 'analytics', 'logs'].includes(target)) return;
      setOpsLoading(true);
      try {
        if (target === 'overview' || target === 'analytics') {
          const a = await secApi('/automod/analytics');
          setAnalytics(a);
        }
        if (target === 'logs' || target === 'overview') {
          const l = await secApi('/automod/logs');
          setLogs(l.items ?? []);
        }
        if (target === 'cases') {
          const c = await secApi('/automod/cases');
          setCases(c.items ?? []);
        }
        if (target === 'appeals') {
          const ap = await secApi('/automod/appeals');
          setAppeals(ap.items ?? []);
        }
        if (target === 'falsePositives') {
          const fp = await secApi('/automod/false-positives');
          setFpData({
            pending: fp.pending ?? [],
            falsePositives: fp.falsePositives ?? [],
            recent: fp.recent ?? [],
          });
        }
      } catch (e: any) {
        setNotice({ tone: 'danger', message: e.message || 'Failed to load moderation records.' });
      } finally {
        setOpsLoading(false);
      }
    },
    [secApi],
  );

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    void loadOperationalData(panel);
  }, [panel, loadOperationalData]);

  const saveConfig = async () => {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await secApi('/automod', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      setSavedConfig(res.config);
      setDraft(structuredClone(res.config));
      setConflicts(res.conflicts ?? []);
      setNotice({ tone: 'ok', message: 'Auto Moderation 5.0 configuration saved and synchronized.' });
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to save configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const patchModule = (mod: string, patch: Record<string, any>) => {
    setDraft((prev: any) => ({
      ...prev,
      modules: {
        ...prev.modules,
        [mod]: { ...prev.modules[mod], ...patch },
      },
    }));
  };

  const patchSettings = (patch: Record<string, any>) => {
    setDraft((prev: any) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const runSandboxTest = async () => {
    if (!sandboxText.trim()) return;
    setSandboxBusy(true);
    try {
      const res = await secApi('/automod/rules/test', {
        method: 'POST',
        body: JSON.stringify({
          content: sandboxText,
          userMentions: sandboxMentions,
          channelId: sandboxChannel || 'sandbox-channel',
        }),
      });
      setSandboxResult(res.result);
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Dry-run evaluation failed.' });
    } finally {
      setSandboxBusy(false);
    }
  };

  const runAiSandbox = async () => {
    if (!aiInput.trim()) return;
    setAiBusy(true);
    try {
      const res = await secApi('/automod/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({ content: aiInput }),
      });
      setAiVerdict(res.verdict);
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'AI analysis failed.' });
    } finally {
      setAiBusy(false);
    }
  };

  const saveRule = async () => {
    if (!editingRule) return;
    setSaving(true);
    setNotice(null);
    try {
      const isEdit = Boolean(editingRule.id);
      const res = await secApi(isEdit ? `/automod/rules/${editingRule.id}` : '/automod/rules', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(editingRule),
      });
      setDraft((p: any) => ({ ...p, rules: res.rules }));
      setSavedConfig((p: any) => ({ ...p, rules: res.rules }));
      setConflicts(res.conflicts ?? []);
      setEditingRule(null);
      setNotice({ tone: 'ok', message: `Custom rule "${res.rule.name}" ${isEdit ? 'updated' : 'created'}.` });
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to save custom rule.' });
    } finally {
      setSaving(false);
    }
  };

  const duplicateRule = async (ruleId: string) => {
    try {
      const res = await secApi(`/automod/rules/${ruleId}/duplicate`, { method: 'POST' });
      setDraft((p: any) => ({ ...p, rules: res.rules }));
      setSavedConfig((p: any) => ({ ...p, rules: res.rules }));
      setConflicts(res.conflicts ?? []);
      setNotice({ tone: 'info', message: `Duplicated rule as "${res.rule.name}" (disabled by default).` });
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to duplicate rule.' });
    }
  };

  const confirmDeleteRule = async () => {
    if (!deleteRuleTarget) return;
    setSaving(true);
    try {
      const res = await secApi(`/automod/rules/${deleteRuleTarget.id}`, { method: 'DELETE' });
      setDraft((p: any) => ({ ...p, rules: res.rules }));
      setSavedConfig((p: any) => ({ ...p, rules: res.rules }));
      setConflicts(res.conflicts ?? []);
      setNotice({ tone: 'ok', message: `Deleted rule "${deleteRuleTarget.name}".` });
      setDeleteRuleTarget(null);
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to delete rule.' });
    } finally {
      setSaving(false);
    }
  };

  const reviewLog = async (logId: string, decision: 'confirmed' | 'false_positive' | 'dismissed', note = '') => {
    try {
      const res = await secApi(`/automod/logs/${logId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
      });
      setNotice({ tone: 'ok', message: `Marked moderation event as ${decision.replace('_', ' ')}.` });
      if (selectedLog?.id === logId) setSelectedLog(res.item);
      await loadOperationalData(panel);
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Review update failed.' });
    }
  };

  const confirmAppealDecision = async () => {
    if (!appealDecision) return;
    setSaving(true);
    try {
      await secApi(`/automod/appeals/${appealDecision.appeal.n}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision: appealDecision.decision, note: appealDecision.note }),
      });
      setNotice({
        tone: 'ok',
        message: `Appeal #${appealDecision.appeal.n} marked ${appealDecision.decision}.`,
      });
      setAppealDecision(null);
      await loadOperationalData('appeals');
    } catch (e: any) {
      setNotice({ tone: 'danger', message: e.message || 'Failed to process appeal.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !draft) {
    return <LoadingPanel label="Loading Auto Moderation 5.0 engine…" />;
  }

  const m = draft.modules;
  const activeModulesCount = Object.values(m).filter((mod: any) => mod.enabled).length;
  const enabledRulesCount = (draft.rules ?? []).filter((r: any) => r.enabled).length;

  const filteredLogs = logs.filter((l) => {
    if (catFilter !== 'all' && l.category !== catFilter) return false;
    if (!searchQ.trim()) return true;
    const q = searchQ.toLowerCase();
    return (
      String(l.ruleName ?? '').toLowerCase().includes(q) ||
      String(l.reason ?? '').toLowerCase().includes(q) ||
      String(l.userId ?? '').toLowerCase().includes(q) ||
      String(l.excerpt ?? '').toLowerCase().includes(q)
    );
  });

  const filteredCases = cases.filter((c) => {
    if (!searchQ.trim()) return true;
    const q = searchQ.toLowerCase();
    return (
      String(c.n ?? '').includes(q) ||
      String(c.type ?? '').toLowerCase().includes(q) ||
      String(c.userId ?? '').toLowerCase().includes(q) ||
      String(c.reason ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {notice && <NoticeBanner tone={notice.tone} message={notice.message} onClose={() => setNotice(null)} />}

      {/* Mobile Panel Picker */}
      <div className="lg:hidden rounded-xl border border-[#252D40] bg-[#101421] p-3">
        <label className="block text-[11px] font-medium uppercase tracking-wider text-[#7D89A3] mb-1.5">
          Auto Moderation 5.0 Panel
        </label>
        <select
          value={panel}
          onChange={(e) => setPanel(e.target.value as AutoModPanelId)}
          className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
        >
          {NAV_GROUPS.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-5 items-start">
        {/* Desktop Sub-Nav */}
        <aside className="hidden lg:block rounded-xl border border-[#252D40] bg-[#101421] p-3 space-y-4 sticky top-20">
          {NAV_GROUPS.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <div className="px-3 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#7D89A3]">
                {grp.group}
              </div>
              {grp.items.map((item) => {
                let meta: string | undefined;
                if (item.id === 'rules') meta = String(draft.rules?.length ?? 0);
                else if (item.id === 'falsePositives' && analytics?.pendingReviews > 0) meta = String(analytics.pendingReviews);
                else if (item.id === 'appeals' && analytics?.openAppeals > 0) meta = String(analytics.openAppeals);
                else if (item.id in m) meta = (m as any)[item.id]?.enabled ? 'ON' : 'OFF';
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

        {/* Active Panel Content */}
        <div className="min-w-0 space-y-5">
          {/* 1. OVERVIEW */}
          {panel === 'overview' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Auto Moderation 5.0 Overview"
                subtitle="Modular deterministic protection pipeline with Unicode normalization, conflict detection, false-positive review, and optional AI assistance."
                actions={
                  <button
                    type="button"
                    onClick={() => {
                      void loadConfig();
                      void loadOperationalData('overview');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs font-medium text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
                <MetricTile
                  label="Engine Status"
                  value={draft.settings.masterEnabled ? 'Armed' : 'Paused'}
                  tone={draft.settings.masterEnabled ? 'ok' : 'warn'}
                  sub={`${activeModulesCount} of 10 modules enabled`}
                />
                <MetricTile
                  label="Custom Rules"
                  value={enabledRulesCount}
                  tone="accent"
                  sub={`${draft.rules.length} total · ${conflicts.length} warnings`}
                />
                <MetricTile
                  label="Actions (7 Days)"
                  value={analytics?.total7d ?? 0}
                  sub={`${analytics?.total30d ?? 0} in last 30 days`}
                />
                <MetricTile
                  label="Pending Reviews"
                  value={analytics?.pendingReviews ?? 0}
                  tone={(analytics?.pendingReviews ?? 0) > 0 ? 'warn' : 'default'}
                  sub={`FP rate ${analytics?.falsePositiveRate ?? 0}% · ${analytics?.openAppeals ?? 0} appeals`}
                />
              </div>

              {conflicts.length > 0 && (
                <div className="rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#FDE68A]">
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    <span>Rule &amp; Policy Validation Warnings ({conflicts.length})</span>
                  </div>
                  <ul className="space-y-1 text-xs text-[#FDE68A]/90 list-disc pl-5">
                    {conflicts.map((c, idx) => (
                      <li key={idx}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">Protection Modules Matrix</h3>
                    <p className="text-xs text-[#A1AABD]">Toggle modules directly or click Configure for granular thresholds and exemptions.</p>
                  </div>
                </div>
                <div className="divide-y divide-[#252D40]">
                  {[
                    { id: 'spam', title: 'Spam Protection', desc: `${m.spam.maxMessages} msgs / ${m.spam.windowSec}s · duplicates ≤ ${m.spam.duplicateLimit}` },
                    { id: 'mentions', title: 'Mention Protection', desc: `Max ${m.mentions.maxTotalMentions} total · ${m.mentions.maxRoleMentions} roles` },
                    { id: 'links', title: 'Link & Phishing Protection', desc: `${m.links.restrictedDomains.length} blocked domains · ${m.links.trustedDomains.length} trusted` },
                    { id: 'invites', title: 'Invite Protection', desc: `${m.invites.allowedInviteCodes.length} allowlisted invites` },
                    { id: 'words', title: 'Restricted Words', desc: `Unicode NFKC ${m.words.unicodeNormalization ? 'on' : 'off'} · ${m.words.words.length} custom words` },
                    { id: 'ads', title: 'Advertisement Protection', desc: `${m.ads.promoKeywords.length} promo keywords · self-promo ${m.ads.blockSelfPromo ? 'blocked' : 'allowed'}` },
                    { id: 'capsEmoji', title: 'Caps & Emoji Protection', desc: `Caps ≥ ${m.capsEmoji.capsPercent}% · Emojis ≤ ${m.capsEmoji.maxEmojis} · Zalgo ${m.capsEmoji.zalgoEnabled ? 'on' : 'off'}` },
                    { id: 'raid', title: 'Raid Protection', desc: `${m.raid.joinRateThreshold} joins / ${m.raid.joinWindowSec}s · min age ${m.raid.minAccountAgeDays}d` },
                    { id: 'suspicious', title: 'Suspicious Activity', desc: `Multi-signal (${m.suspicious.minDistinctSignals}+ signals) · threshold ${m.suspicious.riskThreshold}` },
                    { id: 'ai', title: 'AI Moderation Assistant', desc: aiConfigured ? `Endpoint configured · confidence ≥ ${m.ai.confidenceThreshold}%` : 'Optional · AI endpoint not configured (deterministic fallback)' },
                  ].map((row) => {
                    const modObj = (m as any)[row.id];
                    return (
                      <div key={row.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#F8FAFC]">{row.title}</div>
                          <div className="text-xs text-[#A1AABD]">{row.desc}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusText tone={modObj.enabled ? 'ok' : 'muted'} label={modObj.enabled ? 'Enabled' : 'Disabled'} />
                          <button
                            type="button"
                            onClick={() => patchModule(row.id, { enabled: !modObj.enabled })}
                            className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-2.5 py-1 text-xs text-[#F8FAFC]"
                          >
                            {modObj.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPanel(row.id as AutoModPanelId)}
                            className="rounded-lg border border-[#252D40] bg-[#080A12] hover:border-[#8B5CF6] px-2.5 py-1 text-xs text-[#CBD5E1]"
                          >
                            Configure
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 2. SPAM PROTECTION */}
          {panel === 'spam' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Spam Protection"
                subtitle="Detects message floods, rapid bursts, duplicate loops, repeated character stretches, excessive punctuation, and repeated link spam."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch
                  label="Enable Spam Protection"
                  description="Applies deterministic rate and repetition checks across non-exempt channels."
                  checked={m.spam.enabled}
                  onChange={(v) => patchModule('spam', { enabled: v })}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField label="Max Messages" value={m.spam.maxMessages} min={2} max={30} suffix="msgs" onChange={(v) => patchModule('spam', { maxMessages: v })} />
                  <NumberField label="Flood Window" value={m.spam.windowSec} min={2} max={60} suffix="sec" onChange={(v) => patchModule('spam', { windowSec: v })} />
                  <NumberField label="Duplicate Message Limit" value={m.spam.duplicateLimit} min={2} max={15} suffix="copies" onChange={(v) => patchModule('spam', { duplicateLimit: v })} />
                  <NumberField label="Rapid Burst Interval" value={m.spam.rapidIntervalMs} min={100} max={5000} step={50} suffix="ms" onChange={(v) => patchModule('spam', { rapidIntervalMs: v })} />
                  <NumberField label="Repeated Character Limit" value={m.spam.repeatedCharLimit} min={4} max={50} suffix="chars" onChange={(v) => patchModule('spam', { repeatedCharLimit: v })} />
                  <NumberField label="Punctuation Flood Limit" value={m.spam.punctuationLimit} min={4} max={50} suffix="marks" onChange={(v) => patchModule('spam', { punctuationLimit: v })} />
                  <NumberField label="Repeated Link Limit" value={m.spam.repeatedLinkLimit} min={2} max={15} suffix="links" onChange={(v) => patchModule('spam', { repeatedLinkLimit: v })} />
                </div>
                <ActionSelector
                  label="Enforcement Actions"
                  options={AUTOMOD_ACTIONS}
                  selected={m.spam.actions}
                  onChange={(actions) => patchModule('spam', { actions })}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
                  <StringListEditor
                    label="Exempt Role IDs"
                    placeholder="Discord Role Snowflake ID"
                    items={m.spam.exemptRoles}
                    mono
                    onChange={(exemptRoles) => patchModule('spam', { exemptRoles })}
                  />
                  <StringListEditor
                    label="Exempt Channel IDs"
                    placeholder="Discord Channel Snowflake ID"
                    items={m.spam.exemptChannels}
                    mono
                    onChange={(exemptChannels) => patchModule('spam', { exemptChannels })}
                  />
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 3. MENTION PROTECTION */}
          {panel === 'mentions' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Mention Protection"
                subtitle="Prevents mass user pings, role mention abuse, and sustained mention flooding across windows."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch
                  label="Enable Mention Protection"
                  description="Blocks single-message mass mentions and cumulative mention floods."
                  checked={m.mentions.enabled}
                  onChange={(v) => patchModule('mentions', { enabled: v })}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField label="Max Total Mentions" value={m.mentions.maxTotalMentions} min={1} max={50} onChange={(v) => patchModule('mentions', { maxTotalMentions: v })} />
                  <NumberField label="Max User Mentions" value={m.mentions.maxUserMentions} min={1} max={50} onChange={(v) => patchModule('mentions', { maxUserMentions: v })} />
                  <NumberField label="Max Role Mentions" value={m.mentions.maxRoleMentions} min={1} max={20} onChange={(v) => patchModule('mentions', { maxRoleMentions: v })} />
                  <NumberField label="Mention Flood Limit" value={m.mentions.floodLimit} min={2} max={50} onChange={(v) => patchModule('mentions', { floodLimit: v })} />
                  <NumberField label="Flood Window" value={m.mentions.floodWindowSec} min={5} max={120} suffix="sec" onChange={(v) => patchModule('mentions', { floodWindowSec: v })} />
                </div>
                <ActionSelector
                  label="Enforcement Actions"
                  options={AUTOMOD_ACTIONS}
                  selected={m.mentions.actions}
                  onChange={(actions) => patchModule('mentions', { actions })}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
                  <StringListEditor
                    label="Protected Role Exemptions"
                    placeholder="Role ID allowed to mention freely"
                    items={m.mentions.protectedRoleExemptions}
                    mono
                    onChange={(protectedRoleExemptions) => patchModule('mentions', { protectedRoleExemptions })}
                  />
                  <StringListEditor
                    label="Exempt Channels"
                    placeholder="Channel ID"
                    items={m.mentions.exemptChannels}
                    mono
                    onChange={(exemptChannels) => patchModule('mentions', { exemptChannels })}
                  />
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 4. LINK PROTECTION */}
          {panel === 'links' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Link & Domain Protection"
                subtitle="Inspects URLs for known phishing lookalikes, URL shorteners, suspicious redirect parameters, and custom allow/deny domain policies."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Link Protection" checked={m.links.enabled} onChange={(v) => patchModule('links', { enabled: v })} />
                <ProtectionSwitch label="Block All External Links" description="Deny every URL except explicitly trusted domains." checked={m.links.blockAllLinks} onChange={(v) => patchModule('links', { blockAllLinks: v })} />
                <ProtectionSwitch label="Block URL Shorteners" description="Flags bit.ly, tinyurl.com, t.co, cutt.ly, rb.gy, and similar link cloakers." checked={m.links.blockShorteners} onChange={(v) => patchModule('links', { blockShorteners: v })} />
                <ProtectionSwitch label="Phishing & Scam Pattern Intelligence" description="Detects Discord/Steam impersonation domains, IP-literal URLs, and deceptive Nitro giveaways." checked={m.links.blockPhishing} onChange={(v) => patchModule('links', { blockPhishing: v })} />
                <ProtectionSwitch label="Block Suspicious Redirects" description="Flags open redirect chains (?redirect=, ?next=, ?url= pointing to external hosts)." checked={m.links.blockSuspiciousRedirects} onChange={(v) => patchModule('links', { blockSuspiciousRedirects: v })} />
                <ActionSelector label="Enforcement Actions" options={AUTOMOD_ACTIONS} selected={m.links.actions} onChange={(actions) => patchModule('links', { actions })} />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
                  <StringListEditor
                    label="Restricted Domains (Denylist)"
                    placeholder="example-scam.xyz"
                    items={m.links.restrictedDomains}
                    mono
                    onChange={(restrictedDomains) => patchModule('links', { restrictedDomains })}
                  />
                  <StringListEditor
                    label="Trusted Domains (Allowlist)"
                    placeholder="github.com, docs.discord.com"
                    items={m.links.trustedDomains}
                    mono
                    onChange={(trustedDomains) => patchModule('links', { trustedDomains })}
                  />
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 5. INVITE PROTECTION */}
          {panel === 'invites' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Invite Protection"
                subtitle="Blocks unauthorized Discord server invites and vanity invite links while honoring explicitly allowlisted codes."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Invite Protection" checked={m.invites.enabled} onChange={(v) => patchModule('invites', { enabled: v })} />
                <ProtectionSwitch label="Block Discord Invites" description="Matches discord.gg/, discord.com/invite/, and obfuscated invite links." checked={m.invites.blockDiscordInvites} onChange={(v) => patchModule('invites', { blockDiscordInvites: v })} />
                <ProtectionSwitch label="Block Vanity Invites" description="Matches custom server vanity paths." checked={m.invites.blockVanityInvites} onChange={(v) => patchModule('invites', { blockVanityInvites: v })} />
                <StringListEditor
                  label="Allowed Invite Codes"
                  hint="Invites matching these codes are never flagged."
                  placeholder="partner-code"
                  items={m.invites.allowedInviteCodes}
                  mono
                  onChange={(allowedInviteCodes) => patchModule('invites', { allowedInviteCodes })}
                />
                <ActionSelector label="Enforcement Actions" options={AUTOMOD_ACTIONS} selected={m.invites.actions} onChange={(actions) => patchModule('invites', { actions })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 6. RESTRICTED WORDS */}
          {panel === 'words' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Restricted Words & Evasion Defense"
                subtitle="Combines Unicode NFKC normalization, homoglyph folding, zero-width stripping, leetspeak decoding, and multilingual seeds."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Restricted Words Engine" checked={m.words.enabled} onChange={(v) => patchModule('words', { enabled: v })} />
                <ProtectionSwitch label="Unicode NFKC & Homoglyph Normalization" description="Neutralizes Cyrillic/Greek lookalikes, full-width letters, and invisible zero-width spacers." checked={m.words.unicodeNormalization} onChange={(v) => patchModule('words', { unicodeNormalization: v })} />
                <ProtectionSwitch label="Character Substitution Detection (Leetspeak)" description="Maps 0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s before matching." checked={m.words.substitutionDetection} onChange={(v) => patchModule('words', { substitutionDetection: v })} />
                <ProtectionSwitch label="Multilingual Abuse Seed" description="Covers common abuse terms across English, Spanish, French, German, and Portuguese." checked={m.words.multilingualDetection} onChange={(v) => patchModule('words', { multilingualDetection: v })} />
                <div className="pt-2 border-t border-[#252D40]">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#7D89A3] mb-2">Filter Categories</div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(['profanity', 'slurs', 'scam', 'harassment', 'custom'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          patchModule('words', {
                            categories: { ...m.words.categories, [cat]: !m.words.categories[cat] },
                          })
                        }
                        className={`rounded-lg border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                          m.words.categories[cat]
                            ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-[#F8FAFC]'
                            : 'border-[#252D40] bg-[#151B2B] text-[#A1AABD]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
                  <StringListEditor
                    label="Custom Restricted Words"
                    placeholder="Add word (comma-separated supported)"
                    items={m.words.words}
                    onChange={(words) => patchModule('words', { words })}
                  />
                  <StringListEditor
                    label="Custom Restricted Phrases"
                    placeholder="e.g. free steam gift card"
                    items={m.words.phrases}
                    onChange={(phrases) => patchModule('words', { phrases })}
                  />
                </div>
                <ActionSelector label="Enforcement Actions" options={AUTOMOD_ACTIONS} selected={m.words.actions} onChange={(actions) => patchModule('words', { actions })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 7. ADVERTISEMENT PROTECTION */}
          {panel === 'ads' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Advertisement & Self-Promotion Protection"
                subtitle="Catches unsolicited self-promo, promotional referral links, and repeated advertisement broadcasts."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Advertisement Protection" checked={m.ads.enabled} onChange={(v) => patchModule('ads', { enabled: v })} />
                <ProtectionSwitch label="Block Promotional Links" description="Flags referral, affiliate, and unsolicited promotional URLs." checked={m.ads.blockPromotionalLinks} onChange={(v) => patchModule('ads', { blockPromotionalLinks: v })} />
                <ProtectionSwitch label="Block Self-Promotion Phrases" description="Detects 'check out my channel', 'sub to my', 'dm for promo', and custom keywords." checked={m.ads.blockSelfPromo} onChange={(v) => patchModule('ads', { blockSelfPromo: v })} />
                <div className="max-w-xs">
                  <NumberField label="Repeated Promo Limit" value={m.ads.repeatedPromoLimit} min={1} max={10} onChange={(v) => patchModule('ads', { repeatedPromoLimit: v })} />
                </div>
                <StringListEditor
                  label="Promotional Keywords"
                  placeholder="Add promotional trigger phrase"
                  items={m.ads.promoKeywords}
                  onChange={(promoKeywords) => patchModule('ads', { promoKeywords })}
                />
                <ActionSelector label="Enforcement Actions" options={AUTOMOD_ACTIONS} selected={m.ads.actions} onChange={(actions) => patchModule('ads', { actions })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 8. CAPS & EMOJI PROTECTION */}
          {panel === 'capsEmoji' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Caps, Emoji, Zalgo & Line-Flood Protection"
                subtitle="Keeps channels readable by limiting excessive uppercase shouting, emoji walls, Zalgo combining diacritics, and tall newline walls."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Caps & Formatting Protection" checked={m.capsEmoji.enabled} onChange={(v) => patchModule('capsEmoji', { enabled: v })} />
                <ProtectionSwitch label="Excessive Caps Detection" checked={m.capsEmoji.capsEnabled} onChange={(v) => patchModule('capsEmoji', { capsEnabled: v })} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField label="Uppercase Threshold" value={m.capsEmoji.capsPercent} min={40} max={100} suffix="%" onChange={(v) => patchModule('capsEmoji', { capsPercent: v })} />
                  <NumberField label="Minimum Letters for Caps Check" value={m.capsEmoji.capsMinLength} min={4} max={100} suffix="chars" onChange={(v) => patchModule('capsEmoji', { capsMinLength: v })} />
                  <NumberField label="Max Emojis per Message" value={m.capsEmoji.maxEmojis} min={2} max={50} onChange={(v) => patchModule('capsEmoji', { maxEmojis: v })} />
                  <NumberField label="Max Zalgo Combining Marks" value={m.capsEmoji.maxCombiningMarks} min={3} max={50} onChange={(v) => patchModule('capsEmoji', { maxCombiningMarks: v })} />
                  <NumberField label="Max Lines per Message" value={m.capsEmoji.maxLines} min={4} max={50} onChange={(v) => patchModule('capsEmoji', { maxLines: v })} />
                </div>
                <ProtectionSwitch label="Emoji Flood Detection" checked={m.capsEmoji.emojiEnabled} onChange={(v) => patchModule('capsEmoji', { emojiEnabled: v })} />
                <ProtectionSwitch label="Zalgo / Corrupted Text Detection" checked={m.capsEmoji.zalgoEnabled} onChange={(v) => patchModule('capsEmoji', { zalgoEnabled: v })} />
                <ActionSelector label="Enforcement Actions" options={AUTOMOD_ACTIONS} selected={m.capsEmoji.actions} onChange={(actions) => patchModule('capsEmoji', { actions })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 9. RAID PROTECTION */}
          {panel === 'raid' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Raid Protection Integration"
                subtitle="Synchronized bidirectionally with ECLIPSE's Anti-Raid join engine to detect coordinated join surges and brand-new account waves."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Raid Protection" checked={m.raid.enabled} onChange={(v) => patchModule('raid', { enabled: v })} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField label="Join Surge Threshold" value={m.raid.joinRateThreshold} min={3} max={100} suffix="joins" onChange={(v) => patchModule('raid', { joinRateThreshold: v })} />
                  <NumberField label="Join Window" value={m.raid.joinWindowSec} min={5} max={120} suffix="sec" onChange={(v) => patchModule('raid', { joinWindowSec: v })} />
                  <NumberField label="Min Account Age" value={m.raid.minAccountAgeDays} min={0} max={365} suffix="days" onChange={(v) => patchModule('raid', { minAccountAgeDays: v })} />
                  <NumberField label="Join/Leave Cycle Limit" value={m.raid.joinLeaveCycleLimit} min={2} max={20} onChange={(v) => patchModule('raid', { joinLeaveCycleLimit: v })} />
                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-[#CBD5E1]">Mitigation Action</span>
                    <select
                      value={m.raid.action}
                      onChange={(e) => patchModule('raid', { action: e.target.value })}
                      className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                    >
                      <option value="flag">Flag &amp; Alert Staff</option>
                      <option value="quarantine">Quarantine Suspects</option>
                      <option value="kick">Kick Suspect Accounts</option>
                    </select>
                  </label>
                  <TextField label="Staff Alert Channel ID" value={m.raid.staffAlertChannelId} placeholder="Channel Snowflake ID" mono onChange={(v) => patchModule('raid', { staffAlertChannelId: v })} />
                </div>
                <ProtectionSwitch label="Detect Verification Bypass" checked={m.raid.detectVerificationBypass} onChange={(v) => patchModule('raid', { detectVerificationBypass: v })} />
                <ProtectionSwitch label="Auto-Lock Channels During Active Raid" description="Temporarily slows or restricts channel posting while raid lockdown is triggered." checked={m.raid.autoLock} onChange={(v) => patchModule('raid', { autoLock: v })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 10. SUSPICIOUS ACTIVITY */}
          {panel === 'suspicious' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Multi-Signal Suspicious Activity Detection"
                subtitle="Correlates repeated rule bursts, suspicious link patterns, and evasion attempts. Built-in anti-false-positive safeguard requires at least 2 independent signals."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Suspicious Activity Correlation" checked={m.suspicious.enabled} onChange={(v) => patchModule('suspicious', { enabled: v })} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField label="Violation Burst Limit" value={m.suspicious.violationBurstLimit} min={2} max={20} onChange={(v) => patchModule('suspicious', { violationBurstLimit: v })} />
                  <NumberField label="Violation Window" value={m.suspicious.violationWindowMin} min={1} max={120} suffix="min" onChange={(v) => patchModule('suspicious', { violationWindowMin: v })} />
                  <NumberField label="Suspicious Link Limit" value={m.suspicious.suspiciousLinkLimit} min={1} max={10} onChange={(v) => patchModule('suspicious', { suspiciousLinkLimit: v })} />
                  <NumberField label="Evasion Score Weight" value={m.suspicious.evasionScoreWeight} min={5} max={60} onChange={(v) => patchModule('suspicious', { evasionScoreWeight: v })} />
                  <NumberField label="Risk Score Threshold" value={m.suspicious.riskThreshold} min={25} max={100} suffix="pts" onChange={(v) => patchModule('suspicious', { riskThreshold: v })} />
                  <NumberField
                    label="Minimum Distinct Signals"
                    hint="Locked to ≥ 2 so a single weak indicator never punishes a user."
                    value={m.suspicious.minDistinctSignals}
                    min={2}
                    max={5}
                    onChange={(v) => patchModule('suspicious', { minDistinctSignals: Math.max(2, v) })}
                  />
                </div>
                <ProtectionSwitch
                  label="Always Queue for Human Review"
                  description="Routes suspicious-activity detections into the False Positive Review queue for moderator confirmation."
                  checked={m.suspicious.alwaysRequestHumanReview}
                  onChange={(v) => patchModule('suspicious', { alwaysRequestHumanReview: v })}
                />
                <ActionSelector label="Response Actions" options={AUTOMOD_ACTIONS} selected={m.suspicious.actions} onChange={(actions) => patchModule('suspicious', { actions })} />
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 11. AI MODERATION */}
          {panel === 'ai' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="AI Moderation Assistant (Optional)"
                subtitle="Evaluates nuanced harassment, scam, or threat context when an external AI endpoint is configured. Automatically falls back to deterministic rules when unavailable."
              />

              {!aiConfigured && (
                <NoticeBanner
                  tone="info"
                  message="No external AI_API_URL / AI_API_KEY is currently configured on the server. Deterministic AutoMod 5.0 modules remain fully active, and AI analysis safely falls back without errors."
                />
              )}

              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <div className="flex items-center justify-between border-b border-[#252D40] pb-3">
                  <div className="text-xs font-medium text-[#A1AABD]">Backend AI Endpoint Status</div>
                  <StatusText tone={aiConfigured ? 'ok' : 'muted'} label={aiConfigured ? 'Configured' : 'Not Configured (Safe Fallback)'} />
                </div>
                <ProtectionSwitch
                  label="Enable AI Moderation Assistant"
                  description="Runs only when configured and never blocks deterministic rules if latency or API errors occur."
                  checked={m.ai.enabled}
                  onChange={(v) => patchModule('ai', { enabled: v })}
                />
                <ProtectionSwitch
                  label="Block Severe Auto-Penalties on AI-Only Signals"
                  description="Recommended safeguard: prevents AI-only verdicts from issuing automatic kicks or bans without human review."
                  checked={m.ai.blockSevereAutoActionOnAiOnly}
                  onChange={(v) => patchModule('ai', { blockSevereAutoActionOnAiOnly: v })}
                />
                <ProtectionSwitch
                  label="Redact PII & Tokens Before Sending to AI"
                  description="Strips email addresses, phone numbers, Discord tokens, and credentials before any external AI request."
                  checked={m.ai.redactSensitiveBeforeSend}
                  onChange={(v) => patchModule('ai', { redactSensitiveBeforeSend: v })}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <NumberField label="Confidence Threshold" value={m.ai.confidenceThreshold} min={50} max={99} suffix="%" onChange={(v) => patchModule('ai', { confidenceThreshold: v })} />
                  <NumberField label="Review Band Delta" hint="Scores within this margin below threshold go to human review." value={m.ai.reviewBandDelta} min={5} max={35} suffix="%" onChange={(v) => patchModule('ai', { reviewBandDelta: v })} />
                  <TextField label="Human Review Channel ID" value={m.ai.reviewChannelId} placeholder="Channel Snowflake ID" mono onChange={(v) => patchModule('ai', { reviewChannelId: v })} />
                </div>
                <div className="pt-2 border-t border-[#252D40]">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#7D89A3] mb-2">AI Classification Categories</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(['spam', 'harassment', 'threat', 'scam', 'hate', 'selfHarm'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          patchModule('ai', {
                            categories: { ...m.ai.categories, [cat]: !m.ai.categories[cat] },
                          })
                        }
                        className={`rounded-lg border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                          m.ai.categories[cat]
                            ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-[#F8FAFC]'
                            : 'border-[#252D40] bg-[#151B2B] text-[#A1AABD]'
                        }`}
                      >
                        {cat === 'selfHarm' ? 'Self-Harm' : cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Live AI Sandbox */}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <Sparkles className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                  <span>AI Moderation Sandbox</span>
                </div>
                <p className="text-xs text-[#A1AABD]">Test how the AI classifier and fallback safeguard evaluate a sample message without storing a strike.</p>
                <textarea
                  rows={3}
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder="Enter sample message text to inspect AI classification & fallback behavior…"
                  className="w-full rounded-lg border border-[#252D40] bg-[#080A12] p-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={aiBusy || !aiInput.trim()}
                    onClick={runAiSandbox}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    {aiBusy ? 'Analyzing…' : 'Run AI Analysis'}
                  </button>
                </div>
                {aiVerdict && (
                  <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[#F8FAFC]">
                        Verdict: <strong>{aiVerdict.suggestedAction}</strong> · Label: <strong>{aiVerdict.label}</strong>
                      </span>
                      <StatusText
                        tone={aiVerdict.fallbackUsed ? 'info' : aiVerdict.label !== 'ok' ? 'warn' : 'ok'}
                        label={aiVerdict.fallbackUsed ? 'Deterministic Fallback' : `Confidence ${aiVerdict.confidence}%`}
                      />
                    </div>
                    <p className="text-[#A1AABD]">{aiVerdict.reason}</p>
                  </div>
                )}
              </div>

              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 12. VISUAL RULE BUILDER */}
          {panel === 'rules' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Visual Rule Builder & Dry-Run Tester"
                subtitle="Create prioritized custom moderation rules with keyword, domain, and safe regex matching, automatic conflict detection, and live sandbox simulation."
                actions={
                  <button
                    type="button"
                    onClick={() =>
                      setEditingRule({
                        name: '',
                        description: '',
                        category: 'words',
                        enabled: true,
                        priority: 50,
                        conditions: { keywords: [], domains: [], regex: '', minLength: undefined, targetChannels: [] },
                        actions: ['delete', 'warn'],
                        exemptRoles: [],
                        exemptChannels: [],
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    New Rule
                  </button>
                }
              />

              {conflicts.length > 0 && (
                <div className="rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-[#FDE68A]">Detected Rule Conflicts ({conflicts.length})</div>
                  {conflicts.map((c, idx) => (
                    <div key={idx} className="text-xs text-[#FDE68A]/90">
                      [{c.severity.toUpperCase()}] {c.message}
                    </div>
                  ))}
                </div>
              )}

              {/* Rule Editor Form */}
              {editingRule && (
                <div className="rounded-xl border border-[#8B5CF6]/50 bg-[#101421] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">
                      {editingRule.id ? `Edit Rule · ${editingRule.name}` : 'Create Custom Moderation Rule'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingRule(null)}
                      className="text-xs text-[#A1AABD] hover:text-[#F8FAFC]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <TextField label="Rule Name" value={editingRule.name} placeholder="e.g. Crypto Drainer Phrases" onChange={(v) => setEditingRule({ ...editingRule, name: v })} />
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-medium text-[#CBD5E1]">Category</span>
                      <select
                        value={editingRule.category}
                        onChange={(e) => setEditingRule({ ...editingRule, category: e.target.value })}
                        className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <NumberField label="Priority (1–100)" hint="Higher priority executes first." value={editingRule.priority} min={1} max={100} onChange={(v) => setEditingRule({ ...editingRule, priority: v })} />
                  </div>
                  <TextField label="Description" value={editingRule.description ?? ''} placeholder="Explain why this rule exists for staff audits" onChange={(v) => setEditingRule({ ...editingRule, description: v })} />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <StringListEditor
                      label="Match Keywords"
                      placeholder="Add keyword or phrase"
                      items={editingRule.conditions?.keywords ?? []}
                      onChange={(keywords) =>
                        setEditingRule({ ...editingRule, conditions: { ...editingRule.conditions, keywords } })
                      }
                    />
                    <StringListEditor
                      label="Match Domains"
                      placeholder="malicious-site.xyz"
                      items={editingRule.conditions?.domains ?? []}
                      mono
                      onChange={(domains) =>
                        setEditingRule({ ...editingRule, conditions: { ...editingRule.conditions, domains } })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <TextField
                      label="Regex Pattern (Optional)"
                      hint="ReDoS-protected; nested quantifiers are rejected by the server."
                      value={editingRule.conditions?.regex ?? ''}
                      placeholder="e.g. claim\\s+free\\s+nitro"
                      mono
                      onChange={(v) => setEditingRule({ ...editingRule, conditions: { ...editingRule.conditions, regex: v } })}
                    />
                    <NumberField
                      label="Minimum Message Length (Optional)"
                      value={editingRule.conditions?.minLength ?? 0}
                      min={0}
                      max={2000}
                      onChange={(v) =>
                        setEditingRule({
                          ...editingRule,
                          conditions: { ...editingRule.conditions, minLength: v > 0 ? v : undefined },
                        })
                      }
                    />
                  </div>
                  <ActionSelector
                    label="Actions on Match"
                    options={AUTOMOD_ACTIONS}
                    selected={editingRule.actions ?? []}
                    onChange={(actions) => setEditingRule({ ...editingRule, actions })}
                  />
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#252D40]">
                    <StringListEditor
                      label="Target Channels (Optional)"
                      placeholder="Channel ID"
                      items={editingRule.conditions?.targetChannels ?? []}
                      mono
                      onChange={(targetChannels) =>
                        setEditingRule({ ...editingRule, conditions: { ...editingRule.conditions, targetChannels } })
                      }
                    />
                    <StringListEditor
                      label="Exempt Roles"
                      placeholder="Role ID"
                      items={editingRule.exemptRoles ?? []}
                      mono
                      onChange={(exemptRoles) => setEditingRule({ ...editingRule, exemptRoles })}
                    />
                    <StringListEditor
                      label="Exempt Channels"
                      placeholder="Channel ID"
                      items={editingRule.exemptChannels ?? []}
                      mono
                      onChange={(exemptChannels) => setEditingRule({ ...editingRule, exemptChannels })}
                    />
                  </div>
                  <ProtectionSwitch label="Rule Enabled" checked={Boolean(editingRule.enabled)} onChange={(v) => setEditingRule({ ...editingRule, enabled: v })} />
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252D40]">
                    <button
                      type="button"
                      onClick={() => setEditingRule(null)}
                      className="rounded-lg border border-[#252D40] bg-[#151B2B] px-4 py-2 text-xs text-[#CBD5E1]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={saveRule}
                      className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white"
                    >
                      {saving ? 'Saving…' : editingRule.id ? 'Update Rule' : 'Create Rule'}
                    </button>
                  </div>
                </div>
              )}

              {/* Rules List */}
              {draft.rules.length === 0 ? (
                <EmptyPanel
                  title="No Custom Rules Configured"
                  description="Built-in deterministic AutoMod 5.0 modules are active. Create custom rules here for server-specific terms, domains, regex filters, and channel policies."
                />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Rule</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4">Priority</th>
                          <th className="py-3 px-4">Actions</th>
                          <th className="py-3 px-4">Triggers</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Manage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {draft.rules.map((r: any) => (
                          <tr key={r.id} className="hover:bg-[#151B2B]/60">
                            <td className="py-3 px-4">
                              <div className="font-medium text-[#F8FAFC]">{r.name}</div>
                              {r.description && <div className="text-[11px] text-[#7D89A3] truncate max-w-xs">{r.description}</div>}
                            </td>
                            <td className="py-3 px-4 font-mono text-[#CBD5E1]">{r.category}</td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#F8FAFC]">{r.priority}</td>
                            <td className="py-3 px-4 text-[#A1AABD]">{(r.actions ?? []).join(', ')}</td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#A1AABD]">
                              {r.triggerCount ?? 0} · {formatAgo(r.lastTriggeredAt)}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText tone={r.enabled ? 'ok' : 'muted'} label={r.enabled ? 'Enabled' : 'Disabled'} />
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingRule(structuredClone(r))}
                                className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-2.5 py-1 text-[#F8FAFC]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void duplicateRule(r.id)}
                                title="Duplicate rule"
                                className="inline-flex items-center rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] p-1 text-[#CBD5E1]"
                              >
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteRuleTarget(r)}
                                title="Delete rule"
                                className="inline-flex items-center rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#EF4444] p-1 text-[#EF4444]"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Live Dry-Run Rule Sandbox */}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">Live Rule Sandbox (Dry-Run)</h3>
                  <p className="text-xs text-[#A1AABD]">Evaluate any sample message against all saved built-in modules and custom rules without creating cases or logs.</p>
                </div>
                <textarea
                  rows={3}
                  value={sandboxText}
                  onChange={(e) => setSandboxText(e.target.value)}
                  placeholder="Paste a test message (e.g. obfuscated link, invite, restricted word, ALL CAPS, promo)…"
                  className="w-full rounded-lg border border-[#252D40] bg-[#080A12] p-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <NumberField label="Simulated User Mentions" value={sandboxMentions} min={0} max={30} onChange={setSandboxMentions} />
                  <TextField label="Simulated Channel ID" value={sandboxChannel} placeholder="sandbox-channel" mono onChange={setSandboxChannel} />
                  <button
                    type="button"
                    disabled={sandboxBusy || !sandboxText.trim()}
                    onClick={runSandboxTest}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-2.5 text-xs font-semibold text-white"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    {sandboxBusy ? 'Evaluating…' : 'Run Dry-Run Test'}
                  </button>
                </div>

                {sandboxResult && (
                  <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusText
                        tone={sandboxResult.matched ? 'warn' : 'ok'}
                        label={sandboxResult.matched ? `Matched (${sandboxResult.signals.length} signals)` : 'Clean — No Rules Triggered'}
                      />
                      {sandboxResult.plannedActions?.length > 0 && (
                        <span className="font-mono text-[#CBD5E1]">
                          Planned Actions: {sandboxResult.plannedActions.join(', ')}
                        </span>
                      )}
                    </div>
                    {sandboxResult.normalizedText && (
                      <div className="text-[11px] text-[#7D89A3] font-mono">
                        Normalized: {sandboxResult.normalizedText}
                      </div>
                    )}
                    {sandboxResult.signals?.length > 0 && (
                      <div className="divide-y divide-[#252D40]">
                        {sandboxResult.signals.map((sig: any, idx: number) => (
                          <div key={idx} className="py-2 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-[#F8FAFC]">{sig.ruleName}</span>
                              <span className="ml-2 font-mono text-[#7D89A3]">[{sig.category}]</span>
                              <div className="text-[#A1AABD] mt-0.5">{sig.reason}</div>
                            </div>
                            <span className="font-mono tabular-nums text-[#22D3EE]">{sig.confidence}% conf</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 13. ESCALATION POLICIES */}
          {panel === 'escalation' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Escalation Policies"
                subtitle="Configure graduated strike ladders that escalate repeat offenders from warnings to timeouts or moderator review."
                actions={
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p: any) => ({
                        ...p,
                        escalation: [
                          ...p.escalation,
                          {
                            id: `esc_${Date.now()}`,
                            strikes: (p.escalation[p.escalation.length - 1]?.strikes ?? 0) + 2,
                            windowHours: 24,
                            action: 'timeout',
                            durationMinutes: 30,
                            notifyStaff: true,
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Tier
                  </button>
                }
              />
              <div className="space-y-3">
                {draft.escalation.map((step: any, idx: number) => (
                  <div key={step.id || idx} className="rounded-xl border border-[#252D40] bg-[#101421] p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                    <NumberField
                      label="Strike Count"
                      value={step.strikes}
                      min={1}
                      max={50}
                      onChange={(v) => {
                        const next = [...draft.escalation];
                        next[idx] = { ...step, strikes: v };
                        setDraft({ ...draft, escalation: next });
                      }}
                    />
                    <NumberField
                      label="Window (Hours)"
                      value={step.windowHours}
                      min={1}
                      max={720}
                      onChange={(v) => {
                        const next = [...draft.escalation];
                        next[idx] = { ...step, windowHours: v };
                        setDraft({ ...draft, escalation: next });
                      }}
                    />
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-medium text-[#CBD5E1]">Action</span>
                      <select
                        value={step.action}
                        onChange={(e) => {
                          const next = [...draft.escalation];
                          next[idx] = { ...step, action: e.target.value };
                          setDraft({ ...draft, escalation: next });
                        }}
                        className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-sm text-[#F8FAFC]"
                      >
                        <option value="warn">Warn</option>
                        <option value="timeout">Timeout</option>
                        <option value="kick">Kick</option>
                        <option value="ban">Ban</option>
                        <option value="escalate">Escalate to Staff</option>
                      </select>
                    </label>
                    <NumberField
                      label="Duration (Min)"
                      value={step.durationMinutes ?? 15}
                      min={1}
                      max={40320}
                      onChange={(v) => {
                        const next = [...draft.escalation];
                        next[idx] = { ...step, durationMinutes: v };
                        setDraft({ ...draft, escalation: next });
                      }}
                    />
                    <div className="flex items-center justify-between gap-2 pb-1">
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1]">
                        <input
                          type="checkbox"
                          checked={Boolean(step.notifyStaff)}
                          onChange={(e) => {
                            const next = [...draft.escalation];
                            next[idx] = { ...step, notifyStaff: e.target.checked };
                            setDraft({ ...draft, escalation: next });
                          }}
                        />
                        Notify Staff
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            escalation: draft.escalation.filter((_: any, i: number) => i !== idx),
                          })
                        }
                        aria-label="Remove tier"
                        className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#EF4444] p-1.5 text-[#EF4444]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 14. ALLOWLIST MANAGER */}
          {panel === 'allowlist' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Allowlist & Exemptions Manager"
                subtitle="Global allowlists respected across all Auto Moderation 5.0 modules and custom rules."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <StringListEditor
                  label="Global Trusted Domains"
                  placeholder="discord.com, github.com"
                  items={draft.allowlist.trustedDomains}
                  mono
                  onChange={(trustedDomains) => setDraft({ ...draft, allowlist: { ...draft.allowlist, trustedDomains } })}
                />
                <StringListEditor
                  label="Trusted Invite Codes"
                  placeholder="partner-invite"
                  items={draft.allowlist.trustedInviteCodes}
                  mono
                  onChange={(trustedInviteCodes) => setDraft({ ...draft, allowlist: { ...draft.allowlist, trustedInviteCodes } })}
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#252D40]">
                  <StringListEditor
                    label="Exempt Roles"
                    placeholder="Role Snowflake ID"
                    items={draft.allowlist.exemptRoles}
                    mono
                    onChange={(exemptRoles) => setDraft({ ...draft, allowlist: { ...draft.allowlist, exemptRoles } })}
                  />
                  <StringListEditor
                    label="Exempt Channels"
                    placeholder="Channel Snowflake ID"
                    items={draft.allowlist.exemptChannels}
                    mono
                    onChange={(exemptChannels) => setDraft({ ...draft, allowlist: { ...draft.allowlist, exemptChannels } })}
                  />
                  <StringListEditor
                    label="Exempt Users"
                    placeholder="User Snowflake ID"
                    items={draft.allowlist.exemptUsers}
                    mono
                    onChange={(exemptUsers) => setDraft({ ...draft, allowlist: { ...draft.allowlist, exemptUsers } })}
                  />
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 15. MODERATION CASES */}
          {panel === 'cases' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Moderation Cases"
                subtitle="Unified guild moderation cases created by Auto Moderation 5.0 and staff commands."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadOperationalData('cases')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-[#7D89A3] absolute left-3 top-2.5" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search by case #, user ID, type, or reason…"
                  className="w-full rounded-lg border border-[#252D40] bg-[#101421] pl-9 pr-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                />
              </div>
              {opsLoading ? (
                <LoadingPanel label="Loading moderation cases…" />
              ) : filteredCases.length === 0 ? (
                <EmptyPanel title="No Moderation Cases Found" description="Cases created by AutoMod 5.0 triggers and moderator commands will appear here." />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Case</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Target User</th>
                          <th className="py-3 px-4">Moderator</th>
                          <th className="py-3 px-4">Reason</th>
                          <th className="py-3 px-4 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {filteredCases.map((c: any) => (
                          <tr key={c.n}>
                            <td className="py-3 px-4 font-mono font-semibold text-[#F8FAFC]">#{c.n}</td>
                            <td className="py-3 px-4 font-mono text-[#22D3EE]">{c.type}</td>
                            <td className="py-3 px-4 font-mono text-[#CBD5E1]">{c.userId}</td>
                            <td className="py-3 px-4 font-mono text-[#A1AABD]">{c.modId}</td>
                            <td className="py-3 px-4 text-[#CBD5E1] max-w-md truncate">{c.reason}</td>
                            <td className="py-3 px-4 text-right font-mono text-[#7D89A3] whitespace-nowrap">{formatAgo(c.ts)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 16. FALSE POSITIVE REVIEW */}
          {panel === 'falsePositives' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="False Positive Review Center"
                subtitle="Audit pending AI/suspicious detections and review recent AutoMod actions to calibrate thresholds and keep false-positive rates low."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadOperationalData('falsePositives')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <MetricTile label="Pending Human Review" value={fpData.pending.length} tone={fpData.pending.length > 0 ? 'warn' : 'ok'} />
                <MetricTile label="Marked False Positive" value={fpData.falsePositives.length} />
                <MetricTile label="Recent Events Audited" value={fpData.recent.length} />
              </div>

              {opsLoading ? (
                <LoadingPanel label="Loading review queue…" />
              ) : fpData.recent.length === 0 ? (
                <EmptyPanel title="Review Queue Clear" description="No Auto Moderation 5.0 events have been logged for review yet." />
              ) : (
                <div className="space-y-3">
                  {(fpData.pending.length > 0 ? fpData.pending : fpData.recent.slice(0, 20)).map((item: any) => (
                    <div key={item.id} className="rounded-xl border border-[#252D40] bg-[#101421] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#F8FAFC]">{item.ruleName}</span>
                          <span className="font-mono text-[#7D89A3]">[{item.category}]</span>
                          <StatusText
                            tone={
                              item.reviewStatus === 'false_positive'
                                ? 'warn'
                                : item.reviewStatus === 'confirmed'
                                  ? 'ok'
                                  : item.reviewStatus === 'pending_review'
                                    ? 'info'
                                    : 'muted'
                            }
                            label={item.reviewStatus.replace('_', ' ')}
                          />
                        </div>
                        <p className="text-xs text-[#A1AABD]">{item.reason}</p>
                        {item.excerpt && (
                          <div className="rounded-md bg-[#080A12] border border-[#252D40] px-2.5 py-1.5 font-mono text-[11px] text-[#CBD5E1] truncate">
                            {item.excerpt}
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-[#7D89A3]">
                          User {item.userId} · {item.confidence}% confidence · {formatAgo(item.ts)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void reviewLog(item.id, 'confirmed')}
                          className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 hover:bg-[#22C55E]/20 px-3 py-1.5 text-xs font-medium text-[#BBF7D0]"
                        >
                          Confirm Valid
                        </button>
                        <button
                          type="button"
                          onClick={() => void reviewLog(item.id, 'false_positive')}
                          className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 px-3 py-1.5 text-xs font-medium text-[#FDE68A]"
                        >
                          Mark False Positive
                        </button>
                        <button
                          type="button"
                          onClick={() => void reviewLog(item.id, 'dismissed')}
                          className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#3A4560] px-3 py-1.5 text-xs text-[#CBD5E1]"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 17. APPEALS CENTER */}
          {panel === 'appeals' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Moderation Appeals Center"
                subtitle="Review member ban/mute/timeout appeals directly with full audit trail and automatic case creation."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadOperationalData('appeals')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              {opsLoading ? (
                <LoadingPanel label="Loading member appeals…" />
              ) : appeals.length === 0 ? (
                <EmptyPanel title="No Appeals Submitted" description="Member appeals submitted through Discord /appeal commands appear here for staff review." />
              ) : (
                <div className="space-y-3">
                  {appeals.map((a: any) => (
                    <div key={a.n} className="rounded-xl border border-[#252D40] bg-[#101421] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#F8FAFC]">Appeal #{a.n}</span>
                          <span className="font-mono text-[#7D89A3]">{a.type}</span>
                          <StatusText
                            tone={a.status === 'open' ? 'warn' : a.status === 'approved' ? 'ok' : 'danger'}
                            label={a.status}
                          />
                        </div>
                        <p className="text-xs text-[#CBD5E1]">{a.reason}</p>
                        <div className="text-[11px] font-mono text-[#7D89A3]">
                          User {a.userId} · Submitted {formatAgo(a.ts)} {a.note ? `· Note: ${a.note}` : ''}
                        </div>
                      </div>
                      {a.status === 'open' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setAppealDecision({ appeal: a, decision: 'approved', note: '' })}
                            className="rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/40 hover:bg-[#22C55E]/25 px-3 py-1.5 text-xs font-medium text-[#BBF7D0]"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppealDecision({ appeal: a, decision: 'denied', note: '' })}
                            className="rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 hover:bg-[#EF4444]/25 px-3 py-1.5 text-xs font-medium text-[#FECACA]"
                          >
                            Deny
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 18. CUSTOM RESPONSES */}
          {panel === 'responses' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Custom Moderation Responses"
                subtitle="Configure member-facing warning templates. Supported variables: {user}, {rule}, {category}, {reason}."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-5">
                <ProtectionSwitch label="Enable Custom Warning Responses" checked={draft.responses.enabled} onChange={(v) => setDraft({ ...draft, responses: { ...draft.responses, enabled: v } })} />
                <ProtectionSwitch label="Also Send Direct Message (DM) Notice" checked={draft.responses.dmUser} onChange={(v) => setDraft({ ...draft, responses: { ...draft.responses, dmUser: v } })} />
                <div className="max-w-xs">
                  <NumberField
                    label="Auto-Delete Channel Notice After"
                    value={draft.responses.deleteAfterSec}
                    min={0}
                    max={120}
                    suffix="sec"
                    onChange={(v) => setDraft({ ...draft, responses: { ...draft.responses, deleteAfterSec: v } })}
                  />
                </div>
                <TextField
                  label="Default Warning Template"
                  value={draft.responses.defaultTemplate}
                  onChange={(v) => setDraft({ ...draft, responses: { ...draft.responses, defaultTemplate: v } })}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
                  {(['spam', 'mentions', 'links', 'invites', 'words', 'ads'] as const).map((cat) => (
                    <TextField
                      key={cat}
                      label={`${cat.toUpperCase()} Override Template`}
                      placeholder="Leave empty to use default template"
                      value={draft.responses.byCategory?.[cat] ?? ''}
                      onChange={(v) =>
                        setDraft({
                          ...draft,
                          responses: {
                            ...draft.responses,
                            byCategory: { ...draft.responses.byCategory, [cat]: v },
                          },
                        })
                      }
                    />
                  ))}
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}

          {/* 19. MODERATION ANALYTICS */}
          {panel === 'analytics' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Moderation Analytics"
                subtitle="Computed directly from persisted Auto Moderation 5.0 logs, review decisions, moderation cases, and appeals."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadOperationalData('analytics')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              {opsLoading || !analytics ? (
                <LoadingPanel label="Computing moderation analytics…" />
              ) : (
                <>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
                    <MetricTile label="Total Logged Events" value={analytics.totalLogs} />
                    <MetricTile label="Last 7 Days" value={analytics.total7d} tone="accent" />
                    <MetricTile label="False Positive Rate" value={`${analytics.falsePositiveRate}%`} tone={analytics.falsePositiveRate > 15 ? 'warn' : 'ok'} sub={`${analytics.falsePositives} marked FP`} />
                    <MetricTile label="Total Guild Cases" value={analytics.totalCases} sub={`${analytics.openAppeals} open appeals`} />
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F8FAFC]">7-Day Detection Trend</h3>
                      <MiniBarChart
                        data={(analytics.dailyTrend ?? []).map((d: any) => ({ label: d.date, value: d.count }))}
                        valueLabel="hits"
                      />
                    </div>
                    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F8FAFC]">Detections by Category</h3>
                      {(analytics.byCategory ?? []).length === 0 ? (
                        <p className="text-xs text-[#7D89A3]">No categorized detections recorded yet.</p>
                      ) : (
                        <MiniBarChart
                          data={analytics.byCategory.map((c: any) => ({ label: c.category, value: c.count }))}
                          valueLabel="hits"
                        />
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">Top Triggered Rules</h3>
                    {(analytics.topRules ?? []).length === 0 ? (
                      <p className="text-xs text-[#7D89A3]">No rules have triggered yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#252D40] text-[#A1AABD]">
                              <th className="py-2 pr-4">Rule</th>
                              <th className="py-2 px-4 text-right">Hits</th>
                              <th className="py-2 pl-4 text-right">False Positives</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#252D40]">
                            {analytics.topRules.map((r: any) => (
                              <tr key={r.ruleId}>
                                <td className="py-2.5 pr-4 font-medium text-[#F8FAFC]">{r.ruleName}</td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#F8FAFC]">{r.hits}</td>
                                <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-[#F59E0B]">{r.falsePositives}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 20. MODERATION LOGS */}
          {panel === 'logs' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Auto Moderation Logs"
                subtitle="Searchable execution log of every AutoMod 5.0 detection with full reason, excerpt, actions taken, and review status."
                actions={
                  <button
                    type="button"
                    onClick={() => void loadOperationalData('logs')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                }
              />
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-[#7D89A3] absolute left-3 top-2.5" aria-hidden="true" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Filter by rule, user ID, reason, or excerpt…"
                    className="w-full rounded-lg border border-[#252D40] bg-[#101421] pl-9 pr-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                  />
                </div>
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  className="rounded-lg border border-[#252D40] bg-[#101421] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="all">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              {opsLoading ? (
                <LoadingPanel label="Loading moderation logs…" />
              ) : filteredLogs.length === 0 ? (
                <EmptyPanel title="No Matching Logs" description="AutoMod 5.0 detections will appear here once messages match active rules." />
              ) : (
                <div className="rounded-xl border border-[#252D40] bg-[#101421] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#252D40] text-[#A1AABD]">
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Rule / Category</th>
                          <th className="py-3 px-4">User</th>
                          <th className="py-3 px-4">Actions</th>
                          <th className="py-3 px-4">Review</th>
                          <th className="py-3 px-4 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252D40]">
                        {filteredLogs.map((l: any) => (
                          <tr key={l.id} className="hover:bg-[#151B2B]/60">
                            <td className="py-3 px-4 font-mono text-[#7D89A3] whitespace-nowrap">{formatAgo(l.ts)}</td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-[#F8FAFC]">{l.ruleName}</div>
                              <div className="font-mono text-[11px] text-[#7D89A3]">{l.category}</div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[#CBD5E1]">{l.userId}</td>
                            <td className="py-3 px-4 text-[#A1AABD]">{(l.actionsTaken ?? []).join(', ')}</td>
                            <td className="py-3 px-4">
                              <StatusText
                                tone={l.reviewStatus === 'false_positive' ? 'warn' : l.reviewStatus === 'confirmed' ? 'ok' : l.reviewStatus === 'pending_review' ? 'info' : 'muted'}
                                label={l.reviewStatus.replace('_', ' ')}
                              />
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedLog(l)}
                                className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-2.5 py-1 text-[#F8FAFC]"
                              >
                                Inspect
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

          {/* 21. MODERATION SETTINGS */}
          {panel === 'settings' && (
            <div className="space-y-5">
              <SecPanelHeader
                title="Auto Moderation 5.0 Global Settings"
                subtitle="Master toggle, audit/alert channels, staff bypass behavior, and default timeout duration."
              />
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                <ProtectionSwitch label="Master Auto Moderation 5.0 Switch" description="Turns the entire AutoMod 5.0 evaluation pipeline on or off." checked={draft.settings.masterEnabled} onChange={(v) => patchSettings({ masterEnabled: v })} />
                <ProtectionSwitch label="Bypass Staff with Manage Messages" description="Prevents moderators with Manage Messages from triggering automated message filters." checked={draft.settings.bypassStaffWithManageMessages} onChange={(v) => patchSettings({ bypassStaffWithManageMessages: v })} />
                <ProtectionSwitch label="Automatically Create Moderation Cases" description="Creates a numbered guild case whenever a punishment action executes." checked={draft.settings.createCaseOnAction} onChange={(v) => patchSettings({ createCaseOnAction: v })} />
                <ProtectionSwitch label="Notify Violator in Channel" description="Sends a brief auto-deleting notice in the triggering channel." checked={draft.settings.notifyInChannel} onChange={(v) => patchSettings({ notifyInChannel: v })} />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#252D40]">
                  <TextField label="Moderation Log Channel ID" value={draft.settings.logChannelId} placeholder="Channel Snowflake ID" mono onChange={(v) => patchSettings({ logChannelId: v })} />
                  <TextField label="Staff Alert Channel ID" value={draft.settings.staffAlertChannelId} placeholder="Channel Snowflake ID" mono onChange={(v) => patchSettings({ staffAlertChannelId: v })} />
                  <NumberField label="Default Timeout Duration" value={draft.settings.defaultTimeoutMin} min={1} max={40320} suffix="min" onChange={(v) => patchSettings({ defaultTimeoutMin: v })} />
                </div>
              </div>
              <SaveBar dirty={dirty} saving={saving} onSave={saveConfig} onReset={() => setDraft(structuredClone(savedConfig))} />
            </div>
          )}
        </div>
      </div>

      {/* Delete Rule Confirm */}
      <ConfirmDialog
        open={Boolean(deleteRuleTarget)}
        title="Delete Custom Rule?"
        description={`Permanently remove "${deleteRuleTarget?.name ?? ''}". This action is logged in the security audit trail.`}
        confirmLabel="Delete Rule"
        danger
        busy={saving}
        onConfirm={() => void confirmDeleteRule()}
        onCancel={() => setDeleteRuleTarget(null)}
      />

      {/* Appeal Decision Confirm */}
      <ConfirmDialog
        open={Boolean(appealDecision)}
        title={`${appealDecision?.decision === 'approved' ? 'Approve' : 'Deny'} Appeal #${appealDecision?.appeal?.n ?? ''}?`}
        description="This updates the appeal record, creates a linked moderation case, and appends an immutable audit log entry."
        confirmLabel={appealDecision?.decision === 'approved' ? 'Confirm Approval' : 'Confirm Denial'}
        danger={appealDecision?.decision === 'denied'}
        busy={saving}
        onConfirm={() => void confirmAppealDecision()}
        onCancel={() => setAppealDecision(null)}
      >
        {appealDecision && (
          <TextField
            label="Moderator Note (Optional)"
            value={appealDecision.note}
            placeholder="Record reason for approving or denying this appeal"
            onChange={(note) => setAppealDecision({ ...appealDecision, note })}
          />
        )}
      </ConfirmDialog>

      {/* Log Detail Drawer */}
      <DetailDrawer
        open={Boolean(selectedLog)}
        title={selectedLog?.ruleName ?? 'Moderation Event'}
        subtitle={selectedLog ? `${selectedLog.id} · ${formatTime(selectedLog.ts)}` : undefined}
        onClose={() => setSelectedLog(null)}
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#252D40] bg-[#080A12] p-3.5">
              <div><div className="text-[#7D89A3]">Category</div><div className="font-mono text-[#F8FAFC] mt-0.5">{selectedLog.category}</div></div>
              <div><div className="text-[#7D89A3]">Source</div><div className="font-mono text-[#F8FAFC] mt-0.5">{selectedLog.source}</div></div>
              <div><div className="text-[#7D89A3]">User ID</div><div className="font-mono text-[#F8FAFC] mt-0.5">{selectedLog.userId}</div></div>
              <div><div className="text-[#7D89A3]">Confidence</div><div className="font-mono text-[#22D3EE] mt-0.5">{selectedLog.confidence}%</div></div>
            </div>
            <div>
              <div className="text-[#7D89A3] mb-1">Detection Reason</div>
              <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3 text-[#F8FAFC]">{selectedLog.reason}</div>
            </div>
            {selectedLog.excerpt && (
              <div>
                <div className="text-[#7D89A3] mb-1">Message Excerpt</div>
                <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3 font-mono text-[#CBD5E1] break-words">{selectedLog.excerpt}</div>
              </div>
            )}
            <div className="pt-3 border-t border-[#252D40] flex flex-wrap gap-2">
              <button type="button" onClick={() => void reviewLog(selectedLog.id, 'confirmed')} className="rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/40 px-3 py-1.5 text-[#BBF7D0]">
                Confirm Valid
              </button>
              <button type="button" onClick={() => void reviewLog(selectedLog.id, 'false_positive')} className="rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 px-3 py-1.5 text-[#FDE68A]">
                Mark False Positive
              </button>
              <button type="button" onClick={() => void reviewLog(selectedLog.id, 'dismissed')} className="rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-[#CBD5E1]">
                Dismiss
              </button>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
