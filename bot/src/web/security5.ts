import crypto from 'node:crypto';
import { PermissionFlagsBits as P, type Client, type Guild } from 'discord.js';
import type { Store } from '../storage/store.ts';
import { aiConfigured } from '../core/env.ts';
import {
  analyzeWithAi5,
  computeAutoMod5Analytics,
  evaluateAutoMod5Message,
  getAutoMod5Config,
  getAutoMod5Logs,
  reviewAutoMod5Log,
  saveAutoMod5Config,
  validateAndDetectConflicts,
  type AutoMod5Action,
  type AutoMod5Category,
  type AutoMod5Config,
  type CustomRule5,
} from '../modules/security5/automod5.ts';
import {
  appendSecurityAudit,
  decidePendingApproval5,
  getAdminActivity,
  getAntiNuke5Config,
  getIncidents5,
  getPendingApprovals,
  getSecurityAudit,
  processAdminEvent5,
  saveAntiNuke5Config,
  setEmergencyMode5,
  toggleEmergencyChecklistItem,
  updateIncident5,
  type AntiNuke5Config,
  type AntiNukeCategory,
} from '../modules/security5/antinuke5.ts';
import { addCase } from '../modules/util.ts';
import type { Appeal } from '../modules/appeals/index.ts';

const VALID_ACTIONS = new Set<AutoMod5Action>([
  'delete', 'warn', 'timeout', 'kick', 'ban', 'escalate', 'createCase', 'notifyMods', 'requestReview',
]);

const VALID_CATEGORIES = new Set<AutoMod5Category>([
  'spam', 'mentions', 'links', 'invites', 'words', 'ads', 'capsEmoji', 'raid', 'suspicious', 'ai',
]);

export interface Sec5Deps {
  store: Store;
  client: Client | null;
}

function getGuild(client: Client | null, guildId: string): Guild | null {
  if (!client?.isReady?.()) return null;
  return client.guilds.cache.get(guildId) ?? null;
}

export function security5Overview(d: Sec5Deps, guildId: string) {
  const am = getAutoMod5Config(d.store, guildId);
  const an = getAntiNuke5Config(d.store, guildId);
  const analytics = computeAutoMod5Analytics(d.store, guildId);
  const incidents = getIncidents5(d.store, guildId);
  const approvals = getPendingApprovals(d.store, guildId);
  const activity = getAdminActivity(d.store, guildId);
  const audit = getSecurityAudit(d.store, guildId);
  const logs = getAutoMod5Logs(d.store, guildId);
  const conflicts = validateAndDetectConflicts(am.rules, am);

  const activeAmModules = Object.values(am.modules).filter((m) => m.enabled).length;
  const activeAmCustomRules = am.rules.filter((r) => r.enabled).length;
  const activeAnCategories = Object.values(an.categories).filter((c) => c.enabled).length;

  const openIncidents = incidents.filter((i) => i.status === 'open' || i.status === 'investigating' || i.status === 'escalated');
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  const g = getGuild(d.client, guildId);
  const me = g?.members.me;
  const botPermissions = [
    { name: 'View Audit Log', has: Boolean(me?.permissions.has(P.ViewAuditLog)) },
    { name: 'Manage Messages', has: Boolean(me?.permissions.has(P.ManageMessages)) },
    { name: 'Moderate Members', has: Boolean(me?.permissions.has(P.ModerateMembers)) },
    { name: 'Manage Roles', has: Boolean(me?.permissions.has(P.ManageRoles)) },
    { name: 'Manage Channels', has: Boolean(me?.permissions.has(P.ManageChannels)) },
    { name: 'Manage Webhooks', has: Boolean(me?.permissions.has(P.ManageWebhooks)) },
    { name: 'Kick Members', has: Boolean(me?.permissions.has(P.KickMembers)) },
    { name: 'Ban Members', has: Boolean(me?.permissions.has(P.BanMembers)) },
  ];

  const overallStatus: 'emergency' | 'attention' | 'protected' | 'paused' =
    an.emergency.active
      ? 'emergency'
      : openIncidents.length > 0 || pendingApprovals.length > 0
        ? 'attention'
        : am.settings.masterEnabled || an.enabled
          ? 'protected'
          : 'paused';

  return {
    guildId,
    guildName: g?.name ?? (guildId === 'default' ? 'Default Security Workspace' : `Guild ${guildId}`),
    botConnected: Boolean(g),
    overallStatus,
    aiConfigured: aiConfigured(),
    automod: {
      enabled: am.settings.masterEnabled,
      activeModules: activeAmModules,
      totalModules: Object.keys(am.modules).length,
      customRulesEnabled: activeAmCustomRules,
      totalCustomRules: am.rules.length,
      conflictsCount: conflicts.length,
      totalActions7d: analytics.total7d,
      pendingReviews: analytics.pendingReviews,
      falsePositiveRate: analytics.falsePositiveRate,
      openAppeals: analytics.openAppeals,
    },
    antinuke: {
      enabled: an.enabled,
      activeCategories: activeAnCategories,
      totalCategories: Object.keys(an.categories).length,
      emergencyActive: an.emergency.active,
      emergencyReason: an.emergency.reason,
      emergencyActivatedAt: an.emergency.activatedAt,
      openIncidents: openIncidents.length,
      totalIncidents: incidents.length,
      pendingApprovals: pendingApprovals.length,
      trustedAdminsCount: an.protectedAccess.trustedAdmins.length,
      protectedRolesCount: an.protectedAccess.protectedRoles.length,
      authorizedBotsCount: an.protectedAccess.authorizedBots.length,
    },
    recentIncidents: incidents.slice(0, 8),
    recentModeration: logs.slice(0, 8),
    recentActivity: activity.slice(0, 8),
    recentConfigChanges: audit.filter((a) => a.category === 'config' || a.category === 'access' || a.category === 'emergency').slice(0, 8),
    botPermissions,
  };
}

// ── Auto Moderation 5.0 handlers ───────────────────────────────────────────────────────────────

export function getAutoMod5State(d: Sec5Deps, guildId: string) {
  const config = getAutoMod5Config(d.store, guildId);
  return {
    config,
    conflicts: validateAndDetectConflicts(config.rules, config),
    aiConfigured: aiConfigured(),
  };
}

export function updateAutoMod5State(d: Sec5Deps, guildId: string, actorId: string, patch: Partial<AutoMod5Config>) {
  const cur = getAutoMod5Config(d.store, guildId);
  const next: AutoMod5Config = {
    ...cur,
    settings: { ...cur.settings, ...(patch.settings ?? {}) },
    modules: {
      spam: { ...cur.modules.spam, ...(patch.modules?.spam ?? {}) },
      mentions: { ...cur.modules.mentions, ...(patch.modules?.mentions ?? {}) },
      links: { ...cur.modules.links, ...(patch.modules?.links ?? {}) },
      invites: { ...cur.modules.invites, ...(patch.modules?.invites ?? {}) },
      words: {
        ...cur.modules.words,
        ...(patch.modules?.words ?? {}),
        categories: { ...cur.modules.words.categories, ...(patch.modules?.words?.categories ?? {}) },
      },
      ads: { ...cur.modules.ads, ...(patch.modules?.ads ?? {}) },
      capsEmoji: { ...cur.modules.capsEmoji, ...(patch.modules?.capsEmoji ?? {}) },
      raid: { ...cur.modules.raid, ...(patch.modules?.raid ?? {}) },
      suspicious: { ...cur.modules.suspicious, ...(patch.modules?.suspicious ?? {}) },
      ai: {
        ...cur.modules.ai,
        ...(patch.modules?.ai ?? {}),
        categories: { ...cur.modules.ai.categories, ...(patch.modules?.ai?.categories ?? {}) },
      },
    },
    rules: Array.isArray(patch.rules) ? patch.rules : cur.rules,
    escalation: Array.isArray(patch.escalation) ? patch.escalation : cur.escalation,
    allowlist: { ...cur.allowlist, ...(patch.allowlist ?? {}) },
    responses: {
      ...cur.responses,
      ...(patch.responses ?? {}),
      byCategory: { ...cur.responses.byCategory, ...(patch.responses?.byCategory ?? {}) },
    },
  };

  // Clamp numeric boundaries defensively
  next.settings.defaultTimeoutMin = Math.min(40320, Math.max(1, Math.round(Number(next.settings.defaultTimeoutMin) || 15)));
  next.modules.ai.confidenceThreshold = Math.min(99, Math.max(50, Math.round(Number(next.modules.ai.confidenceThreshold) || 80)));
  next.modules.suspicious.minDistinctSignals = Math.min(5, Math.max(2, Math.round(Number(next.modules.suspicious.minDistinctSignals) || 2)));

  const saved = saveAutoMod5Config(d.store, guildId, next);
  appendSecurityAudit(d.store, guildId, actorId, 'config', 'automod5.config.saved', `AutoMod 5.0 updated (master=${saved.settings.masterEnabled})`);
  return {
    ok: true,
    config: saved,
    conflicts: validateAndDetectConflicts(saved.rules, saved),
  };
}

export function upsertCustomRule5(d: Sec5Deps, guildId: string, actorId: string, raw: Partial<CustomRule5>, existingId?: string) {
  const cfg = getAutoMod5Config(d.store, guildId);
  const name = String(raw.name ?? '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'Rule name is required.' };
  const category = String(raw.category ?? 'words') as AutoMod5Category;
  if (!VALID_CATEGORIES.has(category)) return { ok: false, error: 'Invalid rule category.' };
  const actions = (Array.isArray(raw.actions) ? raw.actions : ['delete', 'warn'])
    .filter((a): a is AutoMod5Action => VALID_ACTIONS.has(a as AutoMod5Action));
  if (!actions.length) return { ok: false, error: 'Select at least one moderation action.' };

  const regex = typeof raw.conditions?.regex === 'string' ? raw.conditions.regex.trim().slice(0, 140) : '';
  if (regex) {
    if (/(\+|\*|\{\d*,?\d*\})\)?(\+|\*|\{)/.test(regex)) {
      return { ok: false, error: 'Regex rejected: nested quantifiers can freeze evaluation (ReDoS).' };
    }
    try {
      new RegExp(regex, 'i');
    } catch {
      return { ok: false, error: 'Invalid regular expression syntax.' };
    }
  }

  const now = Date.now();
  const id = existingId || raw.id || `rule_${crypto.randomBytes(5).toString('hex')}`;
  const prev = cfg.rules.find((r) => r.id === id);

  const rule: CustomRule5 = {
    id,
    name,
    description: String(raw.description ?? '').trim().slice(0, 240),
    category,
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
    priority: Math.min(100, Math.max(1, Math.round(Number(raw.priority ?? 50)))),
    conditions: {
      threshold: raw.conditions?.threshold ? Math.max(1, Math.round(Number(raw.conditions.threshold))) : undefined,
      windowSec: raw.conditions?.windowSec ? Math.max(1, Math.round(Number(raw.conditions.windowSec))) : undefined,
      keywords: Array.isArray(raw.conditions?.keywords) ? raw.conditions!.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 50) : [],
      regex: regex || undefined,
      domains: Array.isArray(raw.conditions?.domains) ? raw.conditions!.domains.map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 50) : [],
      minLength: raw.conditions?.minLength ? Math.max(1, Math.round(Number(raw.conditions.minLength))) : undefined,
      minConfidence: raw.conditions?.minConfidence ? Math.min(100, Math.max(50, Math.round(Number(raw.conditions.minConfidence)))) : undefined,
      targetChannels: Array.isArray(raw.conditions?.targetChannels) ? raw.conditions!.targetChannels.map(String).filter(Boolean).slice(0, 30) : [],
    },
    actions,
    exemptRoles: Array.isArray(raw.exemptRoles) ? raw.exemptRoles.map(String).filter(Boolean).slice(0, 30) : [],
    exemptChannels: Array.isArray(raw.exemptChannels) ? raw.exemptChannels.map(String).filter(Boolean).slice(0, 30) : [],
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    lastTriggeredAt: prev?.lastTriggeredAt ?? null,
    triggerCount: prev?.triggerCount ?? 0,
  };

  if (prev) {
    cfg.rules = cfg.rules.map((r) => (r.id === id ? rule : r));
  } else {
    if (cfg.rules.length >= 60) return { ok: false, error: 'Maximum of 60 custom rules reached.' };
    cfg.rules.unshift(rule);
  }

  saveAutoMod5Config(d.store, guildId, cfg);
  appendSecurityAudit(d.store, guildId, actorId, 'config', prev ? 'automod5.rule.updated' : 'automod5.rule.created', `${rule.name} (${rule.category}, p=${rule.priority})`);
  return { ok: true, rule, rules: cfg.rules, conflicts: validateAndDetectConflicts(cfg.rules, cfg) };
}

export function duplicateCustomRule5(d: Sec5Deps, guildId: string, actorId: string, ruleId: string) {
  const cfg = getAutoMod5Config(d.store, guildId);
  const src = cfg.rules.find((r) => r.id === ruleId);
  if (!src) return { ok: false, error: 'Rule not found.' };
  const now = Date.now();
  const copy: CustomRule5 = {
    ...structuredClone(src),
    id: `rule_${crypto.randomBytes(5).toString('hex')}`,
    name: `${src.name.slice(0, 70)} (Copy)`,
    enabled: false,
    createdAt: now,
    updatedAt: now,
    lastTriggeredAt: null,
    triggerCount: 0,
  };
  cfg.rules.unshift(copy);
  saveAutoMod5Config(d.store, guildId, cfg);
  appendSecurityAudit(d.store, guildId, actorId, 'config', 'automod5.rule.duplicated', `${src.name} -> ${copy.name}`);
  return { ok: true, rule: copy, rules: cfg.rules, conflicts: validateAndDetectConflicts(cfg.rules, cfg) };
}

export function deleteCustomRule5(d: Sec5Deps, guildId: string, actorId: string, ruleId: string) {
  const cfg = getAutoMod5Config(d.store, guildId);
  const src = cfg.rules.find((r) => r.id === ruleId);
  if (!src) return { ok: false, error: 'Rule not found.' };
  cfg.rules = cfg.rules.filter((r) => r.id !== ruleId);
  saveAutoMod5Config(d.store, guildId, cfg);
  appendSecurityAudit(d.store, guildId, actorId, 'config', 'automod5.rule.deleted', src.name);
  return { ok: true, rules: cfg.rules, conflicts: validateAndDetectConflicts(cfg.rules, cfg) };
}

export function testRules5(d: Sec5Deps, guildId: string, body: any) {
  const cfg = getAutoMod5Config(d.store, guildId);
  const content = String(body?.content ?? '').slice(0, 2000);
  if (!content.trim()) return { ok: false, error: 'Enter a sample message to test.' };
  const result = evaluateAutoMod5Message(
    {
      guildId,
      userId: String(body?.userId || 'sandbox-user'),
      channelId: String(body?.channelId || 'sandbox-channel'),
      content,
      userMentions: Number.isFinite(Number(body?.userMentions)) ? Number(body.userMentions) : undefined,
      roleMentions: Number.isFinite(Number(body?.roleMentions)) ? Number(body.roleMentions) : undefined,
      roleIds: Array.isArray(body?.roleIds) ? body.roleIds.map(String) : [],
      dryRun: true,
    },
    cfg,
  );
  return { ok: true, result };
}

export async function runAiAnalyze5(d: Sec5Deps, guildId: string, content: string) {
  const cfg = getAutoMod5Config(d.store, guildId);
  if (!content.trim()) return { ok: false, error: 'Provide message text to analyze.' };
  const verdict = await analyzeWithAi5(content.slice(0, 1500), cfg);
  return { ok: true, verdict };
}

export function listModerationCases5(d: Sec5Deps, guildId: string) {
  const items = d.store
    .entries<any>('cases', `${guildId}:`)
    .map(([, v]) => v)
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
    .slice(0, 150);
  return { items };
}

export function listAppeals5(d: Sec5Deps, guildId: string) {
  const items = d.store
    .entries<Appeal>('appeals', `${guildId}:`)
    .map(([, v]) => v)
    .sort((a, b) => b.n - a.n)
    .slice(0, 100);
  return { items };
}

export function decideAppeal5(d: Sec5Deps, guildId: string, actorId: string, appealNum: number, decision: 'approved' | 'denied', note = '') {
  const key = `${guildId}:${appealNum}`;
  const a = d.store.get<Appeal>('appeals', key);
  if (!a) return { ok: false, error: 'Appeal not found.' };
  if (a.status !== 'open') return { ok: false, error: `Appeal #${appealNum} is already ${a.status}.` };
  a.status = decision;
  a.by = actorId;
  a.note = note.slice(0, 300);
  d.store.set('appeals', key, a);
  addCase(d.store, guildId, `appeal-${decision}`, a.userId, actorId, `Appeal #${a.n} (${a.type}): ${note || decision}`);
  appendSecurityAudit(d.store, guildId, actorId, 'incident', `appeal.${decision}`, `Appeal #${a.n} for user ${a.userId}`);
  return { ok: true, appeal: a };
}

export function listFalsePositives5(d: Sec5Deps, guildId: string) {
  const logs = getAutoMod5Logs(d.store, guildId);
  return {
    pending: logs.filter((l) => l.reviewStatus === 'pending_review'),
    falsePositives: logs.filter((l) => l.reviewStatus === 'false_positive' || l.falsePositive),
    recent: logs.slice(0, 80),
  };
}

export function reviewLogItem5(
  d: Sec5Deps,
  guildId: string,
  actorId: string,
  logId: string,
  decision: 'confirmed' | 'false_positive' | 'dismissed',
  note = '',
) {
  const updated = reviewAutoMod5Log(d.store, guildId, logId, decision, actorId, note);
  if (!updated) return { ok: false, error: 'Moderation log entry not found.' };
  appendSecurityAudit(d.store, guildId, actorId, 'incident', `automod5.review.${decision}`, `${logId} (${updated.ruleName})`);
  return { ok: true, item: updated };
}

// ── Anti-Nuke 5.0 handlers ─────────────────────────────────────────────────────────────────────

export function getAntiNuke5State(d: Sec5Deps, guildId: string) {
  return {
    config: getAntiNuke5Config(d.store, guildId),
    incidents: getIncidents5(d.store, guildId),
    approvals: getPendingApprovals(d.store, guildId),
    activity: getAdminActivity(d.store, guildId).slice(0, 100),
    audit: getSecurityAudit(d.store, guildId).slice(0, 120),
  };
}

export function updateAntiNuke5State(d: Sec5Deps, guildId: string, actorId: string, patch: Partial<AntiNuke5Config>) {
  const cur = getAntiNuke5Config(d.store, guildId);
  const nextCategories = { ...cur.categories };
  if (patch.categories) {
    for (const key of Object.keys(cur.categories) as AntiNukeCategory[]) {
      if (patch.categories[key]) {
        nextCategories[key] = {
          ...cur.categories[key],
          ...patch.categories[key],
          threshold: Math.min(50, Math.max(1, Math.round(Number(patch.categories[key].threshold ?? cur.categories[key].threshold)))),
          windowSec: Math.min(600, Math.max(5, Math.round(Number(patch.categories[key].windowSec ?? cur.categories[key].windowSec)))),
        };
      }
    }
  }

  const next: AntiNuke5Config = {
    ...cur,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    auditRetryDelayMs: patch.auditRetryDelayMs !== undefined ? Math.min(3000, Math.max(100, Math.round(Number(patch.auditRetryDelayMs)))) : cur.auditRetryDelayMs,
    dedupeWindowSec: patch.dedupeWindowSec !== undefined ? Math.min(120, Math.max(5, Math.round(Number(patch.dedupeWindowSec)))) : cur.dedupeWindowSec,
    responseCooldownSec: patch.responseCooldownSec !== undefined ? Math.min(300, Math.max(5, Math.round(Number(patch.responseCooldownSec)))) : cur.responseCooldownSec,
    anomalyCrossCategoryThreshold: patch.anomalyCrossCategoryThreshold !== undefined ? Math.min(30, Math.max(2, Math.round(Number(patch.anomalyCrossCategoryThreshold)))) : cur.anomalyCrossCategoryThreshold,
    anomalyWindowSec: patch.anomalyWindowSec !== undefined ? Math.min(300, Math.max(5, Math.round(Number(patch.anomalyWindowSec)))) : cur.anomalyWindowSec,
    neverAutoPunishSingleEvent: patch.neverAutoPunishSingleEvent !== undefined ? Boolean(patch.neverAutoPunishSingleEvent) : cur.neverAutoPunishSingleEvent,
    alertChannelId: typeof patch.alertChannelId === 'string' ? patch.alertChannelId.trim() : cur.alertChannelId,
    categories: nextCategories,
  };

  const saved = saveAntiNuke5Config(d.store, guildId, next, actorId);
  return { ok: true, config: saved };
}

export function updateProtectedAccess5(
  d: Sec5Deps,
  guildId: string,
  actorId: string,
  body: {
    action: 'add_admin' | 'remove_admin' | 'add_role' | 'remove_role' | 'add_member' | 'remove_member' | 'add_bot' | 'remove_bot';
    targetId: string;
    label?: string;
    maxActionsPerMinute?: number;
    requireApprovalForHighImpact?: boolean;
  },
) {
  const targetId = String(body.targetId ?? '').trim();
  if (!/^\d{16,22}$/.test(targetId)) {
    return { ok: false, error: 'Provide a valid Discord Snowflake ID (16–22 digits).' };
  }
  const cfg = getAntiNuke5Config(d.store, guildId);
  const pa = cfg.protectedAccess;
  let detail = '';

  if (body.action === 'add_admin') {
    const exists = pa.trustedAdmins.find((a) => a.id === targetId);
    const entry = {
      id: targetId,
      label: String(body.label ?? '').trim().slice(0, 60) || `Admin ${targetId}`,
      addedBy: actorId,
      addedAt: Date.now(),
      maxActionsPerMinute: Math.min(40, Math.max(3, Math.round(Number(body.maxActionsPerMinute ?? 10)))),
      requireApprovalForHighImpact: Boolean(body.requireApprovalForHighImpact),
      stillMonitored: true,
    };
    pa.trustedAdmins = exists
      ? pa.trustedAdmins.map((a) => (a.id === targetId ? entry : a))
      : [entry, ...pa.trustedAdmins].slice(0, 60);
    detail = `Added trusted administrator ${entry.label} (${targetId}), audited & monitored`;
  } else if (body.action === 'remove_admin') {
    pa.trustedAdmins = pa.trustedAdmins.filter((a) => a.id !== targetId);
    detail = `Removed trusted administrator ${targetId}`;
  } else if (body.action === 'add_role') {
    pa.protectedRoles = [...new Set([targetId, ...pa.protectedRoles])].slice(0, 60);
    detail = `Added protected role ${targetId}`;
  } else if (body.action === 'remove_role') {
    pa.protectedRoles = pa.protectedRoles.filter((id) => id !== targetId);
    detail = `Removed protected role ${targetId}`;
  } else if (body.action === 'add_member') {
    pa.protectedMembers = [...new Set([targetId, ...pa.protectedMembers])].slice(0, 60);
    detail = `Added protected member ${targetId}`;
  } else if (body.action === 'remove_member') {
    pa.protectedMembers = pa.protectedMembers.filter((id) => id !== targetId);
    detail = `Removed protected member ${targetId}`;
  } else if (body.action === 'add_bot') {
    pa.authorizedBots = [...new Set([targetId, ...pa.authorizedBots])].slice(0, 60);
    detail = `Authorized bot ${targetId}`;
  } else if (body.action === 'remove_bot') {
    pa.authorizedBots = pa.authorizedBots.filter((id) => id !== targetId);
    detail = `Revoked bot authorization ${targetId}`;
  } else {
    return { ok: false, error: 'Unknown protected-access action.' };
  }

  pa.history.unshift({
    id: `acc_${crypto.randomBytes(4).toString('hex')}`,
    ts: Date.now(),
    actorId,
    action: body.action,
    targetId,
    detail,
  });
  if (pa.history.length > 150) pa.history.length = 150;

  saveAntiNuke5Config(d.store, guildId, cfg, actorId);
  appendSecurityAudit(d.store, guildId, actorId, 'access', `protected.${body.action}`, detail);
  return { ok: true, protectedAccess: cfg.protectedAccess };
}

export function handleEmergency5(d: Sec5Deps, guildId: string, actorId: string, body: any) {
  if (body?.checklistItemId) {
    const emergency = toggleEmergencyChecklistItem(d.store, guildId, actorId, String(body.checklistItemId), Boolean(body.done));
    return { ok: true, emergency };
  }
  const emergency = setEmergencyMode5(d.store, guildId, actorId, {
    active: Boolean(body?.active),
    confirmed: body?.confirmed === true,
    reason: typeof body?.reason === 'string' ? body.reason : undefined,
    sensitivityMultiplier: typeof body?.sensitivityMultiplier === 'number' ? body.sensitivityMultiplier : undefined,
    requireAdminApprovals: typeof body?.requireAdminApprovals === 'boolean' ? body.requireAdminApprovals : undefined,
    restrictRiskyBotOps: typeof body?.restrictRiskyBotOps === 'boolean' ? body.restrictRiskyBotOps : undefined,
    alertChannelId: typeof body?.alertChannelId === 'string' ? body.alertChannelId : undefined,
  });
  return { ok: true, emergency };
}

export function handleIncidentAction5(d: Sec5Deps, guildId: string, actorId: string, incidentId: string, body: any) {
  const action = String(body?.action ?? '');
  if (!['investigate', 'acknowledge', 'escalate', 'resolve', 'false_positive', 'note', 'evidence'].includes(action)) {
    return { ok: false, error: 'Unsupported incident action.' };
  }
  const updated = updateIncident5(d.store, guildId, incidentId, actorId, {
    action: action as any,
    note: typeof body?.note === 'string' ? body.note : undefined,
    evidenceLabel: typeof body?.evidenceLabel === 'string' ? body.evidenceLabel : undefined,
    evidenceDetail: typeof body?.evidenceDetail === 'string' ? body.evidenceDetail : undefined,
    evidenceUrl: typeof body?.evidenceUrl === 'string' ? body.evidenceUrl : undefined,
  });
  if (!updated) return { ok: false, error: 'Incident not found.' };
  return { ok: true, incident: updated };
}

export function handleApprovalDecision5(d: Sec5Deps, guildId: string, actorId: string, approvalId: string, body: any) {
  const decision = body?.decision === 'approved' ? 'approved' : body?.decision === 'rejected' ? 'rejected' : null;
  if (!decision) return { ok: false, error: 'Decision must be "approved" or "rejected".' };
  const item = decidePendingApproval5(d.store, guildId, approvalId, actorId, decision, typeof body?.note === 'string' ? body.note : '');
  if (!item) return { ok: false, error: 'Pending approval not found.' };
  return { ok: true, approval: item };
}

/** Non-destructive simulation helper so operators can test Anti-Nuke 5.0 incident pipelines safely without affecting Discord. */
export function simulateAntiNukeDrill5(d: Sec5Deps, guildId: string, actorId: string, category: AntiNukeCategory) {
  const cfg = getAntiNuke5Config(d.store, guildId);
  if (!cfg.enabled) {
    return { ok: false, error: 'Arm Anti-Nuke 5.0 in Protection Configuration before running a pipeline drill.' };
  }
  const policy = cfg.categories[category];
  if (!policy) return { ok: false, error: 'Unknown Anti-Nuke category.' };
  const count = Math.max(2, policy.threshold);
  let lastResult = null;
  const baseNow = Date.now();
  for (let i = 0; i < count; i++) {
    lastResult = processAdminEvent5(d.store, {
      guildId,
      category,
      eventType: `drill.${category}`,
      actorId: '999999999999999999',
      actorName: 'simulated-drill-actor',
      auditLogId: `drill_${baseNow}_${i}`,
      attribution: 'verified',
      detail: `Controlled non-destructive drill event ${i + 1}/${count} initiated by ${actorId}`,
      now: baseNow + i * 100,
    });
  }
  return { ok: true, result: lastResult };
}

export { computeAutoMod5Analytics, getAutoMod5Logs, getIncidents5, getAdminActivity, getSecurityAudit, getPendingApprovals };
