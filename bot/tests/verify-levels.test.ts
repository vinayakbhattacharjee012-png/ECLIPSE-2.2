import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS, resolveLevel } from '../src/modules/verification/challenge.ts';
import { catalog } from '../src/registry/defs.ts';

test('three verification levels map to distinct setups; explicit options win', () => {
  assert.deepEqual(Object.keys(LEVELS), ['1', '2', '3']);
  assert.deepEqual(resolveLevel(undefined, {}), { level: 1, mode: 'button', difficulty: 'easy', failure: 'silent', minAgeDays: 0 });
  assert.deepEqual(resolveLevel(2, {}), { level: 2, mode: 'hybrid', difficulty: 'medium', failure: 'cooldown', minAgeDays: 7 });
  assert.deepEqual(resolveLevel('3', {}), { level: 3, mode: 'captcha', difficulty: 'hard', failure: 'quarantine', minAgeDays: 0 });
  assert.equal(resolveLevel(3, { failure: 'kick', minAge: 30 })!.failure, 'kick'); assert.equal(resolveLevel(3, { minAge: 30 })!.minAgeDays, 30);
  assert.equal(resolveLevel(4, {}), undefined); assert.equal(resolveLevel(0, {}), undefined);
});
test('verify setup takes a level; role is first so the prefix form works', () => {
  const b = catalog.base('verify', 'setup')!;
  assert.deepEqual(b.opts.slice(0, 2).map((o) => o.n), ['role', 'level']); assert.equal(b.opts.find((o) => o.n === 'mode')!.req, false);
});

import { parseDurationStrict } from '../src/modules/util.ts';
import { drawWinners } from '../src/modules/giveaways/index.ts';
test('giveaway durations need a unit and accept compound values; minutes option is removed', () => {
  assert.equal(parseDurationStrict('30m'), 1_800_000); assert.equal(parseDurationStrict('2h'), 7_200_000); assert.equal(parseDurationStrict('1d 12h'), 129_600_000);
  assert.equal(parseDurationStrict('1h30m'), 5_400_000); assert.equal(parseDurationStrict('2 hours'), 7_200_000); assert.equal(parseDurationStrict('1.5h'), 5_400_000);
  assert.equal(parseDurationStrict('1w'), 604_800_000); assert.equal(parseDurationStrict('1 day and 2 hours'), 93_600_000);
  for (const bad of ['30', '0m', 'abc', '', 'm', '10x', '-5m']) assert.equal(parseDurationStrict(bad), null, bad);
  const start = catalog.base('giveaway', 'create')!, edit = catalog.base('giveaway', 'edit')!;
  assert.ok(!start.opts.some((o) => o.n === 'minutes') && start.opts.find((o) => o.n === 'duration')!.req);
  assert.ok(start.opts.length <= 25, 'Discord allows at most 25 options per subcommand');
  assert.deepEqual(start.opts.slice(0, 2).map((o) => o.n), ['prize', 'duration']);
  assert.ok(!edit.opts.some((o) => o.n === 'add_minutes') && edit.opts.some((o) => o.n === 'add_time'));
  assert.equal(typeof drawWinners, 'function');
});
