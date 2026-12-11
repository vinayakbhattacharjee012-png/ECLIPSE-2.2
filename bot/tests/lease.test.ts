import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/storage/store.ts';
import { InstanceLeaseManager, fileLease, supabaseLease, type LeaseBackend } from '../src/core/lease.ts';

const copy = (store: Store, backend?: LeaseBackend) => {
  const seen = { took: 0, lost: 0 };
  const m = new InstanceLeaseManager(store, async () => { seen.took++; }, async () => { seen.lost++; }, backend);
  return { m, seen };
};

test('memory: only one copy takes the lease; the other takes over once it is handed back', async () => {
  const shared = new Store(null);
  const a = copy(shared), b = copy(shared);
  await a.m.start(); await b.m.start();
  assert.equal(a.seen.took, 1, 'first copy runs the bot');
  assert.equal(b.seen.took, 0, 'second copy stays on standby');
  await a.m.tick();
  assert.equal(a.seen.took, 1, 'renewing is not a second takeover');
  await a.m.stop();
  assert.equal(a.seen.lost, 0, 'stopping on purpose is not reported as losing the lease');
  await b.m.tick();
  assert.equal(b.seen.took, 1, 'standby copy takes over once the lease is handed back');
  await b.m.stop();
});

test('file lock: a second copy on the same machine waits until the first hands the lock back', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lease-')), 'eclipse.lock');
  const s = new Store(null);
  const a = copy(s, fileLease(path)), b = copy(s, fileLease(path));
  await a.m.start(); await b.m.start();
  assert.equal(a.seen.took, 1); assert.equal(b.seen.took, 0);
  await a.m.stop();
  assert.equal(existsSync(path), false, 'the lock is removed on a clean stop');
  await b.m.tick();
  assert.equal(b.seen.took, 1);
  await b.m.stop();
});

test('file lock: an expired lock is taken over; a fresh unreadable one is respected', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lease-')), 'eclipse.lock');
  const l = fileLease(path);
  writeFileSync(path, JSON.stringify({ owner: 'crashed', expiresAt: Date.now() - 1 }));
  assert.equal(await l.claim('me', Date.now(), 60_000), true, 'a crashed copy does not block forever');
  writeFileSync(path, ''); // another copy is halfway through writing its lock
  assert.equal(await l.claim('other', Date.now(), 60_000), false);
  const old = new Date(Date.now() - 120_000); utimesSync(path, old, old);
  assert.equal(await l.claim('other', Date.now(), 60_000), true, 'but an old unreadable file is not a lock');
});

// The PostgREST calls the Supabase lease makes, with Postgres row semantics: `->>` yields text, so lt compares text.
function fakeSupabase() {
  const rows = new Map<string, any>();
  const field = (row: any, path: string) => { const v = row?.payload?.[path.split('->>')[1]]; return v === undefined ? null : String(v); };
  const holds = (row: any, expr: string) => {
    const [, path, op, value] = expr.match(/^(payload->>\w+)\.(eq|lt)\.(.*)$/)!;
    const v = field(row, path);
    return v !== null && (op === 'eq' ? v === value : v < value);
  };
  return {
    rows,
    from(table: string) {
      assert.equal(table, 'eclipse_store');
      let op: any;
      const where: ((r: any) => boolean)[] = [];
      const q: any = {
        upsert: (row: any, o: any) => { assert.equal(o.ignoreDuplicates, true); op = { insert: row }; return q; },
        update: (values: any) => { op = { update: values }; return q; },
        eq: (col: string, v: any) => { where.push((r) => r[col] === v); return q; },
        or: (expr: string) => { const any = expr.split(','); where.push((r) => any.some((e) => holds(r, e))); return q; },
        filter: (col: string, o: string, v: string) => { where.push((r) => holds(r, `${col}.${o}.${v}`)); return q; },
        select: () => q,
        then: (ok: any, fail: any) => {
          const data: any[] = [];
          if (op.insert) { if (!rows.has(op.insert.store_key)) { rows.set(op.insert.store_key, structuredClone(op.insert)); data.push({}); } }
          else for (const [k, r] of rows) if (where.every((w) => w(r))) { rows.set(k, { ...r, ...structuredClone(op.update) }); data.push({}); }
          return Promise.resolve({ data, error: null }).then(ok, fail);
        },
      };
      return q;
    },
  };
}

test('supabase: one owner at a time; renewal keeps it; expiry or release hands it over', async () => {
  const db = fakeSupabase(), l = supabaseLease(db);
  const t0 = 1_765_000_000_000;
  assert.equal(await l.claim('aaa', t0, 60_000), true, 'first claim creates the lease row');
  assert.equal(await l.claim('bbb', t0 + 1_000, 60_000), false, 'another copy is refused while the lease is live');
  assert.equal(await l.claim('aaa', t0 + 20_000, 60_000), true, 'the holder renews');
  assert.equal(await l.claim('bbb', t0 + 79_000, 60_000), false, 'renewal pushed the expiry out');
  assert.equal(await l.claim('bbb', t0 + 81_000, 60_000), true, 'an expired lease is taken over');
  await l.release('aaa');
  assert.equal(db.rows.get('instance_lease').payload.owner, 'bbb', 'a copy that lost the lease cannot release the new holder');
  await l.release('bbb');
  assert.equal(await l.claim('aaa', t0 + 82_000, 60_000), true, 'a released lease is free at once');
});

test('an unreachable lease record: the holder keeps running until its lease would expire, then stands by', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_765_000_000_000 });
  let down = false;
  const flaky: LeaseBackend = { kind: 'memory', claim: async () => { if (down) throw new Error('network down'); return true; }, release: async () => {} };
  const a = copy(new Store(null), flaky);
  await a.m.tick();
  assert.equal(a.seen.took, 1);
  down = true;
  t.mock.timers.setTime(1_765_000_030_000);
  await a.m.tick();
  assert.equal(a.seen.lost, 0, 'a short outage does not take the bot offline');
  t.mock.timers.setTime(1_765_000_061_000);
  await a.m.tick();
  assert.equal(a.seen.lost, 1, 'past its own expiry another copy may hold the lease, so this one stands by');
});
