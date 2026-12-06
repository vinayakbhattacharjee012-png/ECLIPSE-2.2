import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BONUS_CAP, HOUR, bonusFrom, messageCounts, recordMessage, validInvites } from '../src/modules/giveaways/activity.ts';
import { Store } from '../src/storage/store.ts';

const NOW = Date.parse('2026-12-02T12:00:00Z');

test('messages: lifetime total and a rolling 7-day count', () => {
  const s = new Store(null);
  recordMessage(s, 'g1', 'u1', NOW - 10 * 24 * HOUR); // 10 days ago: counts toward lifetime only
  for (let i = 0; i < 3; i++) recordMessage(s, 'g1', 'u1', NOW - 2 * HOUR);
  recordMessage(s, 'g1', 'u1', NOW);
  assert.deepEqual(messageCounts(s, 'g1', 'u1', NOW), { total: 5, week: 4 });
  assert.deepEqual(messageCounts(s, 'g1', 'u1', NOW + 8 * 24 * HOUR), { total: 5, week: 0 }, 'the window slides past old messages');
  assert.ok(s.get<any>('msgs', 'g1:u1').h.length <= 168, 'buckets stay bounded');
});

test('invites: joins minus leaves, never negative', () => {
  assert.equal(validInvites({ j: 7, l: 2 }), 5); assert.equal(validInvites({ j: 1, l: 4 }), 0); assert.equal(validInvites(undefined), 0);
});

test('bonus entries: one per block, capped, with a breakdown', () => {
  assert.deepEqual(bonusFrom(10, 0, 0, { invites: 5 }).n, 2);
  assert.equal(bonusFrom(999, 999, 0, { invites: 1, messages: 1 }).n, BONUS_CAP);
  assert.deepEqual(bonusFrom(4, 0, 0, { invites: 5 }), { n: 0, lines: [] });
});

test('weekly bonus: one entry per block of messages in the last 7 days', () => {
  assert.deepEqual(bonusFrom(0, 0, 45, { week: 20 }), { n: 2, lines: ['+2 for 45 messages this week'] });
});
