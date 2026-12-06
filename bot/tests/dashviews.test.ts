import test from 'node:test';
import assert from 'node:assert/strict';
import { eventStats, resultText, H, type Ev } from '../src/modules/events/index.ts';
import { casesList, caseDetail, staffStats, eventsView } from '../src/web/control.ts';
import { Store } from '../src/storage/store.ts';

const ev = (o: Partial<Ev>): Ev => ({ n: 1, gid: 'g', title: 'T', desc: '', cat: 'gaming', host: 'h1', co: [], start: 1, end: 2, cap: 10, ch: 'c', status: 'done', going: ['a', 'b'], wait: [], here: ['a'], reminded: [], ts: 0, ...o });
const g: any = { id: 'g', members: { cache: new Map([['u1', { user: { username: 'alice' } }]]) } };

test('event analytics count real events and average attendance only over finished events', () => {
  const s = eventStats([ev({}), ev({ n: 2, status: 'open', going: ['a'], here: [] }), ev({ n: 3, status: 'cancelled', cat: 'qa' })]);
  assert.deepEqual([s.total, s.active, s.completed, s.cancelled, s.registrations], [3, 1, 1, 1, 5]);
  assert.equal(s.avgAttendance, 50); assert.equal(s.categories[0][0], 'gaming'); assert.equal(eventStats([]).avgAttendance, null);
  assert.match(resultText(ev({ title: 'Cup' }), { first: 'x', second: 'y', ts: 1, by: 'h' }), /🥇 <@x>[\s\S]*🥈 <@y>/);
});

test('/event result only after the event ended, only registered members, once, and without handing out rewards', async () => {
  const store = new Store(null); store.set('event', 'g:1', ev({ status: 'live' })); const said: string[] = [];
  const c = (a: any): any => ({ store, guild: { id: 'g', channels: { cache: new Map([['c', { send: async (m: any) => void said.push(m.content) }]]) } }, actor: { id: 'h1', permissions: { has: () => true } }, client: {}, confirm: async () => true, a: { id: 1, ...a } });
  assert.match(String(await H['event.result'](c({ first: { id: 'a' } }))), /End the event first/);
  store.set('event', 'g:1', ev({ status: 'done' }));
  assert.match(String(await H['event.result'](c({ first: { id: 'zzz' } }))), /not registered/);
  assert.match(String(await H['event.result'](c({ first: { id: 'a' }, second: { id: 'a' } }))), /different member/);
  assert.match(String(await H['event.result'](c({ first: { id: 'a' }, second: { id: 'b' } }))), /Results published/); assert.match(said[0], /🥇 <@a>/);
  assert.match(String(await H['event.result'](c({ first: { id: 'b' } }))), /already published/);
});

test('case explorer filters, paginates and links member history and appeals from real records', () => {
  const store = new Store(null), d = { store };
  for (let n = 1; n <= 20; n++) store.set('cases', `g:${n}`, { n, type: n % 2 ? 'warn' : 'ban', userId: n === 3 || n === 7 ? 'u1' : 'u9', modId: 'm1', reason: n === 7 ? 'spamming links' : 'x', ts: Date.now() - n * 1000 });
  store.set('appeals', 'g:1', { n: 1, userId: 'u1', type: 'ban', reason: 'sorry', status: 'open', ts: 1 });
  const all = casesList(d, g, {}); assert.equal(all.total, 20); assert.equal(all.pages, 2); assert.equal(all.items[0].n, 20); assert.equal(all.stats.openAppeals, 1);
  assert.equal(casesList(d, g, { type: 'ban' }).total, 10); assert.equal(casesList(d, g, { search: 'alice' }).total, 2, 'matches by resolved username'); assert.equal(casesList(d, g, { search: 'spamming' }).total, 1); assert.equal(casesList(d, g, { search: '7' }).items[0].n, 7);
  const det: any = caseDetail(d, g, 7); assert.equal(det.previous, 1); assert.equal(det.appeals.length, 1); assert.equal((caseDetail(d, g, 999) as any).ok, false);
  const st = staffStats(d, g); assert.equal(st.staff[0].cases, 20); assert.equal(st.staff.length, 1);
  store.set('event', 'g:1', ev({})); assert.equal(eventsView(d, g).events[0].going.length, 2);
});
