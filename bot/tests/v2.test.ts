import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { LIMITS, auditV2, iconFiles, mixesLegacy, panel, v2 } from '../src/ui/componentsV2.ts';
import { TABS, render, type Tab } from '../src/modules/security/dashboard.ts';
import { card as gwCard, renderGiveawayInfo, renderGiveawayPanel, type Gw } from '../src/modules/giveaways/index.ts';
import { afkBackCard, afkPingCard, afkSetCard, away, type Afk } from '../src/modules/afk/index.ts';
import { renderLogsPanel } from '../src/modules/logs/index.ts';
import { renderWarningsPanel } from '../src/modules/warnings.ts';
import { renderJailPanel } from '../src/modules/jail/index.ts';
import { Store } from '../src/storage/store.ts';

const guild: any = { id: 'g1', ownerId: 'o1' };
const full = () => { // worst-case data: every list at its cap, long strings
  const s = new Store(null), ids = Array.from({ length: 25 }, (_, i) => String(100000000000000000n + BigInt(i)));
  s.set('cfg:staff', 'g1', { '1': { u: ids, r: ids }, '2': { u: ids, r: ids }, '3': { u: ids, r: ids } });
  s.set('cfg:security', 'g1', { on: true, punish: 'quarantine', autoRestore: true, trusted: ids, approvedBots: [], incidents: Array.from({ length: 100 }, (_, i) => ({ ts: Date.now(), guard: 'ban', by: ids[0], note: 'x'.repeat(200) + i })), quarantine: ids[0], lock: { a: true } });
  s.set('cfg:antiraid', 'g1', { on: true, active: true, joins: 8, windowSec: 10, minAgeDays: 7, scoreAt: 60, action: 'kick', autoLock: true, patterns: Array.from({ length: 12 }, () => '^[a-z]+\\d{4,}$') });
  s.set('cfg:verify', 'g1', { mode: 'hybrid', role: ids[0], channel: ids[1], difficulty: 'hard', failure: 'quarantine', minAgeDays: 90 });
  s.set('cfg:backup', 'g1', { hours: 24, keep: 10 }); for (let i = 1; i <= 10; i++) s.set('snap', `g1:${i}`, { v: 1, ts: Date.now(), roles: [], channels: [], guild: {} });
  for (let i = 0; i < 20; i++) s.set('giveaway', `m${i}`, { gid: 'g1', prize: 'P'.repeat(200), end: Date.now() + 1e6, ended: false, entries: {}, won: [] });
  return s;
};

test('every dashboard tab stays inside Components V2 limits with worst-case data', () => {
  const s = full();
  for (const tab of Object.keys(TABS) as Tab[]) for (const tier of [0, 1, 4] as const) {
    const p = render(tab, { store: s }, guild, tier), a = auditV2(p.components);
    assert.deepEqual(a.problems, [], `${tab}: ${a.problems}`); assert.ok(a.total <= LIMITS.total && a.top <= LIMITS.top && a.chars <= LIMITS.text, `${tab} ${JSON.stringify(a)}`);
    assert.ok(p.flags & MessageFlags.IsComponentsV2); assert.ok(p.flags & MessageFlags.Ephemeral); assert.equal(mixesLegacy(p), false);
  }
});
test('thumbnails reference attachments that are actually sent', () => {
  const p = panel({ title: 'x', icon: 'radar' }), json = JSON.stringify(p.components.map((c) => c.toJSON())), names = iconFiles().map((f) => (f as any).name);
  assert.ok(json.includes('attachment://radar.png')); assert.ok(names.includes('radar.png') && p.files?.length === names.length);
});
test('v2() rejects over-limit payloads and flags legacy mixing', () => {
  const rowOf = () => new ActionRowBuilder<ButtonBuilder>().addComponents(Array.from({ length: 5 }, (_, i) => new ButtonBuilder().setCustomId(`b${i}`).setLabel('x').setStyle(ButtonStyle.Secondary)));
  assert.throws(() => panel({ title: 't', controls: Array.from({ length: 6 }, rowOf) }), /limits/); // 1+3+1+6*6 > 40
  assert.equal(mixesLegacy({ flags: MessageFlags.IsComponentsV2, content: 'hi' }), true); assert.equal(mixesLegacy({ flags: 0, content: 'hi' }), false);
  const long = panel({ title: 't', body: ['y'.repeat(9000)] }); assert.ok(auditV2(long.components).chars <= LIMITS.text);
  assert.equal((v2(panel({ title: 'a' }).components) as any).content, undefined);
});
test('giveaway card: live counter, paused/full/banner/ended/cancelled states obey V2 limits', () => {
  const g: Gw = {
    gid: 'g1',
    ch: 'c',
    prize: 'Nitro',
    host: 'h',
    end: Date.now() + 5e5,
    winners: 2,
    minLevel: 3,
    minServerDays: 7,
    minCoins: 100,
    entryCost: 25,
    bypassRole: 'br',
    bonusN: 2,
    bonusRole: 'br',
    maxEntries: 5,
    claimH: 24,
    claimCh: 'cc',
    imageUrl: 'https://cdn.example.com/gw.png',
    entries: { a: 1, b: 3 },
    ended: false,
    won: [],
  };
  const j = JSON.stringify(gwCard(g).components.map((c) => c.toJSON()));
  assert.match(j, /Enter Giveaway · 2/);
  assert.match(j, /<t:\d+:R>/);
  assert.match(j, /Participants \(2\)/);
  assert.match(j, /My Odds & Entry/);
  assert.match(j, /cdn\.example\.com\/gw\.png/);

  const pausedJson = JSON.stringify(gwCard({ ...g, paused: true, remainingMs: 120_000 }).components.map((c) => c.toJSON()));
  assert.match(pausedJson, /PAUSED/);
  assert.match(pausedJson, /Paused · 2/);

  const fullJson = JSON.stringify(gwCard({ ...g, maxEntries: 2 }).components.map((c) => c.toJSON()));
  assert.match(fullJson, /Full · 2/);

  const e = JSON.stringify(gwCard({ ...g, ended: true, won: ['a'] }).components.map((c) => c.toJSON()));
  assert.doesNotMatch(e, /Enter Giveaway/);
  assert.match(e, /Claim/);

  for (const state of [
    g,
    { ...g, paused: true, remainingMs: 60_000 },
    { ...g, maxEntries: 2 },
    { ...g, ended: true, won: ['a'] },
    { ...g, ended: true, cancelled: true },
  ]) {
    assert.deepEqual(auditV2(gwCard(state).components).problems, []);
  }
});
test('afk cards: reason, duration, missed mentions with jump links, no mass pings', () => {
  const a: Afk = { reason: 'lunch @everyone', ts: 0, hits: [{ by: 'u2', text: 'ping `x`', url: 'https://x', ts: 60_000 }] }, u = { id: 'u1', name: 'Bob', avatar: null };
  const set = afkSetCard(u, a.reason, 0).toJSON(); assert.equal(set.title, '🌙 Away from keyboard'); assert.equal(set.fields![0].value, 'lunch everyone');
  const ping = afkPingCard(u, a, 30 * 60_000).toJSON(); assert.equal(ping.title, '🌙 Bob is away'); assert.equal(ping.fields![0].value, '`30m`');
  const back = afkBackCard(u, a, 90 * 60_000).toJSON(); assert.equal(back.fields![0].value, '`1`'); assert.match(back.fields![2].value, /<@u2> .*\[jump\]\(https:\/\/x\)/);
  assert.match(afkBackCard(u, { ...a, hits: [] }, 60_000).toJSON().description!, /nobody pinged you/);
  assert.match(afkBackCard(u, a, 134 * 60_000).toJSON().description!, /\*\*2h 14m\*\*/);
});

test('logs, warnings, jail, giveaway panel (worst-case) and giveaway inspector obey Components V2 limits', () => {
  const s = full();
  const g: any = { id: 'g1', name: 'Test Guild', ownerId: 'o1', roles: { cache: new Map() }, channels: { cache: new Map() } };
  const u: any = { id: 'u1', tag: 'User#0001' };
  const sampleGw: Gw = { gid: 'g1', ch: 'c1', prize: 'Nitro', host: 'h1', end: Date.now() + 60_000, winners: 1, minLevel: 0, bonusN: 1, claimH: 0, entries: { u1: 2 }, ended: false, won: [] };
  for (const p of [
    renderLogsPanel(s, g, 'moderation', true),
    renderWarningsPanel(s, g, u, true),
    renderJailPanel(s, g, true),
    renderGiveawayPanel(s, g, true, 'all', 0),
    renderGiveawayPanel(s, g, true, 'active', 1),
    renderGiveawayInfo(g, 'm1', sampleGw, true),
  ]) {
    const a = auditV2(p.components);
    assert.deepEqual(a.problems, []);
    assert.ok(a.total <= LIMITS.total && a.top <= LIMITS.top && a.chars <= LIMITS.text);
    assert.ok(p.flags & MessageFlags.IsComponentsV2);
    assert.equal(mixesLegacy(p), false);
  }
});
