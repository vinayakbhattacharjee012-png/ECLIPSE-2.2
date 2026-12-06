import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { parseWhen, join, leave, noShows, csv, jobs, type Ev } from '../src/modules/events/index.ts';

const ev = (o: Partial<Ev> = {}): Ev => ({ n: 1, gid: 'g1', title: 'Night', desc: '', cat: 'gaming', host: 'h', co: [], start: Date.now() + 3600_000, end: Date.now() + 7200_000, cap: 2, ch: 'c1',
  status: 'open', going: [], wait: [], here: [], reminded: [], ts: 0, ...o });

test('when parses real dates only and applies the UTC offset', () => {
  assert.equal(parseWhen('2026-12-20 18:00', 0), Date.UTC(2026, 11, 20, 18));
  assert.equal(parseWhen('2026-12-20 18:00', 5), Date.UTC(2026, 11, 20, 13));
  for (const bad of ['2026-13-01 10:00', '2026-02-30 10:00', 'tomorrow', '2026-12-20 25:00']) assert.equal(parseWhen(bad), null, bad);
  assert.equal(parseWhen('2026-12-20 18:00', 20), null, 'offset out of range');
});

test('registration fills in order, then the waitlist; no duplicates', () => {
  const e = ev();
  assert.deepEqual(['a', 'b', 'c', 'a', 'c'].map((u) => join(e, u)), ['in', 'in', 'wait', 'dup', 'dup']);
  assert.deepEqual([e.going, e.wait], [['a', 'b'], ['c']]);
});

test('a freed place goes to the first waitlisted member; leaving the waitlist promotes nobody', () => {
  const e = ev(); for (const u of ['a', 'b', 'c', 'd']) join(e, u);
  assert.deepEqual(leave(e, 'a'), { left: true, promoted: 'c' });
  assert.deepEqual([e.going, e.wait], [['b', 'c'], ['d']]);
  assert.deepEqual(leave(e, 'd'), { left: true }); assert.deepEqual(leave(e, 'zz'), { left: false });
});

test('registration is closed once the event is live, cancelled or over', () => {
  for (const s of ['live', 'done', 'cancelled'] as const) assert.equal(join(ev({ status: s }), 'a'), 'closed');
  assert.equal(join(ev({ end: 1 }), 'a'), 'closed');
  assert.equal(join(ev({ cap: 0 }), 'a'), 'in', 'capacity 0 means unlimited');
});

test('no-shows are registered members who never checked in; export lists real members only', () => {
  const e = ev({ going: ['a', 'b'], wait: ['c'], here: ['a'] });
  assert.deepEqual(noShows(e), ['b']);
  assert.equal(csv(e), 'user_id,status,checked_in\na,registered,yes\nb,registered,no\nc,waitlist,no');
});

test('a reminder fires once, only while the event is still open', async () => {
  const s = new Store(null), sent: string[] = [];
  s.set('event', 'g1:1', ev({ going: ['a'] }));
  const ch = { send: async (m: any) => void sent.push(m.content) };
  const d: any = { store: s, client: { users: { fetch: async () => ({ send: async (m: any) => void sent.push('dm') }) }, guilds: { cache: new Map([['g1', { channels: { cache: new Map([['c1', ch]]) } }]]) } } };
  const job = { guildId: 'g1', data: { n: 1, m: 60 } };
  await jobs!.evremind(job, d); await jobs!.evremind(job, d);
  assert.equal(sent.length, 2, 'one channel post + one DM, not repeated');
  s.set('event', 'g1:1', { ...s.get<Ev>('event', 'g1:1')!, status: 'cancelled', reminded: [] });
  await jobs!.evremind({ guildId: 'g1', data: { n: 1, m: 15 } }, d);
  assert.equal(sent.length, 2, 'cancelled events send nothing');
});
