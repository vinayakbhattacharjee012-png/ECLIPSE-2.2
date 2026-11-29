import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { Store } from '../src/storage/store.ts';

interface Row { payload: any; updated_at: string }
/** Fake of just the Supabase calls Store uses. */
const fake = (row: Row | null, opts: { failRead?: boolean; failWrite?: boolean } = {}) => {
  const calls: any[] = [];
  const client = { from: (t: string) => ({
    select: () => ({ eq: (_c: string, k: string) => ({ maybeSingle: async () => { calls.push(['select', t, k]); return opts.failRead ? { data: null, error: new Error('read boom') } : { data: row, error: null }; } }) }),
    upsert: async (v: any, o: any) => { calls.push(['upsert', t, v.store_key, o]); if (opts.failWrite) return { error: new Error('write boom') }; row = { payload: v.payload, updated_at: v.updated_at }; return { error: null }; },
  }) };
  return { client, calls, row: () => row };
};
class T extends Store { c: any; constructor(f: string | null, c: any) { super(f); this.c = c; } protected async connect() { if (this.c instanceof Error) throw this.c; return this.c; } }
const dir = () => join(mkdtempSync(join(tmpdir(), 'eclipse-store-')), 'eclipse.json');
const set = (v?: string) => { for (const k of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY']) { if (v) process.env[k] = v; else delete process.env[k]; } };
afterEach(() => set());

test('without SUPABASE_URL / SUPABASE_SECRET_KEY it uses the local file exactly as before', async () => {
  const f = dir(), s = new T(f, new Error('must not connect')); await s.load();
  s.set('c', 'k', { n: 1 }); s.flush(); assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { c: { k: { n: 1 } } });
  set('x'); delete process.env.SUPABASE_SECRET_KEY; const s2 = new T(f, new Error('must not connect')); await s2.load(); assert.deepEqual(s2.get('c', 'k'), { n: 1 }); // one of the two missing
});
test('memory-only stores never touch Supabase', async () => { set('x'); const s = new T(null, new Error('must not connect')); await s.load(); s.set('a', 'b', 1); assert.equal(s.get('a', 'b'), 1); });
test('loads from Supabase into a synchronous cache, then upserts debounced writes with the required call shape', async () => {
  set('x'); const f = dir(), db = fake({ payload: { c: { a: 1 } }, updated_at: '2999-01-01T00:00:00Z' }), s = new T(f, db.client); await s.load();
  assert.equal(s.get('c', 'a'), 1); assert.deepEqual(s.entries('c'), [['a', 1]]);
  s.set('c', 'b', 2); s.set('c', 'c', 3); s.del('c', 'a'); assert.equal(db.calls.filter((c) => c[0] === 'upsert').length, 0); // debounced, nothing sent yet
  await s.flushAsync(); const ups = db.calls.filter((c) => c[0] === 'upsert'); assert.equal(ups.length, 1); assert.deepEqual(ups[0].slice(1, 4), ['eclipse_store', 'global_state', { onConflict: 'store_key' }]);
  assert.deepEqual(db.row()!.payload, { c: { b: 2, c: 3 } }); assert.ok(!existsSync(f), 'no local file when Supabase works');
});
test('first run: Supabase empty + local file present => local data is uploaded (migration)', async () => {
  set('x'); const f = dir(); writeFileSync(f, JSON.stringify({ guilds: { g1: { name: 'A' } } })); const db = fake(null), s = new T(f, db.client); await s.load();
  assert.deepEqual(db.row()!.payload, { guilds: { g1: { name: 'A' } } }); assert.equal(s.get('guilds', 'g1').name, 'A');
});
test('Supabase newer than the local file wins; a newer local file (written during an outage) is pushed up', async () => {
  set('x'); const f = dir(); writeFileSync(f, JSON.stringify({ c: { v: 'local' } }));
  utimesSync(f, new Date('2020-01-01'), new Date('2020-01-01')); let db = fake({ payload: { c: { v: 'remote' } }, updated_at: '2026-01-01T00:00:00Z' }); let s = new T(f, db.client); await s.load(); assert.equal(s.get('c', 'v'), 'remote');
  utimesSync(f, new Date('2030-01-01'), new Date('2030-01-01')); db = fake({ payload: { c: { v: 'remote' } }, updated_at: '2026-01-01T00:00:00Z' }); s = new T(f, db.client); await s.load(); assert.equal(s.get('c', 'v'), 'local'); assert.equal(db.row()!.payload.c.v, 'local');
});
test('if Supabase is unreachable at start it falls back to the local file and never overwrites remote data', async () => {
  set('x'); const f = dir(); writeFileSync(f, JSON.stringify({ c: { v: 1 } }));
  for (const c of [new Error('offline'), fake(null, { failRead: true }).client]) { const s = new T(f, c); await s.load(); assert.equal(s.get('c', 'v'), 1); s.set('c', 'w', 2); s.flush(); assert.equal(JSON.parse(readFileSync(f, 'utf8')).c.w, 2); }
});
test('a failed upsert saves to the local file instead of losing data, and overlapping flushes coalesce', async () => {
  set('x'); const f = dir(), bad = fake({ payload: {}, updated_at: '2999-01-01T00:00:00Z' }, { failWrite: true }), s = new T(f, bad.client); await s.load();
  s.set('c', 'k', 'v'); await s.flushAsync(); assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { c: { k: 'v' } });
  const ok = fake({ payload: {}, updated_at: '2999-01-01T00:00:00Z' }), s2 = new T(dir(), ok.client); await s2.load();
  s2.set('a', '1', 1); const p1 = s2.flushAsync(); s2.set('a', '2', 2); const p2 = s2.flushAsync(); await Promise.all([p1, p2]);
  assert.equal(ok.calls.filter((c) => c[0] === 'upsert').length, 2); assert.deepEqual(ok.row()!.payload, { a: { 1: 1, 2: 2 } });
});
