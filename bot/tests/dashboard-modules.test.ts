import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { appealsList, honeypotView, invitesView, suggestionsList } from '../src/web/control.ts';

const g: any = { id: 'g', members: { cache: new Map([['u1', { user: { username: 'alice' } }]]) }, channels: { cache: new Map([['c1', { name: 'trap' }]]) } };

test('honeypot view reports real trigger records and never invents detections', () => {
  const store = new Store(null), d = { store };
  assert.equal(honeypotView(d, g).total, 0);
  store.set('cfg:honeypot', 'g', { on: true, channel: 'c1', action: 'kick' });
  store.set('cfg:security', 'g', { incidents: [{ ts: 1, guard: 'honeypot', by: 'u1', note: 'posted in trap' }, { ts: 2, guard: 'ban', by: 'u1', note: 'other' }] });
  const v = honeypotView(d, g);
  assert.equal(v.on, true); assert.equal(v.channelName, 'trap'); assert.equal(v.action, 'kick'); assert.equal(v.total, 1); assert.equal(v.recent[0].name, 'alice');
});

test('invites view sums real counters and keeps pseudo-inviters apart from members', () => {
  const store = new Store(null), d = { store };
  store.set('invstats', 'g', { u1: { j: 5, l: 2, f: 1, r: 0 }, '~v': { j: 3, l: 0, f: 0, r: 0 } });
  const v = invitesView(d, g);
  assert.deepEqual(v.totals, { joins: 8, left: 2, fake: 1, rejoins: 0 }); assert.equal(v.vanity, 3);
  assert.deepEqual(v.top.map((t) => t.id), ['u1']); assert.equal(v.top[0].active, 3);
});

test('anonymous suggestions never expose their author', () => {
  const store = new Store(null), d = { store };
  store.set('suggestion', 'g:1', { n: 1, uid: 'u1', text: 'add a bot', anon: true, up: ['x'], down: [], status: 'open', ts: 1 });
  store.set('suggestion', 'g:2', { n: 2, uid: 'u1', text: 'named', anon: false, up: [], down: [], status: 'approved', ts: 2, by: 'u1' });
  const s = suggestionsList(d, g);
  assert.equal(s.items.find((x) => x.n === 1)!.author, null); assert.equal(s.items.find((x) => x.n === 2)!.author, 'alice');
  assert.equal(s.counts.open, 1); assert.equal(s.counts.approved, 1);
});

test('appeals view counts by status and never returns internal message ids', () => {
  const store = new Store(null), d = { store };
  store.set('appeals', 'g:1', { n: 1, userId: 'u1', type: 'ban', status: 'open', reason: 'mistake', extra: '', ts: 1, msg: 'secret-msg-id' });
  const a = appealsList(d, g);
  assert.equal(a.counts.open, 1); assert.equal(a.configured, false); assert.equal('msg' in a.items[0], false);
});
