import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDbConnected, upsertBotState, upsertGuildConfig } from '../../../src/lib/db.js';

const TABLE = 'eclipse_store', KEY = 'global_state';
const DEBOUNCE_MS = 4_000;
type Snapshot = Record<string, Record<string, unknown>>;
const toMaps = (s: Snapshot) => new Map(Object.entries(s).map(([c, m]) => [c, new Map(Object.entries(m ?? {}))]));

/** Collection/key store. Reads are served from an in-memory cache (synchronous). Writes are debounced (4s) and saved to
 * Supabase (`eclipse_store`, row `global_state`) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY)
 * are set and `load()` connected; otherwise to ./data/eclipse.json as before. file=null => memory only (tests). */
export class Store {
  private d = new Map<string, Map<string, any>>();
  private timer?: NodeJS.Timeout;
  private retry?: NodeJS.Timeout;
  private file: string | null;
  private remote: any = null;
  private loaded = false;
  private pushing: Promise<void> | null = null;
  private pending = false;
  constructor(file: string | null) {
    this.file = file;
    if (file && existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
      for (const [c, m] of Object.entries(raw)) this.d.set(c, new Map(Object.entries(m)));
    }
  }

  /** Create the Supabase client. Separate method so tests can substitute a fake. */
  protected async connect(url: string, key: string): Promise<any> {
    const { createClient } = await import('@supabase/supabase-js');
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  /** Call once at startup, before the bot serves anything. With no SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (or if Supabase
   * is unreachable) this does nothing and the local JSON file keeps working. One-shot: a later call never swaps the cache mid-run. */
  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
    if (!this.file || !url || !key) return;
    try {
      const client = await this.connect(url, key);
      const { data, error } = await client.from(TABLE).select('payload, updated_at').eq('store_key', KEY).maybeSingle();
      if (error) {
        if (error.code === '42P01' || /Could not find the table|does not exist|relation .* does not exist/i.test(error.message)) {
          console.warn(`[store] ⚠️ Supabase table '${TABLE}' not found in your Supabase project. Please run the SQL script from supabase/schema.sql in your Supabase SQL Editor. Falling back to local/memory storage.`);
        }
        throw error;
      }
      const localAt = existsSync(this.file) ? statSync(this.file).mtimeMs : 0, remoteAt = data?.updated_at ? Date.parse(data.updated_at) : 0;
      this.remote = client;
      const hasRemote = data?.payload && typeof data.payload === 'object';
      if (hasRemote && !(localAt > remoteAt + 1000)) { this.d = toMaps(data.payload as Snapshot); console.log(`[store] Loaded ${this.d.size} collections from Supabase.`); }
      else if (this.d.size) { console.log(`[store] ${hasRemote ? 'Local file is newer than Supabase' : 'Supabase is empty'}: uploading ${this.d.size} local collections.`); await this.flushAsync(); }
    } catch (e) {
      this.remote = null;
      const msg = (e as Error).message || '';
      if (!/Could not find the table|does not exist|42P01/i.test(msg)) {
        console.warn(`[store] Supabase unavailable (${msg}). Using local file ${this.file}.`);
      }
    }
  }

  private col(c: string) { let m = this.d.get(c); if (!m) this.d.set(c, (m = new Map())); return m; }
  get<T = any>(c: string, k: string): T | undefined { return this.col(c).get(k); }
  set<T>(c: string, k: string, v: T) {
    this.col(c).set(k, v);
    this.dirty();
    if (this.remote && isDbConnected()) {
      if (c.startsWith('cfg:')) void upsertGuildConfig(k, c.slice(4), v);
      else if (c === 'runtime' || c === 'uptime') void upsertBotState(`${c}:${k}`, v);
    }
    return v;
  }
  /** Read-modify-write with a default; fn mutates in place. */
  upd<T>(c: string, k: string, def: () => T, fn: (v: T) => void): T {
    const v = this.get<T>(c, k) ?? def(); fn(v); return this.set(c, k, v);
  }
  del(c: string, k: string) { this.col(c).delete(k); this.dirty(); }
  entries<T = any>(c: string, prefix = ''): [string, T][] {
    return [...this.col(c)].filter(([k]) => k.startsWith(prefix)) as [string, T][];
  }
  /** Collection names, for cleanup and diagnostics. */
  names(): string[] { return [...this.d.keys()]; }
  /** Size of the saved state in bytes (computed on demand; used by /botstats and cleanup). */
  approxBytes(): number { return Buffer.byteLength(JSON.stringify(this.snapshot())); }
  get backend(): 'supabase' | 'local' | 'memory' { return !this.file ? 'memory' : this.remote ? 'supabase' : 'local'; }
  private dirty() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), DEBOUNCE_MS); this.timer.unref();
  }
  private snapshot(): Snapshot {
    const out: Snapshot = {};
    for (const [c, m] of this.d) out[c] = Object.fromEntries(m);
    return out;
  }
  private writeLocal() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file + '.tmp', JSON.stringify(this.snapshot())); renameSync(this.file + '.tmp', this.file);
  }

  /** Save now (fire-and-forget when Supabase is connected). Use flushAsync() before exiting. */
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.file) return;
    if (this.remote) void this.flushAsync(); else this.writeLocal();
  }

  /** Save now and wait until it is stored. Overlapping calls are coalesced into one more upload. */
  async flushAsync(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.file) return;
    if (!this.remote) return this.writeLocal();
    if (this.pushing) { this.pending = true; return this.pushing; }
    this.pushing = (async () => {
      try {
        do {
          this.pending = false;
          const { error } = await this.remote.from(TABLE).upsert({ store_key: KEY, payload: this.snapshot(), updated_at: new Date().toISOString() }, { onConflict: 'store_key' });
          if (error) {
            if (error.code === '42P01' || /Could not find the table|does not exist|relation .* does not exist/i.test(error.message)) {
              console.warn(`[store] ⚠️ Supabase table '${TABLE}' not found. Please run supabase/schema.sql. Falling back to local file.`);
              this.remote = null;
            }
            throw error;
          }
        } while (this.pending);
        if (this.retry) { clearTimeout(this.retry); this.retry = undefined; }
      } catch (e) {
        const msg = (e as Error).message || '';
        if (!/Could not find the table|does not exist|42P01/i.test(msg)) {
          console.error(`[store] Supabase write failed (${msg}). Saved to the local file; retrying in 30s.`);
        }
        try { this.writeLocal(); } catch { /* disk unavailable: the retry still holds the data in memory */ }
        if (!this.retry && this.remote) { this.retry = setTimeout(() => { this.retry = undefined; void this.flushAsync(); }, 30_000); this.retry.unref(); }
      } finally { this.pushing = null; }
    })();
    return this.pushing;
  }
}
