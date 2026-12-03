import test from 'node:test';
import assert from 'node:assert';
import { Store } from '../src/storage/store.ts';
import { InstanceLeaseManager } from '../src/core/lease.ts';

test('Single instance lease coordination with fake store', async () => {
  const sharedStore = new Store(':memory:');

  let active1 = 0;
  let active2 = 0;

  const m1 = new InstanceLeaseManager(
    sharedStore,
    async () => { active1++; },
    async () => { active1--; }
  );

  const m2 = new InstanceLeaseManager(
    sharedStore,
    async () => { active2++; },
    async () => { active2--; }
  );

  // Start instance 1
  await m1.start();
  assert.strictEqual(active1, 1, 'Instance 1 should acquire lease and start');
  assert.strictEqual(active2, 0, 'Instance 2 should remain idle while instance 1 holds lease');

  // Start instance 2 (should see active lease and stay idle)
  await m2.start();
  assert.strictEqual(active2, 0, 'Instance 2 should remain idle');

  // Stop instance 1
  await m1.stop();
  assert.strictEqual(active1, 0, 'Instance 1 should relinquish lease');

  // Trigger instance 2 check / acquisition
  await (m2 as any).tryAcquire();
  assert.strictEqual(active2, 1, 'Instance 2 should take over once instance 1 lease expires/stops');

  await m2.stop();
});
