import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listActions, recordAction, resetDbForTests } from '../../src/lib/db.js';
import { toCsv } from '../../src/lib/csv.ts';
import { blank } from '../src/modules/giveaways/model.ts';
import { giveawayHistory, reverify, summarize } from '../src/web/insights.ts';
import { Store } from '../src/storage/store.ts';

const DAY = 86_400_000, now = Date.parse('2026-12-02T12:00:00Z'), at = (ago: number) => new Date(now - ago).toISOString();

test('summarize: buckets by day and counts today / week / month', () => {
  const rows = [
    { created_at: at(1000), category: 'moderation', phase: 'ok', feature: 'warn.add', actor_id: 'a' },
    { created_at: at(2 * DAY), category: 'security', phase: 'deny', feature: 'ban.ban', actor_id: 'b' },
    { created_at: at(10 * DAY), category: 'moderation', phase: 'ok', feature: 'warn.add', actor_id: 'a' },
    { created_at: at(40 * DAY), category: 'server', phase: 'ok', feature: 'old', actor_id: 'c' }, // outside the window
  ];
  const s = summarize(rows, now, 30);
  assert.equal(s.series.length, 30); assert.equal(s.series.at(-1)!.date, '2026-12-02'); assert.equal(s.series.at(-1)!.byCat.moderation, 1);
  assert.deepEqual(s.totals, { today: 1, week: 2, month: 3 }); assert.equal(s.denied, 1); assert.equal(s.actors, 2);
  assert.deepEqual(s.top[0], { feature: 'warn.add', n: 2 }); assert.equal(s.byCategory.server, undefined);
});

test('toCsv: quotes commas and neutralises spreadsheet formulas', () => {
  assert.equal(toCsv([{ a: 'x,y', b: '=HYPERLINK("e")', c: 'say "hi"' }]), 'a,b,c\n"x,y","\'=HYPERLINK(""e"")","say ""hi"""');
  assert.equal(toCsv([]), '');
});

test('log search: text, category and since filters (local fallback)', async () => {
  resetDbForTests();
  const base = { guildId: 'g1', actorId: 'u1', channelId: null, targetId: null, source: 'bot' } as any;
  recordAction({ ...base, createdAt: now - 1000, feature: 'warn.add', category: 'moderation', phase: 'ok', detail: 'spamming links' });
  recordAction({ ...base, createdAt: now - 500, feature: 'ban.ban', category: 'security', phase: 'ok', detail: 'raid account' });
  recordAction({ ...base, guildId: 'g2', createdAt: now, feature: 'warn.add', category: 'moderation', phase: 'ok', detail: 'spam' });
  assert.equal((await listActions({ guildId: 'g1', q: 'SPAM' })).length, 1);
  assert.equal((await listActions({ guildId: 'g1', q: 'spam%*,()' })).length, 1, 'syntax characters are stripped');
  assert.equal((await listActions({ guildId: 'g1', category: 'security' }))[0].feature, 'ban.ban');
  assert.equal((await listActions({ guildId: 'g1', since: new Date(now - 700).toISOString() })).length, 1);
});

test('giveaway history: finished ones only, with entrant totals and winner names', () => {
  const s = new Store(null), g: any = { id: 'g1', members: { cache: new Map([['w1', { displayName: 'Winner' }]]) } };
  const mk = (id: string, gid: string, prize: string, over: object) => s.set('gw3', id, { ...blank({ id, gid, prize, host: 'h', ch: 'c' }), ...over });
  mk('a', 'g1', 'Nitro', { status: 'completed', endAt: now - DAY, endedAt: now - DAY, count: 2, weight: 4, won: ['w1'] });
  mk('b', 'g1', 'Live', { status: 'active', endAt: now + DAY, count: 1, weight: 1 });
  mk('c', 'g2', 'Other', { status: 'completed', endAt: now, endedAt: now });
  const h = giveawayHistory({ store: s, client: null as any }, g);
  assert.deepEqual(h.stats, { active: 1, finished: 1, entrants: 2, avg: 2 });
  assert.equal(h.history[0].entries, 4); assert.deepEqual(h.history[0].winners, [{ id: 'w1', name: 'Winner' }]);
});

test('reverify: needs Manage Roles, a setup, and a verified target; then swaps the roles', async () => {
  const s = new Store(null), calls: string[] = [];
  const target: any = { id: 't', user: { tag: 't#1' }, roles: { cache: new Map([['ver', {}]]), highest: { position: 1 }, remove: async (r: string) => void calls.push(`-${r}`), add: async (r: string) => void calls.push(`+${r}`) } };
  const g: any = { id: 'g1', ownerId: 'o', members: { me: { roles: { highest: { position: 9 } } }, fetch: async (id: string) => (id === 't' ? target : null) } };
  const m: any = (manage: boolean) => ({ id: 'm', user: { tag: 'm#1' }, permissions: { has: () => manage }, roles: { highest: { position: 5 } } });
  const d = { store: s, client: null as any };
  assert.match((await reverify(d, g, m(false), 't') as any).error, /Manage Roles/);
  assert.match((await reverify(d, g, m(true), 't') as any).error, /not set up/);
  s.set('cfg:verify', 'g1', { role: 'ver', unverified: 'unv' });
  assert.match((await reverify(d, g, m(true), 'x') as any).error, /not in the server/);
  assert.deepEqual(await reverify(d, g, m(true), 't'), { ok: true });
  assert.deepEqual(calls, ['-ver', '+unv']); assert.ok(s.get('vjoin', 'g1:t'), 'their gate timer restarts');
});
