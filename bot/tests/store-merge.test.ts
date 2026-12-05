import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/storage/store.ts';

// A stand-in for the shared Supabase row: two bot instances can point at the same one.
function sharedRemote(beforeFirstWrite?: (row: any) => void) {
  let row: any = null, interfered = false;
  const remote = {
    get row() { return row; },
    from() {
      return {
        select() { return { eq() { return { async maybeSingle() {
          const r = row ? { payload: structuredClone(row.payload), updated_at: row.updated_at } : null;
          if (!interfered && beforeFirstWrite) { interfered = true; beforeFirstWrite(row ??= { payload: {}, updated_at: '0' }); }
          return { data: r, error: null };
        } }; } }; },
        update(v: any) { return { eq() { return { eq(_c: string, at: string) { return { select() {
          const ok = !!row && row.updated_at === at;
          if (ok) row = { payload: v.payload, updated_at: v.updated_at };
          return Promise.resolve({ data: ok ? [{}] : [], error: null });
        } }; } }; } }; },
        insert(v: any) { return { select() {
          if (row) return Promise.resolve({ data: null, error: { code: '23505' } });
          row = { payload: v.payload, updated_at: v.updated_at };
          return Promise.resolve({ data: [{}], error: null });
        } }; },
      };
    },
  };
  return remote as typeof remote & { row: any };
}
const instance = (remote: any) => { const s = new Store(join(mkdtempSync(join(tmpdir(), 'eclipse-store-')), 'store.json')) as any; s.remote = remote; return s as Store; };
const save = (s: Store) => (s as any).flushAsync() as Promise<void>;

test('two instances saving at the same time keep each other\'s XP', async () => {
  const remote = sharedRemote(), a = instance(remote), b = instance(remote);
  a.set('wallet', 'g:1', { xp: 10 }); await save(a);
  b.set('wallet', 'g:2', { xp: 20 }); await save(b);         // used to overwrite g:1
  assert.deepEqual(remote.row.payload.wallet, { 'g:1': { xp: 10 }, 'g:2': { xp: 20 } });
  assert.deepEqual(b.get('wallet', 'g:1'), { xp: 10 }, 'the other instance\'s XP is adopted locally');
});

test('a save that loses the race re-reads, merges and retries without dropping changes', async () => {
  // someone else saves between our read and our write
  const remote = sharedRemote(row => { row.payload = { wallet: { 'g:9': { xp: 99 } } }; row.updated_at = '5'; });
  const a = instance(remote); a.set('wallet', 'g:1', { xp: 7 }); await save(a);
  assert.deepEqual(remote.row.payload.wallet, { 'g:9': { xp: 99 }, 'g:1': { xp: 7 } });
});

test('deletions are saved too, and do not remove other instances\' keys', async () => {
  const remote = sharedRemote(), a = instance(remote), b = instance(remote);
  a.set('wallet', 'g:1', { xp: 1 }); a.set('wallet', 'g:2', { xp: 2 }); await save(a);
  b.set('wallet', 'g:3', { xp: 3 }); await save(b);
  a.del('wallet', 'g:1'); await save(a);
  assert.deepEqual(remote.row.payload.wallet, { 'g:2': { xp: 2 }, 'g:3': { xp: 3 } });
});

test('a failed save keeps its changes queued for the next attempt', async () => {
  const remote = sharedRemote(); const a = instance(remote); a.set('wallet', 'g:1', { xp: 5 });
  const real = remote.from; let fail = true;
  remote.from = () => { if (fail) { fail = false; throw new Error('network down'); } return real(); };
  await save(a); assert.equal(remote.row, null, 'nothing saved when the write failed');
  assert.ok((a as any).touched.has('wallet\0g:1'), 'the change is still queued');
  await save(a); assert.deepEqual(remote.row!.payload.wallet, { 'g:1': { xp: 5 } });
});
