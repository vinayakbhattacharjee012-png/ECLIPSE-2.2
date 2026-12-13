import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, statSync, utimesSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDbConnected, upsertBotState, upsertGuildConfig } from '../../../src/lib/db.js';

const TABLE = 'eclipse_store', KEY = 'global_state';
/** One row per item (collection, key). Preferred over the single-row snapshot when the table exists. */
const KV = 'eclipse_kv', PAGE = 1000, BATCH = 500;
const missingTable = (e: any) => /42P01|PGRST205|Could not find the table|does not exist/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`);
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
  private kv = false; // remote is the per-item eclipse_kv table rather than the single eclipse_store row

  private writeLocked = false;
  private lockQueue: Promise<void> = Promise.resolve();

  constructor(file: string | null) {
    this.dbFile = file ? file.replace(/\.json$/, '.db') : null;
    if (this.dbFile) {
      this.openDbHandle(true);
    }
  }

  private openDbHandle(preserveInitialMtime: boolean) {
    if (!this.dbFile) return;
    mkdirSync(dirname(this.dbFile), { recursive: true });
    if (preserveInitialMtime && existsSync(this.dbFile)) {
      this.initialMtime = statSync(this.dbFile).mtimeMs;
    }
    this.db = new DatabaseSync(this.dbFile);
    if (preserveInitialMtime && this.initialMtime) {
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
    this.d.clear();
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

  getDbFile(): string | null { return this.dbFile; }
  getDb(): DatabaseSync | null { return this.db; }
  isWriteLocked(): boolean { return this.writeLocked; }

  /** Serialize critical maintenance (e.g. restore) and pause background flushes during execution. */
  async withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.lockQueue;
    this.lockQueue = new Promise<void>((resolve) => { release = resolve; });
    await prev;
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    this.writeLocked = true;
    try {
      return await fn();
    } finally {
      this.writeLocked = false;
      release();
    }
  }

  /** Synchronously flush in-memory collections to SQLite disk without touching Supabase. */
  flushLocalSync() {
    if (!this.dbFile || !this.db) return;
    this.writeLocal();
  }

  /** Close the active SQLite file handle cleanly (used during atomic restore). */
  closeDb() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (this.db) {
      try { this.db.close(); } catch {}
      this.db = null;
    }
  }

  /** Reopen the SQLite database file and reload all collections into memory. */
  reopenDb() {
    if (!this.dbFile) return;
    this.closeDb();
    this.openDbHandle(false);
    this.touched.clear();
    this.removed.clear();
    if (existsSync(this.dbFile)) {
      this.initialMtime = statSync(this.dbFile).mtimeMs;
    }
  }

  /** Inspect real SQLite metadata, tables, schema, and collection counts without exposing host paths. */
  getSqliteDiagnostics() {
    const collections = [...this.d.entries()].map(([name, m]) => ({
      name,
      count: m.size,
    })).sort((a, b) => b.count - a.count);

    if (!this.dbFile || !this.db) {
      return {
        engine: this.dbFile ? 'sqlite-closed' : 'memory',
        available: false,
        fileSizeBytes: 0,
        walSizeBytes: 0,
        journalMode: null as string | null,
        pageSize: 0,
        pageCount: 0,
        sqliteVersion: null as string | null,
        tables: [] as { name: string; rowCount: number; columns: { name: string; type: string; pk: boolean; notnull: boolean }[] }[],
        collections,
        totalRecords: collections.reduce((n, c) => n + c.count, 0),
        approxMemoryBytes: this.approxBytes(),
      };
    }

    const fileSizeBytes = existsSync(this.dbFile) ? statSync(this.dbFile).size : 0;
    const walFile = `${this.dbFile}-wal`;
    const walSizeBytes = existsSync(walFile) ? statSync(walFile).size : 0;
    let journalMode: string | null = null;
    let pageSize = 0;
    let pageCount = 0;
    let sqliteVersion: string | null = null;
    const tables: { name: string; rowCount: number; columns: { name: string; type: string; pk: boolean; notnull: boolean }[] }[] = [];

    try {
      const jm = this.db.prepare('PRAGMA journal_mode').get() as Record<string, unknown> | undefined;
      journalMode = jm ? String(Object.values(jm)[0] ?? '') : null;
      const ps = this.db.prepare('PRAGMA page_size').get() as Record<string, unknown> | undefined;
      pageSize = ps ? Number(Object.values(ps)[0] ?? 0) : 0;
      const pc = this.db.prepare('PRAGMA page_count').get() as Record<string, unknown> | undefined;
      pageCount = pc ? Number(Object.values(pc)[0] ?? 0) : 0;
      const sv = this.db.prepare('SELECT sqlite_version() AS v').get() as { v?: string } | undefined;
      sqliteVersion = sv?.v ?? null;

      const rawTables = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      ).all() as { name: string }[];

      for (const t of rawTables) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t.name)) continue;
        const cnt = this.db.prepare(`SELECT COUNT(*) AS c FROM "${t.name}"`).get() as { c?: number } | undefined;
        const cols = this.db.prepare(`PRAGMA table_info("${t.name}")`).all() as { name: string; type: string; notnull: number; pk: number }[];
        tables.push({
          name: t.name,
          rowCount: Number(cnt?.c ?? 0),
          columns: cols.map((col) => ({
            name: col.name,
            type: col.type || 'TEXT',
            pk: Boolean(col.pk),
            notnull: Boolean(col.notnull),
          })),
        });
      }
    } catch {
      // Keep partial metadata if pragma query fails
    }

    return {
      engine: 'sqlite',
      available: true,
      fileSizeBytes,
      walSizeBytes,
      journalMode,
      pageSize,
      pageCount,
      sqliteVersion,
      tables,
      collections,
      totalRecords: collections.reduce((n, c) => n + c.count, 0),
      approxMemoryBytes: this.approxBytes(),
    };
  }

  /** Safe paginated inspection of records inside a collection (redacts sensitive auth/session fields). */
  browseCollection(collection: string, opts: { search?: string; page?: number; pageSize?: number } = {}) {
    const REDACTED_COLLECTIONS = new Set(['auth', 'dashSession']);
    const page = Math.max(1, Math.floor(opts.page ?? 1));
    const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize ?? 20)));
    const q = (opts.search ?? '').trim().toLowerCase();

    if (REDACTED_COLLECTIONS.has(collection)) {
      return {
        collection,
        redacted: true,
        total: this.col(collection).size,
        page,
        pageSize,
        items: [] as { key: string; preview: string; sizeBytes: number }[],
      };
    }

    const entries = [...this.col(collection).entries()];
    const filtered = q
      ? entries.filter(([k, v]) => {
          if (k.toLowerCase().includes(q)) return true;
          try { return JSON.stringify(v).toLowerCase().includes(q); } catch { return false; }
        })
      : entries;

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const slice = filtered.slice(start, start + pageSize);
    const items = slice.map(([key, val]) => {
      let serialized = '';
      try { serialized = JSON.stringify(val); } catch { serialized = String(val); }
      const scrubbed = serialized.replace(/"(token|secret|password|hash|salt|apiKey|api_key|csrf)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"');
      return {
        key,
        preview: scrubbed.length > 260 ? `${scrubbed.slice(0, 260)}…` : scrubbed,
        sizeBytes: Buffer.byteLength(serialized, 'utf8'),
      };
    });

    return { collection, redacted: false, total, page, pageSize, items };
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
      const localAt0 = this.initialMtime || (this.dbFile && existsSync(this.dbFile) ? statSync(this.dbFile).mtimeMs : 0);
      if (await this.loadKv(client, localAt0)) return;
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

  /** Every row of eclipse_kv, page by page; null when the table has not been created. Other errors throw. */
  private async readKv(client: any): Promise<{ collection: string; key: string; value: unknown; updated_at: string }[] | null> {
    const out: any[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from(KV).select('collection, key, value, updated_at').order('collection').order('key').range(from, from + PAGE - 1);
      if (error) { if (missingTable(error)) return null; throw error; }
      out.push(...(data ?? [])); if (!data || data.length < PAGE) return out;
    }
  }

  /** Use eclipse_kv when it exists. First use copies the newest data (old snapshot row or local file) into it; the old row is left as it is. */
  private async loadKv(client: any, localAt: number): Promise<boolean> {
    const rows = await this.readKv(client); if (!rows) { console.warn(`[store] Table '${KV}' not found: using the single-row '${TABLE}' copy. Run supabase/eclipse_kv.sql to switch to per-item storage.`); return false; }
    this.remote = client; this.kv = true;
    if (rows.length) {
      const remoteAt = Math.max(...rows.map((r) => Date.parse(r.updated_at) || 0));
      if (!(localAt > remoteAt + 1000)) {
        const snap: Snapshot = {}; for (const r of rows) (snap[r.collection] ??= {})[r.key] = r.value;
        this.d = toMaps(snap); this.touched.clear(); this.removed.clear(); this.writeLocal();
        console.log(`[store] Loaded ${rows.length} items in ${this.d.size} collections from Supabase (${KV}).`);
      } else { console.log(`[store] SQLite database is newer than ${KV}: uploading local data.`); this.full = true; await this.flushAsync(); }
      return true;
    }
    let data: any = null; try { ({ data } = await client.from(TABLE).select('payload, updated_at').eq('store_key', KEY).maybeSingle()); } catch { /* no old copy to start from */ }
    const blobAt = data?.updated_at ? Date.parse(data.updated_at) : 0;
    if (data?.payload && typeof data.payload === 'object' && !(localAt > blobAt + 1000)) { this.d = toMaps(data.payload as Snapshot); this.writeLocal(); }
    if (this.d.size) { console.log(`[store] Copying ${this.d.size} collections into ${KV} (first run). The old '${TABLE}' row is kept unchanged.`); this.full = true; await this.flushAsync(); }
    return true;
  }

  /** Write only the changed rows to eclipse_kv, then the same rows to the local SQLite copy. */
  private async pushKv(sent: string[], gone: string[], whole: boolean) {
    const stamp = new Date().toISOString(), ids = whole ? [...this.d].flatMap(([c, m]) => [...m.keys()].map((k) => `${c}\0${k}`)) : sent;
    const rows = ids.map((id) => { const [c, k] = id.split('\0'); return { collection: c, key: k, value: this.d.get(c)?.get(k), updated_at: stamp }; }).filter((r) => r.value !== undefined);
    for (let n = 0; n < rows.length; n += BATCH) { const { error } = await this.remote.from(KV).upsert(rows.slice(n, n + BATCH), { onConflict: 'collection,key' }); if (error) throw error; }
    const byCol = new Map<string, string[]>(); for (const id of gone) { const [c, k] = id.split('\0'); byCol.set(c, [...(byCol.get(c) ?? []), k]); }
    for (const [c, keys] of byCol) for (let n = 0; n < keys.length; n += 200) { const { error } = await this.remote.from(KV).delete().eq('collection', c).in('key', keys.slice(n, n + 200)); if (error) throw error; }
    this.full = false;
    if (whole) this.writeLocal(); else this.writeLocalKeys(sent, gone);
  }
  private writeLocalKeys(sent: string[], gone: string[]) {
    if (!this.db || !this.dbFile || (!sent.length && !gone.length)) return;
    this.db.exec('BEGIN TRANSACTION;');
    try {
      const up = this.db.prepare('INSERT OR REPLACE INTO eclipse_store_kv (collection, key, value) VALUES (?, ?, ?)'), del = this.db.prepare('DELETE FROM eclipse_store_kv WHERE collection = ? AND key = ?');
      for (const id of sent) { const [c, k] = id.split('\0'), v = this.d.get(c)?.get(k); if (v !== undefined) up.run(c, k, JSON.stringify(v)); }
      for (const id of gone) { const [c, k] = id.split('\0'); del.run(c, k); }
      this.db.exec('COMMIT;'); this.initialMtime = statSync(this.dbFile).mtimeMs;
    } catch (e) { this.db.exec('ROLLBACK;'); throw e; }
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
    if (this.db && !this.writeLocked) {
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
  /** The Supabase client, set only after load() reached the `eclipse_store` table; null otherwise. */
  get remoteClient(): any { return this.remote; }
  /** Local SQLite file, or null for an in-memory store. */
  get filePath(): string | null { return this.dbFile; }
  private dirty() {
    if (!this.dbFile || this.timer || this.writeLocked) return;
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

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.dbFile || this.writeLocked) return;
    if (this.remote) void this.flushAsync(); else { this.writeLocal(); this.touched.clear(); this.removed.clear(); }
  }

  /** Merge-and-save: re-read the remote row, apply only our own changes, and write back only if nobody saved in between. */
  private async pushRemote(): Promise<void> {
    const sent = [...this.touched], gone = [...this.removed], whole = this.full;
    this.touched.clear(); this.removed.clear();
    try {
      if (this.kv) return await this.pushKv(sent, gone, whole);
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
    if (!this.remote) { this.writeLocal(); this.touched.clear(); this.removed.clear(); return; }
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
