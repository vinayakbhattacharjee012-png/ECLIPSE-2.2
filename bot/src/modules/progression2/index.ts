import { randomUUID } from 'node:crypto';
import type { Store } from '../../storage/store.ts';
import { audit } from '../../core/audit.ts';
import { levelOf, saveWallet, wallet, type Wallet } from '../util.ts';
import { board as xpBoard, recordXp, type Source } from '../xpboard.ts';

export const CURRENCY_NAME = 'Nebula Coins';
export const CURRENCY_SYMBOL = 'NC';

export type CurveType = 'quadratic' | 'linear' | 'exponential' | 'custom';

export interface LevelReward2 {
  level: number;
  roleId?: string;
  coins?: number;
  badge?: string;
  stackable?: boolean;
}

export interface LevelCfg2 {
  enabled: boolean;
  min: number;
  max: number;
  voice: number;
  cooldownSec: number;
  minMessageLength: number;
  antiDuplicateSec: number;
  dailyXpCap: number;
  weeklyXpCap: number;
  curveType: CurveType;
  curveBase: number;
  curveFactor: number;
  customCurve: number[];
  voiceMinMembers: number;
  voiceIgnoreMuted: boolean;
  voiceIgnoreDeafened: boolean;
  voiceIgnoreAfk: boolean;
  ignoredChannels: string[];
  ignoredRoles: string[];
  channelMultipliers: Record<string, number>;
  roleMultipliers: Record<string, number>;
  stackRoleRewards: boolean;
  announce: boolean;
  announceDm: boolean;
  channel?: string;
  msg: string;
  brandColor: string;
  prestigeEnabled: boolean;
  prestigeMinLevel: number;
  prestigeBonusCoins: number;
  prestigeMultiplierBonus: number;
  rewards: LevelReward2[];
}

export interface EconomyCfg2 {
  enabled: boolean;
  currencyName: string;
  currencySymbol: string;
  dailyAmount: number;
  weeklyAmount: number;
  monthlyAmount: number;
  dailyStreakBonus: number;
  transferEnabled: boolean;
  transferMin: number;
  transferMax: number;
  transferTaxPct: number;
  transferCooldownSec: number;
  maxBalance: number;
}

export interface MemberRankCardStyle {
  theme: 'nebula' | 'midnight' | 'aurora' | 'cyber' | 'obsidian' | 'minimal';
  progressStyle: 'gradient' | 'solid' | 'segmented';
  frame: 'none' | 'violet' | 'cyan' | 'gold' | 'emerald';
  accent: string;
  showCoins: boolean;
  showPrestige: boolean;
  showBio: boolean;
}

export interface MemberProg2 {
  userId: string;
  prestige: number;
  totalLifetimeXp: number;
  badges: string[];
  claimedLevels: number[];
  dailyXpDay: string;
  dailyXp: number;
  weeklyXpKey: string;
  weeklyXp: number;
  lastWeeklyClaim: number;
  lastMonthlyClaim: number;
  dailyStreak: number;
  lastTransferAt: number;
  hideLeaderboard: boolean;
  hideBalance: boolean;
  rankCard: MemberRankCardStyle;
  recentEventIds: string[];
}

export interface LedgerEntry2 {
  txId: string;
  guildId: string;
  userId: string;
  counterpartyId?: string;
  type:
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'transfer_in'
    | 'transfer_out'
    | 'transfer_tax'
    | 'level_reward'
    | 'prestige_reward'
    | 'achievement_reward'
    | 'quest_reward'
    | 'shop_buy'
    | 'shop_refund'
    | 'admin_adjust'
    | 'import';
  amount: number;
  balanceAfter: number;
  note: string;
  actorId?: string;
  at: number;
}

export interface XpHistoryEntry2 {
  id: string;
  userId: string;
  delta: number;
  source: 'text' | 'voice' | 'admin' | 'quest' | 'event' | 'prestige';
  levelBefore: number;
  levelAfter: number;
  reason?: string;
  actorId?: string;
  at: number;
}

export interface ShopItem2 {
  id: string;
  name: string;
  description: string;
  price: number;
  category: 'role' | 'cosmetic' | 'consumable' | 'perk' | 'badge';
  roleId?: string;
  stock: number | null; // null = unlimited
  enabled: boolean;
  createdAt: number;
}

export interface ShopPurchase2 {
  purchaseId: string;
  guildId: string;
  userId: string;
  itemId: string;
  itemName: string;
  price: number;
  qty: number;
  refunded: boolean;
  refundedBy?: string;
  refundedAt?: number;
  at: number;
}

export interface Season2 {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'ended';
  startsAt: number;
  endsAt: number | null;
  xpMultiplier: number;
  coinMultiplier: number;
  scores: Record<string, number>;
  winners: { userId: string; xp: number; rank: number }[];
  createdAt: number;
}

export const DEFAULT_LEVEL_CFG2: LevelCfg2 = {
  enabled: true,
  min: 15,
  max: 25,
  voice: 5,
  cooldownSec: 60,
  minMessageLength: 3,
  antiDuplicateSec: 30,
  dailyXpCap: 0,
  weeklyXpCap: 0,
  curveType: 'quadratic',
  curveBase: 50,
  curveFactor: 1.5,
  customCurve: [],
  voiceMinMembers: 2,
  voiceIgnoreMuted: true,
  voiceIgnoreDeafened: true,
  voiceIgnoreAfk: true,
  ignoredChannels: [],
  ignoredRoles: [],
  channelMultipliers: {},
  roleMultipliers: {},
  stackRoleRewards: true,
  announce: true,
  announceDm: false,
  channel: undefined,
  msg: '🎉 {user} reached **level {level}**!',
  brandColor: '#8B5CF6',
  prestigeEnabled: true,
  prestigeMinLevel: 20,
  prestigeBonusCoins: 500,
  prestigeMultiplierBonus: 0.1,
  rewards: [],
};

export const DEFAULT_ECON_CFG2: EconomyCfg2 = {
  enabled: true,
  currencyName: CURRENCY_NAME,
  currencySymbol: CURRENCY_SYMBOL,
  dailyAmount: 250,
  weeklyAmount: 1000,
  monthlyAmount: 3500,
  dailyStreakBonus: 25,
  transferEnabled: true,
  transferMin: 1,
  transferMax: 100_000,
  transferTaxPct: 0,
  transferCooldownSec: 15,
  maxBalance: 100_000_000,
};

export const DEFAULT_RANK_CARD: MemberRankCardStyle = {
  theme: 'nebula',
  progressStyle: 'gradient',
  frame: 'violet',
  accent: '#8B5CF6',
  showCoins: true,
  showPrestige: true,
  showBio: true,
};

export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const weekKey = (now = Date.now()) => {
  const d = new Date(now);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
};

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function clampFloat(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanHex(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(s) ? `#${s.toUpperCase()}` : fallback;
}

export function getWalletRecord(store: Store, guildId: string, userId: string): Wallet {
  return wallet(store, guildId, userId);
}

export function getLevelCfg2(store: Store, guildId: string): LevelCfg2 {
  const legacy = store.get<any>('cfg:levels', guildId) ?? {};
  const saved = store.get<Partial<LevelCfg2>>('cfg:levels2', guildId) ?? {};
  const legacyRewards = store.get<Record<string, string>>('rewards', guildId) ?? {};

  const rewards: LevelReward2[] = Array.isArray(saved.rewards)
    ? saved.rewards
        .filter((r) => r && Number.isInteger(Number(r.level)) && Number(r.level) >= 1)
        .map((r) => ({
          level: clampInt(r.level, 1, 500, 1),
          roleId: r.roleId ? String(r.roleId).trim() : undefined,
          coins: r.coins ? clampInt(r.coins, 0, 1_000_000, 0) : 0,
          badge: r.badge ? String(r.badge).trim().slice(0, 40) : undefined,
          stackable: r.stackable !== false,
        }))
    : [];

  // Merge legacy role rewards without overwriting v2 extra fields
  for (const [lvStr, roleId] of Object.entries(legacyRewards)) {
    const lv = Number(lvStr);
    if (!Number.isInteger(lv) || lv < 1 || !roleId) continue;
    const existing = rewards.find((r) => r.level === lv);
    if (existing) {
      if (!existing.roleId) existing.roleId = String(roleId);
    } else {
      rewards.push({ level: lv, roleId: String(roleId), coins: 0, stackable: true });
    }
  }
  rewards.sort((a, b) => a.level - b.level);

  const curveType: CurveType = (['quadratic', 'linear', 'exponential', 'custom'] as const).includes(saved.curveType as any)
    ? (saved.curveType as CurveType)
    : DEFAULT_LEVEL_CFG2.curveType;

  return {
    ...DEFAULT_LEVEL_CFG2,
    min: clampInt(saved.min ?? legacy.min, 1, 500, DEFAULT_LEVEL_CFG2.min),
    max: clampInt(saved.max ?? legacy.max, 1, 1000, DEFAULT_LEVEL_CFG2.max),
    voice: clampInt(saved.voice ?? legacy.voice, 0, 200, DEFAULT_LEVEL_CFG2.voice),
    cooldownSec: clampInt(saved.cooldownSec ?? legacy.cooldownSec, 0, 3600, DEFAULT_LEVEL_CFG2.cooldownSec),
    announce: saved.announce !== undefined ? !!saved.announce : legacy.announce !== undefined ? !!legacy.announce : DEFAULT_LEVEL_CFG2.announce,
    announceDm: !!saved.announceDm,
    channel: saved.channel ?? legacy.channel ?? undefined,
    msg: String(saved.msg ?? legacy.msg ?? DEFAULT_LEVEL_CFG2.msg).slice(0, 500),
    enabled: saved.enabled !== undefined ? !!saved.enabled : true,
    minMessageLength: clampInt(saved.minMessageLength, 0, 200, DEFAULT_LEVEL_CFG2.minMessageLength),
    antiDuplicateSec: clampInt(saved.antiDuplicateSec, 0, 600, DEFAULT_LEVEL_CFG2.antiDuplicateSec),
    dailyXpCap: clampInt(saved.dailyXpCap, 0, 1_000_000, DEFAULT_LEVEL_CFG2.dailyXpCap),
    weeklyXpCap: clampInt(saved.weeklyXpCap, 0, 5_000_000, DEFAULT_LEVEL_CFG2.weeklyXpCap),
    curveType,
    curveBase: clampInt(saved.curveBase, 10, 10_000, DEFAULT_LEVEL_CFG2.curveBase),
    curveFactor: clampFloat(saved.curveFactor, 1.05, 4, DEFAULT_LEVEL_CFG2.curveFactor),
    customCurve: Array.isArray(saved.customCurve)
      ? saved.customCurve.map((x) => Math.max(1, Math.floor(Number(x) || 0))).filter((x) => x > 0).slice(0, 200)
      : [],
    voiceMinMembers: clampInt(saved.voiceMinMembers, 1, 25, DEFAULT_LEVEL_CFG2.voiceMinMembers),
    voiceIgnoreMuted: saved.voiceIgnoreMuted !== undefined ? !!saved.voiceIgnoreMuted : true,
    voiceIgnoreDeafened: saved.voiceIgnoreDeafened !== undefined ? !!saved.voiceIgnoreDeafened : true,
    voiceIgnoreAfk: saved.voiceIgnoreAfk !== undefined ? !!saved.voiceIgnoreAfk : true,
    ignoredChannels: Array.isArray(saved.ignoredChannels) ? [...new Set(saved.ignoredChannels.map(String).filter(Boolean))] : [],
    ignoredRoles: Array.isArray(saved.ignoredRoles) ? [...new Set(saved.ignoredRoles.map(String).filter(Boolean))] : [],
    channelMultipliers: saved.channelMultipliers && typeof saved.channelMultipliers === 'object' ? { ...saved.channelMultipliers } : {},
    roleMultipliers: saved.roleMultipliers && typeof saved.roleMultipliers === 'object' ? { ...saved.roleMultipliers } : {},
    stackRoleRewards: saved.stackRoleRewards !== undefined ? !!saved.stackRoleRewards : true,
    brandColor: cleanHex(saved.brandColor, DEFAULT_LEVEL_CFG2.brandColor),
    prestigeEnabled: saved.prestigeEnabled !== undefined ? !!saved.prestigeEnabled : true,
    prestigeMinLevel: clampInt(saved.prestigeMinLevel, 5, 200, DEFAULT_LEVEL_CFG2.prestigeMinLevel),
    prestigeBonusCoins: clampInt(saved.prestigeBonusCoins, 0, 1_000_000, DEFAULT_LEVEL_CFG2.prestigeBonusCoins),
    prestigeMultiplierBonus: clampFloat(saved.prestigeMultiplierBonus, 0, 1, DEFAULT_LEVEL_CFG2.prestigeMultiplierBonus),
    rewards,
  };
}

export function saveLevelCfg2(
  store: Store,
  guildId: string,
  patch: Partial<LevelCfg2>
): { ok: true; config: LevelCfg2 } | { ok: false; error: string } {
  const cur = getLevelCfg2(store, guildId);
  const nextMin = patch.min !== undefined ? clampInt(patch.min, 1, 500, cur.min) : cur.min;
  const nextMax = patch.max !== undefined ? clampInt(patch.max, 1, 1000, cur.max) : cur.max;
  if (nextMin > nextMax) return { ok: false, error: 'Minimum XP per message cannot exceed maximum XP.' };

  const cleanMultipliers = (raw: any, fallback: Record<string, number>) => {
    if (!raw || typeof raw !== 'object') return fallback;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      const id = String(k).trim();
      const mult = clampFloat(v, 0.1, 10, 1);
      if (id) out[id] = Math.round(mult * 100) / 100;
    }
    return out;
  };

  let rewards = cur.rewards;
  if (Array.isArray(patch.rewards)) {
    const seen = new Set<number>();
    const parsed: LevelReward2[] = [];
    for (const r of patch.rewards) {
      const lv = clampInt(r?.level, 1, 500, 0);
      if (!lv || seen.has(lv)) continue;
      seen.add(lv);
      parsed.push({
        level: lv,
        roleId: r?.roleId ? String(r.roleId).trim() : undefined,
        coins: clampInt(r?.coins, 0, 1_000_000, 0),
        badge: r?.badge ? String(r.badge).trim().slice(0, 40) : undefined,
        stackable: r?.stackable !== false,
      });
    }
    rewards = parsed.sort((a, b) => a.level - b.level);
  }

  const next: LevelCfg2 = {
    ...cur,
    enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled,
    min: nextMin,
    max: nextMax,
    voice: patch.voice !== undefined ? clampInt(patch.voice, 0, 200, cur.voice) : cur.voice,
    cooldownSec: patch.cooldownSec !== undefined ? clampInt(patch.cooldownSec, 0, 3600, cur.cooldownSec) : cur.cooldownSec,
    minMessageLength: patch.minMessageLength !== undefined ? clampInt(patch.minMessageLength, 0, 200, cur.minMessageLength) : cur.minMessageLength,
    antiDuplicateSec: patch.antiDuplicateSec !== undefined ? clampInt(patch.antiDuplicateSec, 0, 600, cur.antiDuplicateSec) : cur.antiDuplicateSec,
    dailyXpCap: patch.dailyXpCap !== undefined ? clampInt(patch.dailyXpCap, 0, 1_000_000, cur.dailyXpCap) : cur.dailyXpCap,
    weeklyXpCap: patch.weeklyXpCap !== undefined ? clampInt(patch.weeklyXpCap, 0, 5_000_000, cur.weeklyXpCap) : cur.weeklyXpCap,
    curveType: (['quadratic', 'linear', 'exponential', 'custom'] as const).includes(patch.curveType as any)
      ? (patch.curveType as CurveType)
      : cur.curveType,
    curveBase: patch.curveBase !== undefined ? clampInt(patch.curveBase, 10, 10_000, cur.curveBase) : cur.curveBase,
    curveFactor: patch.curveFactor !== undefined ? clampFloat(patch.curveFactor, 1.05, 4, cur.curveFactor) : cur.curveFactor,
    customCurve: Array.isArray(patch.customCurve)
      ? patch.customCurve.map((x) => Math.max(1, Math.floor(Number(x) || 0))).filter((x) => x > 0).slice(0, 200)
      : cur.customCurve,
    voiceMinMembers: patch.voiceMinMembers !== undefined ? clampInt(patch.voiceMinMembers, 1, 25, cur.voiceMinMembers) : cur.voiceMinMembers,
    voiceIgnoreMuted: patch.voiceIgnoreMuted !== undefined ? !!patch.voiceIgnoreMuted : cur.voiceIgnoreMuted,
    voiceIgnoreDeafened: patch.voiceIgnoreDeafened !== undefined ? !!patch.voiceIgnoreDeafened : cur.voiceIgnoreDeafened,
    voiceIgnoreAfk: patch.voiceIgnoreAfk !== undefined ? !!patch.voiceIgnoreAfk : cur.voiceIgnoreAfk,
    ignoredChannels: Array.isArray(patch.ignoredChannels)
      ? [...new Set(patch.ignoredChannels.map((s) => String(s).trim()).filter(Boolean))].slice(0, 100)
      : cur.ignoredChannels,
    ignoredRoles: Array.isArray(patch.ignoredRoles)
      ? [...new Set(patch.ignoredRoles.map((s) => String(s).trim()).filter(Boolean))].slice(0, 100)
      : cur.ignoredRoles,
    channelMultipliers: cleanMultipliers(patch.channelMultipliers, cur.channelMultipliers),
    roleMultipliers: cleanMultipliers(patch.roleMultipliers, cur.roleMultipliers),
    stackRoleRewards: patch.stackRoleRewards !== undefined ? !!patch.stackRoleRewards : cur.stackRoleRewards,
    announce: patch.announce !== undefined ? !!patch.announce : cur.announce,
    announceDm: patch.announceDm !== undefined ? !!patch.announceDm : cur.announceDm,
    channel: patch.channel !== undefined ? (patch.channel ? String(patch.channel).trim() : undefined) : cur.channel,
    msg: patch.msg !== undefined ? String(patch.msg).slice(0, 500) : cur.msg,
    brandColor: patch.brandColor !== undefined ? cleanHex(patch.brandColor, cur.brandColor) : cur.brandColor,
    prestigeEnabled: patch.prestigeEnabled !== undefined ? !!patch.prestigeEnabled : cur.prestigeEnabled,
    prestigeMinLevel: patch.prestigeMinLevel !== undefined ? clampInt(patch.prestigeMinLevel, 5, 200, cur.prestigeMinLevel) : cur.prestigeMinLevel,
    prestigeBonusCoins: patch.prestigeBonusCoins !== undefined ? clampInt(patch.prestigeBonusCoins, 0, 1_000_000, cur.prestigeBonusCoins) : cur.prestigeBonusCoins,
    prestigeMultiplierBonus:
      patch.prestigeMultiplierBonus !== undefined
        ? clampFloat(patch.prestigeMultiplierBonus, 0, 1, cur.prestigeMultiplierBonus)
        : cur.prestigeMultiplierBonus,
    rewards,
  };

  store.set('cfg:levels2', guildId, next);
  // Bidirectional sync with legacy cfg:levels & rewards
  store.set('cfg:levels', guildId, {
    min: next.min,
    max: next.max,
    voice: next.voice,
    cooldownSec: next.cooldownSec,
    msg: next.msg,
    announce: next.announce,
    channel: next.channel,
  });
  const legacyRoles: Record<string, string> = {};
  for (const r of next.rewards) {
    if (r.roleId) legacyRoles[String(r.level)] = r.roleId;
  }
  store.set('rewards', guildId, legacyRoles);

  return { ok: true, config: next };
}

export function getEconomyCfg2(store: Store, guildId: string): EconomyCfg2 {
  const saved = store.get<Partial<EconomyCfg2>>('cfg:econ2', guildId) ?? {};
  return {
    ...DEFAULT_ECON_CFG2,
    enabled: saved.enabled !== undefined ? !!saved.enabled : true,
    currencyName: String(saved.currencyName ?? CURRENCY_NAME).trim().slice(0, 32) || CURRENCY_NAME,
    currencySymbol: String(saved.currencySymbol ?? CURRENCY_SYMBOL).trim().slice(0, 8) || CURRENCY_SYMBOL,
    dailyAmount: clampInt(saved.dailyAmount, 0, 1_000_000, DEFAULT_ECON_CFG2.dailyAmount),
    weeklyAmount: clampInt(saved.weeklyAmount, 0, 5_000_000, DEFAULT_ECON_CFG2.weeklyAmount),
    monthlyAmount: clampInt(saved.monthlyAmount, 0, 10_000_000, DEFAULT_ECON_CFG2.monthlyAmount),
    dailyStreakBonus: clampInt(saved.dailyStreakBonus, 0, 50_000, DEFAULT_ECON_CFG2.dailyStreakBonus),
    transferEnabled: saved.transferEnabled !== undefined ? !!saved.transferEnabled : true,
    transferMin: clampInt(saved.transferMin, 1, 100_000, DEFAULT_ECON_CFG2.transferMin),
    transferMax: clampInt(saved.transferMax, 1, 10_000_000, DEFAULT_ECON_CFG2.transferMax),
    transferTaxPct: clampFloat(saved.transferTaxPct, 0, 50, DEFAULT_ECON_CFG2.transferTaxPct),
    transferCooldownSec: clampInt(saved.transferCooldownSec, 0, 86_400, DEFAULT_ECON_CFG2.transferCooldownSec),
    maxBalance: clampInt(saved.maxBalance, 1000, 1_000_000_000, DEFAULT_ECON_CFG2.maxBalance),
  };
}

export function saveEconomyCfg2(
  store: Store,
  guildId: string,
  patch: Partial<EconomyCfg2>
): { ok: true; config: EconomyCfg2 } | { ok: false; error: string } {
  const cur = getEconomyCfg2(store, guildId);
  const transferMin = patch.transferMin !== undefined ? clampInt(patch.transferMin, 1, 100_000, cur.transferMin) : cur.transferMin;
  const transferMax = patch.transferMax !== undefined ? clampInt(patch.transferMax, 1, 10_000_000, cur.transferMax) : cur.transferMax;
  if (transferMin > transferMax) return { ok: false, error: 'Minimum transfer amount cannot exceed maximum transfer amount.' };

  const next: EconomyCfg2 = {
    ...cur,
    enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled,
    currencyName: patch.currencyName !== undefined ? String(patch.currencyName).trim().slice(0, 32) || CURRENCY_NAME : cur.currencyName,
    currencySymbol: patch.currencySymbol !== undefined ? String(patch.currencySymbol).trim().slice(0, 8) || CURRENCY_SYMBOL : cur.currencySymbol,
    dailyAmount: patch.dailyAmount !== undefined ? clampInt(patch.dailyAmount, 0, 1_000_000, cur.dailyAmount) : cur.dailyAmount,
    weeklyAmount: patch.weeklyAmount !== undefined ? clampInt(patch.weeklyAmount, 0, 5_000_000, cur.weeklyAmount) : cur.weeklyAmount,
    monthlyAmount: patch.monthlyAmount !== undefined ? clampInt(patch.monthlyAmount, 0, 10_000_000, cur.monthlyAmount) : cur.monthlyAmount,
    dailyStreakBonus: patch.dailyStreakBonus !== undefined ? clampInt(patch.dailyStreakBonus, 0, 50_000, cur.dailyStreakBonus) : cur.dailyStreakBonus,
    transferEnabled: patch.transferEnabled !== undefined ? !!patch.transferEnabled : cur.transferEnabled,
    transferMin,
    transferMax,
    transferTaxPct: patch.transferTaxPct !== undefined ? clampFloat(patch.transferTaxPct, 0, 50, cur.transferTaxPct) : cur.transferTaxPct,
    transferCooldownSec: patch.transferCooldownSec !== undefined ? clampInt(patch.transferCooldownSec, 0, 86_400, cur.transferCooldownSec) : cur.transferCooldownSec,
    maxBalance: patch.maxBalance !== undefined ? clampInt(patch.maxBalance, 1000, 1_000_000_000, cur.maxBalance) : cur.maxBalance,
  };
  store.set('cfg:econ2', guildId, next);
  return { ok: true, config: next };
}

export function getMemberProg2(store: Store, guildId: string, userId: string): MemberProg2 {
  const saved = store.get<Partial<MemberProg2>>('prog2', `${guildId}:${userId}`) ?? {};
  const w = wallet(store, guildId, userId);
  return {
    userId,
    prestige: clampInt(saved.prestige, 0, 100, 0),
    totalLifetimeXp: Math.max(w.xp, Number(saved.totalLifetimeXp) || 0),
    badges: Array.isArray(saved.badges) ? [...new Set(saved.badges.map(String))] : [],
    claimedLevels: Array.isArray(saved.claimedLevels) ? [...new Set(saved.claimedLevels.map(Number).filter((x) => x > 0))] : [],
    dailyXpDay: String(saved.dailyXpDay ?? dayKey()),
    dailyXp: Math.max(0, Number(saved.dailyXp) || 0),
    weeklyXpKey: String(saved.weeklyXpKey ?? weekKey()),
    weeklyXp: Math.max(0, Number(saved.weeklyXp) || 0),
    lastWeeklyClaim: Number(saved.lastWeeklyClaim) || 0,
    lastMonthlyClaim: Number(saved.lastMonthlyClaim) || 0,
    dailyStreak: Math.max(0, Number(saved.dailyStreak) || 0),
    lastTransferAt: Number(saved.lastTransferAt) || 0,
    hideLeaderboard: !!saved.hideLeaderboard,
    hideBalance: !!saved.hideBalance,
    rankCard: { ...DEFAULT_RANK_CARD, ...(saved.rankCard ?? {}) },
    recentEventIds: Array.isArray(saved.recentEventIds) ? saved.recentEventIds.slice(-100) : [],
  };
}

export function saveMemberProg2(store: Store, guildId: string, userId: string, prog: MemberProg2) {
  store.set('prog2', `${guildId}:${userId}`, {
    ...prog,
    recentEventIds: prog.recentEventIds.slice(-100),
  });
}

// ── LEVEL CURVE ENGINE ────────────────────────────────────────────────────────

export function xpRequiredForLevel(cfg: LevelCfg2, level: number): number {
  const L = Math.max(0, Math.floor(level));
  if (L === 0) return 0;
  if (cfg.curveType === 'linear') return cfg.curveBase * L;
  if (cfg.curveType === 'exponential') return Math.round(cfg.curveBase * Math.pow(cfg.curveFactor, L - 1) * L);
  if (cfg.curveType === 'custom' && cfg.customCurve.length > 0) {
    if (L <= cfg.customCurve.length) return cfg.customCurve[L - 1];
    const last = cfg.customCurve[cfg.customCurve.length - 1];
    return last + (L - cfg.customCurve.length) * Math.max(cfg.curveBase, Math.round(last * 0.25));
  }
  // Default quadratic: 50 * L^2 matches legacy levelOf(xp) = floor(sqrt(xp / 50))
  return cfg.curveBase * L * L;
}

export function progressForXp(cfg: LevelCfg2, xp: number) {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 0;
  if (cfg.curveType === 'quadratic' && cfg.curveBase === 50) {
    level = levelOf(safeXp);
  } else {
    while (level < 500 && xpRequiredForLevel(cfg, level + 1) <= safeXp) {
      level += 1;
    }
  }
  const start = xpRequiredForLevel(cfg, level);
  const next = xpRequiredForLevel(cfg, level + 1);
  const span = Math.max(1, next - start);
  return {
    level,
    xp: safeXp,
    start,
    next,
    intoLevel: Math.max(0, safeXp - start),
    needed: Math.max(0, next - safeXp),
    pct: Math.max(0, Math.min(1, (safeXp - start) / span)),
  };
}

// ── LEDGER & XP HISTORY ───────────────────────────────────────────────────────

function appendLedger(store: Store, entry: Omit<LedgerEntry2, 'txId'>): LedgerEntry2 {
  const full: LedgerEntry2 = { txId: `tx_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`, ...entry };
  store.upd<LedgerEntry2[]>('ledger2', entry.guildId, () => [], (arr) => {
    arr.unshift(full);
    if (arr.length > 500) arr.length = 500;
  });
  return full;
}

export function listLedger2(
  store: Store,
  guildId: string,
  opts: { userId?: string; type?: string; limit?: number } = {}
): LedgerEntry2[] {
  let list = store.get<LedgerEntry2[]>('ledger2', guildId) ?? [];
  if (opts.userId) list = list.filter((e) => e.userId === opts.userId || e.counterpartyId === opts.userId);
  if (opts.type && opts.type !== 'all') list = list.filter((e) => e.type === opts.type);
  return list.slice(0, Math.max(1, Math.min(200, opts.limit ?? 100)));
}

function appendXpHistory(store: Store, guildId: string, entry: Omit<XpHistoryEntry2, 'id'>) {
  const full: XpHistoryEntry2 = { id: `xp_${Date.now().toString(36)}_${randomUUID().slice(0, 5)}`, ...entry };
  store.upd<XpHistoryEntry2[]>('xphist2', guildId, () => [], (arr) => {
    arr.unshift(full);
    if (arr.length > 500) arr.length = 500;
  });
}

export function listXpHistory2(store: Store, guildId: string, userId?: string, limit = 40): XpHistoryEntry2[] {
  let list = store.get<XpHistoryEntry2[]>('xphist2', guildId) ?? [];
  if (userId) list = list.filter((e) => e.userId === userId);
  return list.slice(0, Math.max(1, Math.min(200, limit)));
}

export function grantNebulaCoins(
  store: Store,
  guildId: string,
  userId: string,
  amount: number,
  type: LedgerEntry2['type'],
  note: string,
  actorId?: string,
  now = Date.now()
): LedgerEntry2 | null {
  const delta = Math.floor(amount);
  if (delta === 0) return null;
  const econ = getEconomyCfg2(store, guildId);
  const w = wallet(store, guildId, userId);
  const nextBal = Math.max(0, Math.min(econ.maxBalance, w.coins + delta));
  const actualDelta = nextBal - w.coins;
  w.coins = nextBal;
  saveWallet(store, guildId, userId, w);
  return appendLedger(store, {
    guildId,
    userId,
    type,
    amount: actualDelta,
    balanceAfter: w.coins,
    note: note.slice(0, 200),
    actorId,
    at: now,
  });
}

// ── ANTI-FARMING & ELIGIBILITY ────────────────────────────────────────────────

const recentMsgCache = new Map<string, { ts: number; normalized: string }>();

export function checkMessageXpEligibility(
  store: Store,
  guildId: string,
  userId: string,
  opts: { content: string; channelId: string; roleIds?: string[]; now?: number }
): { eligible: boolean; reason?: string } {
  const cfg = getLevelCfg2(store, guildId);
  if (!cfg.enabled) return { eligible: false, reason: 'leveling_disabled' };
  if (cfg.ignoredChannels.includes(opts.channelId)) return { eligible: false, reason: 'ignored_channel' };
  if (opts.roleIds?.some((r) => cfg.ignoredRoles.includes(r))) return { eligible: false, reason: 'ignored_role' };

  const text = String(opts.content ?? '').trim();
  if (text.length < cfg.minMessageLength) return { eligible: false, reason: 'too_short' };
  if (/^[!?.$%/\\]/.test(text)) return { eligible: false, reason: 'command_prefix' };

  const now = opts.now ?? Date.now();
  const key = `${guildId}:${userId}`;
  const prev = recentMsgCache.get(key);
  const normalized = text.toLowerCase().replace(/\s+/g, ' ');

  if (prev && cfg.cooldownSec > 0 && now - prev.ts < cfg.cooldownSec * 1000) {
    return { eligible: false, reason: 'cooldown' };
  }
  if (prev && cfg.antiDuplicateSec > 0 && prev.normalized === normalized && now - prev.ts < cfg.antiDuplicateSec * 1000) {
    return { eligible: false, reason: 'duplicate_message' };
  }

  recentMsgCache.set(key, { ts: now, normalized });
  if (recentMsgCache.size > 15_000) {
    const first = recentMsgCache.keys().next().value;
    if (first) recentMsgCache.delete(first);
  }
  return { eligible: true };
}

export function checkVoiceXpEligibility(
  store: Store,
  guildId: string,
  opts: { channelId: string; memberCount: number; selfMute: boolean; selfDeaf: boolean; isAfk: boolean; roleIds?: string[] }
): { eligible: boolean; reason?: string } {
  const cfg = getLevelCfg2(store, guildId);
  if (!cfg.enabled || cfg.voice <= 0) return { eligible: false, reason: 'voice_xp_disabled' };
  if (cfg.ignoredChannels.includes(opts.channelId)) return { eligible: false, reason: 'ignored_channel' };
  if (opts.roleIds?.some((r) => cfg.ignoredRoles.includes(r))) return { eligible: false, reason: 'ignored_role' };
  if (cfg.voiceIgnoreAfk && opts.isAfk) return { eligible: false, reason: 'afk_channel' };
  if (cfg.voiceIgnoreMuted && opts.selfMute) return { eligible: false, reason: 'self_muted' };
  if (cfg.voiceIgnoreDeafened && opts.selfDeaf) return { eligible: false, reason: 'self_deafened' };
  if (opts.memberCount < cfg.voiceMinMembers) return { eligible: false, reason: 'insufficient_members' };
  return { eligible: true };
}

// ── CORE XP AWARD ENGINE (IDEMPOTENT) ─────────────────────────────────────────

export function awardXp2(
  store: Store,
  opts: {
    guildId: string;
    userId: string;
    amount: number;
    source: XpHistoryEntry2['source'];
    channelId?: string;
    roleIds?: string[];
    eventId?: string;
    actorId?: string;
    reason?: string;
    bypassCaps?: boolean;
    now?: number;
  }
) {
  const now = opts.now ?? Date.now();
  const cfg = getLevelCfg2(store, opts.guildId);
  const w = wallet(store, opts.guildId, opts.userId);
  const prog = getMemberProg2(store, opts.guildId, opts.userId);

  if (opts.eventId && prog.recentEventIds.includes(opts.eventId)) {
    const curP = progressForXp(cfg, w.xp);
    return {
      awarded: 0,
      duplicate: true,
      capped: false,
      oldLevel: curP.level,
      newLevel: curP.level,
      leveledUp: false,
      newXp: w.xp,
      coinsAwarded: 0,
      rewardRoles: [] as string[],
      rewardBadges: [] as string[],
    };
  }

  // Compute multiplier for positive non-admin gains
  let mult = 1;
  if (opts.amount > 0 && opts.source !== 'admin') {
    if (opts.channelId && cfg.channelMultipliers[opts.channelId]) {
      mult *= cfg.channelMultipliers[opts.channelId];
    }
    if (opts.roleIds?.length) {
      let bestRoleMult = 1;
      for (const r of opts.roleIds) {
        if (cfg.roleMultipliers[r] && cfg.roleMultipliers[r] > bestRoleMult) {
          bestRoleMult = cfg.roleMultipliers[r];
        }
      }
      mult *= bestRoleMult;
    }
    if (prog.prestige > 0 && cfg.prestigeMultiplierBonus > 0) {
      mult *= 1 + Math.min(2, prog.prestige * cfg.prestigeMultiplierBonus);
    }
    const activeSeason = listSeasons2(store, opts.guildId).find((s) => s.status === 'active');
    if (activeSeason && activeSeason.xpMultiplier > 0) {
      mult *= activeSeason.xpMultiplier;
    }
  }

  let delta = opts.source === 'admin' ? Math.round(opts.amount) : Math.round(opts.amount * mult);
  let capped = false;

  // Daily / weekly XP caps for non-admin gains
  const today = dayKey(now);
  const wk = weekKey(now);
  if (prog.dailyXpDay !== today) {
    prog.dailyXpDay = today;
    prog.dailyXp = 0;
  }
  if (prog.weeklyXpKey !== wk) {
    prog.weeklyXpKey = wk;
    prog.weeklyXp = 0;
  }

  if (delta > 0 && !opts.bypassCaps && opts.source !== 'admin') {
    if (cfg.dailyXpCap > 0) {
      const rem = Math.max(0, cfg.dailyXpCap - prog.dailyXp);
      if (delta > rem) {
        delta = rem;
        capped = true;
      }
    }
    if (cfg.weeklyXpCap > 0) {
      const rem = Math.max(0, cfg.weeklyXpCap - prog.weeklyXp);
      if (delta > rem) {
        delta = rem;
        capped = true;
      }
    }
  }

  const beforeP = progressForXp(cfg, w.xp);
  const nextXp = Math.max(0, w.xp + delta);
  const actualDelta = nextXp - w.xp;
  w.xp = nextXp;
  saveWallet(store, opts.guildId, opts.userId, w);

  if (actualDelta > 0) {
    prog.dailyXp += actualDelta;
    prog.weeklyXp += actualDelta;
    prog.totalLifetimeXp = Math.max(prog.totalLifetimeXp + actualDelta, w.xp);
    if (opts.source === 'text' || opts.source === 'voice') {
      recordXp(store, opts.guildId, opts.userId, actualDelta, opts.source as Source, now);
    }
    // Contribute to active season if any
    const seasons = listSeasons2(store, opts.guildId);
    const active = seasons.find((s) => s.status === 'active');
    if (active) {
      active.scores[opts.userId] = (active.scores[opts.userId] ?? 0) + actualDelta;
      store.set('seasons2', opts.guildId, seasons);
    }
  }

  if (opts.eventId) {
    prog.recentEventIds.push(opts.eventId);
    if (prog.recentEventIds.length > 100) prog.recentEventIds.shift();
  }

  const afterP = progressForXp(cfg, w.xp);
  const leveledUp = afterP.level > beforeP.level;

  let coinsAwarded = 0;
  const rewardRoles: string[] = [];
  const rewardBadges: string[] = [];

  if (leveledUp) {
    for (let lv = beforeP.level + 1; lv <= afterP.level; lv++) {
      const r = cfg.rewards.find((x) => x.level === lv);
      if (!r) continue;
      if (r.roleId) rewardRoles.push(r.roleId);
      if (!prog.claimedLevels.includes(lv)) {
        prog.claimedLevels.push(lv);
        if (r.coins && r.coins > 0) {
          grantNebulaCoins(store, opts.guildId, opts.userId, r.coins, 'level_reward', `Level ${lv} reward`, undefined, now);
          coinsAwarded += r.coins;
        }
        if (r.badge && !prog.badges.includes(r.badge)) {
          prog.badges.push(r.badge);
          rewardBadges.push(r.badge);
        }
      }
    }
  }

  saveMemberProg2(store, opts.guildId, opts.userId, prog);

  if (actualDelta !== 0) {
    appendXpHistory(store, opts.guildId, {
      userId: opts.userId,
      delta: actualDelta,
      source: opts.source,
      levelBefore: beforeP.level,
      levelAfter: afterP.level,
      reason: opts.reason,
      actorId: opts.actorId,
      at: now,
    });
  }

  return {
    awarded: actualDelta,
    duplicate: false,
    capped,
    oldLevel: beforeP.level,
    newLevel: afterP.level,
    leveledUp,
    newXp: w.xp,
    coinsAwarded,
    rewardRoles,
    rewardBadges,
  };
}

// ── PRESTIGE ──────────────────────────────────────────────────────────────────

export function performPrestige2(
  store: Store,
  guildId: string,
  userId: string,
  actorId?: string,
  now = Date.now()
): { ok: true; prestige: number; bonusCoins: number } | { ok: false; error: string } {
  const cfg = getLevelCfg2(store, guildId);
  if (!cfg.prestigeEnabled) return { ok: false, error: 'Prestige is disabled on this server.' };
  const w = wallet(store, guildId, userId);
  const p = progressForXp(cfg, w.xp);
  if (p.level < cfg.prestigeMinLevel) {
    return { ok: false, error: `Requires Level ${cfg.prestigeMinLevel} to prestige (currently Level ${p.level}).` };
  }

  const prog = getMemberProg2(store, guildId, userId);
  prog.prestige += 1;
  prog.totalLifetimeXp = Math.max(prog.totalLifetimeXp, w.xp);
  const badge = `Prestige ${prog.prestige}`;
  if (!prog.badges.includes(badge)) prog.badges.push(badge);

  w.xp = 0;
  saveWallet(store, guildId, userId, w);
  saveMemberProg2(store, guildId, userId, prog);

  if (cfg.prestigeBonusCoins > 0) {
    grantNebulaCoins(store, guildId, userId, cfg.prestigeBonusCoins, 'prestige_reward', `Prestige tier ${prog.prestige} reward`, actorId, now);
  }
  appendXpHistory(store, guildId, {
    userId,
    delta: -p.xp,
    source: 'prestige',
    levelBefore: p.level,
    levelAfter: 0,
    reason: `Ascended to Prestige ${prog.prestige}`,
    actorId: actorId ?? userId,
    at: now,
  });

  audit(store, null, {
    guildId,
    userId: actorId ?? userId,
    targetId: userId,
    feature: 'economy.prestige',
    phase: 'ok',
    detail: `Member ${userId} ascended to Prestige ${prog.prestige} (+${cfg.prestigeBonusCoins} NC)`,
  });

  return { ok: true, prestige: prog.prestige, bonusCoins: cfg.prestigeBonusCoins };
}

// ── NEBULA COINS ECONOMY ──────────────────────────────────────────────────────

export function claimPeriodicReward(
  store: Store,
  guildId: string,
  userId: string,
  period: 'daily' | 'weekly' | 'monthly',
  now = Date.now()
): { ok: true; amount: number; streak?: number; balance: number; txId: string } | { ok: false; error: string; retryInMs?: number } {
  const econ = getEconomyCfg2(store, guildId);
  if (!econ.enabled) return { ok: false, error: 'Nebula Coins economy is disabled.' };

  const w = wallet(store, guildId, userId);
  const prog = getMemberProg2(store, guildId, userId);

  const HOUR = 3_600_000;
  const DAY = 86_400_000;

  if (period === 'daily') {
    const left = w.lastDaily + 24 * HOUR - now;
    if (left > 0) return { ok: false, error: `Daily reward already claimed. Come back in ${Math.ceil(left / HOUR)}h.`, retryInMs: left };
    const withinStreak = w.lastDaily > 0 && now - w.lastDaily <= 48 * HOUR;
    prog.dailyStreak = withinStreak ? prog.dailyStreak + 1 : 1;
    const bonus = Math.min(prog.dailyStreak - 1, 14) * econ.dailyStreakBonus;
    const total = econ.dailyAmount + bonus;
    w.lastDaily = now;
    saveWallet(store, guildId, userId, w);
    saveMemberProg2(store, guildId, userId, prog);
    const tx = grantNebulaCoins(store, guildId, userId, total, 'daily', `Daily claim (streak ${prog.dailyStreak})`, userId, now);
    return { ok: true, amount: total, streak: prog.dailyStreak, balance: wallet(store, guildId, userId).coins, txId: tx?.txId ?? '' };
  }

  if (period === 'weekly') {
    const left = prog.lastWeeklyClaim + 7 * DAY - now;
    if (left > 0) return { ok: false, error: `Weekly reward already claimed. Try again in ${Math.ceil(left / DAY)}d.`, retryInMs: left };
    prog.lastWeeklyClaim = now;
    saveMemberProg2(store, guildId, userId, prog);
    const tx = grantNebulaCoins(store, guildId, userId, econ.weeklyAmount, 'weekly', 'Weekly Nebula Coins claim', userId, now);
    return { ok: true, amount: econ.weeklyAmount, balance: wallet(store, guildId, userId).coins, txId: tx?.txId ?? '' };
  }

  const left = prog.lastMonthlyClaim + 30 * DAY - now;
  if (left > 0) return { ok: false, error: `Monthly reward already claimed. Try again in ${Math.ceil(left / DAY)}d.`, retryInMs: left };
  prog.lastMonthlyClaim = now;
  saveMemberProg2(store, guildId, userId, prog);
  const tx = grantNebulaCoins(store, guildId, userId, econ.monthlyAmount, 'monthly', 'Monthly Nebula Coins claim', userId, now);
  return { ok: true, amount: econ.monthlyAmount, balance: wallet(store, guildId, userId).coins, txId: tx?.txId ?? '' };
}

export function transferCoins(
  store: Store,
  guildId: string,
  fromId: string,
  toId: string,
  amountRaw: number,
  note?: string,
  now = Date.now()
): { ok: true; gross: number; tax: number; net: number; senderBalance: number; recipientBalance: number; txId: string } | { ok: false; error: string } {
  const econ = getEconomyCfg2(store, guildId);
  if (!econ.enabled || !econ.transferEnabled) return { ok: false, error: 'Transfers are currently disabled.' };
  if (fromId === toId) return { ok: false, error: 'You cannot transfer Nebula Coins to yourself.' };

  const amount = Math.floor(Number(amountRaw));
  if (!Number.isInteger(amount) || amount < econ.transferMin) {
    return { ok: false, error: `Minimum transfer amount is ${econ.transferMin} ${econ.currencySymbol}.` };
  }
  if (amount > econ.transferMax) {
    return { ok: false, error: `Maximum transfer amount is ${econ.transferMax.toLocaleString()} ${econ.currencySymbol}.` };
  }

  const senderProg = getMemberProg2(store, guildId, fromId);
  if (econ.transferCooldownSec > 0 && now - senderProg.lastTransferAt < econ.transferCooldownSec * 1000) {
    const wait = Math.ceil((econ.transferCooldownSec * 1000 - (now - senderProg.lastTransferAt)) / 1000);
    return { ok: false, error: `Transfer cooldown active. Please wait ${wait}s.` };
  }

  const sender = wallet(store, guildId, fromId);
  if (sender.coins < amount) {
    return { ok: false, error: `Insufficient balance (${sender.coins.toLocaleString()} ${econ.currencySymbol}).` };
  }

  const tax = Math.floor((amount * econ.transferTaxPct) / 100);
  const net = amount - tax;
  const recipient = wallet(store, guildId, toId);
  if (recipient.coins + net > econ.maxBalance) {
    return { ok: false, error: 'Recipient wallet would exceed maximum balance limit.' };
  }

  sender.coins -= amount;
  recipient.coins += net;
  senderProg.lastTransferAt = now;
  saveWallet(store, guildId, fromId, sender);
  saveWallet(store, guildId, toId, recipient);
  saveMemberProg2(store, guildId, fromId, senderProg);

  const cleanNote = String(note ?? '').trim().slice(0, 120);
  const outTx = appendLedger(store, {
    guildId,
    userId: fromId,
    counterpartyId: toId,
    type: 'transfer_out',
    amount: -amount,
    balanceAfter: sender.coins,
    note: cleanNote || `Transfer to ${toId}${tax > 0 ? ` (tax ${tax})` : ''}`,
    actorId: fromId,
    at: now,
  });
  appendLedger(store, {
    guildId,
    userId: toId,
    counterpartyId: fromId,
    type: 'transfer_in',
    amount: net,
    balanceAfter: recipient.coins,
    note: cleanNote || `Transfer from ${fromId}`,
    actorId: fromId,
    at: now,
  });

  return {
    ok: true,
    gross: amount,
    tax,
    net,
    senderBalance: sender.coins,
    recipientBalance: recipient.coins,
    txId: outTx.txId,
  };
}

export function adminAdjustBalance(
  store: Store,
  guildId: string,
  actorId: string,
  userId: string,
  deltaRaw: number,
  reasonRaw: string,
  now = Date.now()
): { ok: true; balance: number; txId: string } | { ok: false; error: string } {
  const delta = Math.floor(Number(deltaRaw));
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000_000) {
    return { ok: false, error: 'Adjustment must be a non-zero integer within ±10,000,000.' };
  }
  const reason = String(reasonRaw ?? '').trim().slice(0, 200);
  if (reason.length < 3) return { ok: false, error: 'An audit reason (3+ chars) is required for balance adjustments.' };

  const econ = getEconomyCfg2(store, guildId);
  const w = wallet(store, guildId, userId);
  const nextBal = Math.max(0, Math.min(econ.maxBalance, w.coins + delta));
  const actual = nextBal - w.coins;
  w.coins = nextBal;
  saveWallet(store, guildId, userId, w);

  const tx = appendLedger(store, {
    guildId,
    userId,
    type: 'admin_adjust',
    amount: actual,
    balanceAfter: w.coins,
    note: reason,
    actorId,
    at: now,
  });

  audit(store, null, {
    guildId,
    userId: actorId,
    targetId: userId,
    feature: 'economy.admin_adjust',
    phase: 'ok',
    detail: `Adjusted ${userId} balance by ${actual >= 0 ? `+${actual}` : actual} NC (${reason})`,
  });

  return { ok: true, balance: w.coins, txId: tx.txId };
}

// ── SHOP 2.0 & REFUNDS ────────────────────────────────────────────────────────

export function listShopItems2(store: Store, guildId: string): ShopItem2[] {
  const v2 = store.get<ShopItem2[]>('shop2', guildId) ?? [];
  const legacy = store.get<Record<string, any>>('shop', guildId) ?? {};
  const byName = new Map<string, ShopItem2>();
  for (const it of v2) byName.set(it.name.toLowerCase(), it);
  for (const [name, raw] of Object.entries(legacy)) {
    if (!byName.has(name.toLowerCase())) {
      byName.set(name.toLowerCase(), {
        id: `legacy_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name,
        description: `Legacy ${raw.kind ?? 'cosmetic'} item`,
        price: Math.max(0, Math.floor(Number(raw.price) || 0)),
        category: (['role', 'cosmetic', 'consumable', 'perk', 'badge'] as const).includes(raw.kind) ? raw.kind : 'cosmetic',
        roleId: raw.roleId,
        stock: null,
        enabled: true,
        createdAt: 0,
      });
    }
  }
  return [...byName.values()].sort((a, b) => a.price - b.price);
}

export function upsertShopItem2(
  store: Store,
  guildId: string,
  body: Partial<ShopItem2>
): { ok: true; item: ShopItem2 } | { ok: false; error: string } {
  const name = String(body.name ?? '').trim().slice(0, 48);
  if (name.length < 2) return { ok: false, error: 'Item name must be at least 2 characters.' };
  const price = Math.floor(Number(body.price));
  if (!Number.isInteger(price) || price < 0 || price > 10_000_000) {
    return { ok: false, error: 'Price must be an integer between 0 and 10,000,000.' };
  }
  const category = (['role', 'cosmetic', 'consumable', 'perk', 'badge'] as const).includes(body.category as any)
    ? (body.category as ShopItem2['category'])
    : 'cosmetic';
  if (category === 'role' && !String(body.roleId ?? '').trim()) {
    return { ok: false, error: 'Role items require a valid roleId.' };
  }

  const list = listShopItems2(store, guildId);
  const idx = list.findIndex((i) => (body.id && i.id === body.id) || i.name.toLowerCase() === name.toLowerCase());
  const item: ShopItem2 = {
    id: idx >= 0 ? list[idx].id : `item_${randomUUID().slice(0, 8)}`,
    name,
    description: String(body.description ?? '').trim().slice(0, 180) || `${category} reward`,
    price,
    category,
    roleId: body.roleId ? String(body.roleId).trim() : undefined,
    stock: body.stock === null || body.stock === undefined || body.stock === ('' as any) ? null : Math.max(0, Math.floor(Number(body.stock))),
    enabled: body.enabled !== undefined ? !!body.enabled : true,
    createdAt: idx >= 0 ? list[idx].createdAt || Date.now() : Date.now(),
  };

  if (idx >= 0) list[idx] = item;
  else {
    if (list.length >= 100) return { ok: false, error: 'Shop limit reached (100 items max).' };
    list.push(item);
  }
  store.set('shop2', guildId, list);

  // Sync legacy shop map for Discord /shop commands
  const legacy = store.get<Record<string, any>>('shop', guildId) ?? {};
  legacy[item.name] = { price: item.price, kind: item.category, ...(item.roleId ? { roleId: item.roleId } : {}) };
  store.set('shop', guildId, legacy);

  return { ok: true, item };
}

export function deleteShopItem2(store: Store, guildId: string, itemId: string): boolean {
  const list = listShopItems2(store, guildId);
  const target = list.find((i) => i.id === itemId || i.name === itemId);
  if (!target) return false;
  const next = list.filter((i) => i.id !== target.id);
  store.set('shop2', guildId, next);
  const legacy = store.get<Record<string, any>>('shop', guildId) ?? {};
  delete legacy[target.name];
  store.set('shop', guildId, legacy);
  return true;
}

export function buyShopItem2(
  store: Store,
  guildId: string,
  userId: string,
  itemIdOrName: string,
  qtyRaw = 1,
  now = Date.now()
): { ok: true; purchase: ShopPurchase2; balance: number } | { ok: false; error: string } {
  const list = listShopItems2(store, guildId);
  const item = list.find((i) => i.id === itemIdOrName || i.name.toLowerCase() === itemIdOrName.toLowerCase());
  if (!item || !item.enabled) return { ok: false, error: 'Shop item not found or unavailable.' };

  const qty = Math.max(1, Math.min(25, Math.floor(Number(qtyRaw) || 1)));
  if (item.stock !== null && item.stock < qty) return { ok: false, error: `Only ${item.stock} remaining in stock.` };

  const cost = item.price * qty;
  const w = wallet(store, guildId, userId);
  if (w.coins < cost) return { ok: false, error: `Insufficient balance (need ${cost.toLocaleString()} NC, have ${w.coins.toLocaleString()} NC).` };

  w.coins -= cost;
  w.items[item.name] = (w.items[item.name] ?? 0) + qty;
  saveWallet(store, guildId, userId, w);

  if (item.stock !== null) {
    item.stock -= qty;
    store.set('shop2', guildId, list);
  }

  const purchase: ShopPurchase2 = {
    purchaseId: `pur_${Date.now().toString(36)}_${randomUUID().slice(0, 5)}`,
    guildId,
    userId,
    itemId: item.id,
    itemName: item.name,
    price: cost,
    qty,
    refunded: false,
    at: now,
  };
  store.upd<ShopPurchase2[]>('purchases2', guildId, () => [], (arr) => {
    arr.unshift(purchase);
    if (arr.length > 300) arr.length = 300;
  });

  appendLedger(store, {
    guildId,
    userId,
    type: 'shop_buy',
    amount: -cost,
    balanceAfter: w.coins,
    note: `Purchased ${qty}× ${item.name}`,
    actorId: userId,
    at: now,
  });

  return { ok: true, purchase, balance: w.coins };
}

export function listShopPurchases2(store: Store, guildId: string, userId?: string, limit = 80): ShopPurchase2[] {
  let list = store.get<ShopPurchase2[]>('purchases2', guildId) ?? [];
  if (userId) list = list.filter((p) => p.userId === userId);
  return list.slice(0, Math.max(1, Math.min(200, limit)));
}

export function refundPurchase2(
  store: Store,
  guildId: string,
  actorId: string,
  purchaseId: string,
  reason?: string,
  now = Date.now()
): { ok: true; purchase: ShopPurchase2; balance: number } | { ok: false; error: string } {
  const list = store.get<ShopPurchase2[]>('purchases2', guildId) ?? [];
  const p = list.find((x) => x.purchaseId === purchaseId);
  if (!p) return { ok: false, error: 'Purchase record not found.' };
  if (p.refunded) return { ok: false, error: 'Purchase has already been refunded.' };

  p.refunded = true;
  p.refundedBy = actorId;
  p.refundedAt = now;
  store.set('purchases2', guildId, list);

  const w = wallet(store, guildId, p.userId);
  if (w.items[p.itemName] > 0) {
    w.items[p.itemName] = Math.max(0, w.items[p.itemName] - p.qty);
  }
  saveWallet(store, guildId, p.userId, w);

  grantNebulaCoins(
    store,
    guildId,
    p.userId,
    p.price,
    'shop_refund',
    `Refunded ${p.itemName}${reason ? ` (${String(reason).slice(0, 80)})` : ''}`,
    actorId,
    now
  );

  return { ok: true, purchase: p, balance: wallet(store, guildId, p.userId).coins };
}

// ── SEASONS & COMPETITIONS ────────────────────────────────────────────────────

export function listSeasons2(store: Store, guildId: string): Season2[] {
  return store.get<Season2[]>('seasons2', guildId) ?? [];
}

export function createSeason2(
  store: Store,
  guildId: string,
  body: Partial<Season2>
): { ok: true; season: Season2 } | { ok: false; error: string } {
  const name = String(body.name ?? '').trim().slice(0, 60);
  if (name.length < 3) return { ok: false, error: 'Season name must be at least 3 characters.' };
  const list = listSeasons2(store, guildId);
  const season: Season2 = {
    id: `sea_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}`,
    name,
    status: 'draft',
    startsAt: Number(body.startsAt) || Date.now(),
    endsAt: body.endsAt ? Number(body.endsAt) : null,
    xpMultiplier: clampFloat(body.xpMultiplier, 0.5, 5, 1),
    coinMultiplier: clampFloat(body.coinMultiplier, 0.5, 5, 1),
    scores: {},
    winners: [],
    createdAt: Date.now(),
  };
  list.unshift(season);
  store.set('seasons2', guildId, list.slice(0, 30));
  return { ok: true, season };
}

export function setSeasonStatus2(
  store: Store,
  guildId: string,
  seasonId: string,
  action: 'start' | 'end',
  actorId = 'system'
): { ok: true; season: Season2 } | { ok: false; error: string } {
  const list = listSeasons2(store, guildId);
  const target = list.find((s) => s.id === seasonId);
  if (!target) return { ok: false, error: 'Season not found.' };

  if (action === 'start') {
    for (const s of list) {
      if (s.id !== target.id && s.status === 'active') s.status = 'ended';
    }
    target.status = 'active';
    target.startsAt = Date.now();
  } else {
    target.status = 'ended';
    target.endsAt = Date.now();
    target.winners = Object.entries(target.scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([userId, xp], i) => ({ userId, xp, rank: i + 1 }));
  }

  store.set('seasons2', guildId, list);
  audit(store, null, {
    guildId,
    userId: actorId,
    feature: 'economy.season',
    phase: 'ok',
    detail: `Season ${target.name} set to ${target.status}`,
  });
  return { ok: true, season: target };
}

// ── LEADERBOARDS & OVERVIEW ───────────────────────────────────────────────────

export function queryLeaderboard2(
  store: Store,
  guildId: string,
  opts: { tab?: 'all' | 'week' | 'month' | 'economy'; mode?: 'all' | 'text' | 'voice'; page?: number; pageSize?: number; includeHidden?: boolean } = {}
) {
  const tab = opts.tab ?? 'all';
  const mode = opts.mode ?? 'all';
  const cfg = getLevelCfg2(store, guildId);

  let rows: { userId: string; xp: number; coins: number; level: number; prestige: number; score: number }[] = [];

  if (tab === 'week' || tab === 'month') {
    const raw = xpBoard(store, guildId, tab, mode);
    rows = raw.map(([userId, score]) => {
      const w = wallet(store, guildId, userId);
      const p = getMemberProg2(store, guildId, userId);
      return { userId, xp: w.xp, coins: w.coins, level: progressForXp(cfg, w.xp).level, prestige: p.prestige, score };
    });
  } else {
    const prefix = `${guildId}:`;
    rows = store
      .entries<Wallet>('wallet', prefix)
      .map(([k, w]) => {
        const userId = k.slice(prefix.length);
        const p = getMemberProg2(store, guildId, userId);
        return {
          userId,
          xp: w.xp ?? 0,
          coins: w.coins ?? 0,
          level: progressForXp(cfg, w.xp ?? 0).level,
          prestige: p.prestige,
          score: tab === 'economy' ? w.coins ?? 0 : w.xp ?? 0,
        };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
  }

  if (!opts.includeHidden) {
    rows = rows.filter((r) => {
      const p = getMemberProg2(store, guildId, r.userId);
      return tab === 'economy' ? !p.hideBalance : !p.hideLeaderboard;
    });
  }

  const pageSize = Math.max(1, Math.min(50, opts.pageSize ?? 20));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, opts.page ?? 1));
  const start = (page - 1) * pageSize;

  return {
    total,
    page,
    pageSize,
    totalPages,
    items: rows.slice(start, start + pageSize).map((r, idx) => ({ ...r, rank: start + idx + 1 })),
  };
}

export function getProgressionOverview2(store: Store, guildId: string, now = Date.now()) {
  const prefix = `${guildId}:`;
  const wallets = store.entries<Wallet>('wallet', prefix);
  let totalXp = 0;
  let totalCoins = 0;
  for (const [, w] of wallets) {
    totalXp += Math.max(0, Number(w?.xp) || 0);
    totalCoins += Math.max(0, Number(w?.coins) || 0);
  }
  const ledger = listLedger2(store, guildId, { limit: 200 });
  const tx24h = ledger.filter((e) => now - e.at <= 86_400_000).length;
  const xpHist = listXpHistory2(store, guildId, undefined, 200);
  const xp24h = xpHist.filter((e) => e.delta > 0 && now - e.at <= 86_400_000).reduce((s, e) => s + e.delta, 0);
  const levelUps24h = xpHist.filter((e) => e.levelAfter > e.levelBefore && now - e.at <= 86_400_000).length;

  const topXp = queryLeaderboard2(store, guildId, { tab: 'all', page: 1, pageSize: 8, includeHidden: true }).items;
  const topCoins = queryLeaderboard2(store, guildId, { tab: 'economy', page: 1, pageSize: 8, includeHidden: true }).items;
  const seasons = listSeasons2(store, guildId);
  const activeSeason = seasons.find((s) => s.status === 'active') ?? null;
  const econ = getEconomyCfg2(store, guildId);

  return {
    membersCount: wallets.length,
    totalXp,
    totalCoins,
    xp24h,
    levelUps24h,
    tx24h,
    currencyName: econ.currencyName,
    currencySymbol: econ.currencySymbol,
    shopItemsCount: listShopItems2(store, guildId).length,
    activeSeason,
    topXp,
    topCoins,
    recentLedger: ledger.slice(0, 10),
    recentXp: xpHist.slice(0, 10),
  };
}

// ── MIGRATION, INTEGRITY & IMPORT/EXPORT ──────────────────────────────────────

export function migrateLegacyProgression(store: Store, guildId: string, actorId = 'system') {
  const prefix = `${guildId}:`;
  const wallets = store.entries<Wallet>('wallet', prefix);
  let migratedUsers = 0;
  let preservedXp = 0;
  let preservedCoins = 0;

  for (const [k, w] of wallets) {
    const userId = k.slice(prefix.length);
    if (!userId || !w) continue;
    preservedXp += Math.max(0, Number(w.xp) || 0);
    preservedCoins += Math.max(0, Number(w.coins) || 0);
    const prog = getMemberProg2(store, guildId, userId);
    prog.totalLifetimeXp = Math.max(prog.totalLifetimeXp, Number(w.xp) || 0);
    saveMemberProg2(store, guildId, userId, prog);
    migratedUsers += 1;
  }

  // Ensure v2 configs materialize from legacy cfg:levels & rewards without overwriting
  const lvlCfg = getLevelCfg2(store, guildId);
  store.set('cfg:levels2', guildId, lvlCfg);
  const econCfg = getEconomyCfg2(store, guildId);
  store.set('cfg:econ2', guildId, econCfg);

  // Materialize legacy shop items into shop2
  const items = listShopItems2(store, guildId);
  store.set('shop2', guildId, items);

  audit(store, null, {
    guildId,
    userId: actorId,
    feature: 'economy.migrate',
    phase: 'ok',
    detail: `Migrated ${migratedUsers} members (${preservedXp} XP, ${preservedCoins} NC preserved, 0 resets)`,
  });

  return {
    ok: true,
    migratedUsers,
    preservedXp,
    preservedCoins,
    migratedShopItems: items.length,
    migratedRewards: lvlCfg.rewards.length,
  };
}

export function runProgressionIntegrityCheck(store: Store, guildId: string) {
  const prefix = `${guildId}:`;
  const wallets = store.entries<Wallet>('wallet', prefix);
  const issues: string[] = [];
  let negativeWallets = 0;
  let orphanProgRecords = 0;

  const walletUsers = new Set<string>();
  for (const [k, w] of wallets) {
    const uid = k.slice(prefix.length);
    walletUsers.add(uid);
    if ((w?.xp ?? 0) < 0 || (w?.coins ?? 0) < 0) {
      negativeWallets += 1;
      issues.push(`User ${uid} has negative balance or XP`);
    }
  }

  for (const [k] of store.entries<MemberProg2>('prog2', prefix)) {
    const uid = k.slice(prefix.length);
    if (!walletUsers.has(uid)) orphanProgRecords += 1;
  }

  const cfg = getLevelCfg2(store, guildId);
  if (cfg.min > cfg.max) issues.push('Level config min XP exceeds max XP.');

  return {
    ok: issues.length === 0,
    checkedAt: Date.now(),
    walletsChecked: wallets.length,
    negativeWallets,
    orphanProgRecords,
    ledgerEntries: listLedger2(store, guildId, { limit: 200 }).length,
    shopItems: listShopItems2(store, guildId).length,
    issues,
  };
}

export function exportProgressionData(store: Store, guildId: string) {
  const prefix = `${guildId}:`;
  const members: Record<string, { wallet: Wallet; prog: MemberProg2 }> = {};
  for (const [k, w] of store.entries<Wallet>('wallet', prefix)) {
    const uid = k.slice(prefix.length);
    members[uid] = { wallet: w, prog: getMemberProg2(store, guildId, uid) };
  }
  return {
    schemaVersion: 2,
    exportedAt: Date.now(),
    guildId,
    levelConfig: getLevelCfg2(store, guildId),
    economyConfig: getEconomyCfg2(store, guildId),
    shopItems: listShopItems2(store, guildId),
    seasons: listSeasons2(store, guildId),
    members,
  };
}

export function importProgressionData(
  store: Store,
  guildId: string,
  payload: any,
  actorId = 'system',
  mode: 'merge' | 'overwrite' = 'merge'
): { ok: true; importedMembers: number; mode: 'merge' | 'overwrite' } | { ok: false; error: string } {
  if (!payload || typeof payload !== 'object' || payload.schemaVersion !== 2) {
    return { ok: false, error: 'Invalid export payload (expected schemaVersion: 2).' };
  }
  if (payload.levelConfig) {
    const r = saveLevelCfg2(store, guildId, payload.levelConfig);
    if (!r.ok) return { ok: false, error: r.error };
  }
  if (payload.economyConfig) {
    const r = saveEconomyCfg2(store, guildId, payload.economyConfig);
    if (!r.ok) return { ok: false, error: r.error };
  }
  if (Array.isArray(payload.shopItems)) {
    for (const item of payload.shopItems.slice(0, 100)) {
      upsertShopItem2(store, guildId, item);
    }
  }

  let importedMembers = 0;
  if (payload.members && typeof payload.members === 'object') {
    for (const [uid, rec] of Object.entries<any>(payload.members)) {
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(uid) || !rec?.wallet) continue;
      const cur = wallet(store, guildId, uid);
      const inXp = Math.max(0, Math.floor(Number(rec.wallet.xp) || 0));
      const inCoins = Math.max(0, Math.floor(Number(rec.wallet.coins) || 0));
      cur.xp = mode === 'overwrite' ? inXp : Math.max(cur.xp, inXp);
      cur.coins = mode === 'overwrite' ? inCoins : Math.max(cur.coins, inCoins);
      if (rec.wallet.bio) cur.bio = String(rec.wallet.bio).slice(0, 150);
      if (rec.wallet.color) cur.color = String(rec.wallet.color).slice(0, 10);
      saveWallet(store, guildId, uid, cur);

      if (rec.prog) {
        const p = getMemberProg2(store, guildId, uid);
        p.prestige = mode === 'overwrite' ? Math.max(0, Math.floor(Number(rec.prog.prestige) || 0)) : Math.max(p.prestige, Math.floor(Number(rec.prog.prestige) || 0));
        if (Array.isArray(rec.prog.badges)) p.badges = [...new Set([...p.badges, ...rec.prog.badges.map(String)])];
        saveMemberProg2(store, guildId, uid, p);
      }
      importedMembers += 1;
    }
  }

  audit(store, null, {
    guildId,
    userId: actorId,
    feature: 'economy.import',
    phase: 'ok',
    detail: `Imported ${importedMembers} member progression records (mode=${mode})`,
  });

  return { ok: true, importedMembers, mode };
}
