import crypto from 'node:crypto';
import type { Store } from '../../storage/store.ts';
import { cfgOf as legacySecCfg, saveSec as saveLegacySec, GUARDS } from '../security/engine.ts';

export type AntiNukeCategory =
  | 'channel'
  | 'role'
  | 'permission'
  | 'webhook'
  | 'server'
  | 'banKick'
  | 'integration'
  | 'botAdd';

export type AntiNukeResponseAction =
  | 'createIncident'
  | 'alertStaff'
  | 'recordEvidence'
  | 'restrictBotOps'
  | 'stripPermissions'
  | 'quarantine'
  | 'requireApproval'
  | 'escalateEmergency';

export type AttributionStatus = 'verified' | 'uncertain' | 'unavailable';

export interface CategoryPolicy5 {
  enabled: boolean;
  label: string;
  threshold: number;
  windowSec: number;
  singleEventExempt: boolean;
  requireHumanApprovalForHighImpact: boolean;
  responses: AntiNukeResponseAction[];
}

export interface ProtectedAdminEntry {
  id: string;
  label: string;
  addedBy: string;
  addedAt: number;
  maxActionsPerMinute: number;
  requireApprovalForHighImpact: boolean;
  stillMonitored: boolean;
}

export interface AccessChangeRecord {
  id: string;
  ts: number;
  actorId: string;
  action: 'add_admin' | 'remove_admin' | 'add_role' | 'remove_role' | 'add_member' | 'remove_member' | 'add_bot' | 'remove_bot' | 'update_policy';
  targetId: string;
  detail: string;
}

export interface EmergencyChecklistItem {
  id: string;
  label: string;
  done: boolean;
  completedBy?: string;
  completedAt?: number;
}

export interface EmergencyModeState {
  active: boolean;
  activatedAt: number | null;
  activatedBy: string | null;
  reason: string;
  sensitivityMultiplier: number;
  requireAdminApprovals: boolean;
  restrictRiskyBotOps: boolean;
  alertChannelId: string;
  alertRoleIds: string[];
  autoEscalateOnCritical: boolean;
  checklist: EmergencyChecklistItem[];
  history: {
    id: string;
    ts: number;
    action: 'activated' | 'deactivated' | 'checklist_updated';
    actorId: string;
    reason: string;
  }[];
}

export interface AntiNuke5Config {
  version: 5;
  updatedAt: number;
  enabled: boolean;
  auditRetryDelayMs: number;
  dedupeWindowSec: number;
  responseCooldownSec: number;
  anomalyCrossCategoryThreshold: number;
  anomalyWindowSec: number;
  neverAutoPunishSingleEvent: boolean;
  alertChannelId: string;
  categories: Record<AntiNukeCategory, CategoryPolicy5>;
  protectedAccess: {
    trustedAdmins: ProtectedAdminEntry[];
    protectedRoles: string[];
    protectedMembers: string[];
    authorizedBots: string[];
    history: AccessChangeRecord[];
  };
  emergency: EmergencyModeState;
}

export interface AdminActivityEvent {
  id: string;
  ts: number;
  guildId: string;
  category: AntiNukeCategory;
  eventType: string;
  actorId: string | null;
  actorName: string | null;
  targetId: string | null;
  targetName: string | null;
  auditLogId: string | null;
  attribution: AttributionStatus;
  burstCount: number;
  crossCategoryBurst: number;
  anomalous: boolean;
  detail: string;
}

export interface PendingApprovalAction {
  id: string;
  ts: number;
  guildId: string;
  incidentId: string;
  actorId: string | null;
  requestedAction: AntiNukeResponseAction;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: number;
  note?: string;
}

export interface SecurityIncident5 {
  id: string;
  guildId: string;
  category: AntiNukeCategory;
  guard: string;
  actorId: string | null;
  actorName: string | null;
  attribution: AttributionStatus;
  ts: number;
  auditLogId: string | null;
  detectionReason: string;
  confidence: 'low' | 'medium' | 'high';
  severity: 'low' | 'medium' | 'high' | 'critical';
  actionsTaken: AntiNukeResponseAction[];
  status: 'open' | 'investigating' | 'acknowledged' | 'escalated' | 'resolved' | 'false_positive';
  notes: { id: string; ts: number; by: string; text: string }[];
  evidence: { id: string; ts: number; by: string; label: string; detail: string; url?: string }[];
  resolutionHistory: { ts: number; by: string; fromStatus: string; toStatus: string; note: string }[];
}

export interface SecurityAuditRecord {
  id: string;
  ts: number;
  guildId: string;
  actorId: string;
  category: 'config' | 'incident' | 'emergency' | 'access' | 'approval' | 'detection';
  action: string;
  detail: string;
  immutableHash: string;
}

export interface AdminEventInput {
  guildId: string;
  category: AntiNukeCategory;
  eventType: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRoleIds?: string[];
  isGuildOwner?: boolean;
  isBotActor?: boolean;
  targetId?: string | null;
  targetName?: string | null;
  auditLogId?: string | null;
  attribution?: AttributionStatus;
  detail: string;
  now?: number;
}

export interface AntiNukeEvaluationResult {
  deduplicated: boolean;
  recordedEvent: AdminActivityEvent | null;
  anomalous: boolean;
  burstCount: number;
  effectiveThreshold: number;
  incident: SecurityIncident5 | null;
  executedResponses: AntiNukeResponseAction[];
  pendingApproval: PendingApprovalAction | null;
  suppressedReason?: string;
}

const DEFAULT_CHECKLIST: EmergencyChecklistItem[] = [
  { id: 'chk-audit', label: 'Review Discord Audit Log for unauthorized changes', done: false },
  { id: 'chk-roles', label: 'Verify Administrator & Manage Server role assignments', done: false },
  { id: 'chk-bots', label: 'Inspect recently added bots and integrations', done: false },
  { id: 'chk-webhooks', label: 'Audit channel webhooks and revoke unknown hooks', done: false },
  { id: 'chk-incidents', label: 'Acknowledge or resolve open Security 5.0 incidents', done: false },
];

export function defaultAntiNuke5Config(): AntiNuke5Config {
  return {
    version: 5,
    updatedAt: Date.now(),
    enabled: true,
    auditRetryDelayMs: 650,
    dedupeWindowSec: 30,
    responseCooldownSec: 20,
    anomalyCrossCategoryThreshold: 6,
    anomalyWindowSec: 30,
    neverAutoPunishSingleEvent: true,
    alertChannelId: '',
    categories: {
      channel: {
        enabled: true,
        label: 'Channel Protection',
        threshold: 3,
        windowSec: 15,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'requireApproval'],
      },
      role: {
        enabled: true,
        label: 'Role Protection',
        threshold: 3,
        windowSec: 15,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'stripPermissions'],
      },
      permission: {
        enabled: true,
        label: 'Permission Protection',
        threshold: 2,
        windowSec: 30,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'requireApproval'],
      },
      webhook: {
        enabled: true,
        label: 'Webhook Protection',
        threshold: 3,
        windowSec: 15,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: false,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'restrictBotOps'],
      },
      server: {
        enabled: true,
        label: 'Server Configuration Protection',
        threshold: 2,
        windowSec: 60,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence'],
      },
      banKick: {
        enabled: true,
        label: 'Mass Ban & Kick Protection',
        threshold: 3,
        windowSec: 15,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'quarantine', 'requireApproval'],
      },
      integration: {
        enabled: true,
        label: 'Integration Protection',
        threshold: 2,
        windowSec: 30,
        singleEventExempt: true,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence'],
      },
      botAdd: {
        enabled: true,
        label: 'Bot Authorization Protection',
        threshold: 1,
        windowSec: 60,
        singleEventExempt: false,
        requireHumanApprovalForHighImpact: true,
        responses: ['createIncident', 'alertStaff', 'recordEvidence', 'requireApproval'],
      },
    },
    protectedAccess: {
      trustedAdmins: [],
      protectedRoles: [],
      protectedMembers: [],
      authorizedBots: [],
      history: [],
    },
    emergency: {
      active: false,
      activatedAt: null,
      activatedBy: null,
      reason: '',
      sensitivityMultiplier: 0.5,
      requireAdminApprovals: true,
      restrictRiskyBotOps: true,
      alertChannelId: '',
      alertRoleIds: [],
      autoEscalateOnCritical: false,
      checklist: DEFAULT_CHECKLIST.map((x) => ({ ...x })),
      history: [],
    },
  };
}

export function getAntiNuke5Config(store: Store, guildId: string): AntiNuke5Config {
  const base = defaultAntiNuke5Config();
  const saved = store.get<Partial<AntiNuke5Config>>('cfg:antinuke5', guildId);
  const legacy = legacySecCfg(store, guildId);

  if (!saved) {
    base.enabled = Boolean(legacy.on);
    base.protectedAccess.authorizedBots = [...(legacy.approvedBots ?? [])];
    base.protectedAccess.trustedAdmins = (legacy.trusted ?? []).map((id) => ({
      id,
      label: `Trusted ID ${id}`,
      addedBy: 'legacy-sync',
      addedAt: Date.now(),
      maxActionsPerMinute: 12,
      requireApprovalForHighImpact: false,
      stillMonitored: true,
    }));
    base.categories.channel.threshold = legacy.limits.channelDelete?.limit ?? 3;
    base.categories.role.threshold = legacy.limits.roleDelete?.limit ?? 3;
    base.categories.webhook.threshold = legacy.limits.webhook?.limit ?? 3;
    base.categories.banKick.threshold = legacy.limits.ban?.limit ?? 3;
    return base;
  }

  const mergedCategories = { ...base.categories };
  for (const key of Object.keys(base.categories) as AntiNukeCategory[]) {
    if (saved.categories?.[key]) {
      mergedCategories[key] = { ...base.categories[key], ...saved.categories[key] };
    }
  }

  return {
    ...base,
    ...saved,
    version: 5,
    categories: mergedCategories,
    protectedAccess: {
      ...base.protectedAccess,
      ...(saved.protectedAccess ?? {}),
      trustedAdmins: Array.isArray(saved.protectedAccess?.trustedAdmins) ? saved.protectedAccess.trustedAdmins : [],
      protectedRoles: Array.isArray(saved.protectedAccess?.protectedRoles) ? saved.protectedAccess.protectedRoles : [],
      protectedMembers: Array.isArray(saved.protectedAccess?.protectedMembers) ? saved.protectedAccess.protectedMembers : [],
      authorizedBots: Array.isArray(saved.protectedAccess?.authorizedBots) ? saved.protectedAccess.authorizedBots : [],
      history: Array.isArray(saved.protectedAccess?.history) ? saved.protectedAccess.history : [],
    },
    emergency: {
      ...base.emergency,
      ...(saved.emergency ?? {}),
      checklist: Array.isArray(saved.emergency?.checklist) && saved.emergency.checklist.length
        ? saved.emergency.checklist
        : DEFAULT_CHECKLIST.map((x) => ({ ...x })),
      history: Array.isArray(saved.emergency?.history) ? saved.emergency.history : [],
    },
  };
}

export function saveAntiNuke5Config(store: Store, guildId: string, cfg: AntiNuke5Config, actorId = 'operator'): AntiNuke5Config {
  const clean: AntiNuke5Config = {
    ...cfg,
    version: 5,
    updatedAt: Date.now(),
  };
  store.set('cfg:antinuke5', guildId, clean);

  // Keep legacy cfg:security aligned so Discord commands & guards reflect updates
  const legacy = legacySecCfg(store, guildId);
  legacy.on = clean.enabled;
  legacy.approvedBots = [...new Set(clean.protectedAccess.authorizedBots)].slice(0, 100);
  legacy.trusted = [...new Set([
    ...clean.protectedAccess.trustedAdmins.map((a) => a.id),
    ...clean.protectedAccess.protectedRoles,
  ])].slice(0, 100);
  if (legacy.limits.channelDelete) legacy.limits.channelDelete.limit = Math.max(1, clean.categories.channel.threshold);
  if (legacy.limits.roleDelete) legacy.limits.roleDelete.limit = Math.max(1, clean.categories.role.threshold);
  if (legacy.limits.webhook) legacy.limits.webhook.limit = Math.max(1, clean.categories.webhook.threshold);
  if (legacy.limits.ban) legacy.limits.ban.limit = Math.max(1, clean.categories.banKick.threshold);
  saveLegacySec(store, guildId, legacy);

  appendSecurityAudit(store, guildId, actorId, 'config', 'antinuke5.config.saved', `Anti-Nuke 5.0 config updated (enabled=${clean.enabled}, emergency=${clean.emergency.active})`);
  return clean;
}

/** Append an immutable hash-chained security audit entry (capped at 500 per guild). */
export function appendSecurityAudit(
  store: Store,
  guildId: string,
  actorId: string,
  category: SecurityAuditRecord['category'],
  action: string,
  detail: string,
): SecurityAuditRecord {
  const list = store.get<SecurityAuditRecord[]>('an5:audit', guildId) ?? [];
  const prevHash = list[0]?.immutableHash ?? 'genesis';
  const ts = Date.now();
  const immutableHash = crypto
    .createHash('sha256')
    .update(`${prevHash}|${ts}|${guildId}|${actorId}|${category}|${action}|${detail}`)
    .digest('hex')
    .slice(0, 24);
  const rec: SecurityAuditRecord = {
    id: `sec_${crypto.randomBytes(5).toString('hex')}`,
    ts,
    guildId,
    actorId,
    category,
    action,
    detail: detail.slice(0, 400),
    immutableHash,
  };
  list.unshift(rec);
  if (list.length > 500) list.length = 500;
  store.set('an5:audit', guildId, list);
  return rec;
}

export function getSecurityAudit(store: Store, guildId: string): SecurityAuditRecord[] {
  return store.get<SecurityAuditRecord[]>('an5:audit', guildId) ?? [];
}

export function getAdminActivity(store: Store, guildId: string): AdminActivityEvent[] {
  return store.get<AdminActivityEvent[]>('an5:activity', guildId) ?? [];
}

export function getIncidents5(store: Store, guildId: string): SecurityIncident5[] {
  const v5 = store.get<SecurityIncident5[]>('an5:incidents', guildId) ?? [];
  // Merge any legacy cfg:security incidents that have not yet been mirrored
  const legacy = legacySecCfg(store, guildId).incidents ?? [];
  const known = new Set(v5.map((x) => `${x.ts}:${x.guard}:${x.actorId ?? ''}`));
  const extras: SecurityIncident5[] = [];
  for (const inc of legacy) {
    const sig = `${inc.ts}:${inc.guard}:${inc.by}`;
    if (known.has(sig)) continue;
    extras.push({
      id: `leg_${inc.ts.toString(36)}_${inc.guard}`,
      guildId,
      category: mapGuardToCategory(inc.guard),
      guard: inc.guard,
      actorId: inc.by || null,
      actorName: null,
      attribution: inc.by ? 'verified' : 'unavailable',
      ts: inc.ts,
      auditLogId: null,
      detectionReason: inc.note || GUARDS[inc.guard]?.label || inc.guard,
      confidence: inc.by ? 'high' : 'low',
      severity: GUARDS[inc.guard]?.severity === 'high' ? 'high' : 'medium',
      actionsTaken: ['createIncident', 'recordEvidence'],
      status: 'open',
      notes: [],
      evidence: [],
      resolutionHistory: [],
    });
  }
  return [...v5, ...extras].sort((a, b) => b.ts - a.ts);
}

export function getPendingApprovals(store: Store, guildId: string): PendingApprovalAction[] {
  return store.get<PendingApprovalAction[]>('an5:approvals', guildId) ?? [];
}

export function mapGuardToCategory(guard: string): AntiNukeCategory {
  if (/channel|category/i.test(guard)) return 'channel';
  if (/role/i.test(guard)) return 'role';
  if (/perm|overwrite/i.test(guard)) return 'permission';
  if (/webhook/i.test(guard)) return 'webhook';
  if (/ban|kick|unban|prune/i.test(guard)) return 'banKick';
  if (/bot/i.test(guard)) return 'botAdd';
  if (/integration/i.test(guard)) return 'integration';
  return 'server';
}

// Per-process deduplication & response cooldown maps (prevents race conditions & repeated responses)
const dedupeCache = new Map<string, number>();
const responseCooldowns = new Map<string, number>();

export function resetAntiNuke5Memory() {
  dedupeCache.clear();
  responseCooldowns.clear();
}

/**
 * Evaluate an administrative event through Anti-Nuke 5.0:
 * - Deduplicates repeated audit/gateway deliveries
 * - Preserves honest attribution (never fabricates an actor when audit logs are unavailable)
 * - Prevents single-event false-positive punishments
 * - Respects Protected Administrators while STILL logging & monitoring them
 * - Enforces Emergency Mode sensitivity & human approval safeguards
 */
export function processAdminEvent5(store: Store, input: AdminEventInput): AntiNukeEvaluationResult {
  const now = input.now ?? Date.now();
  const cfg = getAntiNuke5Config(store, input.guildId);
  const policy = cfg.categories[input.category];

  // 1. Deduplication check
  const dedupeKey = `${input.guildId}:${input.category}:${input.auditLogId ?? `${input.eventType}:${input.targetId ?? ''}:${Math.floor(now / 2000)}`}`;
  const prevSeen = dedupeCache.get(dedupeKey);
  if (prevSeen && now - prevSeen < cfg.dedupeWindowSec * 1000) {
    return {
      deduplicated: true,
      recordedEvent: null,
      anomalous: false,
      burstCount: 0,
      effectiveThreshold: policy.threshold,
      incident: null,
      executedResponses: [],
      pendingApproval: null,
      suppressedReason: 'Duplicate event suppressed within deduplication window.',
    };
  }
  dedupeCache.set(dedupeKey, now);
  if (dedupeCache.size > 4000) {
    for (const [k, t] of dedupeCache.entries()) {
      if (now - t > 120_000) dedupeCache.delete(k);
    }
  }

  // 2. Honest attribution determination
  const attribution: AttributionStatus = input.attribution ?? (input.actorId ? 'verified' : 'unavailable');
  const actorId = attribution === 'unavailable' ? null : (input.actorId ?? null);

  // 3. Sliding-window burst tracking (persisted in store)
  const actorBucket = actorId ?? 'unattributed';
  const catWinKey = `an5:${input.guildId}:${actorBucket}:${input.category}`;
  const allWinKey = `an5:${input.guildId}:${actorBucket}:all`;
  const catArr = (store.get<number[]>('secwin', catWinKey) ?? []).filter((t) => now - t <= policy.windowSec * 1000);
  catArr.push(now);
  store.set('secwin', catWinKey, catArr);

  const allArr = (store.get<number[]>('secwin', allWinKey) ?? []).filter((t) => now - t <= cfg.anomalyWindowSec * 1000);
  allArr.push(now);
  store.set('secwin', allWinKey, allArr);

  const burstCount = catArr.length;
  const crossCategoryBurst = allArr.length;

  // 4. Determine effective threshold (Emergency mode tightens sensitivity without creating single-event lockout)
  let effectiveThreshold = Math.max(1, policy.threshold);
  if (cfg.emergency.active) {
    effectiveThreshold = Math.max(1, Math.ceil(effectiveThreshold * cfg.emergency.sensitivityMultiplier));
  }
  if (cfg.neverAutoPunishSingleEvent && policy.singleEventExempt && input.category !== 'botAdd') {
    effectiveThreshold = Math.max(2, effectiveThreshold);
  }

  // Check Protected Administrator status (still logged & audited, never silently invisible)
  const trustedEntry = actorId ? cfg.protectedAccess.trustedAdmins.find((a) => a.id === actorId) : undefined;
  const hasProtectedRole = (input.actorRoleIds ?? []).some((r) => cfg.protectedAccess.protectedRoles.includes(r));
  const isProtectedMember = Boolean(actorId && cfg.protectedAccess.protectedMembers.includes(actorId));
  const isAuthorizedBot = Boolean(input.category === 'botAdd' && input.targetId && cfg.protectedAccess.authorizedBots.includes(input.targetId));

  // If trusted admin has custom per-minute limit, raise threshold rather than blinding security monitoring
  if (trustedEntry) {
    effectiveThreshold = Math.max(effectiveThreshold, trustedEntry.maxActionsPerMinute);
  }

  const exceedsCategory = policy.enabled && burstCount >= effectiveThreshold;
  const exceedsCrossCategory = cfg.enabled && crossCategoryBurst >= cfg.anomalyCrossCategoryThreshold;
  const anomalous = Boolean(cfg.enabled && !isAuthorizedBot && (exceedsCategory || exceedsCrossCategory));

  // 5. Record activity event (always recorded, including trusted admins)
  const actEvent: AdminActivityEvent = {
    id: `act_${crypto.randomBytes(5).toString('hex')}`,
    ts: now,
    guildId: input.guildId,
    category: input.category,
    eventType: input.eventType,
    actorId,
    actorName: actorId ? (input.actorName ?? null) : null,
    targetId: input.targetId ?? null,
    targetName: input.targetName ?? null,
    auditLogId: input.auditLogId ?? null,
    attribution,
    burstCount,
    crossCategoryBurst,
    anomalous,
    detail: input.detail.slice(0, 300),
  };
  const acts = store.get<AdminActivityEvent[]>('an5:activity', input.guildId) ?? [];
  acts.unshift(actEvent);
  if (acts.length > 300) acts.length = 300;
  store.set('an5:activity', input.guildId, acts);

  if (!anomalous) {
    return {
      deduplicated: false,
      recordedEvent: actEvent,
      anomalous: false,
      burstCount,
      effectiveThreshold,
      incident: null,
      executedResponses: [],
      pendingApproval: null,
      suppressedReason: isAuthorizedBot ? 'Bot is explicitly authorized.' : undefined,
    };
  }

  // 6. Anti-repeated-response cooldown lock
  const cdKey = `${input.guildId}:${actorBucket}:${input.category}`;
  const lastResp = responseCooldowns.get(cdKey);
  if (lastResp && now - lastResp < cfg.responseCooldownSec * 1000) {
    return {
      deduplicated: false,
      recordedEvent: actEvent,
      anomalous: true,
      burstCount,
      effectiveThreshold,
      incident: null,
      executedResponses: [],
      pendingApproval: null,
      suppressedReason: 'Response cooldown active to prevent duplicate automated actions.',
    };
  }
  responseCooldowns.set(cdKey, now);

  // 7. Determine safe responses (never punish unattributed actors, guild owner, or protected members automatically)
  const highImpactActions: AntiNukeResponseAction[] = ['stripPermissions', 'quarantine', 'escalateEmergency'];
  const executedResponses: AntiNukeResponseAction[] = [];
  let pendingApproval: PendingApprovalAction | null = null;

  const canAutoEnforce =
    attribution === 'verified' &&
    Boolean(actorId) &&
    !input.isGuildOwner &&
    !trustedEntry &&
    !hasProtectedRole &&
    !isProtectedMember;

  const needsApproval =
    policy.requireHumanApprovalForHighImpact ||
    cfg.emergency.requireAdminApprovals ||
    Boolean(trustedEntry?.requireApprovalForHighImpact) ||
    !canAutoEnforce;

  const incidentId = `inc_${crypto.randomBytes(5).toString('hex')}`;
  for (const r of policy.responses) {
    if (r === 'createIncident' || r === 'alertStaff' || r === 'recordEvidence') {
      executedResponses.push(r);
    } else if (r === 'requireApproval') {
      executedResponses.push('requireApproval');
    } else if (highImpactActions.includes(r)) {
      if (needsApproval) {
        if (!pendingApproval) {
          pendingApproval = {
            id: `apr_${crypto.randomBytes(5).toString('hex')}`,
            ts: now,
            guildId: input.guildId,
            incidentId,
            actorId,
            requestedAction: r,
            reason: `${policy.label}: ${burstCount} event(s) in ${policy.windowSec}s (${input.detail.slice(0, 140)})`,
            status: 'pending',
          };
        }
        if (!executedResponses.includes('requireApproval')) executedResponses.push('requireApproval');
      } else {
        executedResponses.push(r);
      }
    } else {
      executedResponses.push(r);
    }
  }

  const confidence: SecurityIncident5['confidence'] =
    attribution === 'verified' ? (burstCount >= effectiveThreshold + 2 ? 'high' : 'medium') : 'low';
  const severity: SecurityIncident5['severity'] =
    input.category === 'permission' || input.category === 'banKick' || input.category === 'botAdd'
      ? (cfg.emergency.active ? 'critical' : 'high')
      : exceedsCrossCategory
        ? 'critical'
        : 'medium';

  const reasonParts = [
    exceedsCategory ? `${burstCount} ${input.category} event(s) in ${policy.windowSec}s (threshold ${effectiveThreshold})` : '',
    exceedsCrossCategory ? `${crossCategoryBurst} cross-category admin actions in ${cfg.anomalyWindowSec}s` : '',
    attribution !== 'verified' ? `actor attribution ${attribution} (no automatic punishment taken)` : '',
  ].filter(Boolean);

  const inc: SecurityIncident5 = {
    id: incidentId,
    guildId: input.guildId,
    category: input.category,
    guard: input.eventType,
    actorId,
    actorName: actorId ? (input.actorName ?? null) : null,
    attribution,
    ts: now,
    auditLogId: input.auditLogId ?? null,
    detectionReason: reasonParts.join(' · '),
    confidence,
    severity,
    actionsTaken: executedResponses,
    status: 'open',
    notes: [],
    evidence: [
      {
        id: `ev_${crypto.randomBytes(4).toString('hex')}`,
        ts: now,
        by: 'nebula-antinuke-5',
        label: input.eventType,
        detail: `${input.detail}${input.auditLogId ? ` (Audit ID: ${input.auditLogId})` : ''}`,
      },
    ],
    resolutionHistory: [
      {
        ts: now,
        by: 'nebula-antinuke-5',
        fromStatus: 'none',
        toStatus: 'open',
        note: 'Incident opened automatically by Anti-Nuke 5.0 engine.',
      },
    ],
  };

  const incidents = store.get<SecurityIncident5[]>('an5:incidents', input.guildId) ?? [];
  incidents.unshift(inc);
  if (incidents.length > 300) incidents.length = 300;
  store.set('an5:incidents', input.guildId, incidents);

  if (pendingApproval) {
    const approvals = store.get<PendingApprovalAction[]>('an5:approvals', input.guildId) ?? [];
    approvals.unshift(pendingApproval);
    if (approvals.length > 100) approvals.length = 100;
    store.set('an5:approvals', input.guildId, approvals);
  }

  appendSecurityAudit(
    store,
    input.guildId,
    actorId ?? 'unattributed',
    'detection',
    `incident.opened.${input.category}`,
    `${inc.id}: ${inc.detectionReason}`,
  );

  return {
    deduplicated: false,
    recordedEvent: actEvent,
    anomalous: true,
    burstCount,
    effectiveThreshold,
    incident: inc,
    executedResponses,
    pendingApproval,
  };
}

/** Update incident workflow (investigate, acknowledge, escalate, resolve, false_positive, add note, attach evidence). */
export function updateIncident5(
  store: Store,
  guildId: string,
  incidentId: string,
  actorId: string,
  payload: {
    action: 'investigate' | 'acknowledge' | 'escalate' | 'resolve' | 'false_positive' | 'note' | 'evidence';
    note?: string;
    evidenceLabel?: string;
    evidenceDetail?: string;
    evidenceUrl?: string;
  },
): SecurityIncident5 | null {
  const list = store.get<SecurityIncident5[]>('an5:incidents', guildId) ?? [];
  const inc = list.find((x) => x.id === incidentId);
  if (!inc) return null;
  const now = Date.now();

  if (payload.action === 'note') {
    const text = String(payload.note ?? '').trim().slice(0, 500);
    if (!text) throw new Error('Note text is required.');
    inc.notes.push({ id: `n_${crypto.randomBytes(4).toString('hex')}`, ts: now, by: actorId, text });
    appendSecurityAudit(store, guildId, actorId, 'incident', 'incident.note', `${inc.id}: ${text.slice(0, 120)}`);
  } else if (payload.action === 'evidence') {
    const label = String(payload.evidenceLabel ?? 'Moderator evidence').trim().slice(0, 100);
    const detail = String(payload.evidenceDetail ?? '').trim().slice(0, 400);
    const url = String(payload.evidenceUrl ?? '').trim();
    if (url && !/^https?:\/\//i.test(url)) throw new Error('Evidence URL must start with http:// or https://.');
    if (!detail && !url) throw new Error('Provide evidence details or a valid URL.');
    inc.evidence.push({
      id: `ev_${crypto.randomBytes(4).toString('hex')}`,
      ts: now,
      by: actorId,
      label,
      detail,
      url: url || undefined,
    });
    appendSecurityAudit(store, guildId, actorId, 'incident', 'incident.evidence', `${inc.id}: attached ${label}`);
  } else {
    const statusMap: Record<string, SecurityIncident5['status']> = {
      investigate: 'investigating',
      acknowledge: 'acknowledged',
      escalate: 'escalated',
      resolve: 'resolved',
      false_positive: 'false_positive',
    };
    const nextStatus = statusMap[payload.action];
    const prev = inc.status;
    inc.status = nextStatus;
    inc.resolutionHistory.push({
      ts: now,
      by: actorId,
      fromStatus: prev,
      toStatus: nextStatus,
      note: String(payload.note ?? '').trim().slice(0, 300) || `Status changed to ${nextStatus}`,
    });
    appendSecurityAudit(store, guildId, actorId, 'incident', `incident.${nextStatus}`, `${inc.id}: ${prev} -> ${nextStatus}`);
  }

  store.set('an5:incidents', guildId, list);
  return inc;
}

/** Toggle Emergency Security Mode with explicit confirmation and immutable audit logging. */
export function setEmergencyMode5(
  store: Store,
  guildId: string,
  actorId: string,
  opts: {
    active: boolean;
    confirmed: boolean;
    reason?: string;
    sensitivityMultiplier?: number;
    requireAdminApprovals?: boolean;
    restrictRiskyBotOps?: boolean;
    alertChannelId?: string;
  },
): EmergencyModeState {
  if (!opts.confirmed) {
    throw new Error('Explicit confirmation is required to change Emergency Security Mode.');
  }
  const cfg = getAntiNuke5Config(store, guildId);
  const now = Date.now();
  const reason = String(opts.reason ?? '').trim().slice(0, 240) || (opts.active ? 'Manual emergency activation' : 'Explicit deactivation after review');

  cfg.emergency.active = opts.active;
  if (opts.active) {
    cfg.emergency.activatedAt = now;
    cfg.emergency.activatedBy = actorId;
    cfg.emergency.reason = reason;
    cfg.emergency.checklist = DEFAULT_CHECKLIST.map((x) => ({ ...x }));
  } else {
    cfg.emergency.reason = reason;
  }
  if (typeof opts.sensitivityMultiplier === 'number' && opts.sensitivityMultiplier >= 0.25 && opts.sensitivityMultiplier <= 1) {
    cfg.emergency.sensitivityMultiplier = opts.sensitivityMultiplier;
  }
  if (typeof opts.requireAdminApprovals === 'boolean') cfg.emergency.requireAdminApprovals = opts.requireAdminApprovals;
  if (typeof opts.restrictRiskyBotOps === 'boolean') cfg.emergency.restrictRiskyBotOps = opts.restrictRiskyBotOps;
  if (typeof opts.alertChannelId === 'string') cfg.emergency.alertChannelId = opts.alertChannelId.trim();

  cfg.emergency.history.unshift({
    id: `emg_${crypto.randomBytes(4).toString('hex')}`,
    ts: now,
    action: opts.active ? 'activated' : 'deactivated',
    actorId,
    reason,
  });
  if (cfg.emergency.history.length > 50) cfg.emergency.history.length = 50;

  saveAntiNuke5Config(store, guildId, cfg, actorId);
  appendSecurityAudit(
    store,
    guildId,
    actorId,
    'emergency',
    opts.active ? 'emergency.activated' : 'emergency.deactivated',
    reason,
  );
  return cfg.emergency;
}

export function toggleEmergencyChecklistItem(
  store: Store,
  guildId: string,
  actorId: string,
  itemId: string,
  done: boolean,
): EmergencyModeState {
  const cfg = getAntiNuke5Config(store, guildId);
  const item = cfg.emergency.checklist.find((c) => c.id === itemId);
  if (!item) throw new Error('Checklist item not found.');
  item.done = done;
  item.completedBy = done ? actorId : undefined;
  item.completedAt = done ? Date.now() : undefined;
  cfg.emergency.history.unshift({
    id: `emg_${crypto.randomBytes(4).toString('hex')}`,
    ts: Date.now(),
    action: 'checklist_updated',
    actorId,
    reason: `${item.label}: ${done ? 'completed' : 'reopened'}`,
  });
  saveAntiNuke5Config(store, guildId, cfg, actorId);
  return cfg.emergency;
}

export function decidePendingApproval5(
  store: Store,
  guildId: string,
  approvalId: string,
  actorId: string,
  decision: 'approved' | 'rejected',
  note = '',
): PendingApprovalAction | null {
  const list = store.get<PendingApprovalAction[]>('an5:approvals', guildId) ?? [];
  const item = list.find((a) => a.id === approvalId);
  if (!item) return null;
  item.status = decision;
  item.decidedBy = actorId;
  item.decidedAt = Date.now();
  item.note = note.slice(0, 240);
  store.set('an5:approvals', guildId, list);
  appendSecurityAudit(
    store,
    guildId,
    actorId,
    'approval',
    `approval.${decision}`,
    `${item.id} (${item.requestedAction}) on incident ${item.incidentId}${note ? `: ${note}` : ''}`,
  );
  return item;
}
