import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { LIMITS, auditV2, iconFiles, mixesLegacy, panel, v2 } from '../src/ui/componentsV2.ts';
import { TABS, render, type Tab } from '../src/modules/security/dashboard.ts';
import { blank, type Giveaway } from '../src/modules/giveaways/model.ts';
import { card as gwCard, detailsView, historyView, participantsView, requirementsView } from '../src/modules/giveaways/view.ts';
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
  for (let i = 0; i < 20; i++) s.set('gw3', `x${i}`, { ...blank({ id: `x${i}`, gid: 'g1', ch: 'c', prize: 'P'.repeat(200), host: 'h' }), status: 'active' });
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
const sampleGw = (over: Partial<Giveaway> = {}): Giveaway => ({
  ...blank({ id: 'abc123', gid: 'g1', ch: 'c', prize: 'Nitro', host: 'h' }), status: 'active', winners: 2, endAt: Date.now() + 5e5, count: 2, weight: 4, msg: '1234567890123456',
  reqs: [{ t: 'level', n: 3 }, { t: 'server_days', n: 7 }, { t: 'coins', n: 100 }], bypassRoles: ['100000000000000001'], bonuses: [{ t: 'role', role: '100000000000000001', n: 2 }], entryCost: 25, maxEntries: 5,
  claim: { hours: 24, ch: 'cc', review: false }, imageUrl: 'https://cdn.example.com/gw.png', ...over,
});
test('giveaway card: live counter, paused/full/banner/finished/cancelled states obey V2 limits', () => {
  const g = sampleGw(), j = JSON.stringify(gwCard(g).components.map((c) => c.toJSON()));
  for (const re of [/Enter Giveaway · 2/, /<t:\d+:R>/, /Participants \(2\)/, /Requirements/, /cdn\.example\.com\/gw\.png/, /LIVE/]) assert.match(j, re);
  const paused = JSON.stringify(gwCard(sampleGw({ status: 'paused', remainingMs: 120_000 })).components.map((c) => c.toJSON()));
  assert.match(paused, /PAUSED/); assert.match(paused, /Time left/);
  const full = JSON.stringify(gwCard(sampleGw({ maxEntries: 2 })).components.map((c) => c.toJSON()));
  assert.match(full, /FULL/); assert.match(full, /"disabled":true/);
  const e = JSON.stringify(gwCard(sampleGw({ status: 'completed', won: ['a'] })).components.map((c) => c.toJSON()));
  assert.doesNotMatch(e, /Enter Giveaway/); assert.match(e, /Winner/); assert.match(e, /COMPLETED/);
  for (const state of [g, sampleGw({ status: 'paused' }), sampleGw({ maxEntries: 2 }), sampleGw({ status: 'completed', won: ['a', 'b'] }), sampleGw({ status: 'cancelled' }), sampleGw({ status: 'scheduled' }), sampleGw({ status: 'pending_verification', won: ['a'] }),
    // worst case: long text everywhere, every rule and bonus at its cap
    sampleGw({ prize: 'P'.repeat(200), description: 'D'.repeat(600), sponsor: 'S'.repeat(80), prizeValue: 'V'.repeat(60), style: { footer: 'F'.repeat(100), button: 'B'.repeat(40) },
      reqs: Array.from({ length: 8 }, () => ({ t: 'role_any', roles: Array.from({ length: 10 }, (_, i) => String(100000000000000000n + BigInt(i))) }) as any), bonuses: Array.from({ length: 8 }, () => ({ t: 'role', role: '100000000000000001', n: 3 }) as any) })]) {
    assert.deepEqual(auditV2(gwCard(state).components).problems, []);
  }
});
test('afk cards: reason, duration, missed mentions with jump links, no mass pings', () => {
  const a: Afk = { reason: 'lunch @everyone', ts: 0, hits: [{ by: 'u2', text: 'ping `x`', url: 'https://x', ts: 60_000 }] }, u = { id: 'u1', name: 'Bob', avatar: null };
  const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
  const set = txt(afkSetCard(u, a.reason, 0)); assert.match(set, /🌙 Away from keyboard/); assert.match(set, /Reason\*\* · `lunch everyone`/);
  const ping = txt(afkPingCard(u, a, 30 * 60_000)); assert.match(ping, /🌙 Bob is away/); assert.match(ping, /Away for\*\* · `30m`/);
  const back = txt(afkBackCard(u, a, 90 * 60_000)); assert.match(back, /Missed mentions\*\* · `1`/); assert.match(back, /<@u2> .*\[jump\]\(https:\/\/x\)/);
  assert.match(txt(afkBackCard(u, { ...a, hits: [] }, 60_000)), /nobody pinged you/);
  assert.match(txt(afkBackCard(u, a, 134 * 60_000)), /\*\*2h 14m\*\*/);
});

test('logs, warnings, jail, giveaway panel (worst-case) and giveaway inspector obey Components V2 limits', () => {
  const s = full();
  const g: any = { id: 'g1', name: 'Test Guild', ownerId: 'o1', roles: { cache: new Map() }, channels: { cache: new Map() } };
  const u: any = { id: 'u1', tag: 'User#0001' };
  for (const p of [
    renderLogsPanel(s, g, 'moderation', true),
    renderWarningsPanel(s, g, u, true),
    renderJailPanel(s, g, true),
    historyView('Test Guild', [...s.entries<Giveaway>('gw3').map(([, x]) => x)], 'all', 0),
    historyView('Test Guild', [...s.entries<Giveaway>('gw3').map(([, x]) => x)], 'live', 1),
    detailsView(sampleGw(), [{ uid: 'a', status: 'pending', ts: 1, deadline: Date.now() + 1e6 }], [{ ts: Date.now(), by: 'u1', act: 'edited', detail: 'x'.repeat(300) }], 'Test Guild'),
    detailsView(sampleGw({ status: 'completed', won: Array.from({ length: 20 }, (_, i) => String(100000000000000000n + BigInt(i))), error: 'e'.repeat(400) }), [], [], 'Test Guild'),
    participantsView(sampleGw(), Array.from({ length: 40 }, (_, i) => ({ uid: String(100000000000000000n + BigInt(i)), w: 3, ts: 1, lines: [] })), 1, true),
    requirementsView(sampleGw({ reqs: Array.from({ length: 8 }, () => ({ t: 'role_any', roles: Array.from({ length: 10 }, (_, i) => String(100000000000000000n + BigInt(i))) }) as any) }), null, { ok: false, weight: 0, lines: [], reasons: ['x'.repeat(300)] }),
  ]) {
    const a = auditV2(p.components);
    assert.deepEqual(a.problems, []);
    assert.ok(a.total <= LIMITS.total && a.top <= LIMITS.top && a.chars <= LIMITS.text);
    assert.ok(p.flags & MessageFlags.IsComponentsV2);
    assert.equal(mixesLegacy(p), false);
  }
});
