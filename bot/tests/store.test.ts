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
  const client = { from: (t: string) => ({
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
