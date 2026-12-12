import { EmbedBuilder } from 'discord.js';
import type { Store } from '../storage/store.ts';
import { audit } from '../core/audit.ts';
import { COLOR } from '../ui/theme.ts';
import { factCard } from '../ui/cards.ts';
import { safeHttpUrl } from './progression2/index.ts';

function recordAudit(store: Store, guildId: string, opts: { actorId: string; feature: string; detail: string }) {
  audit(store, null, { guildId, userId: opts.actorId, feature: opts.feature, phase: 'ok', detail: opts.detail });
}

export type ModCommandKey =
  | 'ban'
  | 'unban'
  | 'tempban'
  | 'softban'
  | 'kick'
  | 'timeout'
  | 'untimeout'
  | 'warn'
  | 'purge'
  | 'slowmode'
  | 'lock'
  | 'unlock'
  | 'nick'
  | 'role'
  | 'massban';

export const MOD_COMMAND_KEYS: ModCommandKey[] = [
  'ban', 'unban', 'tempban', 'softban', 'kick', 'timeout', 'untimeout',
  'warn', 'purge', 'slowmode', 'lock', 'unlock', 'nick', 'role', 'massban',
];

export interface ModCommandCfg2 {
  enabled: boolean;
  requireReason: boolean;
  dmOnAction: boolean;
  publicAnnouncement: boolean;
  confirmHighImpact: boolean;
}

export interface ModConfig2 {
  logChannelId?: string;
  purgeMaxLimit: number;
  purgeConfirmThreshold: number;
  exemptRoles: string[];
  exemptChannels: string[];
  appealUrl?: string;
  footerText: string;
  commands: Record<ModCommandKey, ModCommandCfg2>;
}

export interface CaseReasonRevision {
  prevReason: string;
  nextReason: string;
  editedBy: string;
  at: number;
}

export interface CaseStaffNote {
  id: string;
  by: string;
  text: string;
  at: number;
}

export interface Case2 {
  n: number;
  kind: string;
  target: string;
  mod: string;
  reason: string;
  at: number;
  extra?: Record<string, any>;
  reasonHistory?: CaseReasonRevision[];
  notes?: CaseStaffNote[];
  durationMs?: number;
  expiresAt?: number;
  dmDelivered?: boolean;
  status?: 'active' | 'expired' | 'revoked';
}

const DEFAULT_CMD = (overrides: Partial<ModCommandCfg2> = {}): ModCommandCfg2 => ({
  enabled: true,
  requireReason: false,
  dmOnAction: true,
  publicAnnouncement: true,
  confirmHighImpact: false,
  ...overrides,
});

export const DEFAULT_MOD_CFG2: ModConfig2 = {
  logChannelId: undefined,
  purgeMaxLimit: 100,
  purgeConfirmThreshold: 50,
  exemptRoles: [],
  exemptChannels: [],
  appealUrl: undefined,
  footerText: 'NEBULA Moderation 2.0',
  commands: {
    ban: DEFAULT_CMD({ dmOnAction: true }),
    unban: DEFAULT_CMD({ dmOnAction: false }),
    tempban: DEFAULT_CMD({ dmOnAction: true }),
    softban: DEFAULT_CMD({ dmOnAction: true }),
    kick: DEFAULT_CMD({ dmOnAction: true }),
    timeout: DEFAULT_CMD({ dmOnAction: true }),
    untimeout: DEFAULT_CMD({ dmOnAction: false }),
    warn: DEFAULT_CMD({ dmOnAction: true, requireReason: true }),
    purge: DEFAULT_CMD({ dmOnAction: false, confirmHighImpact: true }),
    slowmode: DEFAULT_CMD({ dmOnAction: false }),
    lock: DEFAULT_CMD({ dmOnAction: false }),
    unlock: DEFAULT_CMD({ dmOnAction: false }),
    nick: DEFAULT_CMD({ dmOnAction: false }),
    role: DEFAULT_CMD({ dmOnAction: false }),
    massban: DEFAULT_CMD({ dmOnAction: false, confirmHighImpact: true, requireReason: true }),
  },
};

export function getModConfig2(store: Store, guildId: string): ModConfig2 {
  const saved = store.get<Partial<ModConfig2>>('cfg:mod2', guildId) ?? {};
  const legacyLog = store.get<string>('modlog', guildId);
  const commands = {} as Record<ModCommandKey, ModCommandCfg2>;
  for (const k of MOD_COMMAND_KEYS) {
    commands[k] = { ...DEFAULT_MOD_CFG2.commands[k], ...(saved.commands?.[k] ?? {}) };
  }
  return {
    logChannelId: saved.logChannelId ?? legacyLog ?? undefined,
    purgeMaxLimit: Math.max(1, Math.min(100, Math.floor(Number(saved.purgeMaxLimit ?? DEFAULT_MOD_CFG2.purgeMaxLimit)))),
    purgeConfirmThreshold: Math.max(10, Math.min(100, Math.floor(Number(saved.purgeConfirmThreshold ?? DEFAULT_MOD_CFG2.purgeConfirmThreshold)))),
    exemptRoles: Array.isArray(saved.exemptRoles) ? [...new Set(saved.exemptRoles.map(String).filter(Boolean))] : [],
    exemptChannels: Array.isArray(saved.exemptChannels) ? [...new Set(saved.exemptChannels.map(String).filter(Boolean))] : [],
    appealUrl: safeHttpUrl(saved.appealUrl) ?? undefined,
    footerText: String(saved.footerText ?? DEFAULT_MOD_CFG2.footerText).trim().slice(0, 80) || DEFAULT_MOD_CFG2.footerText,
    commands,
  };
}

export function saveModConfig2(store: Store, guildId: string, patch: Partial<ModConfig2>, actorId = 'system'): { ok: true; config: ModConfig2 } | { ok: false; error: string } {
  const cur = getModConfig2(store, guildId);
  if (patch.appealUrl !== undefined && patch.appealUrl !== '' && !safeHttpUrl(patch.appealUrl)) {
    return { ok: false, error: 'Appeal URL must be a valid http:// or https:// link.' };
  }
  const commands = { ...cur.commands };
  if (patch.commands && typeof patch.commands === 'object') {
    for (const k of MOD_COMMAND_KEYS) {
      if (patch.commands[k]) {
        commands[k] = {
          enabled: patch.commands[k].enabled !== undefined ? !!patch.commands[k].enabled : commands[k].enabled,
          requireReason: patch.commands[k].requireReason !== undefined ? !!patch.commands[k].requireReason : commands[k].requireReason,
          dmOnAction: patch.commands[k].dmOnAction !== undefined ? !!patch.commands[k].dmOnAction : commands[k].dmOnAction,
          publicAnnouncement: patch.commands[k].publicAnnouncement !== undefined ? !!patch.commands[k].publicAnnouncement : commands[k].publicAnnouncement,
          confirmHighImpact: patch.commands[k].confirmHighImpact !== undefined ? !!patch.commands[k].confirmHighImpact : commands[k].confirmHighImpact,
        };
      }
    }
  }
  const next: ModConfig2 = {
    logChannelId: patch.logChannelId !== undefined ? (patch.logChannelId ? String(patch.logChannelId).trim() : undefined) : cur.logChannelId,
    purgeMaxLimit: patch.purgeMaxLimit !== undefined ? Math.max(1, Math.min(100, Math.floor(Number(patch.purgeMaxLimit) || 100))) : cur.purgeMaxLimit,
    purgeConfirmThreshold: patch.purgeConfirmThreshold !== undefined ? Math.max(10, Math.min(100, Math.floor(Number(patch.purgeConfirmThreshold) || 50))) : cur.purgeConfirmThreshold,
    exemptRoles: Array.isArray(patch.exemptRoles) ? [...new Set(patch.exemptRoles.map((s) => String(s).trim()).filter(Boolean))].slice(0, 100) : cur.exemptRoles,
    exemptChannels: Array.isArray(patch.exemptChannels) ? [...new Set(patch.exemptChannels.map((s) => String(s).trim()).filter(Boolean))].slice(0, 100) : cur.exemptChannels,
    appealUrl: patch.appealUrl !== undefined ? (patch.appealUrl ? safeHttpUrl(patch.appealUrl) ?? undefined : undefined) : cur.appealUrl,
    footerText: patch.footerText !== undefined ? (String(patch.footerText).trim().slice(0, 80) || DEFAULT_MOD_CFG2.footerText) : cur.footerText,
    commands,
  };
  store.set('cfg:mod2', guildId, next);
  if (next.logChannelId) store.set('modlog', guildId, next.logChannelId);
  recordAudit(store, guildId, {
    actorId,
    feature: 'mod.config_updated',
    detail: `Updated Moderation 2.0 configuration (logChannel=${next.logChannelId ?? 'none'}, purgeMax=${next.purgeMaxLimit})`,
  });
  return { ok: true, config: next };
}

export function modSuccessEmbed(opts: {
  action: string;
  targetLabel: string;
  targetId?: string;
  moderatorId: string;
  reason: string;
  caseId?: number;
  durationLabel?: string;
  expiresAt?: number;
  dmDelivered?: boolean;
  extraFields?: { name: string; value: string; inline?: boolean }[];
  color?: number;
  footer?: string;
}) {
  const e = new EmbedBuilder()
    .setColor(opts.color ?? COLOR.success)
    .setTitle(`Confirmed — ${opts.action}${opts.caseId ? ` · Case #${opts.caseId}` : ''}`)
    .addFields(
      { name: 'Target', value: opts.targetId ? `${opts.targetLabel} (\`${opts.targetId}\`)` : opts.targetLabel, inline: true },
      { name: 'Moderator', value: `<@${opts.moderatorId}>`, inline: true },
      { name: 'Reason', value: opts.reason.slice(0, 500) || 'No reason provided', inline: false },
    )
    .setTimestamp()
    .setFooter({ text: opts.footer ?? 'NEBULA Moderation 2.0' });

  if (opts.durationLabel) {
    e.addFields({
      name: 'Duration',
      value: opts.expiresAt ? `${opts.durationLabel} (expires <t:${Math.floor(opts.expiresAt / 1000)}:R>)` : opts.durationLabel,
      inline: true,
    });
  }
  if (opts.dmDelivered !== undefined) {
    e.addFields({ name: 'Member DM', value: opts.dmDelivered ? 'Delivered' : 'Not delivered (DMs closed or disabled)', inline: true });
  }
  if (opts.extraFields?.length) e.addFields(opts.extraFields);
  return e;
}

export function modFailureEmbed(opts: {
  action: string;
  error: string;
  guidance?: string;
  targetLabel?: string;
  footer?: string;
}) {
  const e = new EmbedBuilder()
    .setColor(COLOR.danger)
    .setTitle(`Action Blocked — ${opts.action}`)
    .setDescription(opts.error)
    .setTimestamp()
    .setFooter({ text: opts.footer ?? 'NEBULA Moderation 2.0' });
  if (opts.targetLabel) e.addFields({ name: 'Target', value: opts.targetLabel, inline: true });
  if (opts.guidance) e.addFields({ name: 'How to Fix', value: opts.guidance, inline: false });
  return e;
}

export function modPartialEmbed(opts: {
  action: string;
  summary: string;
  completed: string;
  incomplete: string;
  caseId?: number;
  footer?: string;
}) {
  return new EmbedBuilder()
    .setColor(COLOR.warn)
    .setTitle(`Partial Completion — ${opts.action}${opts.caseId ? ` · Case #${opts.caseId}` : ''}`)
    .setDescription(opts.summary)
    .addFields(
      { name: 'Completed', value: opts.completed, inline: true },
      { name: 'Incomplete / Skipped', value: opts.incomplete, inline: true },
    )
    .setTimestamp()
    .setFooter({ text: opts.footer ?? 'NEBULA Moderation 2.0' });
}

export function normalizeCase2(raw: any): Case2 {
  const kind = String(raw?.type ?? raw?.kind ?? 'other');
  const target = String(raw?.userId ?? raw?.target ?? '-');
  const mod = String(raw?.modId ?? raw?.mod ?? 'unknown');
  const at = Number(raw?.ts ?? raw?.at ?? 0);
  return {
    ...raw,
    n: Number(raw?.n ?? 0),
    type: kind,
    userId: target,
    modId: mod,
    ts: at,
    kind,
    target,
    mod,
    reason: String(raw?.reason ?? ''),
    at,
    reasonHistory: Array.isArray(raw?.reasonHistory) ? raw.reasonHistory : [],
    notes: Array.isArray(raw?.notes) ? raw.notes : [],
  };
}

export function allGuildCases2(store: Store, guildId: string): Case2[] {
  const prefix = `${guildId}:`;
  return store
    .entries<any>('cases')
    .filter(([k]) => k.startsWith(prefix))
    .map(([, v]) => (v ? normalizeCase2(v) : null))
    .filter((x): x is Case2 => !!x)
    .sort((a, b) => b.n - a.n);
}

export function getCase2(store: Store, guildId: string, caseNum: number): Case2 | undefined {
  const raw = store.get<any>('cases', `${guildId}:${caseNum}`);
  return raw ? normalizeCase2(raw) : undefined;
}

export function listCases2(
  store: Store,
  guildId: string,
  opts: { kind?: string; target?: string; mod?: string; q?: string; page?: number; pageSize?: number } = {}
) {
  let list = allGuildCases2(store, guildId);
  if (opts.kind && opts.kind !== 'all') {
    const k = opts.kind.toLowerCase();
    list = list.filter((c) => String(c.kind).toLowerCase() === k);
  }
  if (opts.target) {
    const t = opts.target.trim().toLowerCase();
    list = list.filter((c) => String(c.target).toLowerCase().includes(t));
  }
  if (opts.mod) {
    const m = opts.mod.trim().toLowerCase();
    list = list.filter((c) => String(c.mod).toLowerCase().includes(m));
  }
  if (opts.q) {
    const q = opts.q.trim().toLowerCase();
    list = list.filter(
      (c) =>
        String(c.n).includes(q) ||
        String(c.kind).toLowerCase().includes(q) ||
        String(c.target).toLowerCase().includes(q) ||
        String(c.mod).toLowerCase().includes(q) ||
        String(c.reason ?? '').toLowerCase().includes(q)
    );
  }
  const pageSize = Math.max(1, Math.min(50, opts.pageSize ?? 20));
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, opts.page ?? 1));
  const start = (page - 1) * pageSize;
  return { total, page, pageSize, totalPages, items: list.slice(start, start + pageSize) };
}

export function editCaseReason2(
  store: Store,
  guildId: string,
  caseNum: number,
  actorId: string,
  nextReasonRaw: string,
  now = Date.now()
): { ok: true; caseData: Case2 } | { ok: false; error: string } {
  const nextReason = String(nextReasonRaw ?? '').trim().slice(0, 500);
  if (nextReason.length < 2) return { ok: false, error: 'Reason must be at least 2 characters.' };
  const raw = store.get<any>('cases', `${guildId}:${caseNum}`);
  if (!raw) return { ok: false, error: `Case #${caseNum} not found.` };

  const history = Array.isArray(raw.reasonHistory) ? [...raw.reasonHistory] : [];
  history.push({ prevReason: String(raw.reason ?? ''), nextReason, editedBy: actorId, at: now });
  const updatedRaw = { ...raw, reason: nextReason, reasonHistory: history.slice(-30) };
  store.set('cases', `${guildId}:${caseNum}`, updatedRaw);

  recordAudit(store, guildId, {
    actorId,
    feature: 'mod.case_reason_edit',
    detail: `Case #${caseNum} reason updated by ${actorId}`,
  });
  return { ok: true, caseData: normalizeCase2(updatedRaw) };
}

export function addCaseNote2(
  store: Store,
  guildId: string,
  caseNum: number,
  actorId: string,
  textRaw: string,
  now = Date.now()
): { ok: true; caseData: Case2; note: CaseStaffNote } | { ok: false; error: string } {
  const text = String(textRaw ?? '').trim().slice(0, 400);
  if (text.length < 2) return { ok: false, error: 'Note text must be at least 2 characters.' };
  const raw = store.get<any>('cases', `${guildId}:${caseNum}`);
  if (!raw) return { ok: false, error: `Case #${caseNum} not found.` };

  const note: CaseStaffNote = { id: `cn_${now.toString(36)}`, by: actorId, text, at: now };
  const notes = Array.isArray(raw.notes) ? [...raw.notes, note] : [note];
  const updatedRaw = { ...raw, notes: notes.slice(-50) };
  store.set('cases', `${guildId}:${caseNum}`, updatedRaw);

  recordAudit(store, guildId, {
    actorId,
    feature: 'mod.case_note',
    detail: `Added staff note to Case #${caseNum}`,
  });
  return { ok: true, caseData: normalizeCase2(updatedRaw), note };
}

export function getMemberModHistory2(store: Store, guildId: string, userId: string) {
  const cases = allGuildCases2(store, guildId).filter((c) => c.target === userId);
  const warnings = store.get<any[]>('warns', `${guildId}:${userId}`) ?? [];
  const staffNotes = store.get<any[]>('mnotes', `${guildId}:${userId}`) ?? [];
  const scheduled = listScheduledModActions2(store, guildId).filter((j) => j.targetId === userId);
  return {
    userId,
    cases,
    activeWarnings: warnings.filter((w) => !w.removed),
    allWarnings: warnings,
    staffNotes,
    scheduledActions: scheduled,
    summary: {
      totalCases: cases.length,
      activeWarnings: warnings.filter((w) => !w.removed).length,
      staffNotes: staffNotes.length,
      scheduledActions: scheduled.length,
    },
  };
}

export function getStaffActivityStats2(store: Store, guildId: string, windowDays = 30, now = Date.now()) {
  const cutoff = windowDays > 0 ? now - windowDays * 86_400_000 : 0;
  const cases = allGuildCases2(store, guildId).filter((c) => (c.at ?? 0) >= cutoff);
  const byMod = new Map<string, { modId: string; total: number; bans: number; kicks: number; timeouts: number; warns: number; purges: number; other: number; lastAt: number }>();

  for (const c of cases) {
    const id = c.mod || 'unknown';
    const cur = byMod.get(id) ?? { modId: id, total: 0, bans: 0, kicks: 0, timeouts: 0, warns: 0, purges: 0, other: 0, lastAt: 0 };
    cur.total += 1;
    cur.lastAt = Math.max(cur.lastAt, c.at ?? 0);
    const k = String(c.kind).toLowerCase();
    if (k.includes('ban')) cur.bans += 1;
    else if (k === 'kick') cur.kicks += 1;
    else if (k.includes('timeout') || k.includes('mute')) cur.timeouts += 1;
    else if (k.includes('warn')) cur.warns += 1;
    else if (k.includes('purge') || k.includes('clear')) cur.purges += 1;
    else cur.other += 1;
    byMod.set(id, cur);
  }
  return [...byMod.values()].sort((a, b) => b.total - a.total);
}

export function listScheduledModActions2(store: Store, guildId: string) {
  const out: { id: string; kind: string; targetId?: string; runAt: number; data: any }[] = [];
  for (const [k, v] of store.entries<any>('jobs')) {
    if (!v || v.guildId !== guildId) continue;
    if (v.kind === 'unban' || v.kind === 'untimeout' || v.kind === 'unjail' || String(v.kind).startsWith('mod_')) {
      out.push({
        id: k,
        kind: String(v.kind),
        targetId: v.data?.userId ?? v.data?.targetId,
        runAt: Number(v.runAt) || Number(v.at) || 0,
        data: v.data ?? {},
      });
    }
  }
  return out.sort((a, b) => a.runAt - b.runAt);
}

export function getModerationOverview2(store: Store, guildId: string, now = Date.now()) {
  const cases = allGuildCases2(store, guildId);
  const cases24h = cases.filter((c) => now - (c.at ?? 0) <= 86_400_000).length;
  const cases7d = cases.filter((c) => now - (c.at ?? 0) <= 7 * 86_400_000).length;
  const breakdown: Record<string, number> = {};
  for (const c of cases) {
    const k = String(c.kind || 'other').toLowerCase();
    breakdown[k] = (breakdown[k] ?? 0) + 1;
  }

  let activeWarnings = 0;
  const wPrefix = `${guildId}:`;
  for (const [k, list] of store.entries<any[]>('warns')) {
    if (!k.startsWith(wPrefix) || !Array.isArray(list)) continue;
    activeWarnings += list.filter((w) => !w.removed).length;
  }

  const scheduled = listScheduledModActions2(store, guildId);
  const staff = getStaffActivityStats2(store, guildId, 30, now);
  const audit = (store.get<any[]>('audit', guildId) ?? []).filter((a) => String(a?.feature ?? '').startsWith('mod.') || String(a?.feature ?? '').startsWith('warn.'));

  return {
    totalCases: cases.length,
    cases24h,
    cases7d,
    activeWarnings,
    activeScheduled: scheduled.length,
    breakdown,
    topModerators: staff.slice(0, 8),
    recentCases: cases.slice(0, 12),
    recentAudit: audit.slice(0, 20),
    config: getModConfig2(store, guildId),
  };
}

/** Card versions of the two notices above, used by the moderation replies. Same wording; the embed versions stay for existing callers. */
export function modFailureCard(opts: { action: string; error: string; guidance?: string; targetLabel?: string; footer?: string }) {
  return factCard({ tone: 'danger', title: `Action Blocked — ${opts.action}`, desc: `${opts.error}${opts.guidance ? `\n\n**How to fix** · ${opts.guidance}` : ''}`, fields: opts.targetLabel ? [['Target', opts.targetLabel]] : [], ephemeral: true, footer: opts.footer ?? 'NEBULA Moderation 2.0' });
}

export function modPartialCard(opts: { action: string; summary: string; completed: string; incomplete: string; caseId?: number; footer?: string }) {
  return factCard({ tone: 'warn', title: `Partial Completion — ${opts.action}${opts.caseId ? ` · Case #${opts.caseId}` : ''}`, desc: opts.summary, fields: [['Completed', opts.completed], ['Incomplete / Skipped', opts.incomplete]], footer: opts.footer ?? 'NEBULA Moderation 2.0' });
}
