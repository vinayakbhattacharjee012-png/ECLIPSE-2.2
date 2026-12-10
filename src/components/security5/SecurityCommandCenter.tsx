import { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { AutoMod5Suite, type AutoModPanelId } from './AutoMod5Suite.tsx';
import { AntiNuke5Suite, type AntiNukePanelId } from './AntiNuke5Suite.tsx';
import {
  EmptyPanel,
  formatAgo,
  LoadingPanel,
  MetricTile,
  NoticeBanner,
  StatusText,
  type Sec5ApiFn,
} from './SecurityPrimitives.tsx';

export type SecuritySection = 'center' | 'automod' | 'antinuke';

export interface WorkspaceOption {
  id: string;
  name: string;
}

export function SecurityCommandCenter({
  secApi,
  initialSection = 'center',
  workspaces,
  selectedWorkspace,
  onSelectWorkspace,
  locked,
  onUnlock,
  onOpenLegacyShield,
}: {
  secApi: Sec5ApiFn;
  initialSection?: SecuritySection;
  workspaces?: WorkspaceOption[];
  selectedWorkspace?: string;
  onSelectWorkspace?: (id: string) => void;
  locked?: boolean;
  onUnlock?: () => void;
  onOpenLegacyShield?: () => void;
}) {
  const [section, setSection] = useState<SecuritySection>(initialSection);
  const [amInitialPanel, setAmInitialPanel] = useState<AutoModPanelId>('overview');
  const [anInitialPanel, setAnInitialPanel] = useState<AntiNukePanelId>('overview');
  const [amKey, setAmKey] = useState(0);
  const [anKey, setAnKey] = useState(0);

  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const loadOverview = useCallback(async () => {
    if (locked) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await secApi('/overview');
      setOverview(data);
    } catch (e: any) {
      setError(e.message || 'Unable to load Security 5.0 Command Center.');
    } finally {
      setLoading(false);
    }
  }, [secApi, locked]);

  useEffect(() => {
    if (section === 'center') {
      void loadOverview();
    }
  }, [section, loadOverview, selectedWorkspace]);

  const jumpAutoMod = (p: AutoModPanelId) => {
    setAmInitialPanel(p);
    setAmKey((k) => k + 1);
    setSection('automod');
  };

  const jumpAntiNuke = (p: AntiNukePanelId) => {
    setAnInitialPanel(p);
    setAnKey((k) => k + 1);
    setSection('antinuke');
  };

  if (locked) {
    return (
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 grid place-items-center text-[#8B5CF6]">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-[#F8FAFC]">Operator Session Required</h2>
          <p className="text-xs text-[#A1AABD] max-w-md mx-auto leading-relaxed">
            Unlock the NEBULA Operator Console with your admin secret to inspect and configure Auto Moderation 5.0 and Anti-Nuke 5.0 policies.
          </p>
        </div>
        {onUnlock && (
          <button
            type="button"
            onClick={onUnlock}
            className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
          >
            Unlock Operator Access
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Security 5.0 Suite Navigation Bar */}
      <div className="rounded-xl border border-[#252D40] bg-[#101421] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSection('center')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === 'center'
                ? 'bg-[#8B5CF6] text-white'
                : 'border border-[#252D40] bg-[#151B2B] text-[#CBD5E1] hover:border-[#8B5CF6]'
            }`}
          >
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            Security Command Center
          </button>
          <button
            type="button"
            onClick={() => setSection('automod')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === 'automod'
                ? 'bg-[#8B5CF6] text-white'
                : 'border border-[#252D40] bg-[#151B2B] text-[#CBD5E1] hover:border-[#8B5CF6]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Auto Moderation 5.0
          </button>
          <button
            type="button"
            onClick={() => setSection('antinuke')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === 'antinuke'
                ? 'bg-[#8B5CF6] text-white'
                : 'border border-[#252D40] bg-[#151B2B] text-[#CBD5E1] hover:border-[#8B5CF6]'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            Anti-Nuke 5.0
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {workspaces && workspaces.length > 0 && onSelectWorkspace && (
            <label className="inline-flex items-center gap-2 text-xs text-[#A1AABD]">
              <span>Workspace</span>
              <select
                value={selectedWorkspace}
                onChange={(e) => onSelectWorkspace(e.target.value)}
                className="rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-1.5 font-mono text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {onOpenLegacyShield && (
            <button
              type="button"
              onClick={onOpenLegacyShield}
              className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#CBD5E1]"
            >
              Legacy Shield &amp; Command Access
            </button>
          )}
        </div>
      </div>

      {/* SECTION: SECURITY COMMAND CENTER */}
      {section === 'center' && (
        <div className="space-y-5">
          {error && <NoticeBanner tone="danger" message={error} onClose={() => setError('')} />}

          {loading && !overview ? (
            <LoadingPanel label="Loading NEBULA Security 5.0 telemetry…" />
          ) : !overview ? (
            <EmptyPanel
              title="Security Overview Unavailable"
              description="Retry fetching guild security telemetry."
              action={
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
                >
                  Retry
                </button>
              }
            />
          ) : (
            <>
              {/* Emergency Banner */}
              {overview.antinuke.emergencyActive && (
                <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertOctagon className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="text-sm font-semibold text-[#FECACA]">EMERGENCY SECURITY MODE ACTIVE</div>
                      <div className="text-xs text-[#FECACA]/85">
                        {overview.antinuke.emergencyReason || 'Manual lockdown'} · Activated {formatAgo(overview.antinuke.emergencyActivatedAt)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpAntiNuke('emergency')}
                    className="rounded-lg bg-[#EF4444] hover:bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white shrink-0"
                  >
                    Open Emergency Controls
                  </button>
                </div>
              )}

              {/* Command Header */}
              <div className="rounded-xl border border-[#252D40] bg-[#101421] p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusText
                      tone={
                        overview.overallStatus === 'emergency'
                          ? 'danger'
                          : overview.overallStatus === 'attention'
                            ? 'warn'
                            : overview.overallStatus === 'protected'
                              ? 'ok'
                              : 'muted'
                      }
                      label={
                        overview.overallStatus === 'emergency'
                          ? 'EMERGENCY LOCKDOWN'
                          : overview.overallStatus === 'attention'
                            ? 'ATTENTION REQUIRED'
                            : overview.overallStatus === 'protected'
                              ? 'PROTECTED'
                              : 'STANDBY'
                      }
                    />
                    <span className="text-xs font-mono text-[#7D89A3]">· {overview.guildName}</span>
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">NEBULA Security 5.0 Command Center</h1>
                  <p className="text-sm text-[#A1AABD] max-w-2xl">
                    Unified Auto Moderation 5.0 and Anti-Nuke 5.0 posture, active detection rules, pending human approvals, forensic audit trail, and Discord bot permission verification.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void loadOverview()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpAutoMod('rules')}
                    className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Open Rule Builder
                  </button>
                </div>
              </div>

              {/* Core KPI Grid */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
                <MetricTile
                  label="Auto Moderation 5.0"
                  value={overview.automod.enabled ? 'Armed' : 'Paused'}
                  tone={overview.automod.enabled ? 'ok' : 'warn'}
                  sub={`${overview.automod.activeModules}/${overview.automod.totalModules} modules · ${overview.automod.customRulesEnabled} custom rules`}
                />
                <MetricTile
                  label="Anti-Nuke 5.0"
                  value={overview.antinuke.emergencyActive ? 'Emergency' : overview.antinuke.enabled ? 'Armed' : 'Standby'}
                  tone={overview.antinuke.emergencyActive ? 'danger' : overview.antinuke.enabled ? 'ok' : 'warn'}
                  sub={`${overview.antinuke.activeCategories}/${overview.antinuke.totalCategories} guards active`}
                />
                <MetricTile
                  label="Pending Human Actions"
                  value={overview.automod.pendingReviews + overview.antinuke.pendingApprovals}
                  tone={overview.automod.pendingReviews + overview.antinuke.pendingApprovals > 0 ? 'warn' : 'ok'}
                  sub={`${overview.automod.pendingReviews} reviews · ${overview.antinuke.pendingApprovals} approvals`}
                />
                <MetricTile
                  label="Open Security Incidents"
                  value={overview.antinuke.openIncidents}
                  tone={overview.antinuke.openIncidents > 0 ? 'danger' : 'ok'}
                  sub={`${overview.automod.totalActions7d} automod actions (7d)`}
                />
              </div>

              {/* Dual System Summary Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-[#F8FAFC]">Auto Moderation 5.0</h2>
                      <p className="text-xs text-[#A1AABD]">Deterministic detection, Unicode evasion defense, custom rules, appeals &amp; optional AI.</p>
                    </div>
                    <StatusText tone={overview.automod.enabled ? 'ok' : 'muted'} label={overview.automod.enabled ? 'Active' : 'Paused'} />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">7d Actions</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#F8FAFC] tabular-nums">{overview.automod.totalActions7d}</div>
                    </div>
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">FP Rate</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#22D3EE] tabular-nums">{overview.automod.falsePositiveRate}%</div>
                    </div>
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">Open Appeals</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#F8FAFC] tabular-nums">{overview.automod.openAppeals}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => jumpAutoMod('overview')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Manage Modules</button>
                    <button type="button" onClick={() => jumpAutoMod('rules')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Rule Builder ({overview.automod.totalCustomRules})</button>
                    <button type="button" onClick={() => jumpAutoMod('falsePositives')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">False Positives</button>
                    <button type="button" onClick={() => jumpAutoMod('analytics')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Analytics</button>
                  </div>
                </div>

                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-[#F8FAFC]">Anti-Nuke 5.0</h2>
                      <p className="text-xs text-[#A1AABD]">Privileged action monitoring, honest audit attribution, trusted admins &amp; emergency mode.</p>
                    </div>
                    <StatusText tone={overview.antinuke.emergencyActive ? 'danger' : overview.antinuke.enabled ? 'ok' : 'muted'} label={overview.antinuke.emergencyActive ? 'Emergency' : overview.antinuke.enabled ? 'Armed' : 'Standby'} />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">Trusted Admins</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#F8FAFC] tabular-nums">{overview.antinuke.trustedAdminsCount}</div>
                    </div>
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">Protected Roles</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#F8FAFC] tabular-nums">{overview.antinuke.protectedRolesCount}</div>
                    </div>
                    <div className="rounded-lg border border-[#252D40] bg-[#080A12] p-3">
                      <div className="text-[#7D89A3]">Auth Bots</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-[#22D3EE] tabular-nums">{overview.antinuke.authorizedBotsCount}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => jumpAntiNuke('overview')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Anti-Nuke Hub</button>
                    <button type="button" onClick={() => jumpAntiNuke('incidents')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Incidents ({overview.antinuke.totalIncidents})</button>
                    <button type="button" onClick={() => jumpAntiNuke('admins')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-1.5 text-xs text-[#F8FAFC]">Trusted Admins</button>
                    <button type="button" onClick={() => jumpAntiNuke('emergency')} className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#EF4444] px-3 py-1.5 text-xs text-[#FECACA]">Emergency Mode</button>
                  </div>
                </div>
              </div>

              {/* Bot Permissions Verification + Recent Telemetry */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Bot Permissions Matrix */}
                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                      Discord Bot Permissions
                    </h3>
                    <StatusText tone={overview.botConnected ? 'ok' : 'muted'} label={overview.botConnected ? 'Guild Connected' : 'Offline Workspace'} />
                  </div>
                  <p className="text-xs text-[#A1AABD]">
                    {overview.botConnected
                      ? 'Live permission audit from Discord guild member state.'
                      : 'Connect the Discord bot and select a live guild to inspect real-time role permissions.'}
                  </p>
                  <div className="divide-y divide-[#252D40] text-xs">
                    {(overview.botPermissions ?? []).map((p: any) => (
                      <div key={p.name} className="py-2 flex items-center justify-between">
                        <span className="text-[#CBD5E1]">{p.name}</span>
                        {overview.botConnected ? (
                          p.has ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[#22C55E]">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Granted
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono text-[#EF4444]">
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Missing
                            </span>
                          )
                        ) : (
                          <span className="font-mono text-[#7D89A3]">Unverified</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recent Security Incidents */}
                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">Recent Security Incidents</h3>
                    <button type="button" onClick={() => jumpAntiNuke('incidents')} className="text-xs text-[#8B5CF6] hover:underline">
                      View all
                    </button>
                  </div>
                  {(overview.recentIncidents ?? []).length === 0 ? (
                    <p className="text-xs text-[#7D89A3]">No security incidents recorded.</p>
                  ) : (
                    <div className="divide-y divide-[#252D40] text-xs">
                      {overview.recentIncidents.slice(0, 5).map((inc: any) => (
                        <div key={inc.id} className="py-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#F8FAFC]">{inc.category} · {inc.severity}</span>
                            <span className="font-mono text-[11px] text-[#7D89A3]">{formatAgo(inc.ts)}</span>
                          </div>
                          <div className="text-[#A1AABD] truncate">{inc.detectionReason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Config & Audit Changes */}
                <div className="rounded-xl border border-[#252D40] bg-[#101421] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">Recent Config &amp; Access Audit</h3>
                    <button type="button" onClick={() => jumpAntiNuke('audit')} className="text-xs text-[#8B5CF6] hover:underline">
                      Full ledger
                    </button>
                  </div>
                  {(overview.recentConfigChanges ?? []).length === 0 ? (
                    <p className="text-xs text-[#7D89A3]">No security configuration changes logged yet.</p>
                  ) : (
                    <div className="divide-y divide-[#252D40] text-xs">
                      {overview.recentConfigChanges.slice(0, 5).map((a: any) => (
                        <div key={a.id} className="py-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#22D3EE]">{a.action}</span>
                            <span className="font-mono text-[11px] text-[#7D89A3]">{formatAgo(a.ts)}</span>
                          </div>
                          <div className="text-[#A1AABD] truncate">{a.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION: AUTO MODERATION 5.0 */}
      {section === 'automod' && (
        <AutoMod5Suite key={`${selectedWorkspace ?? 'g'}-am-${amKey}`} secApi={secApi} initialPanel={amInitialPanel} />
      )}

      {/* SECTION: ANTI-NUKE 5.0 */}
      {section === 'antinuke' && (
        <AntiNuke5Suite key={`${selectedWorkspace ?? 'g'}-an-${anKey}`} secApi={secApi} initialPanel={anInitialPanel} />
      )}
    </div>
  );
}
