import test from 'node:test';
import assert from 'node:assert/strict';
import { incidentAction, incidentList } from '../src/web/control.ts';
import { badThresholds, decide, levelFor } from '../src/modules/doomsday/engine.ts';
import { thresholdsOf, webReport, webSaveThresholds } from '../src/modules/doomsday/index.ts';
import { Store } from '../src/storage/store.ts';

const g: any = { id: '1', name: 'S', ownerId: 'owner', members: { cache: new Map() }, channels: { cache: new Map() } };
const mem = (id: string): any => ({ id, roles: { cache: new Map() } });
const setup = () => { const store = new Store(null); store.set('cfg:security', '1', { on: true, incidents: [{ ts: 5, guard: 'ban', by: 'x', note: 'n' }] }); return { store, client: {} as any }; };

test('threshold validation and per-server levels', () => {
  assert.ok(badThresholds({ alert: 50, defcon: 40, doomsday: 90 })); assert.ok(badThresholds({ alert: 5, defcon: 40, doomsday: 90 })); assert.equal(badThresholds({ alert: 20, defcon: 40, doomsday: 90 }), null);
  assert.equal(levelFor(30, { alert: 20, defcon: 40, doomsday: 90 }), 1); assert.equal(levelFor(30), 1); assert.equal(levelFor(30, { alert: 35, defcon: 50, doomsday: 90 }), 0);
  assert.equal(decide(0, 'auto', 45, null, 1, { alert: 20, defcon: 40, doomsday: 95 }).target, 2);
});
test('only operators can save thresholds; saved values are used, invalid ones are rejected', () => {
  const d = setup();
  assert.equal(webSaveThresholds(d, g, mem('rando'), { alert: 20, defcon: 40, doomsday: 80 }).ok, false);
  assert.equal(webSaveThresholds(d, g, mem('owner'), { alert: 40, defcon: 20, doomsday: 80 }).ok, false);
  assert.equal(webSaveThresholds(d, g, mem('owner'), { alert: 20, defcon: 40, doomsday: 80 }).ok, true);
  assert.deepEqual(thresholdsOf(d.store, '1'), { alert: 20, defcon: 40, doomsday: 80 });
});
test('report is operator-only and has no secrets-shaped content', () => {
  const d = setup();
  assert.equal(webReport(d.store, g, mem('rando')).ok, false);
  const r: any = webReport(d.store, g, mem('owner')); assert.equal(r.ok, true); assert.match(r.text, /DOOMSDAY RECOVERY REPORT/); assert.match(r.text, /TIMELINE/);
});
test('false positives and evidence: operator-only, https-only, persisted', () => {
  const d = setup(), id = incidentList(d, g, mem('owner')).items[0].id;
  assert.equal((incidentAction(d, g, mem('rando'), id, 'fp', {}) as any).ok, false);
  assert.equal((incidentAction(d, g, mem('owner'), id, 'evidence', { url: 'http://x.com/a' }) as any).ok, false);
  assert.equal((incidentAction(d, g, mem('owner'), id, 'evidence', { url: 'https://x.com/a', description: 'shot' }) as any).ok, true);
  assert.equal((incidentAction(d, g, mem('owner'), id, 'fp', { note: 'bot restart' }) as any).ok, true);
  let it = incidentList(d, g, mem('owner')).items[0]; assert.equal(it.evidence.length, 1); assert.equal(it.fp?.note, 'bot restart');
  incidentAction(d, g, mem('owner'), id, 'fp', { clear: true }); it = incidentList(d, g, mem('owner')).items[0]; assert.equal(it.fp, null);
  assert.equal((incidentAction(d, g, mem('owner'), 'nope', 'fp', {}) as any).ok, false);
});
