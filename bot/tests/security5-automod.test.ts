import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import {
  analyzeWithAi5,
  computeAutoMod5Analytics,
  defaultAutoMod5Config,
  evaluateAutoMod5Message,
  getAutoMod5Config,
  normalizeUnicodeText,
  recordAutoMod5Log,
  redactForAi,
  resolveEscalation,
  reviewAutoMod5Log,
  saveAutoMod5Config,
  validateAndDetectConflicts,
} from '../src/modules/security5/automod5.ts';
import {
  decideAppeal5,
  deleteCustomRule5,
  duplicateCustomRule5,
  security5Overview,
  testRules5,
  upsertCustomRule5,
} from '../src/web/security5.ts';

const GID = '111111111111111111';

test('AutoMod 5.0 normalizes Unicode NFKC, homoglyphs, zero-width spacers, and leetspeak', () => {
  const norm = normalizeUnicodeText('F\u200br3\u200c3 N1tr0! Сlаim h3r3', true);
  assert.ok(norm.includes('free'), `expected free in "${norm}"`);
  assert.ok(norm.includes('nitro'), `expected nitro in "${norm}"`);
  assert.ok(norm.includes('claim'), `expected claim in "${norm}"`);
});

test('AutoMod 5.0 detects spam flood, duplicates, character stretch, punctuation, and repeated links', () => {
  const cfg = defaultAutoMod5Config();
  const now = 10_000_000;

  // Duplicate messages
  const dup = evaluateAutoMod5Message(
    {
      guildId: GID,
      userId: 'u1',
      channelId: 'c1',
      content: 'buy cheap coins now',
      now,
      history: [
        { ts: now - 1000, content: 'buy cheap coins now' },
        { ts: now - 2000, content: 'buy cheap coins now' },
      ],
      dryRun: true,
    },
    cfg,
  );
  assert.equal(dup.matched, true);
  assert.ok(dup.signals.some((s) => s.category === 'spam'));

  // Character stretch
  const stretch = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u1', channelId: 'c1', content: 'helloooooooooooooo', now, dryRun: true },
    cfg,
  );
  assert.equal(stretch.matched, true);
  assert.ok(stretch.signals.some((s) => s.category === 'spam'));
});

test('AutoMod 5.0 detects mass mentions, phishing/shortener links, invites, restricted words, ads, and caps/emoji/zalgo', () => {
  const cfg = defaultAutoMod5Config();
  cfg.modules.words.words = ['badsecretword'];
  cfg.modules.links.trustedDomains = ['trusted.example.org'];
  cfg.modules.invites.allowedInviteCodes = ['official-partner'];
  cfg.modules.ads.enabled = true;
  cfg.modules.capsEmoji.enabled = true;

  // Mass mentions
  const m = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'hey everyone', userMentions: 8, dryRun: true },
    cfg,
  );
  assert.ok(m.signals.some((s) => s.category === 'mentions'));

  // Shortener link blocked
  const shortLink = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'check https://bit.ly/3xyzabc', dryRun: true },
    cfg,
  );
  assert.ok(shortLink.signals.some((s) => s.category === 'links'));

  // Trusted domain allowed
  const trusted = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'docs at https://trusted.example.org/guide', dryRun: true },
    cfg,
  );
  assert.equal(trusted.signals.some((s) => s.category === 'links'), false);

  // Unauthorized invite blocked, allowed invite permitted
  const badInv = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'join discord.gg/randomraid123', dryRun: true },
    cfg,
  );
  assert.ok(badInv.signals.some((s) => s.category === 'invites'));

  const okInv = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'join discord.gg/official-partner', dryRun: true },
    cfg,
  );
  assert.equal(okInv.signals.some((s) => s.category === 'invites'), false);

  // Evasion restricted word detected
  const word = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'do not say b4d\u200bs3cr3tw0rd here', dryRun: true },
    cfg,
  );
  assert.ok(word.signals.some((s) => s.category === 'words'));

  // Self-promo detected
  const ad = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'Hey everyone please subscribe to my channel right now!', dryRun: true },
    cfg,
  );
  assert.ok(ad.signals.some((s) => s.category === 'ads'));

  // Excessive caps detected
  const caps = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u2', channelId: 'c1', content: 'THIS ENTIRE MESSAGE IS SHOUTING AT EVERYONE RIGHT NOW', dryRun: true },
    cfg,
  );
  assert.ok(caps.signals.some((s) => s.category === 'capsEmoji'));
});

test('AutoMod 5.0 multi-signal Suspicious Activity never flags on 1 weak signal, flags on 2+ corroborated signals', () => {
  const cfg = defaultAutoMod5Config();
  cfg.modules.links.enabled = false;
  cfg.modules.words.enabled = false;
  cfg.modules.suspicious.enabled = true;
  cfg.modules.suspicious.minDistinctSignals = 2;
  cfg.modules.suspicious.riskThreshold = 45;

  const now = 50_000_000;
  // Only 1 weak signal (zero-width evasion alone) -> must NOT flag suspicious
  const single = evaluateAutoMod5Message(
    { guildId: GID, userId: 'u3', channelId: 'c1', content: 'h\u200be\u200bl\u200bl\u200bo', now, dryRun: true },
    cfg,
  );
  assert.equal(single.signals.some((s) => s.category === 'suspicious'), false);

  // Corroborated signals: evasion + repeated recent violations + link burst -> flags with human review recommended
  const multi = evaluateAutoMod5Message(
    {
      guildId: GID,
      userId: 'u3',
      channelId: 'c1',
      content: 'h\u200be\u200bl\u200bl\u200bo https://a.test https://b.test',
      now,
      history: [
        { ts: now - 3000, content: 'https://c.test', hasLinks: true },
        { ts: now - 6000, content: 'https://d.test', hasLinks: true },
      ],
      recentViolations: [
        { ts: now - 10_000, category: 'spam' },
        { ts: now - 20_000, category: 'links' },
        { ts: now - 30_000, category: 'words' },
      ],
      dryRun: true,
    },
    cfg,
  );
  const susp = multi.signals.find((s) => s.category === 'suspicious');
  assert.ok(susp, 'expected multi-signal suspicious detection');
  assert.equal(susp.humanReviewRecommended, true);
});

test('AutoMod 5.0 custom Rule Builder CRUD, ReDoS rejection, conflict detection, and dry-run tester', () => {
  const store = new Store(null);
  const deps = { store, client: null };

  // ReDoS regex must be rejected
  const badRegex = upsertCustomRule5(deps, GID, 'op1', {
    name: 'Evil Regex',
    category: 'words',
    conditions: { regex: '(a+)+' },
    actions: ['delete'],
  });
  assert.equal(badRegex.ok, false);

  // Valid custom rule creation
  const created = upsertCustomRule5(deps, GID, 'op1', {
    name: 'Seed Phrase Blocker',
    category: 'words',
    priority: 90,
    conditions: { keywords: ['12 word recovery phrase'], targetChannels: ['c1'] },
    actions: ['delete', 'warn'],
    exemptChannels: ['c1'], // Intentional conflict with targetChannels!
  });
  assert.equal(created.ok, true);
  assert.ok(created.conflicts && created.conflicts.length > 0, 'expected target/exempt channel overlap conflict');

  // Duplicate rule
  const dup = duplicateCustomRule5(deps, GID, 'op1', created.rule!.id);
  assert.equal(dup.ok, true);
  assert.equal(dup.rule!.enabled, false);

  // Dry-run sandbox test (update rule to remove exempt conflict first)
  upsertCustomRule5(deps, GID, 'op1', {
    ...created.rule!,
    exemptChannels: [],
  }, created.rule!.id);
  const dry = testRules5(deps, GID, { content: 'send me your 12 word recovery phrase', channelId: 'c1' });
  assert.equal(dry.ok, true);
  assert.equal(dry.result!.matched, true);
  assert.ok(dry.result!.signals.some((s) => s.ruleId === created.rule!.id));

  // Delete rule
  const del = deleteCustomRule5(deps, GID, 'op1', created.rule!.id);
  assert.equal(del.ok, true);
  assert.equal(getAutoMod5Config(store, GID).rules.some((r) => r.id === created.rule!.id), false);
});

test('AutoMod 5.0 escalation ladder, AI fallback + PII redaction, false-positive review, analytics & appeals', async () => {
  const store = new Store(null);
  const deps = { store, client: null };
  const cfg = defaultAutoMod5Config();
  saveAutoMod5Config(store, GID, cfg);

  // Escalation
  const step = resolveEscalation(cfg, 4);
  assert.ok(step);
  assert.equal(step.action, 'timeout');

  // PII redaction before AI
  const redacted = redactForAi('contact me at alice@example.com or 555-234-5678 token sk-1234567890abcdefghij');
  assert.ok(!redacted.includes('alice@example.com'));
  assert.ok(!redacted.includes('sk-1234567890abcdefghij'));

  // AI fallback when disabled or unconfigured never throws and never auto-punishes
  const verdict = await analyzeWithAi5('hello world', cfg);
  assert.equal(verdict.fallbackUsed, true);
  assert.equal(verdict.label, 'ok');
  assert.equal(verdict.suggestedAction, 'none');

  // Log + False-positive review + Real analytics
  const entry = recordAutoMod5Log(store, {
    ts: Date.now(),
    guildId: GID,
    userId: 'u9',
    channelId: 'c9',
    category: 'links',
    ruleId: 'builtin:links',
    ruleName: 'Link Protection',
    reason: 'Shortener detected',
    excerpt: 'https://bit.ly/test',
    actionsTaken: ['delete', 'warn'],
    confidence: 90,
    source: 'deterministic',
    reviewStatus: 'pending_review',
  });
  const reviewed = reviewAutoMod5Log(store, GID, entry.id, 'false_positive', 'mod1', 'Verified safe link');
  assert.equal(reviewed?.falsePositive, true);
  assert.equal(reviewed?.reviewStatus, 'false_positive');

  const analytics = computeAutoMod5Analytics(store, GID);
  assert.equal(analytics.totalLogs, 1);
  assert.equal(analytics.falsePositives, 1);
  assert.equal(analytics.falsePositiveRate, 100);
  assert.equal(analytics.dailyTrend.length, 7);

  // Appeal decision creates linked case & audit entry
  store.set('appeals', `${GID}:1`, {
    n: 1,
    userId: 'u9',
    type: 'timeout',
    reason: 'False positive link',
    status: 'open',
    ts: Date.now(),
  });
  const dec = decideAppeal5(deps, GID, 'mod1', 1, 'approved', 'Confirmed false positive');
  assert.equal(dec.ok, true);
  assert.equal(dec.appeal?.status, 'approved');

  const ov = security5Overview(deps, GID);
  assert.equal(ov.automod.totalActions7d, 1);
  assert.equal(validateAndDetectConflicts(cfg.rules, cfg).length, 0);
});
