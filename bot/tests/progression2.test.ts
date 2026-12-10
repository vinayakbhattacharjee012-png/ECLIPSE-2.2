import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/storage/store.ts';
import {
  adminAdjustBalance,
  awardXp2,
  buyShopItem2,
  checkMessageXpEligibility,
  checkVoiceXpEligibility,
  claimPeriodicReward,
  exportProgressionData,
  getLevelCfg2,
  getMemberProg2,
  getWalletRecord,
  importProgressionData,
  listLedger2,
  migrateLegacyProgression,
  performPrestige2,
  progressForXp,
  queryLeaderboard2,
  refundPurchase2,
  runProgressionIntegrityCheck,
  saveEconomyCfg2,
  saveLevelCfg2,
  transferCoins,
  upsertShopItem2,
  xpRequiredForLevel,
} from '../src/modules/progression2/index.ts';
import { renderBannerSafe } from '../src/modules/welcomebanner/index.ts';
import { renderRankCard } from '../src/modules/xpboard.ts';

test('Progression 2.0 persists XP, Nebula Coins, ledger, and rewards across SQLite close & reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-prog2-'));
  const dbPath = path.join(dir, 'test.sqlite');
  try {
    const s1 = new Store(dbPath);
    const saved = saveLevelCfg2(s1, 'g1', {
      rewards: [{ level: 2, coins: 250, badge: 'Ascendant' }],
    });
    assert.equal(saved.ok, true);

    const res = awardXp2(s1, {
      guildId: 'g1',
      userId: 'u1',
      amount: 260,
      source: 'text',
      eventId: 'evt-persist-1',
    });
    assert.equal(res.leveledUp, true);
    assert.equal(res.newLevel, 2);
    assert.equal(res.coinsAwarded, 250);
    s1.flushLocalSync();
    s1.closeDb();

    const s2 = new Store(dbPath);
    const w = getWalletRecord(s2, 'g1', 'u1');
    const prog = getMemberProg2(s2, 'g1', 'u1');
    const ledger = listLedger2(s2, 'g1', { userId: 'u1' });
    assert.equal(w.xp, 260);
    assert.equal(w.coins, 250);
    assert.ok(prog.badges.includes('Ascendant'));
    assert.ok(ledger.some((e) => e.type === 'level_reward' && e.amount === 250));
    s2.closeDb();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('eventId idempotency prevents duplicate XP and duplicate level-up rewards', () => {
  const s = new Store(null);
  saveLevelCfg2(s, 'g1', { rewards: [{ level: 2, coins: 100 }] });

  const first = awardXp2(s, { guildId: 'g1', userId: 'u1', amount: 220, source: 'text', eventId: 'msg-123' });
  const dup = awardXp2(s, { guildId: 'g1', userId: 'u1', amount: 220, source: 'text', eventId: 'msg-123' });

  assert.equal(first.awarded, 220);
  assert.equal(first.coinsAwarded, 100);
  assert.equal(dup.awarded, 0);
  assert.equal(dup.duplicate, true);
  assert.equal(getWalletRecord(s, 'g1', 'u1').xp, 220);
  assert.equal(getWalletRecord(s, 'g1', 'u1').coins, 100);
});

test('level curves (quadratic legacy parity, linear, exponential, custom), caps, and multipliers', () => {
  const s = new Store(null);
  const quad = getLevelCfg2(s, 'g1');
  assert.equal(xpRequiredForLevel(quad, 2), 200);
  assert.equal(xpRequiredForLevel(quad, 3), 450);
  assert.equal(progressForXp(quad, 500).level, 3);

  const lin = saveLevelCfg2(s, 'g1', { curveType: 'linear', curveBase: 100, dailyXpCap: 150, channelMultipliers: { ch1: 2 } });
  assert.equal(lin.ok, true);
  if (lin.ok) {
    assert.equal(xpRequiredForLevel(lin.config, 3), 300);
  }

  const r1 = awardXp2(s, { guildId: 'g1', userId: 'u2', amount: 60, source: 'text', channelId: 'ch1' });
  assert.equal(r1.awarded, 120, '2x channel multiplier applied');
  const r2 = awardXp2(s, { guildId: 'g1', userId: 'u2', amount: 60, source: 'text', channelId: 'ch1' });
  assert.equal(r2.awarded, 30, 'capped at dailyXpCap 150');
  assert.equal(r2.capped, true);
});

test('anti-farming blocks short messages, cooldown bursts, and duplicate spam; voice eligibility checks AFK/deaf/count', () => {
  const s = new Store(null);
  saveLevelCfg2(s, 'g1', { minMessageLength: 5, cooldownSec: 45, antiDuplicateSec: 60, voiceMinMembers: 2 });
  const now = 1_700_000_000_000;

  assert.equal(checkMessageXpEligibility(s, 'g1', 'u1', { content: 'hi', channelId: 'c1', now }).eligible, false);
  assert.equal(checkMessageXpEligibility(s, 'g1', 'u1', { content: 'hello world!', channelId: 'c1', now }).eligible, true);
  assert.equal(checkMessageXpEligibility(s, 'g1', 'u1', { content: 'another msg', channelId: 'c1', now: now + 5000 }).eligible, false);
  assert.equal(checkMessageXpEligibility(s, 'g1', 'u1', { content: 'hello world!', channelId: 'c1', now: now + 50_000 }).eligible, false);

  assert.equal(checkVoiceXpEligibility(s, 'g1', { channelId: 'v1', memberCount: 1, selfMute: false, selfDeaf: false, isAfk: false }).eligible, false);
  assert.equal(checkVoiceXpEligibility(s, 'g1', { channelId: 'v1', memberCount: 3, selfMute: true, selfDeaf: false, isAfk: false }).eligible, false);
  assert.equal(checkVoiceXpEligibility(s, 'g1', { channelId: 'v1', memberCount: 3, selfMute: false, selfDeaf: false, isAfk: false }).eligible, true);
});

test('Nebula Coins atomic transfers, periodic claims, admin adjustments, and shop purchase + refund', () => {
  const s = new Store(null);
  saveEconomyCfg2(s, 'g1', { transferTaxPct: 10, transferCooldownSec: 60, dailyAmount: 200, weeklyAmount: 800, monthlyAmount: 2500 });

  const c1 = claimPeriodicReward(s, 'g1', 'alice', 'daily', 1_700_000_000_000);
  assert.equal(c1.ok, true);
  const c1Dup = claimPeriodicReward(s, 'g1', 'alice', 'daily', 1_700_000_005_000);
  assert.equal(c1Dup.ok, false);

  const badAdj = adminAdjustBalance(s, 'g1', 'admin1', 'alice', 500, 'x');
  assert.equal(badAdj.ok, false, 'short audit reason rejected');
  const goodAdj = adminAdjustBalance(s, 'g1', 'admin1', 'alice', 1000, 'Community event prize');
  assert.equal(goodAdj.ok, true);
  assert.equal(getWalletRecord(s, 'g1', 'alice').coins, 1200);

  assert.equal(transferCoins(s, 'g1', 'alice', 'alice', 100).ok, false, 'self-transfer blocked');
  assert.equal(transferCoins(s, 'g1', 'alice', 'bob', 9999).ok, false, 'insufficient balance blocked');

  const tx = transferCoins(s, 'g1', 'alice', 'bob', 500, 'Thanks!', 1_700_000_010_000);
  assert.equal(tx.ok, true);
  if (tx.ok) {
    assert.equal(tx.tax, 50);
    assert.equal(tx.net, 450);
    assert.equal(getWalletRecord(s, 'g1', 'alice').coins, 700);
    assert.equal(getWalletRecord(s, 'g1', 'bob').coins, 450);
  }
  assert.equal(transferCoins(s, 'g1', 'alice', 'bob', 10, undefined, 1_700_000_015_000).ok, false, 'cooldown enforced');

  const item = upsertShopItem2(s, 'g1', { name: 'Nebula Aura', price: 300, category: 'cosmetic', stock: 5 });
  assert.equal(item.ok, true);
  if (item.ok) {
    const buy = buyShopItem2(s, 'g1', 'bob', item.item.id);
    assert.equal(buy.ok, true);
    assert.equal(getWalletRecord(s, 'g1', 'bob').coins, 150);
    if (buy.ok) {
      const ref = refundPurchase2(s, 'g1', 'admin1', buy.purchase.purchaseId, 'Requested by user');
      assert.equal(ref.ok, true);
      assert.equal(getWalletRecord(s, 'g1', 'bob').coins, 450);
    }
  }
});

test('prestige, legacy zero-reset migration, integrity check, and validated JSON export/import', () => {
  const s = new Store(null);
  // Seed legacy wallet directly before v2 exists
  s.set('wallet', 'g1:legacyUser', { xp: 20_000, coins: 1500, bag: ['VIP Pass'] });
  const mig = migrateLegacyProgression(s, 'g1', 'admin1');
  assert.equal(mig.ok, true);
  assert.equal(mig.migratedUsers, 1);
  assert.equal(getWalletRecord(s, 'g1', 'legacyUser').xp, 20_000, 'legacy XP preserved');
  assert.equal(getWalletRecord(s, 'g1', 'legacyUser').coins, 1500, 'legacy coins preserved');

  // Prestige at level 20 (50 * 20^2 = 20,000 XP)
  saveLevelCfg2(s, 'g1', { prestigeEnabled: true, prestigeMinLevel: 20, prestigeBonusCoins: 500 });
  const prest = performPrestige2(s, 'g1', 'legacyUser');
  assert.equal(prest.ok, true);
  if (prest.ok) {
    assert.equal(prest.prestige, 1);
    assert.equal(getWalletRecord(s, 'g1', 'legacyUser').coins, 2000);
  }

  const check = runProgressionIntegrityCheck(s, 'g1');
  assert.equal(check.ok, true);

  const exported = exportProgressionData(s, 'g1');
  const sDest = new Store(null);
  const imp = importProgressionData(sDest, 'g2', exported, 'admin1', 'merge');
  assert.equal(imp.ok, true);
  assert.equal(getWalletRecord(sDest, 'g2', 'legacyUser').coins, 2000);
  assert.equal(queryLeaderboard2(sDest, 'g2', { tab: 'economy' }).items[0]?.userId, 'legacyUser');
});

test('Welcome Banner PNG (1024x420) with fallback and Rank Card PNG (900x300) render cleanly', async () => {
  const { buffer } = await renderBannerSafe({
    template: 'midnight',
    server: 'NEBULA HQ',
    user: 'StarRunner',
    count: 512,
    message: 'Welcome {user} to {server}! Member #{count}',
    subtitle: 'Read #rules to get started',
    avatar: null,
    layout: 'split',
    borderStyle: 'glow',
    accentColor: '#22D3EE',
    rejoin: true,
  });
  assert.equal(buffer.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(buffer.readUInt32BE(16), 1024);
  assert.equal(buffer.readUInt32BE(20), 420);

  const card = await renderRankCard({
    user: { username: 'StarRunner' },
    xp: 2650,
    rank: 2,
    theme: 'aurora',
    progressStyle: 'segmented',
    frame: 'cyan',
    prestige: 3,
    coins: 4200,
    bio: 'Leveling 2.0 Pioneer',
  });
  assert.equal(card.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(card.readUInt32BE(16), 900);
  assert.equal(card.readUInt32BE(20), 300);
});
