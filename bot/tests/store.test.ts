import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/storage/store.ts';

interface Row { payload: any; updated_at: string }
const fake = (row: Row | null, opts: { failRead?: boolean; failWrite?: boolean } = {}) => {
  const calls: any[] = [];
  const noKv = { select: () => ({ order: () => ({ order: () => ({ range: async () => ({ data: null, error: { code: '42P01', message: 'relation "eclipse_kv" does not exist' } }) }) }) }) };
  const client = { from: (t: string) => t === 'eclipse_kv' ? noKv : ({
    select: () => ({ eq: (_c: string, k: string) => ({ maybeSingle: async () => { calls.push(['select', t, k]); return opts.failRead ? { data: null, error: new Error('read boom') } : { data: row, error: null }; } }) }),
    // saves are compare-and-swap: update only if updated_at is still the one we read; insert when there is no row yet
    update: (v: any) => ({ eq: () => ({ eq: (_c: string, at: string) => ({ select: async () => { calls.push(['write', t, 'update', at]); if (opts.failWrite) return { data: null, error: new Error('write boom') }; if (!row || row.updated_at !== at) return { data: [], error: null }; row = { payload: v.payload, updated_at: v.updated_at }; return { data: [{}], error: null }; } }) }) }),
    insert: (v: any) => ({ select: async () => { calls.push(['write', t, 'insert']); if (opts.failWrite) return { data: null, error: new Error('write boom') }; if (row) return { data: null, error: { code: '23505' } }; row = { payload: v.payload, updated_at: v.updated_at }; return { data: [{}], error: null }; } }),
  }) };
  return { client, calls, row: () => row };
};
class T extends Store { c: any; constructor(f: string | null, c: any) { super(f); this.c = c; } protected async connect() { if (this.c instanceof Error) throw this.c; return this.c; } }
const dir = () => join(mkdtempSync(join(tmpdir(), 'eclipse-store-')), 'eclipse.json');
const set = (v?: string) => { for (const k of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY']) { if (v) process.env[k] = v; else delete process.env[k]; } };
afterEach(() => set());

test('without SUPABASE_URL / SUPABASE_SECRET_KEY it uses the local SQLite database', async () => {
  const f = dir(), s = new T(f, new Error('must not connect')); await s.load();
  s.set('c', 'k', { n: 1 }); s.flush();
  const dbPath = f.replace(/\.json$/, '.db');
  assert.ok(existsSync(dbPath));
  const db = new DatabaseSync(dbPath);
  const val = db.prepare('SELECT value FROM eclipse_store_kv WHERE collection = ? AND key = ?').get('c', 'k') as { value: string };
  db.close();
  assert.deepEqual(JSON.parse(val.value), { n: 1 });
  set('x'); delete process.env.SUPABASE_SECRET_KEY; const s2 = new T(f, new Error('must not connect')); await s2.load(); assert.deepEqual(s2.get('c', 'k'), { n: 1 });
});
test('memory-only stores never touch Supabase', async () => { set('x'); const s = new T(null, new Error('must not connect')); await s.load(); s.set('a', 'b', 1); assert.equal(s.get('a', 'b'), 1); });
test('loads from Supabase into a synchronous cache, then upserts debounced writes with the required call shape', async () => {
  set('x'); const f = dir(), db = fake({ payload: { c: { a: 1 } }, updated_at: '2999-01-01T00:00:00Z' }), s = new T(f, db.client); await s.load();
  assert.equal(s.get('c', 'a'), 1); assert.deepEqual(s.entries('c'), [['a', 1]]);
  s.set('c', 'b', 2); s.set('c', 'c', 3); s.del('c', 'a'); assert.equal(db.calls.filter((c) => c[0] === 'write').length, 0);
  await s.flushAsync(); const ups = db.calls.filter((c) => c[0] === 'write'); assert.equal(ups.length, 1, 'one write per flush'); assert.equal(ups[0][2], 'update');
  assert.deepEqual(db.row()!.payload, { c: { b: 2, c: 3 } });
});
test('first run: Supabase empty + local SQLite present => local data is uploaded (migration)', async () => {
  set('x'); const f = dir(); const dbPath = f.replace(/\.json$/, '.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE eclipse_store_kv (collection TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (collection, key));');
  db.prepare('INSERT INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)').run('guilds', 'g1', JSON.stringify({ name: 'A' }));
  db.close();
  const dbFake = fake(null), s = new T(f, dbFake.client); await s.load();
  assert.deepEqual(dbFake.row()!.payload, { guilds: { g1: { name: 'A' } } }); assert.equal(s.get('guilds', 'g1').name, 'A');
});
test('Supabase newer than the local SQLite wins; a newer local SQLite wins', async () => {
  set('x'); const f = dir(); const dbPath = f.replace(/\.json$/, '.db');
  {
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE eclipse_store_kv (collection TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (collection, key));');
    db.prepare('INSERT INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)').run('c', 'v', JSON.stringify('local'));
    db.close();
  }
  utimesSync(dbPath, new Date('2020-01-01'), new Date('2020-01-01')); let dbClient = fake({ payload: { c: { v: 'remote' } }, updated_at: '2026-01-01T00:00:00Z' }); let s = new T(f, dbClient.client); await s.load(); assert.equal(s.get('c', 'v'), 'remote');

  {
    const db = new DatabaseSync(dbPath);
    db.prepare('INSERT OR REPLACE INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)').run('c', 'v', JSON.stringify('local'));
    db.close();
  }
  utimesSync(dbPath, new Date('2030-01-01'), new Date('2030-01-01')); dbClient = fake({ payload: { c: { v: 'remote' } }, updated_at: '2026-01-01T00:00:00Z' }); s = new T(f, dbClient.client); await s.load(); assert.equal(s.get('c', 'v'), 'local'); assert.equal(dbClient.row()!.payload.c.v, 'local');
});
test('if Supabase is unreachable at start it falls back to local SQLite', async () => {
  set('x'); const f = dir(); const dbPath = f.replace(/\.json$/, '.db');
  {
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE eclipse_store_kv (collection TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (collection, key));');
    db.prepare('INSERT INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)').run('c', 'v', JSON.stringify(1));
    db.close();
  }
  for (const c of [new Error('offline'), fake(null, { failRead: true }).client]) { const s = new T(f, c); await s.load(); assert.equal(s.get('c', 'v'), 1); s.set('c', 'w', 2); s.flush(); }
});

// ── per-item table (eclipse_kv) ──
const kvFake = (rows: { collection: string; key: string; value: any; updated_at: string }[], blob: Row | null = null, opts: { failWrite?: boolean } = {}) => {
  const calls: any[] = [], db = new Map(rows.map((r) => [`${r.collection}\0${r.key}`, { ...r }]));
  const kv = {
    select: () => ({ order: () => ({ order: () => ({ range: async (a: number, b: number) => { calls.push(['read', a, b]); return { data: [...db.values()].slice(a, b + 1), error: null }; } }) }) }),
    upsert: async (batch: any[], o: any) => { calls.push(['upsert', batch.length, o.onConflict]); if (opts.failWrite) return { error: new Error('write boom') }; for (const r of batch) db.set(`${r.collection}\0${r.key}`, r); return { error: null }; },
    delete: () => ({ eq: (_c: string, col: string) => ({ in: async (_k: string, keys: string[]) => { calls.push(['delete', col, keys]); for (const k of keys) db.delete(`${col}\0${k}`); return { error: null }; } }) }),
  };
  const old = { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: blob, error: null }) }) }), update: () => { throw new Error('the old row must not be written'); }, insert: () => { throw new Error('the old row must not be written'); } };
  return { client: { from: (t: string) => (t === 'eclipse_kv' ? kv : old) }, calls, db };
};
test('per-item table: first run copies the old snapshot row into it and never writes the old row', async () => {
  set('x'); const f = dir(), k = kvFake([], { payload: { guilds: { g1: { name: 'A' } }, cases: { 'g1:1': { n: 1 } } }, updated_at: '2999-01-01T00:00:00Z' }), s = new T(f, k.client); await s.load();
  assert.deepEqual(s.get('guilds', 'g1'), { name: 'A' });
  assert.deepEqual([...k.db.keys()].sort(), ['cases\0g1:1', 'guilds\0g1']);
  assert.equal(s.backend, 'supabase');
});
test('per-item table: loads every page, saves only changed rows, deletes removed rows, keeps the local copy current', async () => {
  set('x'); const f = dir(), rows = Array.from({ length: 1500 }, (_, n) => ({ collection: 'xp', key: `g1:${n}`, value: n, updated_at: '2999-01-01T00:00:00Z' }));
  const k = kvFake(rows), s = new T(f, k.client); await s.load();
  assert.equal(s.entries('xp').length, 1500, 'two pages read'); assert.equal(k.calls.filter((c) => c[0] === 'read').length, 2);
  s.set('xp', 'g1:5', 99); s.del('xp', 'g1:6'); await s.flushAsync();
  assert.deepEqual(k.calls.filter((c) => c[0] === 'upsert'), [['upsert', 1, 'collection,key']], 'one changed row sent, not 1500');
  assert.deepEqual(k.calls.filter((c) => c[0] === 'delete'), [['delete', 'xp', ['g1:6']]]);
  assert.equal(k.db.get('xp\0g1:5')!.value, 99); assert.equal(k.db.has('xp\0g1:6'), false);
  const db = new DatabaseSync(f.replace(/\.json$/, '.db')), v = db.prepare('SELECT value FROM eclipse_store_kv WHERE collection = ? AND key = ?').get('xp', 'g1:5') as any; db.close();
  assert.equal(JSON.parse(v.value), 99, 'local SQLite updated too');
});
test('per-item table: a failed save keeps the change queued and retries it', async () => {
  set('x'); const f = dir(), k = kvFake([{ collection: 'c', key: 'a', value: 1, updated_at: '2999-01-01T00:00:00Z' }], null, { failWrite: true }), s = new T(f, k.client); await s.load();
  s.set('c', 'a', 2); await s.flushAsync(); assert.equal(k.db.get('c\0a')!.value, 1, 'not saved remotely yet');
  const db = new DatabaseSync(f.replace(/\.json$/, '.db')), v = db.prepare('SELECT value FROM eclipse_store_kv WHERE collection = ? AND key = ?').get('c', 'a') as any; db.close();
  assert.equal(JSON.parse(v.value), 2, 'kept locally'); (s as any).retry && clearTimeout((s as any).retry);
});
