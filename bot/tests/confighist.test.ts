import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import * as CH from '../src/modules/backups/confighist.ts';
import * as web from '../src/web/confighist.ts';

const seed = () => {
  const s = new Store(null);
  s.set('cfg:automod', 'g1', { on: true, words: ['a'] }); s.set('cfg:levels', 'g1', { on: false });
  s.set('cfg:automod', 'g2', { on: false }); s.set('cfg:backup', 'g1', { hours: 24, jobId: 'j1' }); s.set('cases', 'g1:1', { n: 1 });
  return s;
};

test('capture takes only this server and only settings, never runtime-state collections', () => {
  const data = CH.capture(seed(), 'g1');
  assert.deepEqual(Object.keys(data), ['cfg:automod', 'cfg:levels']);
  assert.deepEqual(data['cfg:automod'], { on: true, words: ['a'] });
});

test('saving unchanged settings is idempotent, and only the newest revisions are kept', () => {
  const s = seed(), a = CH.save(s, 'g1', 'u1', 'first') as any, b = CH.save(s, 'g1', 'u1') as any;
  assert.equal(a.created, true); assert.equal(b.created, false); assert.equal(b.rev.id, a.rev.id);
  for (let i = 0; i < CH.KEEP + 5; i++) { s.set('cfg:levels', 'g1', { on: true, i }); CH.save(s, 'g1', 'u1'); }
  assert.equal(CH.revs(s, 'g1').length, CH.KEEP); assert.equal(CH.revs(s, 'g1')[0].id, CH.KEEP + 6);
});

test('compare lists added, removed and changed groups with the changed fields', () => {
  const ch = CH.compare({ 'cfg:a': { x: 1, y: 2 }, 'cfg:b': {} }, { 'cfg:a': { x: 1, y: 3, z: 1 }, 'cfg:c': {} });
  assert.deepEqual(ch, [{ collection: 'cfg:a', kind: 'changed', fields: ['y', 'z'] }, { collection: 'cfg:b', kind: 'removed', fields: [] }, { collection: 'cfg:c', kind: 'added', fields: [] }]);
});

test('rollback restores the revision, saves the current settings first, can be undone, and never touches another server', () => {
  const s = seed(), r1 = (CH.save(s, 'g1', 'u1') as any).rev.id;
  s.set('cfg:automod', 'g1', { on: false }); s.set('cfg:polls', 'g1', { ch: 'c' }); s.del('cfg:levels', 'g1');
  const after = CH.capture(s, 'g1');
  const out = CH.restore(s, 'g1', r1, 'u1') as any;
  assert.deepEqual(CH.capture(s, 'g1'), CH.revOf(s, 'g1', r1)!.data, 'settings match the revision');
  assert.equal(s.get('cfg:polls', 'g1'), undefined, 'a group that did not exist then is removed');
  assert.deepEqual(s.get('cfg:automod', 'g2'), { on: false }, 'other servers untouched');
  assert.deepEqual(s.get('cfg:backup', 'g1'), { hours: 24, jobId: 'j1' }, 'runtime state untouched');
  CH.restore(s, 'g1', out.safety, 'u1');
  assert.deepEqual(CH.capture(s, 'g1'), after, 'restoring the safety revision undoes the rollback');
  assert.match((CH.restore(s, 'g1', 999, 'u1') as any).error, /No settings revision/);
});

test('dashboard: admins save, only the owner rolls back and must confirm; revisions are per server', () => {
  const s = seed(), d = { store: s, client: null } as any;
  const g = { id: 'g1', ownerId: 'own', members: { cache: new Map() } } as any;
  const mem = (id: string, admin: boolean) => ({ id, permissions: { has: () => admin } }) as any;
  assert.equal((web.save(d, g, mem('u1', false), '') as any).ok, false);
  const saved = web.save(d, g, mem('u1', true), 'note') as any; assert.equal(saved.ok, true);
  s.set('cfg:levels', 'g1', { on: true });
  assert.deepEqual((web.compare(d, g, saved.data.id) as any).data.changes, [{ collection: 'levels', kind: 'changed', fields: ['on'] }]);
  assert.match((web.restore(d, g, mem('u1', true), saved.data.id, true) as any).error, /owner/);
  assert.match((web.restore(d, g, mem('own', true), saved.data.id, false) as any).error, /Confirm/);
  assert.equal((web.restore(d, g, mem('own', true), saved.data.id, true) as any).ok, true);
  assert.deepEqual(s.get('cfg:levels', 'g1'), { on: false });
  assert.equal(web.list(d, { ...g, id: 'g2' }).revisions.length, 0, 'g2 sees none of g1’s revisions');
});
