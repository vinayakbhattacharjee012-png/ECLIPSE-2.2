import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstTime } from '../src/core/dedupe.ts';

test('a repeated event id is handled once; a new id passes; an old id passes again after the window', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  assert.equal(firstTime('dup-1'), true);
  assert.equal(firstTime('dup-1'), false);
  assert.equal(firstTime('dup-2'), true);
  t.mock.timers.setTime(1_000_000 + 61_000);
  assert.equal(firstTime('dup-1'), true);
});
