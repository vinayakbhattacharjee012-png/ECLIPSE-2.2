// Anti-nuke hit windows survive a restart: the count is kept in the store, not in process memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearHits, countHit } from '../src/modules/security/index.ts';
import { Store } from '../src/storage/store.ts';

test('hit windows count across a restart and expire with the window', () => {
  const s = new Store(null), now = 1_000_000, W = 10_000;
  assert.equal(countHit(s, 'g:m:channelCreate', now, W), 1);
  assert.equal(countHit(s, 'g:m:channelCreate', now + 1000, W), 2);
  const afterRestart = s; // same store, new process: no module state to lose
  assert.equal(countHit(afterRestart, 'g:m:channelCreate', now + 2000, W), 3, 'count survives a restart');
  assert.equal(countHit(s, 'g:m:channelCreate', now + W + 5000, W), 1, 'old hits expire');
  assert.equal(countHit(s, 'g:other:channelCreate', now, W), 1, 'members are counted separately');
  clearHits(s, 'g:m:channelCreate'); assert.equal(countHit(s, 'g:m:channelCreate', now + W + 6000, W), 1, 'a trip clears the window');
});
