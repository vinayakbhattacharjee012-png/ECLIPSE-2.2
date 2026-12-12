import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, type Message } from 'discord.js';
import type { Deps, Handler, Module } from '../core/types.ts';
import { checkRole, isDangerous } from '../core/hierarchy.ts';
import { audit } from '../core/audit.ts';
import { card, eph, levelOf, pick, rnd, saveWallet, wallet, type Wallet } from './util.ts';
import { randomUUID } from 'node:crypto';
import { ECLIPSE_EMOJIS as EM } from '../ui/emojis.ts';
import { board as xpBoard, progress, rankOf, renderRankCard, type Source } from './xpboard.ts';
import {
  CURRENCY_SYMBOL,
  adminAdjustBalance,
  awardXp2,
  checkMessageXpEligibility,
  checkVoiceXpEligibility,
  claimPeriodicReward,
  getEconomyCfg2,
  getLevelCfg2,
  getMemberProg2,
  listLedger2,
  listSeasons2,
  performPrestige2,
  progressForXp,
  refundPurchase2,
  saveLevelCfg2,
  saveMemberProg2,
  transferCoins,
} from './progression2/index.ts';

const coin = (n: number, sym = CURRENCY_SYMBOL) => `🪙 ${n.toLocaleString()} ${sym}`;
const need = (w: Wallet, n: number) => (!Number.isInteger(n) || n < 1 ? 'Amount must be a positive whole number.' : w.coins < n ? `You only have ${coin(w.coins)}.` : null);
const HOUR = 3600_000;

export const SYMS = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];
/** Payout table per mode: [3-of-a-kind multiplier, pair multiplier]. EV < 1 for every mode (see tests). */
export const SLOT_PAY: Record<string, [number, number]> = { safe: [4, 1.5], normal: [8, 1.2], high: [20, 0.5] };
export const slotPayout = (bet: number, reels: string[], mode: string) => {
  const [t, p] = SLOT_PAY[mode] ?? SLOT_PAY.normal, u = new Set(reels).size;
  return Math.floor(bet * (u === 1 ? t : u === 2 ? p : 0));
};

export const H: Record<string, Handler> = {
  async balance(c) {
    const u = c.a.user ?? c.actor.user;
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const prog = getMemberProg2(c.store, c.guild.id, u.id);
    if (u.id !== c.actor.id && prog.hideBalance) {
      return eph(`🔒 **${u.username}** keeps their ${econ.currencyName} balance private.`);
    }
    return { content: `${u.username}: ${coin(wallet(c.store, c.guild.id, u.id).coins, econ.currencySymbol)}`, allowedMentions: { parse: [] } };
  },
  async daily(c) {
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const res = claimPeriodicReward(c.store, c.guild.id, c.actor.id, 'daily');
    if (!res.ok) return `⏳ ${res.error}`;
    return `✅ +${coin(res.amount, econ.currencySymbol)} (streak ${res.streak ?? 1} · balance ${coin(res.balance, econ.currencySymbol)}).`;
  },
  async work(c) {
    const w = wallet(c.store, c.guild.id, c.actor.id), left = w.lastWork + HOUR / 2 - Date.now();
    if (left > 0) return `⏳ Rest ${Math.ceil(left / 60000)}m first.`;
    const pay = 50 + rnd(101); w.coins += pay; w.lastWork = Date.now(); saveWallet(c.store, c.guild.id, c.actor.id, w); return `🛠️ You worked and earned ${coin(pay)}.`;
  },
  async give(c) {
    const to = c.a.user, n = Number(c.a.amount);
    if (to.bot || to.id === c.actor.id) return 'Pick another human.';
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const res = transferCoins(c.store, c.guild.id, c.actor.id, to.id, n);
    if (!res.ok) return res.error;
    return {
      content: `💸 Sent ${coin(res.net, econ.currencySymbol)} to ${to}${res.tax > 0 ? ` (tax: ${coin(res.tax, econ.currencySymbol)})` : ''}.`,
      allowedMentions: { parse: [] },
    };
  },
  async rob(c) {
    const v = c.a.user; if (v.bot || v.id === c.actor.id) return 'Pick another human.';
    const me = wallet(c.store, c.guild.id, c.actor.id), t = wallet(c.store, c.guild.id, v.id);
    if (me.coins < 100) return `You need at least ${EM.community.economy} 100 to risk a robbery.`; if (t.coins < 100) return `Not worth it: target has under ${EM.community.economy} 100.`;
    const win = Math.random() < 0.4;
    if (win) { const n = Math.min(500, Math.max(1, Math.floor(t.coins * (0.1 + Math.random() * 0.2)))); t.coins -= n; me.coins += n; saveWallet(c.store, c.guild.id, v.id, t); saveWallet(c.store, c.guild.id, c.actor.id, me); return { content: `🥷 You stole ${coin(n)} from ${v}!`, allowedMentions: { parse: [] } }; }
    me.coins -= 50; t.coins += 50; saveWallet(c.store, c.guild.id, v.id, t); saveWallet(c.store, c.guild.id, c.actor.id, me); return { content: `🚔 Caught! You paid ${v} a ${coin(50)} fine.`, allowedMentions: { parse: [] } };
  },
  async flip(c) {
    const n = Number(c.a.amount), w = wallet(c.store, c.guild.id, c.actor.id), e = need(w, n); if (e) return e;
    const call = String(c.a.call).toLowerCase(); if (!['heads', 'tails'].includes(call)) return 'Call heads or tails.';
    const res = pick(['heads', 'tails']), won = res === call; w.coins += won ? n : -n; saveWallet(c.store, c.guild.id, c.actor.id, w);
    return `🪙 **${res}** — you ${won ? `won ${coin(n)}` : `lost ${coin(n)}`}. Balance ${coin(w.coins)}.`;
  },
  async slots(c) {
    const n = Number(c.a.amount), w = wallet(c.store, c.guild.id, c.actor.id), e = need(w, n); if (e) return e;
    const mode = String(c.a.mode ?? 'normal'), reels = [pick(SYMS), pick(SYMS), pick(SYMS)], back = slotPayout(n, reels, mode);
    w.coins += back - n; saveWallet(c.store, c.guild.id, c.actor.id, w);
    return `🎰 ${reels.join(' ')} (${mode}) — ${back > n ? `won ${coin(back - n)}` : back === n ? 'broke even' : `lost ${coin(n - back)}`}. Balance ${coin(w.coins)}.`;
  },
  async trade(c) {
    const it = String(c.a.item), price = Number(c.a.price), to = c.a.user; if (to.bot || to.id === c.actor.id) return 'Pick another human.';
    const w = wallet(c.store, c.guild.id, c.actor.id); if (!(w.items[it] > 0)) return `You do not own **${it}**.`; if (!(price >= 0)) return 'Bad price.';
    const id = randomUUID().slice(0, 8); c.store.set('trade', id, { gid: c.guild.id, from: c.actor.id, to: to.id, it, price, exp: Date.now() + 300_000 });
    return {
      content: `${to}, **${c.actor.user.username}** offers **${it}** for ${coin(price)}.`,
      allowedMentions: { users: [to.id] },
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`economy:trade:${id}`).setLabel('Accept').setStyle(ButtonStyle.Success))],
    };
  },
  async top(c) { return board(c, 'coins'); },

  // NEBULA Coins 2.0 subcommands
  async 'economy.weekly'(c) {
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const res = claimPeriodicReward(c.store, c.guild.id, c.actor.id, 'weekly');
    if (!res.ok) return eph(`⏳ ${res.error}`);
    return `✅ Weekly claim: +${coin(res.amount, econ.currencySymbol)} (balance ${coin(res.balance, econ.currencySymbol)}).`;
  },
  async 'economy.monthly'(c) {
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const res = claimPeriodicReward(c.store, c.guild.id, c.actor.id, 'monthly');
    if (!res.ok) return eph(`⏳ ${res.error}`);
    return `✅ Monthly claim: +${coin(res.amount, econ.currencySymbol)} (balance ${coin(res.balance, econ.currencySymbol)}).`;
  },
  async 'economy.transfer'(c) {
    const to = c.a.user;
    if (!to || to.bot || to.id === c.actor.id) return eph('Pick another human member.');
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const res = transferCoins(c.store, c.guild.id, c.actor.id, to.id, Number(c.a.amount), c.a.note);
    if (!res.ok) return eph(`⛔ ${res.error}`);
    return {
      content: `💸 Transferred ${coin(res.net, econ.currencySymbol)} to ${to}${res.tax > 0 ? ` (tax ${coin(res.tax, econ.currencySymbol)})` : ''} · Ref \`${res.txId}\``,
      allowedMentions: { parse: [] },
    };
  },
  async 'economy.wallet'(c) {
    const u = c.a.user ?? c.actor.user;
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const cfg = getLevelCfg2(c.store, c.guild.id);
    const w = wallet(c.store, c.guild.id, u.id);
    const prog = getMemberProg2(c.store, c.guild.id, u.id);
    if (u.id !== c.actor.id && prog.hideBalance) return eph(`🔒 **${u.username}** keeps their wallet private.`);
    const p = progressForXp(cfg, w.xp);
    return {
      embeds: [
        card(
          `💳 ${u.username} — ${econ.currencyName} Wallet`,
          `**Balance:** ${coin(w.coins, econ.currencySymbol)}\n**Level:** ${p.level} (${w.xp.toLocaleString()} XP) · **Prestige:** ${prog.prestige}\n**Daily Streak:** ${prog.dailyStreak} days\n**Badges:** ${prog.badges.join(', ') || 'None'}`,
        ),
      ],
    };
  },
  async 'economy.transactions'(c) {
    const u = c.a.user ?? c.actor.user;
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const rows = listLedger2(c.store, c.guild.id, { userId: u.id, limit: 12 });
    const lines = rows.map((r) => `\`${r.txId}\` **${r.type}** · ${r.amount >= 0 ? `+${r.amount}` : r.amount} ${econ.currencySymbol} · ${r.note}`);
    return { embeds: [card(`📒 ${u.username}'s Ledger`, lines.join('\n') || 'No recorded transactions yet.')] };
  },
  async 'economy.adjust'(c) {
    const u = c.a.user;
    const res = adminAdjustBalance(c.store, c.guild.id, c.actor.id, u.id, Number(c.a.amount), String(c.a.reason ?? ''));
    if (!res.ok) return eph(`⛔ ${res.error}`);
    return eph(`✅ Adjusted <@${u.id}> balance. New balance: ${coin(res.balance)} · Ref \`${res.txId}\``);
  },

  // shop
  async list(c) { const s = c.store.get<any>('shop', c.guild.id) ?? {}; return { embeds: [card('🛒 Shop', Object.entries(s).map(([k, v]: any) => `**${k}** — ${coin(v.price)} (${v.kind})`).join('\n') || 'Empty.')] }; },
  async add(c) {
    const kind = String(c.a.kind ?? 'cosmetic'), s = c.store.get<any>('shop', c.guild.id) ?? {}, name = String(c.a.name).slice(0, 40);
    if (kind === 'role') { const r = c.a.role; if (!r) return 'Role items need a `role`.'; const e = checkRole(c.guild, c.actor, r) ?? (isDangerous(r) ? 'Role has dangerous permissions.' : null); if (e) return `⛔ ${e}`; s[name] = { price: Number(c.a.price), kind, roleId: r.id }; }
    else s[name] = { price: Number(c.a.price), kind };
    if (Object.keys(s).length > 100) return 'Shop is full (100).'; c.store.set('shop', c.guild.id, s); return `✅ Added **${name}**.`;
  },
  async remove(c) { const s = c.store.get<any>('shop', c.guild.id) ?? {}; delete s[String(c.a.name)]; c.store.set('shop', c.guild.id, s); return '✅ Removed (owned copies stay in inventories).'; },
  async buy(c) {
    const s = c.store.get<any>('shop', c.guild.id) ?? {}, it = s[String(c.a.name)], qty = Math.max(1, Number(c.a.qty ?? 1)); if (!it) return 'No such item.';
    const w = wallet(c.store, c.guild.id, c.actor.id), cost = it.price * qty, e = need(w, cost); if (e) return e;
    if (it.kind === 'role') { const r = c.guild.roles.cache.get(it.roleId); if (!r || isDangerous(r) || c.me.roles.highest.position <= r.position) return 'That role can no longer be granted.'; await c.actor.roles.add(r, 'shop'); }
    w.coins -= cost; w.items[String(c.a.name)] = (w.items[String(c.a.name)] ?? 0) + qty; saveWallet(c.store, c.guild.id, c.actor.id, w); return `✅ Bought ${qty}× **${c.a.name}** for ${coin(cost)}.`;
  },
  async 'shop.refund'(c) {
    const res = refundPurchase2(c.store, c.guild.id, c.actor.id, String(c.a.purchase_id ?? ''), c.a.reason);
    if (!res.ok) return eph(`⛔ ${res.error}`);
    return eph(`✅ Refunded purchase \`${res.purchase.purchaseId}\` (+${coin(res.purchase.price)}).`);
  },
  async inventory(c) { const u = c.a.user ?? c.actor.user, w = wallet(c.store, c.guild.id, u.id); return { embeds: [card(`${u.username}'s inventory`, Object.entries(w.items).filter(([, n]) => n > 0).map(([k, n]) => `${k} ×${n}${w.equipped === k ? ' ✅' : ''}`).join('\n') || 'Empty.')] }; },
  async use(c) {
    const w = wallet(c.store, c.guild.id, c.actor.id), name = String(c.a.name), it = (c.store.get<any>('shop', c.guild.id) ?? {})[name];
    if (!(w.items[name] > 0)) return 'You do not own that.'; if (it?.kind !== 'consumable') return 'Only consumables can be used.';
    w.items[name]--; const xp = Math.floor(it.price / 2); w.xp += xp; saveWallet(c.store, c.guild.id, c.actor.id, w); return `🧪 Used **${name}**: +${xp} XP.`;
  },
  async equip(c) { const w = wallet(c.store, c.guild.id, c.actor.id), name = String(c.a.name); if (!(w.items[name] > 0)) return 'You do not own that.'; w.equipped = name; saveWallet(c.store, c.guild.id, c.actor.id, w); return `✅ Equipped **${name}**.`; },

  // levels
  async rank(c) {
    const u = c.a.user ?? c.actor.user;
    const cfg = getLevelCfg2(c.store, c.guild.id);
    const econ = getEconomyCfg2(c.store, c.guild.id);
    const w = wallet(c.store, c.guild.id, u.id);
    const prog = getMemberProg2(c.store, c.guild.id, u.id);
    const p = progressForXp(cfg, w.xp);
    const buf = await renderRankCard({
      user: u,
      xp: w.xp,
      rank: rankOf(c.store, c.guild.id, u.id),
      color: prog.rankCard.accent || w.color || cfg.brandColor,
      theme: prog.rankCard.theme,
      progressStyle: prog.rankCard.progressStyle,
      frame: prog.rankCard.frame,
      prestige: prog.prestige,
      coins: prog.hideBalance && u.id !== c.actor.id ? undefined : w.coins,
      currencySymbol: econ.currencySymbol,
      bio: w.bio,
      customProgress: p,
      showCoins: prog.rankCard.showCoins,
      showPrestige: prog.rankCard.showPrestige,
      showBio: prog.rankCard.showBio,
    });
    return { content: `🏆 ${u.username} · level ${p.level}${prog.prestige > 0 ? ` · Prestige ${prog.prestige}` : ''}`, files: [new AttachmentBuilder(buf, { name: 'rank.png' })] };
  },
  async rewardadd(c) {
    const r = c.a.role, e = checkRole(c.guild, c.actor, r) ?? (isDangerous(r) ? 'Role has dangerous permissions.' : null); if (e) return `⛔ ${e}`;
    const m = c.store.get<any>('rewards', c.guild.id) ?? {}; m[c.a.level] = r.id; c.store.set('rewards', c.guild.id, m); return `✅ Level ${c.a.level} → ${r}.`;
  },
  async rewardremove(c) { const m = c.store.get<any>('rewards', c.guild.id) ?? {}; delete m[c.a.level]; c.store.set('rewards', c.guild.id, m); return '✅ Removed.'; },

  // Leveling 2.0 subcommands
  async 'level.prestige'(c) {
    const res = performPrestige2(c.store, c.guild.id, c.actor.id, c.actor.id);
    if (!res.ok) return eph(`⛔ ${res.error}`);
    return `✨ **${c.actor.user.username}** ascended to **Prestige ${res.prestige}** (+${coin(res.bonusCoins)})!`;
  },
  async 'level.compare'(c) {
    const other = c.a.user;
    if (!other) return eph('Pick a member to compare with.');
    const cfg = getLevelCfg2(c.store, c.guild.id);
    const w1 = wallet(c.store, c.guild.id, c.actor.id), w2 = wallet(c.store, c.guild.id, other.id);
    const p1 = progressForXp(cfg, w1.xp), p2 = progressForXp(cfg, w2.xp);
    const diff = w1.xp - w2.xp;
    return {
      embeds: [
        card(
          `⚔️ Level Comparison`,
          `**${c.actor.user.username}:** Lv ${p1.level} · ${w1.xp.toLocaleString()} XP (Rank #${rankOf(c.store, c.guild.id, c.actor.id)})\n**${other.username}:** Lv ${p2.level} · ${w2.xp.toLocaleString()} XP (Rank #${rankOf(c.store, c.guild.id, other.id)})\n\nDifference: **${diff >= 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()} XP**`,
        ),
      ],
    };
  },
  async 'level.activity'(c) {
    const u = c.a.user ?? c.actor.user;
    const cfg = getLevelCfg2(c.store, c.guild.id);
    const prog = getMemberProg2(c.store, c.guild.id, u.id);
    return {
      embeds: [
        card(
          `📈 ${u.username}'s XP Activity`,
          `**Daily XP:** ${prog.dailyXp.toLocaleString()}${cfg.dailyXpCap > 0 ? ` / ${cfg.dailyXpCap.toLocaleString()}` : ' (no cap)'}\n**Weekly XP:** ${prog.weeklyXp.toLocaleString()}${cfg.weeklyXpCap > 0 ? ` / ${cfg.weeklyXpCap.toLocaleString()}` : ' (no cap)'}\n**Lifetime XP:** ${prog.totalLifetimeXp.toLocaleString()}`,
        ),
      ],
    };
  },
  async 'level.seasons'(c) {
    const active = listSeasons2(c.store, c.guild.id).find((s) => s.status === 'active');
    if (!active) return eph('No active XP season is running right now.');
    const top = Object.entries(active.scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([uid, xp], i) => `${i + 1}. <@${uid}> — **${xp.toLocaleString()} XP**`);
    return {
      embeds: [card(`🏆 Active Season: ${active.name} (${active.xpMultiplier}× XP)`, top.join('\n') || 'No season XP recorded yet.')],
      allowedMentions: { parse: [] },
    };
  },
  async 'level.xp'(c) {
    const u = c.a.user;
    const delta = Number(c.a.amount);
    const reason = String(c.a.reason ?? 'Admin XP adjustment').trim();
    if (!Number.isInteger(delta) || delta === 0) return eph('Amount must be a non-zero integer.');
    const res = awardXp2(c.store, {
      guildId: c.guild.id,
      userId: u.id,
      amount: delta,
      source: 'admin',
      actorId: c.actor.id,
      reason,
      bypassCaps: true,
    });
    return eph(`✅ Adjusted <@${u.id}> by ${res.awarded >= 0 ? `+${res.awarded}` : res.awarded} XP → Level **${res.newLevel}** (${res.newXp.toLocaleString()} XP).`);
  },

  // profile / embeds
  async view(c) {
    const u = c.a.user ?? c.actor.user, w = wallet(c.store, c.guild.id, u.id);
    const prog = getMemberProg2(c.store, c.guild.id, u.id);
    const balText = prog.hideBalance && u.id !== c.actor.id ? 'Private' : `${w.coins.toLocaleString()} ${CURRENCY_SYMBOL}`;
    return {
      embeds: [
        card(
          u.username,
          `${w.bio ?? '*No bio*'}\n\n🪙 ${balText} · Lv ${levelOf(w.xp)} · XP ${w.xp}${prog.prestige > 0 ? ` · ★ Prestige ${prog.prestige}` : ''}\nEquipped: ${w.equipped ?? 'nothing'}`,
          parseInt((w.color ?? '5865f2').replace('#', ''), 16)
        ).setThumbnail(u.displayAvatarURL()),
      ],
    };
  },
  async set(c) {
    const w = wallet(c.store, c.guild.id, c.actor.id); if (c.a.bio) w.bio = String(c.a.bio).slice(0, 150);
    if (c.a.color) { const h = String(c.a.color).replace('#', ''); if (!/^[0-9a-f]{6}$/i.test(h)) return 'Color must be hex like `#ff8800`.'; w.color = h; }
    saveWallet(c.store, c.guild.id, c.actor.id, w); return eph('✅ Profile updated.');
  },
  async 'profile.privacy'(c) {
    const prog = getMemberProg2(c.store, c.guild.id, c.actor.id);
    if (c.a.hide_leaderboard !== undefined) prog.hideLeaderboard = !!c.a.hide_leaderboard;
    if (c.a.hide_balance !== undefined) prog.hideBalance = !!c.a.hide_balance;
    saveMemberProg2(c.store, c.guild.id, c.actor.id, prog);
    return eph(`✅ Privacy updated: Leaderboard ${prog.hideLeaderboard ? 'hidden' : 'visible'}, Balance ${prog.hideBalance ? 'private' : 'visible'}.`);
  },
  async 'profile.customize'(c) {
    const prog = getMemberProg2(c.store, c.guild.id, c.actor.id);
    const themes = ['nebula', 'midnight', 'aurora', 'cyber', 'obsidian', 'minimal'];
    const styles = ['gradient', 'solid', 'segmented'];
    const frames = ['none', 'violet', 'cyan', 'gold', 'emerald'];
    if (c.a.theme && themes.includes(String(c.a.theme))) prog.rankCard.theme = c.a.theme;
    if (c.a.progress_style && styles.includes(String(c.a.progress_style))) prog.rankCard.progressStyle = c.a.progress_style;
    if (c.a.frame && frames.includes(String(c.a.frame))) prog.rankCard.frame = c.a.frame;
    if (c.a.accent && /^#?[0-9a-f]{6}$/i.test(String(c.a.accent))) {
      const clean = String(c.a.accent).replace('#', '').toUpperCase();
      prog.rankCard.accent = `#${clean}`;
    }
    saveMemberProg2(c.store, c.guild.id, c.actor.id, prog);
    return eph(`🎨 Rank Card updated: theme **${prog.rankCard.theme}**, bar **${prog.rankCard.progressStyle}**, frame **${prog.rankCard.frame}**.`);
  },
  async save(c) {
    const h = String(c.a.color ?? '5865f2').replace('#', ''); if (!/^[0-9a-f]{6}$/i.test(h)) return 'Bad color.';
    c.store.set('embed', `${c.guild.id}:${String(c.a.name).toLowerCase()}`, { t: String(c.a.title).slice(0, 256), d: String(c.a.description).slice(0, 4000), h }); return `✅ Saved template **${c.a.name}**.`;
  },
  async send(c) {
    const t = c.store.get<any>('embed', `${c.guild.id}:${String(c.a.name).toLowerCase()}`); if (!t) return 'No such template.';
    const ch: any = c.a.channel ?? c.channel; await ch.send({ embeds: [card(t.t, t.d, parseInt(t.h, 16))], allowedMentions: { parse: [] } }); return eph('✅ Sent.');
  },
};

const board = (c: Parameters<Handler>[0], f: 'coins' | 'xp') => {
  const rows = c.store.entries<Wallet>('wallet', `${c.guild.id}:`).map(([k, w]) => [k.split(':')[1], w[f]] as const).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { embeds: [card(f === 'coins' ? '🏆 Richest' : '🏆 XP leaders', rows.map(([id, v], i) => `${i + 1}. <@${id}> — ${v.toLocaleString()}`).join('\n') || 'Nobody yet.')], allowedMentions: { parse: [] } };
};

H['level.top'] = async (c) => {
  const p = String(c.a.period ?? 'all'), src = String(c.a.source ?? 'all') as Source | 'all';
  if (p === 'all' && src !== 'all') return 'Text and voice splits are kept per week and per month. Use `period:week` or `period:month`.';
  const rows: [string, number][] = p === 'all'
    ? c.store.entries<Wallet>('wallet', `${c.guild.id}:`).map(([k, w]) => [k.split(':')[1], w.xp] as [string, number]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
    : xpBoard(c.store, c.guild.id, p as 'week' | 'month', src);
  const title = `🏆 XP leaders · ${p === 'all' ? 'all time' : `this ${p}`}${src === 'all' ? '' : ` · ${src} XP`}`;
  return { embeds: [card(title, rows.slice(0, 10).map(([id, v], i) => `${i + 1}. <@${id}> — ${v.toLocaleString('en-US')} XP`).join('\n') || 'Nobody yet.')], allowedMentions: { parse: [] } };
};

H['level.stop'] = async (c) => {
  const merged = { ...levelCfg(c.store, c.guild.id), enabled: !!c.a.enabled };
  c.store.set('cfg:levels', c.guild.id, merged);
  saveLevelCfg2(c.store, c.guild.id, merged);
  return eph(merged.enabled ? '✅ Leveling is on: members earn XP again.' : '✅ Leveling is off: no XP is granted until you turn it back on.');
};

H['level.config'] = async (c) => {
  const old = levelCfg(c.store, c.guild.id), next: Partial<LevelCfg> = {};
  if (c.a.min !== undefined) next.min = Number(c.a.min);
  if (c.a.max !== undefined) next.max = Number(c.a.max);
  if (c.a.cooldown !== undefined) next.cooldownSec = Number(c.a.cooldown);
  if (c.a.voice !== undefined) next.voice = Number(c.a.voice);
  if (c.a.message !== undefined) next.msg = String(c.a.message).slice(0, 500);
  if (c.a.channel !== undefined) next.channel = c.a.channel.id;
  if (c.a.announce !== undefined) next.announce = !!c.a.announce;
  const merged = { ...old, ...next };
  if (merged.min > merged.max) return '⛔ The minimum XP cannot be more than the maximum.';
  c.store.set('cfg:levels', c.guild.id, merged);
  saveLevelCfg2(c.store, c.guild.id, merged);
  return eph(`✅ Level-up settings saved: ${merged.min}–${merged.max} XP per message, ${merged.cooldownSec}s cooldown, ${merged.voice} XP per voice minute, announcements ${merged.announce ? `${merged.channel ? `in <#${merged.channel}>` : 'in the chat where the level-up happened'}` : 'off'}.`);
};

H['level.rewards'] = async (c) => {
  const m = c.store.get<Record<string, string>>('rewards', c.guild.id) ?? {};
  const rows = Object.entries(m).map(([lv, r]) => [Number(lv), r] as const).sort((a, b) => a[0] - b[0]);
  return { embeds: [card('🎖️ Level rewards', rows.map(([lv, r]) => `**Level ${lv}** → <@&${r}>`).join('\n') || 'No rewards yet. Add one with `level rewardadd`.')], allowedMentions: { parse: [] } };
};

export const component: Module['component'] = async (i, deps) => {
  const [, kind, id] = i.customId.split(':'), st = deps.store;
  if (kind !== 'trade') return;
  const t = st.get('trade', id); if (!t || t.exp < Date.now()) return void i.reply(eph('Offer expired.'));
  if (i.user.id !== t.to) return void i.reply(eph('This offer is not for you.'));
  const s = wallet(st, t.gid, t.from), b = wallet(st, t.gid, t.to);
  if (!(s.items[t.it] > 0)) return void i.reply(eph('Seller no longer has the item.')); if (b.coins < t.price) return void i.reply(eph('You cannot afford this.'));
  s.items[t.it]--; s.coins += t.price; b.coins -= t.price; b.items[t.it] = (b.items[t.it] ?? 0) + 1;
  saveWallet(st, t.gid, t.from, s); saveWallet(st, t.gid, t.to, b); st.del('trade', id);
  await i.update({ content: `✅ Trade complete: **${t.it}** for ${coin(t.price)}.`, components: [] });
};

export interface LevelCfg { min: number; max: number; voice: number; cooldownSec: number; msg: string; announce: boolean; channel?: string; enabled?: boolean }
export const LEVEL_DEFAULTS: LevelCfg = { min: 15, max: 25, voice: 5, cooldownSec: 60, msg: `${EM.community.giveaway} {user} reached **level {level}**!`, announce: true };
export const levelCfg = (s: Deps['store'], gid: string): LevelCfg => ({ ...LEVEL_DEFAULTS, ...(s.get<Partial<LevelCfg>>('cfg:levels', gid) ?? {}) });

/** Add XP via Progression 2.0; on level-up give reward roles + Nebula Coins and announce cleanly. */
export async function grantXp(
  d: Pick<Deps, 'store'>,
  guild: Message['guild'] & {},
  member: any,
  amount: number,
  channel?: any,
  src: Source = 'text',
  eventId?: string
) {
  if (levelCfg(d.store, guild.id).enabled === false) return;
  const roleIds = member?.roles?.cache ? [...member.roles.cache.keys()] : [];
  const res = awardXp2(d.store, {
    guildId: guild.id,
    userId: member.id,
    amount: Math.max(0, Math.round(amount)),
    source: src,
    channelId: channel?.id,
    roleIds,
    eventId,
  });
  if (!res.leveledUp) return res.newLevel;

  audit(d.store, (guild as any).client ?? null, {
    guildId: guild.id,
    userId: member.id,
    feature: 'xp.levelup',
    phase: 'ok',
    detail: `level ${res.oldLevel} → ${res.newLevel} (${res.newXp} XP)`,
  });

  const rewards = d.store.get<Record<string, string>>('rewards', guild.id) ?? {};
  const me = guild.members.me!;
  const got: string[] = [];
  for (let lv = res.oldLevel + 1; lv <= res.newLevel; lv++) {
    const roleId = rewards[lv];
    const role = roleId && guild.roles.cache.get(roleId);
    if (role && !isDangerous(role) && me.roles.highest.position > role.position && !member.roles.cache.has(role.id)) {
      await member.roles.add(role, `level ${lv} reward`).catch(() => {});
      got.push(role.name);
    }
  }
  if (res.coinsAwarded > 0) got.push(`+${res.coinsAwarded.toLocaleString()} ${CURRENCY_SYMBOL}`);

  const cfg = levelCfg(d.store, guild.id);
  const target: any = cfg.channel ? guild.channels.cache.get(cfg.channel) : channel;
  if (cfg.announce && target?.isSendable?.()) {
    const t = cfg.msg
      .replace(/\{user\}/gi, `<@${member.id}>`)
      .replace(/\{level\}/gi, String(res.newLevel))
      .replace(/\{server\}/gi, guild.name)
      .slice(0, 1800);
    void target
      .send({ content: `${t}${got.length ? ` Reward: ${got.join(', ')}` : ''}`, allowedMentions: { users: [member.id] } })
      .catch(() => {});
  }
  return res.newLevel;
}

const voice = new Map<string, { t: number; ch: string }>();
export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot || !m.member) return;
    const roleIds = [...m.member.roles.cache.keys()];
    const check = checkMessageXpEligibility(d.store, m.guildId, m.author.id, {
      content: m.content,
      channelId: m.channelId,
      roleIds,
    });
    if (!check.eligible) return;
    const cfg = getLevelCfg2(d.store, m.guildId);
    const w = wallet(d.store, m.guildId, m.author.id);
    w.msgTs = Date.now();
    saveWallet(d.store, m.guildId, m.author.id, w);
    await grantXp(d, m.guild, m.member, cfg.min + rnd(Math.max(0, cfg.max - cfg.min) + 1), m.channel, 'text', `msg:${m.id}`);
  });

  d.client.on('voiceStateUpdate', async (o, n) => {
    const mem = n.member ?? o.member;
    if (!mem || mem.user.bot) return;
    const k = `${n.guild.id}:${mem.id}`, prev = voice.get(k), now = Date.now(), cfg = getLevelCfg2(d.store, n.guild.id);
    if (prev && prev.ch !== n.guild.afkChannelId && cfg.voice > 0) {
      const mins = Math.min(600, Math.floor((now - prev.t) / 60_000));
      if (mins > 0) await grantXp(d, n.guild, mem, mins * cfg.voice, undefined, 'voice');
    }
    const chMembers = n.channel ? [...n.channel.members.values()].filter((m) => !m.user.bot).length : 0;
    const elig = n.channelId
      ? checkVoiceXpEligibility(d.store, n.guild.id, {
          channelId: n.channelId,
          memberCount: chMembers,
          selfMute: !!(n.selfMute || n.serverMute),
          selfDeaf: !!(n.selfDeaf || n.serverDeaf),
          isAfk: n.channelId === n.guild.afkChannelId,
          roleIds: [...mem.roles.cache.keys()],
        })
      : { eligible: false };

    if (elig.eligible && n.channelId) voice.set(k, { t: now, ch: n.channelId });
    else voice.delete(k);
    if (voice.size > 20_000) voice.delete(voice.keys().next().value!);
  });
};
