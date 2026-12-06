import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { apply, track, countable, periodKey, cfgOf, quests, H, type Rec, type AchCfg } from '../src/modules/engage/index.ts';

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 7, 12); // a Monday
const fresh = (): Rec => ({ points: 0, unlocked: {}, c: { onboard: 0, event: 0, suggest: 0 }, days: [], quests: {}, qdone: 0 });
const cfg = (o: Partial<AchCfg> = {}): AchCfg => ({ on: true, points: {}, roles: {}, off: [], custom: [], offQuests: [], next: 0, ...o });

test('onboarding and event signals unlock once and award points once', () => {
  const r = fresh();
  assert.deepEqual(apply(r, cfg(), 'onboard', T0).unlocked.map((a) => a.key), ['first_steps']);
  assert.deepEqual(apply(r, cfg(), 'onboard', T0).unlocked, [], 'no double unlock');
  assert.deepEqual(apply(r, cfg(), 'event', T0).unlocked.map((a) => a.key), ['event_explorer']);
  assert.equal(r.points, 10 + 20 + 25, 'first steps + explorer + the weekly "Show up" quest');
});

test('activity achievements need distinct days, not message volume', () => {
  const r = fresh(); for (let i = 0; i < 50; i++) apply(r, cfg(), 'msg', T0);
  assert.equal(r.days.length, 1); assert.equal(r.unlocked.regular, undefined);
  for (let d = 1; d < 7; d++) apply(r, cfg(), 'msg', T0 + d * DAY);
  assert.ok(r.unlocked.regular, 'seven different days unlock Regular');
});

test('veteran uses real membership age; configured points and disabled achievements are respected', () => {
  assert.equal(apply(fresh(), cfg(), 'msg', T0, 179).unlocked.some((a) => a.key === 'veteran'), false);
  assert.equal(apply(fresh(), cfg(), 'msg', T0, 180).unlocked.some((a) => a.key === 'veteran'), true);
  const r = fresh(); apply(r, cfg({ points: { first_steps: 99 } }), 'onboard', T0); assert.equal(r.points, 99);
  assert.deepEqual(apply(fresh(), cfg({ off: ['first_steps'] }), 'onboard', T0).unlocked, []);
});

test('a quest completes once per period and resets in the next one', () => {
  const r = fresh(); let done = 0;
  for (let i = 0; i < 9; i++) done += apply(r, cfg(), 'msg', T0 + i).done.length;
  assert.equal(done, 1, '5 messages complete the daily quest once, extras do not repeat it');
  assert.equal(apply(fresh(), cfg(), 'msg', T0 + DAY).done.length, 0);
  for (let i = 0; i < 5; i++) done += apply(r, cfg(), 'msg', T0 + DAY + i).done.length;
  assert.equal(done, 2, 'new day, new completion');
  assert.equal(periodKey('weekly', T0 + 3 * DAY), '2026-12-07', 'weekly key is the Monday');
});

test('custom quests count and disabled quests do not', () => {
  const c = cfg({ custom: [{ id: 'c1', name: 'x', desc: '', signal: 'suggest', target: 2, period: 'daily', points: 7 }], offQuests: ['chat'] });
  assert.equal(quests(c).some((q) => q.id === 'chat'), false);
  const r = fresh(); apply(r, c, 'suggest', T0); const x = apply(r, c, 'suggest', T0);
  assert.deepEqual(x.done.map((q) => q.id).sort(), ['c1']);
});

test('chat only counts real, spaced, non-repeated messages', () => {
  assert.equal(countable('hi', undefined, 1000), false); assert.equal(countable('!ping the bot', undefined, 1000), false);
  assert.equal(countable('a real sentence', undefined, 1000), true);
  assert.equal(countable('another real one', { t: 1000, text: 'a real sentence' }, 20_000), false, 'under 30 s');
  assert.equal(countable('a real sentence', { t: 1000, text: 'a real sentence' }, 60_000), false, 'repeat');
});

test('nothing is recorded until a server turns it on; staff awards cannot target yourself', async () => {
  const s = new Store(null), d: any = { store: s, client: { guilds: { cache: new Map() }, users: { fetch: async () => null } } };
  await track(d, 'g1', 'u1', 'onboard'); assert.equal(s.get('ach', 'g1:u1'), undefined);
  s.set('cfg:ach', 'g1', { ...cfgOf(s, 'g1'), on: true }); await track(d, 'g1', 'u1', 'onboard');
  assert.ok(s.get<Rec>('ach', 'g1:u1')!.unlocked.first_steps);
  const me = { id: 'm1' }, r = await H['achievements.award']({ store: s, guild: { id: 'g1' }, actor: me, a: { user: me, key: 'helper' } } as any);
  assert.match(String(r), /cannot award yourself/);
  assert.match(String(await H['achievements.award']({ store: s, guild: { id: 'g1' }, actor: me, a: { user: { id: 'u2' }, key: 'regular' } } as any)), /earned automatically/);
});
