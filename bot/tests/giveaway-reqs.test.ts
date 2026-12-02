import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BONUS_CAP, HOUR, bonusFrom, messageCounts, recordMessage, validInvites } from '../src/modules/giveaways/activity.ts';
import { checkEntryEligibility, card } from '../src/modules/giveaways/index.ts';
import { Store } from '../src/storage/store.ts';

const text = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const NOW = Date.parse('2026-12-02T12:00:00Z');
const gw = (over: any = {}) => ({ gid: 'g1', ch: 'c', prize: 'Nitro', host: 'h', end: NOW + 86_400_000, winners: 1, minLevel: 0, bonusN: 1, claimH: 0, entries: {}, won: [], ...over }) as any;
const opts = (store: Store, userId = 'u1') => ({ store, userId, createdTimestamp: NOW - 400 * 86_400_000, joinedTimestamp: NOW - 60 * 86_400_000, roleIds: new Set<string>(), now: NOW });

test('messages: lifetime total and a rolling 7-day count', () => {
  const s = new Store(null);
  recordMessage(s, 'g1', 'u1', NOW - 10 * 24 * HOUR); // 10 days ago: counts toward lifetime only
  for (let i = 0; i < 3; i++) recordMessage(s, 'g1', 'u1', NOW - 2 * HOUR);
  recordMessage(s, 'g1', 'u1', NOW);
  assert.deepEqual(messageCounts(s, 'g1', 'u1', NOW), { total: 5, week: 4 });
  assert.deepEqual(messageCounts(s, 'g1', 'u1', NOW + 8 * 24 * HOUR), { total: 5, week: 0 }, 'the window slides past old messages');
  assert.ok(s.get<any>('msgs', 'g1:u1').h.length <= 168, 'buckets stay bounded');
});

test('invites: joins minus leaves, never negative', () => {
  assert.equal(validInvites({ j: 7, l: 2 }), 5); assert.equal(validInvites({ j: 1, l: 4 }), 0); assert.equal(validInvites(undefined), 0);
});

test('bonus entries: one per block, capped, with a breakdown', () => {
  assert.deepEqual(bonusFrom(10, 0, 0, { invites: 5 }).n, 2);
  assert.equal(bonusFrom(999, 999, 0, { invites: 1, messages: 1 }).n, BONUS_CAP);
  assert.deepEqual(bonusFrom(4, 0, 0, { invites: 5 }), { n: 0, lines: [] });
});

test('requirements, all mode: every requirement must be met, and unmet ones are listed', () => {
  const s = new Store(null); s.set('invstats', 'g1', { u1: { j: 3, l: 0, f: 0, r: 0 } });
  for (let i = 0; i < 50; i++) recordMessage(s, 'g1', 'u1', NOW - HOUR);
  const g = gw({ minInvites: 5, minMsgs: 40, reqMode: 'all' });
  const r: any = checkEntryEligibility(g, opts(s));
  assert.equal(r.ok, false); assert.match(r.reason, /❌ 5 valid invites \(you have 3\)/); assert.match(r.reason, /✅ 40 total messages/);
  s.set('invstats', 'g1', { u1: { j: 5, l: 0, f: 0, r: 0 } });
  assert.equal((checkEntryEligibility(g, opts(s)) as any).ok, true);
});

test('requirements, any mode: one is enough; none met is refused', () => {
  const s = new Store(null); s.set('invstats', 'g1', { u1: { j: 1, l: 0, f: 0, r: 0 } });
  for (let i = 0; i < 20; i++) recordMessage(s, 'g1', 'u1', NOW - HOUR);
  const g = gw({ minInvites: 5, minMsgs: 20, reqMode: 'any' });
  assert.equal((checkEntryEligibility(g, opts(s)) as any).ok, true, 'messages met, invites not: any is enough');
  const none = new Store(null);
  assert.match((checkEntryEligibility(g, opts(none)) as any).reason, /Meet at least one/);
});

test('bonus weight comes from activity; open giveaway needs no checks; bypass role skips requirements', () => {
  const s = new Store(null); s.set('invstats', 'g1', { u1: { j: 10, l: 0, f: 0, r: 0 } });
  const r: any = checkEntryEligibility(gw({ bonusInv: 5, minInvites: 1 }), opts(s));
  assert.equal(r.weight, 3, '1 base + 2 for 10 invites'); assert.deepEqual(r.bonus, ['+2 for 10 valid invites']);
  assert.equal((checkEntryEligibility(gw(), opts(new Store(null))) as any).ok, true, 'open giveaway');
  const b: any = checkEntryEligibility(gw({ minInvites: 50, bypassRole: 'staff' }), { ...opts(new Store(null)), roleIds: new Set(['staff']) });
  assert.equal(b.ok, true); assert.equal(b.bypassed, true);
});

test('weekly bonus: one entry per block of messages in the last 7 days', () => {
  assert.deepEqual(bonusFrom(0, 0, 45, { week: 20 }), { n: 2, lines: ['+2 for 45 messages this week'] });
});

test('draw-time re-check: entrants who left or no longer qualify are dropped, the rest keep their tickets', async () => {
  const { revalidateEntries } = await import('../src/modules/giveaways/index.ts');
  const s = new Store(null); s.set('invstats', 'g1', { keep: { j: 5, l: 0, f: 0, r: 0 }, short: { j: 1, l: 0, f: 0, r: 0 } });
  const member = (id: string) => ({ user: { createdTimestamp: NOW - 400 * 86_400_000 }, joinedTimestamp: NOW - 60 * 86_400_000, roles: { cache: new Map() } });
  const members: Record<string, any> = { keep: member('keep'), short: member('short') };
  const client: any = { guilds: { cache: new Map([['g1', { members: { fetch: async (id: string) => { if (!members[id]) throw new Error('left'); return members[id]; } } }]]) } };
  const g = gw({ minInvites: 3, entries: { keep: 2, short: 1, gone: 1 } });
  const r = await revalidateEntries({ client, store: s }, g);
  assert.deepEqual(r.kept, { keep: 2 }); assert.deepEqual(r.dropped.sort(), ['gone', 'short']);
});
