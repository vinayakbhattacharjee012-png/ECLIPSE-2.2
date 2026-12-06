import test from 'node:test';
import assert from 'node:assert/strict';
import { securityOverview } from '../src/web/control.ts';
import { Store } from '../src/storage/store.ts';

const g: any = { id: '1', members: { cache: new Map(), me: { permissions: { has: () => false } } } };
test('score is a checklist: nothing on scores 0, missing permissions are listed', () => {
  const d = { store: new Store(null) }, r = securityOverview(d, g);
  assert.equal(r.score, 0); assert.ok(r.perms.every((p) => !p.has)); assert.equal(r.incidents.total, 0); assert.ok(r.guards.length > 10);
});
test('repeat actors need two incidents in 30 days', () => {
  const store = new Store(null), now = 1_000_000_000;
  store.set('cfg:security', '1', { on: true, incidents: [{ ts: now - 1000, guard: 'ban', by: 'a', note: '' }, { ts: now - 2000, guard: 'ban', by: 'a', note: '' }, { ts: now - 3000, guard: 'kick', by: 'b', note: '' }] });
  const r = securityOverview({ store }, g, now);
  assert.deepEqual(r.incidents.repeat.map((x) => x.id), ['a']); assert.equal(r.incidents.d7, 3); assert.equal(r.score, 30);
});
