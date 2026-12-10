import type { Store } from '../storage/store.ts';
import { ACH, DEFAULT_QUESTS, cfgOf as achCfgOf, type Quest } from '../modules/engage/index.ts';
import {
  CURRENCY_NAME,
  CURRENCY_SYMBOL,
  adminAdjustBalance,
  awardXp2,
  buyShopItem2,
  claimPeriodicReward,
  createSeason2,
  deleteShopItem2,
  exportProgressionData,
  getEconomyCfg2,
  getLevelCfg2,
  getMemberProg2,
  getProgressionOverview2,
  getWalletRecord,
  importProgressionData,
  listLedger2,
  listSeasons2,
  listShopItems2,
  listShopPurchases2,
  listXpHistory2,
  migrateLegacyProgression,
  performPrestige2,
  progressForXp,
  queryLeaderboard2,
  refundPurchase2,
  runProgressionIntegrityCheck,
  saveEconomyCfg2,
  saveLevelCfg2,
  saveMemberProg2,
  setSeasonStatus2,
  transferCoins,
  upsertShopItem2,
  xpRequiredForLevel,
} from '../modules/progression2/index.ts';
import { renderRankCard, rankOf } from '../modules/xpboard.ts';
import {
  TEMPLATES,
  getBannerCfg,
  listWelcomeLogs,
  renderBannerSafe,
  saveBannerCfg,
  type Template,
} from '../modules/welcomebanner/index.ts';
import {
  MOD_COMMAND_KEYS,
  addCaseNote2,
  editCaseReason2,
  getCase2,
  getMemberModHistory2,
  getModConfig2,
  getModerationOverview2,
  getStaffActivityStats2,
  listCases2,
  listScheduledModActions2,
  saveModConfig2,
} from '../modules/moderation2.ts';
import { normalizeWarnConfig, warnCfg } from '../modules/warnings.ts';

export interface Nebula2Deps {
  store: Store;
  client?: any;
}

const VALID_ID = /^[a-zA-Z0-9_-]{1,32}$/;

function guildMeta(d: Nebula2Deps, guildId: string) {
  const g = d.client?.guilds?.cache?.get(guildId);
  if (!g) return { guildName: `Workspace ${guildId}`, channels: [], roles: [] };
  const channels = [...g.channels.cache.values()]
    .filter((c: any) => c.isTextBased?.() || c.isVoiceBased?.())
    .map((c: any) => ({ id: String(c.id), name: String(c.name ?? c.id), type: c.isVoiceBased?.() ? 'voice' : 'text' }))
    .slice(0, 120);
  const roles = [...g.roles.cache.values()]
    .filter((r: any) => r.id !== g.id && !r.managed)
    .sort((a: any, b: any) => b.position - a.position)
    .map((r: any) => ({ id: String(r.id), name: String(r.name), color: r.hexColor ?? '#8B5CF6' }))
    .slice(0, 120);
  return { guildName: String(g.name ?? guildId), channels, roles };
}

function resolveUserLabel(d: Nebula2Deps, guildId: string, userId: string): string {
  const g = d.client?.guilds?.cache?.get(guildId);
  const m = g?.members?.cache?.get(userId);
  return m?.displayName || m?.user?.username || userId;
}

// ── PROGRESSION 2.0 HANDLERS ──────────────────────────────────────────────────

export function prog2Overview(d: Nebula2Deps, guildId: string) {
  const ov = getProgressionOverview2(d.store, guildId);
  const meta = guildMeta(d, guildId);
  return {
    ...ov,
    topXp: ov.topXp.map((r) => ({ ...r, name: resolveUserLabel(d, guildId, r.userId) })),
    topCoins: ov.topCoins.map((r) => ({ ...r, name: resolveUserLabel(d, guildId, r.userId) })),
    ...meta,
  };
}

export function prog2GetConfig(d: Nebula2Deps, guildId: string) {
  const levelConfig = getLevelCfg2(d.store, guildId);
  const curvePreview = Array.from({ length: 12 }, (_, i) => ({
    level: i + 1,
    xpRequired: xpRequiredForLevel(levelConfig, i + 1),
  }));
  return {
    levelConfig,
    economyConfig: getEconomyCfg2(d.store, guildId),
    curvePreview,
    ...guildMeta(d, guildId),
  };
}

export function prog2UpdateConfig(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const res = saveLevelCfg2(d.store, guildId, body ?? {});
  if (!res.ok) return { error: res.error, status: 400 };
  const curvePreview = Array.from({ length: 12 }, (_, i) => ({
    level: i + 1,
    xpRequired: xpRequiredForLevel(res.config, i + 1),
  }));
  return { ok: true, levelConfig: res.config, curvePreview };
}

export function prog2Leaderboards(d: Nebula2Deps, guildId: string, query: any) {
  const tab = (['all', 'week', 'month', 'economy'] as const).includes(query?.tab) ? query.tab : 'all';
  const mode = (['all', 'text', 'voice'] as const).includes(query?.mode) ? query.mode : 'all';
  const page = Math.max(1, Number(query?.page) || 1);
  const pageSize = Math.max(1, Math.min(50, Number(query?.pageSize) || 20));
  const res = queryLeaderboard2(d.store, guildId, { tab, mode, page, pageSize, includeHidden: query?.includeHidden === 'true' });
  const econ = getEconomyCfg2(d.store, guildId);
  return {
    ...res,
    tab,
    mode,
    currencySymbol: econ.currencySymbol,
    items: res.items.map((r) => ({ ...r, name: resolveUserLabel(d, guildId, r.userId) })),
  };
}

export function prog2MemberProfile(d: Nebula2Deps, guildId: string, userId: string) {
  if (!VALID_ID.test(userId)) return { error: 'Invalid user ID.', status: 400 };
  const cfg = getLevelCfg2(d.store, guildId);
  const econ = getEconomyCfg2(d.store, guildId);
  const wallet = getWalletRecord(d.store, guildId, userId);
  const prog = getMemberProg2(d.store, guildId, userId);
  const p = progressForXp(cfg, wallet.xp);
  const rank = rankOf(d.store, guildId, userId);
  const xpHistory = listXpHistory2(d.store, guildId, userId, 30);
  const ledger = listLedger2(d.store, guildId, { userId, limit: 30 });
  return {
    userId,
    name: resolveUserLabel(d, guildId, userId),
    rank,
    wallet,
    prog,
    progress: p,
    currencyName: econ.currencyName,
    currencySymbol: econ.currencySymbol,
    xpHistory,
    ledger,
  };
}

export function prog2AdjustXp(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const userId = String(body?.userId ?? '').trim();
  const delta = Number(body?.delta);
  const reason = String(body?.reason ?? '').trim();
  if (!VALID_ID.test(userId)) return { error: 'Valid target user ID is required.', status: 400 };
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000_000) {
    return { error: 'XP delta must be a non-zero integer within ±10,000,000.', status: 400 };
  }
  if (reason.length < 3) return { error: 'An audit reason (3+ chars) is required for XP adjustments.', status: 400 };
  const res = awardXp2(d.store, {
    guildId,
    userId,
    amount: delta,
    source: 'admin',
    actorId,
    reason,
    bypassCaps: true,
  });
  return { ok: true, result: res };
}

export function prog2PrestigeMember(d: Nebula2Deps, guildId: string, userId: string, actorId: string) {
  if (!VALID_ID.test(userId)) return { error: 'Invalid user ID.', status: 400 };
  const res = performPrestige2(d.store, guildId, userId, actorId);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2GetEconomy(d: Nebula2Deps, guildId: string) {
  const config = getEconomyCfg2(d.store, guildId);
  const ov = getProgressionOverview2(d.store, guildId);
  const ledger = listLedger2(d.store, guildId, { limit: 100 });
  const topHolders = queryLeaderboard2(d.store, guildId, { tab: 'economy', page: 1, pageSize: 15, includeHidden: true }).items.map((r) => ({
    ...r,
    name: resolveUserLabel(d, guildId, r.userId),
  }));
  return {
    config,
    circulation: ov.totalCoins,
    activeWallets: ov.membersCount,
    tx24h: ov.tx24h,
    topHolders,
    ledger,
  };
}

export function prog2UpdateEconomy(d: Nebula2Deps, guildId: string, body: any) {
  const res = saveEconomyCfg2(d.store, guildId, body ?? {});
  if (!res.ok) return { error: res.error, status: 400 };
  return { ok: true, config: res.config };
}

export function prog2AdjustBalance(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const userId = String(body?.userId ?? '').trim();
  if (!VALID_ID.test(userId)) return { error: 'Valid target user ID is required.', status: 400 };
  const res = adminAdjustBalance(d.store, guildId, actorId, userId, Number(body?.delta), String(body?.reason ?? ''));
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2Transfer(d: Nebula2Deps, guildId: string, body: any) {
  const fromId = String(body?.fromId ?? '').trim();
  const toId = String(body?.toId ?? '').trim();
  if (!VALID_ID.test(fromId) || !VALID_ID.test(toId)) return { error: 'Valid sender and recipient IDs are required.', status: 400 };
  const res = transferCoins(d.store, guildId, fromId, toId, Number(body?.amount), body?.note);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2ClaimTest(d: Nebula2Deps, guildId: string, body: any) {
  const userId = String(body?.userId ?? '').trim();
  const period = (['daily', 'weekly', 'monthly'] as const).includes(body?.period) ? body.period : 'daily';
  if (!VALID_ID.test(userId)) return { error: 'Valid user ID is required.', status: 400 };
  const res = claimPeriodicReward(d.store, guildId, userId, period);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2GetLedger(d: Nebula2Deps, guildId: string, query: any) {
  const items = listLedger2(d.store, guildId, {
    userId: query?.userId ? String(query.userId).trim() : undefined,
    type: query?.type ? String(query.type).trim() : undefined,
    limit: Number(query?.limit) || 100,
  });
  return { items, currencyName: CURRENCY_NAME, currencySymbol: CURRENCY_SYMBOL };
}

export function prog2GetShop(d: Nebula2Deps, guildId: string) {
  return {
    items: listShopItems2(d.store, guildId),
    purchases: listShopPurchases2(d.store, guildId, undefined, 80),
    currencySymbol: getEconomyCfg2(d.store, guildId).currencySymbol,
    ...guildMeta(d, guildId),
  };
}

export function prog2UpsertShopItem(d: Nebula2Deps, guildId: string, body: any) {
  const res = upsertShopItem2(d.store, guildId, body ?? {});
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2DeleteShopItem(d: Nebula2Deps, guildId: string, itemId: string) {
  const ok = deleteShopItem2(d.store, guildId, itemId);
  if (!ok) return { error: 'Shop item not found.', status: 404 };
  return { ok: true };
}

export function prog2BuyShopItem(d: Nebula2Deps, guildId: string, body: any) {
  const userId = String(body?.userId ?? '').trim();
  const itemId = String(body?.itemId ?? '').trim();
  if (!VALID_ID.test(userId) || !itemId) return { error: 'User ID and item are required.', status: 400 };
  const res = buyShopItem2(d.store, guildId, userId, itemId);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2RefundPurchase(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const purchaseId = String(body?.purchaseId ?? '').trim();
  if (!purchaseId) return { error: 'Purchase ID is required.', status: 400 };
  const res = refundPurchase2(d.store, guildId, actorId, purchaseId, body?.reason);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2GetEngage(d: Nebula2Deps, guildId: string) {
  const cfg = achCfgOf(d.store, guildId);
  const achievements = ACH.map((a) => ({
    ...a,
    enabled: !cfg.off.includes(a.key),
    points: cfg.points[a.key] ?? a.points,
    coins: cfg.coins?.[a.key] ?? a.coins ?? 0,
    roleId: cfg.roles[a.key] ?? '',
  }));
  const defaultQuests = DEFAULT_QUESTS.map((q) => ({ ...q, enabled: !cfg.offQuests.includes(q.id), isDefault: true }));
  const customQuests = (cfg.custom ?? []).map((q) => ({ ...q, enabled: true, isDefault: false }));
  return {
    enabled: cfg.on,
    achievements,
    quests: [...defaultQuests, ...customQuests],
    ...guildMeta(d, guildId),
  };
}

export function prog2UpdateEngage(d: Nebula2Deps, guildId: string, body: any) {
  const cfg = achCfgOf(d.store, guildId);
  if (body?.enabled !== undefined) cfg.on = !!body.enabled;
  if (body?.achievement && typeof body.achievement === 'object') {
    const { key, enabled, points, coins, roleId } = body.achievement;
    if (ACH.some((a) => a.key === key)) {
      if (enabled !== undefined) cfg.off = enabled ? cfg.off.filter((k) => k !== key) : [...new Set([...cfg.off, key])];
      if (points !== undefined) cfg.points[key] = Math.max(0, Math.min(5000, Math.floor(Number(points) || 0)));
      if (coins !== undefined) {
        cfg.coins = { ...(cfg.coins ?? {}), [key]: Math.max(0, Math.min(1_000_000, Math.floor(Number(coins) || 0))) };
      }
      if (roleId !== undefined) {
        if (roleId) cfg.roles[key] = String(roleId).trim();
        else delete cfg.roles[key];
      }
    }
  }
  if (body?.toggleDefaultQuest) {
    const qid = String(body.toggleDefaultQuest.id);
    const on = !!body.toggleDefaultQuest.enabled;
    cfg.offQuests = on ? cfg.offQuests.filter((x) => x !== qid) : [...new Set([...cfg.offQuests, qid])];
  }
  if (body?.createQuest && typeof body.createQuest === 'object') {
    const cq = body.createQuest;
    const name = String(cq.name ?? '').trim().slice(0, 48);
    if (name.length < 3) return { error: 'Quest name must be at least 3 characters.', status: 400 };
    const signal = (['msg', 'event', 'suggest'] as const).includes(cq.signal) ? cq.signal : 'msg';
    const period = (['daily', 'weekly', 'monthly'] as const).includes(cq.period) ? cq.period : 'daily';
    const target = Math.max(1, Math.min(10_000, Math.floor(Number(cq.target) || 5)));
    const points = Math.max(0, Math.min(5000, Math.floor(Number(cq.points) || 15)));
    const coins = Math.max(0, Math.min(1_000_000, Math.floor(Number(cq.coins) || 50)));
    cfg.next += 1;
    const q: Quest = {
      id: `c${cfg.next}`,
      name,
      desc: String(cq.desc ?? `Complete ${target}× ${signal}`).trim().slice(0, 140),
      signal,
      target,
      period,
      points,
      coins,
    };
    cfg.custom = [...(cfg.custom ?? []), q].slice(0, 20);
  }
  if (body?.deleteQuestId) {
    const qid = String(body.deleteQuestId);
    cfg.custom = (cfg.custom ?? []).filter((q) => q.id !== qid);
  }
  d.store.set('cfg:ach', guildId, cfg);
  return { ok: true, state: prog2GetEngage(d, guildId) };
}

export function prog2GetSeasons(d: Nebula2Deps, guildId: string) {
  return { seasons: listSeasons2(d.store, guildId) };
}

export function prog2CreateSeason(d: Nebula2Deps, guildId: string, body: any) {
  const res = createSeason2(d.store, guildId, body ?? {});
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2SeasonAction(d: Nebula2Deps, guildId: string, seasonId: string, actorId: string, action: 'start' | 'end') {
  const res = setSeasonStatus2(d.store, guildId, seasonId, action, actorId);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

export function prog2GetWelcome(d: Nebula2Deps, guildId: string) {
  return {
    config: getBannerCfg(d.store, guildId),
    templates: Object.entries(TEMPLATES).map(([id, v]) => ({ id, label: v.label, bg: v.bg, accent: v.glow })),
    logs: listWelcomeLogs(d.store, guildId, 40),
    ...guildMeta(d, guildId),
  };
}

export function prog2UpdateWelcome(d: Nebula2Deps, guildId: string, body: any) {
  const res = saveBannerCfg(d.store, guildId, body ?? {});
  if (!res.ok) return { error: res.error, status: 400 };
  return { ok: true, config: res.config };
}

export async function prog2PreviewWelcome(d: Nebula2Deps, guildId: string, body: any) {
  const cur = getBannerCfg(d.store, guildId);
  const merged = { ...cur, ...(body ?? {}) };
  const tpl: Template = merged.template && merged.template in TEMPLATES ? merged.template : cur.template;
  const meta = guildMeta(d, guildId);
  const { buffer, fallbackUsed } = await renderBannerSafe(
    {
      template: tpl,
      server: String(body?.sampleServer || meta.guildName || 'NEBULA Community').slice(0, 64),
      user: String(body?.sampleUser || 'NovaPilot').slice(0, 40),
      count: Math.max(1, Math.min(9_999_999, Math.floor(Number(body?.sampleCount) || 1428))),
      message: String(merged.message ?? cur.message),
      subtitle: merged.subtitle,
      avatar: null,
      layout: merged.layout,
      borderStyle: merged.borderStyle,
      accentColor: merged.accentColor,
      bgFrom: merged.bgFrom,
      bgTo: merged.bgTo,
      backgroundUrl: merged.backgroundUrl,
      showMemberCount: merged.showMemberCount,
      showServerName: merged.showServerName,
      rejoin: !!body?.sampleRejoin,
    },
    merged.fallbackTemplate ?? 'midnight'
  );
  return {
    ok: true,
    fallbackUsed,
    sampleNotice: 'Preview rendered with sample member data',
    imageDataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
  };
}

export async function prog2PreviewRankCard(d: Nebula2Deps, guildId: string, body: any) {
  const cfg = getLevelCfg2(d.store, guildId);
  const econ = getEconomyCfg2(d.store, guildId);
  const sampleXp = Math.max(0, Math.min(50_000_000, Math.floor(Number(body?.sampleXp) || 2680)));
  const p = progressForXp(cfg, sampleXp);
  const buf = await renderRankCard({
    user: { username: String(body?.sampleUser || 'NovaPilot').slice(0, 32) },
    xp: sampleXp,
    rank: Math.max(1, Math.floor(Number(body?.sampleRank) || 4)),
    color: String(body?.accent ?? cfg.brandColor ?? '#8B5CF6'),
    theme: body?.theme ?? 'nebula',
    progressStyle: body?.progressStyle ?? 'gradient',
    frame: body?.frame ?? 'violet',
    prestige: Math.max(0, Math.floor(Number(body?.samplePrestige) || 2)),
    coins: Math.max(0, Math.floor(Number(body?.sampleCoins) || 4850)),
    currencySymbol: econ.currencySymbol,
    bio: String(body?.sampleBio ?? 'Building communities with NEBULA 2.0').slice(0, 120),
    customProgress: p,
    showCoins: body?.showCoins !== false,
    showPrestige: body?.showPrestige !== false,
    showBio: body?.showBio !== false,
  });
  return {
    ok: true,
    sampleNotice: 'Preview rendered with sample member data',
    imageDataUrl: `data:image/png;base64,${buf.toString('base64')}`,
  };
}

export function prog2SaveMemberRankCard(d: Nebula2Deps, guildId: string, userId: string, body: any) {
  if (!VALID_ID.test(userId)) return { error: 'Valid user ID required.', status: 400 };
  const prog = getMemberProg2(d.store, guildId, userId);
  const validThemes = ['nebula', 'midnight', 'aurora', 'cyber', 'obsidian', 'minimal'];
  const validBars = ['gradient', 'solid', 'segmented'];
  const validFrames = ['none', 'violet', 'cyan', 'gold', 'emerald'];
  if (body?.theme && validThemes.includes(body.theme)) prog.rankCard.theme = body.theme;
  if (body?.progressStyle && validBars.includes(body.progressStyle)) prog.rankCard.progressStyle = body.progressStyle;
  if (body?.frame && validFrames.includes(body.frame)) prog.rankCard.frame = body.frame;
  if (body?.accent && /^#?[0-9a-fA-F]{6}$/.test(body.accent)) prog.rankCard.accent = body.accent.startsWith('#') ? body.accent.toUpperCase() : `#${body.accent.toUpperCase()}`;
  if (body?.showCoins !== undefined) prog.rankCard.showCoins = !!body.showCoins;
  if (body?.showPrestige !== undefined) prog.rankCard.showPrestige = !!body.showPrestige;
  if (body?.showBio !== undefined) prog.rankCard.showBio = !!body.showBio;
  saveMemberProg2(d.store, guildId, userId, prog);
  return { ok: true, rankCard: prog.rankCard };
}

export function prog2Integrity(d: Nebula2Deps, guildId: string) {
  return runProgressionIntegrityCheck(d.store, guildId);
}

export function prog2Migrate(d: Nebula2Deps, guildId: string, actorId: string) {
  return migrateLegacyProgression(d.store, guildId, actorId);
}

export function prog2Export(d: Nebula2Deps, guildId: string) {
  return exportProgressionData(d.store, guildId);
}

export function prog2Import(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const mode = body?.mode === 'overwrite' ? 'overwrite' : 'merge';
  const payload = body?.payload ?? body;
  const res = importProgressionData(d.store, guildId, payload, actorId, mode);
  if (!res.ok) return { error: res.error, status: 400 };
  return res;
}

// ── MODERATION 2.0 HANDLERS ───────────────────────────────────────────────────

export function mod2Overview(d: Nebula2Deps, guildId: string) {
  const ov = getModerationOverview2(d.store, guildId);
  return {
    ...ov,
    commandKeys: MOD_COMMAND_KEYS,
    topModerators: ov.topModerators.map((s) => ({ ...s, name: resolveUserLabel(d, guildId, s.modId) })),
    recentCases: ov.recentCases.map((c) => ({
      ...c,
      targetName: resolveUserLabel(d, guildId, c.target),
      modName: resolveUserLabel(d, guildId, c.mod),
    })),
    ...guildMeta(d, guildId),
  };
}

export function mod2GetConfig(d: Nebula2Deps, guildId: string) {
  return {
    config: getModConfig2(d.store, guildId),
    commandKeys: MOD_COMMAND_KEYS,
    warnConfig: warnCfg(d.store, guildId),
    ...guildMeta(d, guildId),
  };
}

export function mod2UpdateConfig(d: Nebula2Deps, guildId: string, actorId: string, body: any) {
  const res = saveModConfig2(d.store, guildId, body ?? {}, actorId);
  if (!res.ok) return { error: res.error, status: 400 };
  return { ok: true, config: res.config };
}

export function mod2UpdateWarnConfig(d: Nebula2Deps, guildId: string, body: any) {
  const cur = warnCfg(d.store, guildId);
  const res = normalizeWarnConfig({ ...cur, ...(body ?? {}) });
  if (!res.ok) return { error: res.error, status: 400 };
  d.store.set('cfg:warn', guildId, res.config);
  return { ok: true, warnConfig: res.config };
}

export function mod2ListCases(d: Nebula2Deps, guildId: string, query: any) {
  const res = listCases2(d.store, guildId, {
    kind: query?.kind ? String(query.kind) : undefined,
    target: query?.target ? String(query.target) : undefined,
    mod: query?.mod ? String(query.mod) : undefined,
    q: query?.q ? String(query.q) : undefined,
    page: Math.max(1, Number(query?.page) || 1),
    pageSize: Math.max(1, Math.min(50, Number(query?.pageSize) || 20)),
  });
  return {
    ...res,
    items: res.items.map((c) => ({
      ...c,
      targetName: resolveUserLabel(d, guildId, c.target),
      modName: resolveUserLabel(d, guildId, c.mod),
    })),
  };
}

export function mod2GetCase(d: Nebula2Deps, guildId: string, caseNum: number) {
  const c = getCase2(d.store, guildId, caseNum);
  if (!c) return { error: `Case #${caseNum} not found.`, status: 404 };
  return {
    ...c,
    targetName: resolveUserLabel(d, guildId, c.target),
    modName: resolveUserLabel(d, guildId, c.mod),
  };
}

export function mod2EditCaseReason(d: Nebula2Deps, guildId: string, caseNum: number, actorId: string, body: any) {
  const res = editCaseReason2(d.store, guildId, caseNum, actorId, String(body?.reason ?? ''));
  if (!res.ok) return { error: res.error, status: 400 };
  return {
    ok: true,
    caseData: {
      ...res.caseData,
      targetName: resolveUserLabel(d, guildId, res.caseData.target),
      modName: resolveUserLabel(d, guildId, res.caseData.mod),
    },
  };
}

export function mod2AddCaseNote(d: Nebula2Deps, guildId: string, caseNum: number, actorId: string, body: any) {
  const res = addCaseNote2(d.store, guildId, caseNum, actorId, String(body?.text ?? ''));
  if (!res.ok) return { error: res.error, status: 400 };
  return {
    ok: true,
    note: res.note,
    caseData: {
      ...res.caseData,
      targetName: resolveUserLabel(d, guildId, res.caseData.target),
      modName: resolveUserLabel(d, guildId, res.caseData.mod),
    },
  };
}

export function mod2MemberHistory(d: Nebula2Deps, guildId: string, userId: string) {
  if (!VALID_ID.test(userId)) return { error: 'Invalid user ID.', status: 400 };
  const h = getMemberModHistory2(d.store, guildId, userId);
  return {
    ...h,
    name: resolveUserLabel(d, guildId, userId),
    cases: h.cases.map((c) => ({ ...c, modName: resolveUserLabel(d, guildId, c.mod) })),
  };
}

export function mod2StaffStats(d: Nebula2Deps, guildId: string, query: any) {
  const days = Math.max(0, Math.min(365, Math.floor(Number(query?.days ?? 30))));
  const staff = getStaffActivityStats2(d.store, guildId, days).map((s) => ({
    ...s,
    name: resolveUserLabel(d, guildId, s.modId),
  }));
  return { windowDays: days, staff };
}

export function mod2Scheduled(d: Nebula2Deps, guildId: string) {
  const items = listScheduledModActions2(d.store, guildId).map((j) => ({
    ...j,
    targetName: j.targetId ? resolveUserLabel(d, guildId, j.targetId) : undefined,
  }));
  return { items };
}

export function mod2Audit(d: Nebula2Deps, guildId: string) {
  const items = (d.store.get<any[]>('audit', guildId) ?? [])
    .filter((a) => String(a?.feature ?? '').startsWith('mod.') || String(a?.feature ?? '').startsWith('warn.'))
    .slice(0, 100);
  return { items };
}
