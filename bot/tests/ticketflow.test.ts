// Ticket workflow stages and private notes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addNote, flowOf, MAX_NOTES, moveTo, stageOf } from '../src/modules/tickets/flow.ts';
import { Store } from '../src/storage/store.ts';

test('stage follows the ticket and only allowed moves work', () => {
  const s = new Store(null), t: any = { number: 1 }; assert.equal(stageOf(flowOf(s, 'g', 1), t), 'open'); t.claimed = 'u'; assert.equal(stageOf(flowOf(s, 'g', 1), t), 'assigned');
  assert.equal(moveTo(s, 'g', t, 'm', 'in_progress'), null); assert.equal(stageOf(flowOf(s, 'g', 1), t), 'in_progress');
  assert.match(moveTo(s, 'g', t, 'm', 'open')!, /can move to/); assert.match(moveTo(s, 'g', t, 'm', 'nope')!, /Stage must be/); assert.match(moveTo(s, 'g', t, 'm', 'in_progress')!, /Already/);
  assert.equal(moveTo(s, 'g', t, 'm', 'resolved'), null); assert.deepEqual(flowOf(s, 'g', 1).log.map((l) => l.to), ['in_progress', 'resolved']);
  t.closed = Date.now(); assert.equal(stageOf(flowOf(s, 'g', 1), t), 'closed'); assert.match(moveTo(s, 'g', t, 'm', 'in_progress')!, /closed/);
  assert.equal(stageOf(flowOf(s, 'g', 2), { claimed: undefined }), 'open', 'other tickets and servers are separate'); assert.equal(flowOf(s, 'other', 1).log.length, 0);
});
test('private notes are validated, capped and live apart from the ticket record', () => {
  const s = new Store(null); assert.match(addNote(s, 'g', 1, 'm', '  ')!, /1-500/); assert.match(addNote(s, 'g', 1, 'm', 'x'.repeat(501))!, /1-500/); assert.equal(addNote(s, 'g', 1, 'm', 'watch this user'), null);
  assert.equal(flowOf(s, 'g', 1).notes[0].t, 'watch this user'); assert.equal(s.get('ticket', 'g:1'), undefined, 'notes never touch the ticket record');
  for (let i = 1; i < MAX_NOTES; i++) addNote(s, 'g', 1, 'm', `n${i}`); assert.match(addNote(s, 'g', 1, 'm', 'one more')!, /can hold/);
});

import { MOVES, movesOf, saveMoves, STAGES } from '../src/modules/tickets/flow.ts';
test('workflow moves are configurable per server, validated, and used by moveTo', () => {
  const s = new Store(null), t: any = { number: 1 }; assert.deepEqual(movesOf(s, 'g'), MOVES);
  assert.match(saveMoves(s, 'g', null)!, /Send the allowed/); assert.match(saveMoves(s, 'g', { ...MOVES, open: ['open'] })!, /other stages/); assert.match(saveMoves(s, 'g', { ...MOVES, open: ['bogus'] })!, /other stages/);
  assert.match(saveMoves(s, 'g', { ...MOVES, open: [] })!, /must be able to move/); assert.match(saveMoves(s, 'g', { open: ['resolved'] })!, /Moves for assigned/);
  assert.equal(saveMoves(s, 'g', Object.fromEntries(STAGES.map((a) => [a, a === 'open' ? ['resolved'] : [...MOVES[a]]]))), null);
  assert.match(moveTo(s, 'g', t, 'm', 'in_progress')!, /can move to: resolved/); assert.equal(moveTo(s, 'g', t, 'm', 'resolved'), null);
  assert.equal(moveTo(s, 'other', { number: 1 }, 'm', 'in_progress'), null, 'another server still allows the default move'); assert.deepEqual(movesOf(s, 'other'), MOVES, 'another server keeps the defaults');
});
