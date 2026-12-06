import test from 'node:test';
import assert from 'node:assert/strict';
import { score } from '../src/modules/suspicious/index.ts';
import { dismissSus, susList, saveSus, saveAimod } from '../src/web/control.ts';
import { Store } from '../src/storage/store.ts';

const DAY = 86_400_000;
test('a normal old account scores zero', () => assert.equal(score({ ageMs: 400 * DAY, noAvatar: false, name: 'sam', recentJoins: 1 }).score, 0));
test('new account with link name in a join burst is flagged with reasons', () => {
  const r = score({ ageMs: DAY / 2, noAvatar: true, name: 'discord.gg/x', recentJoins: 6 });
  assert.equal(r.score, 100); assert.equal(r.reasons.length, 4);
});
test('week-old account alone stays under the default threshold', () => assert.ok(score({ ageMs: 3 * DAY, noAvatar: false, name: 'a', recentJoins: 1 }).score < 50));
test('dashboard can dismiss a record and change sensitivity within bounds', () => {
  const store = new Store(null); const d = { store }, g = { id: '1', members: { cache: new Map() } };
  store.set('sus', '1:2', { gid: '1', uid: '2', name: 'x', score: 60, reasons: [], ts: 1, status: 'open' });
  assert.deepEqual(dismissSus(d, g, '2'), { ok: true }); assert.equal(susList(d, g).items[0].status, 'dismissed');
  assert.equal((saveSus(d, g, { min: 5 }) as any).ok, false); assert.deepEqual(saveSus(d, g, { min: 70, on: false }), { ok: true });
  assert.equal(susList(d, g).on, false); assert.equal(susList(d, g).min, 70);
  assert.equal((saveAimod(d, g, { on: true }) as any).ok, false);
});
