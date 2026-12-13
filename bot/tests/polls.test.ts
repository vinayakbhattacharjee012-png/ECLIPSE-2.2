import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { parseOptions, validatePicks, parseRank, irv, tally, castVote, card, closePoll, jobs, H, type Poll } from '../src/modules/polls/index.ts';

const poll = (o: Partial<Poll> = {}): Poll => ({ id: 1, gid: 'g1', q: 'Q?', desc: '', opts: ['A', 'B', 'C'], mode: 'single', max: 2, anon: false, hide: false, roles: [], ch: 'c1', by: 'u0', created: 0, dur: 60, end: 0, status: 'open', ...o });
const fake = (s: Store, sent: any[] = []) => ({ store: s, client: { guilds: { cache: new Map([['g1', { id: 'g1', name: 'G', members: { me: {} }, channels: { cache: new Map([['c1', { isSendable: () => true, permissionsFor: () => ({ has: () => true }),
  send: async (m: any) => { sent.push(m); return { id: 'm' + sent.length, edit: async () => {} }; }, messages: { fetch: async () => ({ edit: async () => {} }) } }]]) } }]]) } } }) as any;

test('options are trimmed, de-duplicated and limited', () => {
  assert.deepEqual(parseOptions('Yes | no | YES |  Maybe '), ['Yes', 'no', 'Maybe']);
  assert.deepEqual(parseOptions('a, b, c'), ['a', 'b', 'c']);
  assert.match(String(parseOptions('only one')), /at least 2/); assert.match(String(parseOptions(Array.from({ length: 11 }, (_, i) => 'o' + i).join('|'))), /At most 10/);
});

test('picks are validated per mode', () => {
  const s = poll(), m = poll({ mode: 'multi', max: 2 }), r = poll({ mode: 'ranked' });
  assert.deepEqual(validatePicks(s, [1, 1]), [1]); assert.match(String(validatePicks(s, [0, 1])), /exactly one/); assert.match(String(validatePicks(s, [5])), /does not exist/);
  assert.match(String(validatePicks(m, [0, 1, 2])), /at most 2/); assert.deepEqual(validatePicks(m, [2, 0]), [2, 0]);
  assert.deepEqual(validatePicks(r, parseRank('3 > 1, 2', 3)), [2, 0, 1]); assert.match(String(validatePicks(r, [])), /at least one/);
});

test('ranked choice eliminates the weakest option and honours second choices', () => {
  // A:2 first, B:2 first, C:1 first (C voter prefers B) → C out, B wins 3-2
  const r = irv(3, [[0, 1], [0, 2], [1, 0], [1, 2], [2, 1]]); assert.equal(r.winner, 1);
  assert.equal(irv(3, [[0], [0], [1]]).winner, 0, 'clear first-round majority');
  assert.equal(irv(2, []).winner, null, 'no ballots, no winner');
});

test('single, multi and ranked tallies; ties have no winner', () => {
  assert.deepEqual(tally(poll(), { a: [0], b: [0], c: [1] }), { counts: [2, 1, 0], voters: 3, winner: 0, tie: false });
  assert.equal(tally(poll(), { a: [0], b: [1] }).tie, true);
  assert.deepEqual(tally(poll({ mode: 'multi' }), { a: [0, 1], b: [1] }).counts, [1, 2, 0]);
  assert.equal(tally(poll({ mode: 'ranked' }), { a: [2, 0], b: [2, 1], c: [0, 2] }).winner, 2);
});

test('voting replaces the previous vote, honours roles and closed polls, never double counts', () => {
  const s = new Store(null), p = poll({ roles: ['r1'] });
  assert.match(castVote({ store: s }, p, 'u1', [], [0]), /do not have a role/);
  assert.match(castVote({ store: s }, p, 'u1', ['r1'], [0]), /Vote recorded/);
  assert.match(castVote({ store: s }, p, 'u1', ['r1'], [2]), /changed/);
  assert.deepEqual(s.get('pollv', 'g1:1'), { u1: [2] }, 'one entry per member');
  assert.match(castVote({ store: s }, poll({ status: 'closed' }), 'u2', [], [0]), /closed/);
  assert.match(castVote({ store: s }, poll({ end: 1000 }), 'u2', [], [0], 5000), /closed/, 'past its end time');
  assert.match(castVote({ store: s }, poll({ roles: [] }), 'u3', [], [9]), /does not exist/);
});

test('results stay hidden while voting when the poll says so, and anonymous polls never name voters', async () => {
  const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
  const hidden = txt(card(poll({ hide: true }), { a: [0] }, { name: 'G' }));
  assert.doesNotMatch(hidden, /█/); assert.match(hidden, /Voting\*\* · [^"]*hidden until close/);
  assert.match(txt(card(poll({ status: 'closed', hide: true }), { a: [0] }, { name: 'G' })), /█/);
  const s = new Store(null); s.set('poll', 'g1:1', poll({ anon: true })); s.set('pollv', 'g1:1', { u1: [0] });
  const r: any = await H['poll.results']({ store: s, guild: { id: 'g1' }, actor: { id: 'u0', permissions: { has: () => true } }, a: { id: 1, voters: true } } as any);
  assert.match(r.content, /anonymous/); assert.doesNotMatch(r.content, /u1/);
});

test('closing happens once, announces the winner, and a recurring poll queues its next run', async () => {
  const s = new Store(null), sent: any[] = [], d = fake(s, sent), g = d.client.guilds.cache.get('g1');
  s.set('poll', 'g1:1', poll({ recur: 'weekly', msg: 'm0' })); s.set('pollv', 'g1:1', { a: [1], b: [1], c: [0] });
  assert.equal(await closePoll(d, g, s.get<Poll>('poll', 'g1:1')!, 'timer'), true);
  assert.equal(await closePoll(d, g, s.get<Poll>('poll', 'g1:1')!, 'timer'), false, 'second close does nothing');
  assert.match(sent[0].content, /Result: \*\*B\*\* \(3 participants\)/);
  const next = s.entries<Poll>('poll', 'g1:').map(([, v]) => v).find((p) => p.id !== 1)!;
  assert.equal(next.status, 'scheduled'); assert.ok(s.entries('jobs').length >= 1);
  // the scheduled job publishes it exactly once
  await jobs!.publish({ guildId: 'g1', data: { id: next.id } }, d); await jobs!.publish({ guildId: 'g1', data: { id: next.id } }, d);
  assert.equal(s.get<Poll>('poll', `g1:${next.id}`)!.status, 'open'); assert.equal(sent.filter((m) => m.components?.length && !m.content).length, 1);
});
