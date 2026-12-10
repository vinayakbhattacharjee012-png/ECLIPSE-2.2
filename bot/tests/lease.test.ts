import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { InstanceLeaseManager } from '../src/core/lease.ts';

// One store stands in for the shared state two instances would both read (Supabase in production).
test('only one instance takes the lease; the other stays idle until the lease is released', async () => {
  const shared = new Store(null);
  let t1 = 0, t2 = 0;
  const a = new InstanceLeaseManager(shared, async () => { t1++; }, async () => {});
  const b = new InstanceLeaseManager(shared, async () => { t2++; }, async () => {});
  await a.start(); await b.start();
  assert.equal(t1, 1, 'first instance takes over'); assert.equal(t2, 0, 'second instance stays idle');
  await a.stop();
  await (b as any).tryAcquire();
  assert.equal(t2, 1, 'second instance takes over once the first releases');
  await b.stop();
});
