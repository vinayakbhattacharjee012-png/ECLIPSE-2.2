import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, statSync, utimesSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDbConnected, upsertBotState, upsertGuildConfig } from '../../../src/lib/db.js';

const TABLE = 'eclipse_store', KEY = 'global_state';
const DEBOUNCE_MS = 4_000;
type Snapshot = Record<string, Record<string, unknown>>;
const toMaps = (s: Snapshot) => new Map(Object.entries(s).map(([c, m]) => [c, new Map(Object.entries(m ?? {}))]));

/** Collection/key store backed by SQLite (node:sqlite) locally, with Supabase remote sync when configured. */
export class Store {
  private d = new Map<string, Map<string, any>>();
  private timer?: NodeJS.Timeout;
  private retry?: NodeJS.Timeout;
  private dbFile: string | null;
  private db: DatabaseSync | null = null;
  private remote: any = null;
  private loaded = false;
  private pushing: Promise<void> | null = null;
  private pending = false;
  private initialMtime = 0;
  // Remote saves merge instead of overwriting: only keys changed here are written, and only if nobody saved since we last read.
  private touched = new Set<string>(); // "collection\0key" changed since the last remote save
  private removed = new Set<string>();
  private full = false; // upload the whole local copy once (first sync from an empty or older remote)

  constructor(file: string | null) {
    this.dbFile = file ? file.replace(/\.json$/, '.db') : null;
    if (this.dbFile) {
      mkdirSync(dirname(this.dbFile), { recursive: true });
      if (existsSync(this.dbFile)) {
        this.initialMtime = statSync(this.dbFile).mtimeMs;
      }
      this.db = new DatabaseSync(this.dbFile);
      if (this.initialMtime) {
        try {
          utimesSync(this.dbFile, new Date(this.initialMtime), new Date(this.initialMtime));
        } catch {}
      }
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS eclipse_store_kv (
          collection TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          PRIMARY KEY (collection, key)
        );
      `);
      const stmt = this.db.prepare('SELECT collection, key, value FROM eclipse_store_kv');
      const rows = stmt.all() as { collection: string; key: string; value: string }[];
      for (const row of rows) {
        let m = this.d.get(row.collection);
        if (!m) { m = new Map(); this.d.set(row.collection, m); }
        try {
          m.set(row.key, JSON.parse(row.value));
        } catch {
          m.set(row.key, row.value);
        }
      }
    }
  }

  protected async connect(url: string, key: string): Promise<any> {
    const { createClient } = await import('@supabase/supabase-js');
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
    if (!this.dbFile || !url || !key) return;
    try {
      const client = await this.connect(url, key);
      const { data, error } = await client.from(TABLE).select('payload, updated_at').eq('store_key', KEY).maybeSingle();
      if (error) {
        if (error.code === '42P01' || /Could not find the table|does not exist|relation .* does not exist/i.test(error.message)) {
          console.warn(`[store] ⚠️ Supabase table '${TABLE}' not found. Falling back to SQLite storage.`);
        }
        throw error;
      }
      const localAt = this.initialMtime || (this.dbFile && existsSync(this.dbFile) ? statSync(this.dbFile).mtimeMs : 0);
      const remoteAt = data?.updated_at ? Date.parse(data.updated_at) : 0;
      this.remote = client;
      const hasRemote = data?.payload && typeof data.payload === 'object';
      if (hasRemote && !(localAt > remoteAt + 1000)) {
        this.d = toMaps(data.payload as Snapshot);
        this.touched.clear(); this.removed.clear();
        this.writeLocal();
        console.log(`[store] Loaded ${this.d.size} collections from Supabase.`);
      } else if (this.d.size) {
        console.log(`[store] ${hasRemote ? 'SQLite database is newer than Supabase' : 'Supabase is empty'}: uploading ${this.d.size} local collections.`);
        this.full = true;
        await this.flushAsync();
      }
    } catch (e) {
      this.remote = null;
      const msg = (e as Error).message || '';
      if (!/Could not find the table|does not exist|42P01/i.test(msg)) {
        console.warn(`[store] Supabase unavailable (${msg}). Using SQLite database ${this.dbFile}.`);
      }
    }
  }

  private col(c: string) { let m = this.d.get(c); if (!m) this.d.set(c, (m = new Map())); return m; }
  get<T = any>(c: string, k: string): T | undefined { return this.col(c).get(k); }
  set<T>(c: string, k: string, v: T) {
    this.col(c).set(k, v);
    this.touched.add(`${c}\0${k}`); this.removed.delete(`${c}\0${k}`);
    this.dirty();
    if (this.remote && isDbConnected()) {
      if (c.startsWith('cfg:')) void upsertGuildConfig(k, c.slice(4), v);
      else if (c === 'runtime' || c === 'uptime') void upsertBotState(`${c}:${k}`, v);
    }
    return v;
  }
  upd<T>(c: string, k: string, def: () => T, fn: (v: T) => void): T {
    const v = this.get<T>(c, k) ?? def(); fn(v); return this.set(c, k, v);
  }
  del(c: string, k: string) {
    this.col(c).delete(k);
    this.touched.delete(`${c}\0${k}`); this.removed.add(`${c}\0${k}`);
    this.dirty();
    if (this.db) {
      const stmt = this.db.prepare('DELETE FROM eclipse_store_kv WHERE collection = ? AND key = ?');
      stmt.run(c, k);
    }
  }
  entries<T = any>(c: string, prefix = ''): [string, T][] {
    return [...this.col(c)].filter(([k]) => k.startsWith(prefix)) as [string, T][];
  }
  names(): string[] { return [...this.d.keys()]; }
  approxBytes(): number { return Buffer.byteLength(JSON.stringify(this.snapshot())); }
  get backend(): 'supabase' | 'sqlite' | 'memory' { return !this.dbFile ? 'memory' : this.remote ? 'supabase' : 'sqlite'; }
  private dirty() {
    if (!this.dbFile || this.timer) return;
    this.timer = setTimeout(() => this.flush(), DEBOUNCE_MS); this.timer.unref();
  }
  private snapshot(): Snapshot {
    const out: Snapshot = {};
    for (const [c, m] of this.d) out[c] = Object.fromEntries(m);
    return out;
  }
  private writeLocal() {
    if (!this.db || !this.dbFile) return;
    this.db.exec('BEGIN TRANSACTION;');
    try {
      this.db.exec('DELETE FROM eclipse_store_kv;');
      const stmt = this.db.prepare('INSERT OR REPLACE INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)');
      for (const [c, m] of this.d) {
        for (const [k, v] of m) {
          stmt.run(c, k, JSON.stringify(v));
        }
      }
      this.db.exec('COMMIT;');
      this.initialMtime = statSync(this.dbFile).mtimeMs;
    } catch (e) {
      this.db.exec('ROLLBACK;');
      throw e;
    }
  }

  /** Local save: write only the keys changed since the last save (a full rewrite blocks the event loop on large stores). */
  private writeDelta() {
    if (!this.db || !this.dbFile) return;
    if (!this.touched.size && !this.removed.size) return;
    const up = this.db.prepare('INSERT OR REPLACE INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)');
    const rm = this.db.prepare('DELETE FROM eclipse_store_kv WHERE collection = ? AND key = ?');
    this.db.exec('BEGIN TRANSACTION;');
    try {
      for (const id of this.touched) {
        const [c, k] = id.split('\0');
        const m = this.d.get(c);
        if (m?.has(k)) up.run(c, k, JSON.stringify(m.get(k)));
      }
      for (const id of this.removed) { const [c, k] = id.split('\0'); rm.run(c, k); }
      this.db.exec('COMMIT;');
    } catch (e) {
      this.db.exec('ROLLBACK;');
      throw e;
    }
    this.touched.clear(); this.removed.clear();
    this.initialMtime = statSync(this.dbFile).mtimeMs;
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.dbFile) return;
    if (this.remote) void this.flushAsync(); else this.writeDelta();
  }

  /** Merge-and-save: re-read the remote row, apply only our own changes, and write back only if nobody saved in between. */
  private async pushRemote(): Promise<void> {
    const sent = [...this.touched], gone = [...this.removed], whole = this.full;
    this.touched.clear(); this.removed.clear();
    try {
      for (let attempt = 0; ; attempt++) {
        const { data, error } = await this.remote.from(TABLE).select('payload, updated_at').eq('store_key', KEY).maybeSingle();
        if (error) throw error;
        const baseAt: string = data?.updated_at ?? '';
        const base: Snapshot = whole || !data?.payload || typeof data.payload !== 'object' ? {} : structuredClone(data.payload as Snapshot);
        const merged: Snapshot = whole ? this.snapshot() : base;
        if (!whole) {
          for (const id of sent) { const [c, k] = id.split('\0'); (merged[c] ??= {})[k] = this.d.get(c)?.get(k); }
          for (const id of gone) { const [c, k] = id.split('\0'); if (merged[c]) delete merged[c][k]; }
        }
        const stamp = new Date().toISOString();
        const write = baseAt
          ? this.remote.from(TABLE).update({ payload: merged, updated_at: stamp }).eq('store_key', KEY).eq('updated_at', baseAt).select('store_key')
          : this.remote.from(TABLE).insert({ store_key: KEY, payload: merged, updated_at: stamp }).select('store_key');
        const res = await write;
        if (res.error && res.error.code !== '23505') throw res.error;
        if (!res.error && (res.data?.length ?? 1) > 0) {
          this.full = false;
          // adopt other instances' values for keys we did not change, so this copy stays current
          for (const [c, m] of Object.entries(merged)) for (const [k, v] of Object.entries(m ?? {})) {
            const id = `${c}\0${k}`; if (!this.touched.has(id) && !this.removed.has(id)) this.col(c).set(k, v);
          }
          return;
        }
        if (attempt >= 4) throw new Error('remote changed too often while saving');
      }
    } catch (e) {
      for (const id of sent) if (!this.removed.has(id)) this.touched.add(id);
      for (const id of gone) if (!this.touched.has(id)) this.removed.add(id);
      if (whole) this.full = true;
      throw e;
    }
  }

  async flushAsync(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.dbFile) return;
    if (!this.remote) { this.writeDelta(); return; }
    if (this.pushing) { this.pending = true; return this.pushing; }
    this.pushing = (async () => {
      try {
        do {
          this.pending = false;
          await this.pushRemote();
        } while (this.pending);
        if (this.retry) { clearTimeout(this.retry); this.retry = undefined; }
      } catch (e) {
        const msg = (e as Error).message || '';
        if (!/Could not find the table|does not exist|42P01/i.test(msg)) {
          console.error(`[store] Supabase write failed (${msg}). Saved to SQLite; retrying in 30s.`);
        }
        try { this.writeLocal(); } catch { /* disk unavailable */ }
        if (!this.retry && this.remote) { this.retry = setTimeout(() => { this.retry = undefined; void this.flushAsync(); }, 30_000); this.retry.unref(); }
      } finally { this.pushing = null; }
    })();
    return this.pushing;
  }
}
