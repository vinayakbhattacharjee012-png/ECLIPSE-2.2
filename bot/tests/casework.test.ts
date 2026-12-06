import test from 'node:test';
import assert from 'node:assert/strict';
import { addEvidence, addNote, assign, extraOf, setStatus } from '../src/modules/casework/index.ts';
import { caseAction } from '../src/web/control.ts';
import { Store } from '../src/storage/store.ts';

test('status, notes, evidence validate and log changes', () => {
  const s = new Store(null); s.set('cases', '1:5', { n: 5, type: 'warn', userId: 'x', modId: 'm', reason: 'r', ts: 1 });
  assert.equal(setStatus(s, '1', 5, 'm', 'bogus') !== null, true);
  assert.equal(setStatus(s, '1', 5, 'm', 'resolved', 1000), null);
  assert.equal(extraOf(s, '1', 5).resolved, 1000);
  assert.notEqual(addNote(s, '1', 5, 'm', ''), null);
  assert.equal(addNote(s, '1', 5, 'm', 'hello'), null);
  assert.notEqual(addEvidence(s, '1', 5, 'm', 'http://x.com/a', ''), null);
  assert.equal(addEvidence(s, '1', 5, 'm', 'https://x.com/a', 'shot'), null);
  assert.equal(assign(s, '1', 5, 'm', 'u2'), null);
  const x = extraOf(s, '1', 5);
  assert.equal(x.assignee, 'u2'); assert.equal(x.notes.length, 1); assert.equal(x.evidence.length, 1); assert.ok(x.log.length >= 2);
});
test('dashboard assign rejects members who cannot moderate', () => {
  const s = new Store(null), g: any = { id: '1', members: { cache: new Map([['u', { permissions: { has: () => false } }]]) } };
  const r: any = caseAction({ store: s, client: {} } as any, g, 'a', 1, 'assign', { staff: 'u' });
  assert.equal(r.ok, false);
  assert.equal((caseAction({ store: s, client: {} } as any, g, 'a', 1, 'nope', {}) as any).ok, false);
});
