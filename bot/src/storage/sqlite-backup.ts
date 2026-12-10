import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Store } from './store.ts';
import { recordAction } from '../../../src/lib/db.js';

export type SqliteBackupType = 'manual' | 'scheduled' | 'pre-restore';
export type SqliteIntegrityStatus = 'verified' | 'failed' | 'unverified';
export type SqliteBackupStatus = 'completed' | 'failed' | 'missing';

export interface SqliteBackupRecord {
  id: string;
  filename: string;
  dbId: string;
  type: SqliteBackupType;
  status: SqliteBackupStatus;
  integrityStatus: SqliteIntegrityStatus;
  integrityDetail: string | null;
  integrityCheckedAt: number | null;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  sizeBytes: number;
  sha256: string;
  tableCount: number;
  rowCount: number;
  collectionCount: number;
  sqliteVersion: string | null;
  note: string;
  labels: string[];
}

export interface SqliteBackupSettings {
  prefix: string;
  namingPattern: '{prefix}_{db}_{timestamp}';
  retentionDays: number;
  maxBackups: number;
  scheduleEnabled: boolean;
  scheduleIntervalHours: number;
  autoIntegrityCheck: boolean;
  storageWarningMb: number;
}

export interface SqliteBackupAuditEvent {
  id: string;
  ts: number;
  action: 'create' | 'verify' | 'rename' | 'update' | 'delete' | 'download' | 'restore' | 'restore_rollback' | 'settings' | 'retention_cleanup';
  actor: string;
  backupId: string | null;
  filename: string | null;
  ok: boolean;
  detail: string;
}

interface ManifestFile {
  version: number;
  dbId: string;
  settings: SqliteBackupSettings;
  backups: SqliteBackupRecord[];
  audit: SqliteBackupAuditEvent[];
  lastScheduledAt: number | null;
}

export const DEFAULT_BACKUP_SETTINGS: SqliteBackupSettings = {
  prefix: 'nebula-sqlite',
  namingPattern: '{prefix}_{db}_{timestamp}',
  retentionDays: 30,
  maxBackups: 25,
  scheduleEnabled: false,
  scheduleIntervalHours: 24,
  autoIntegrityCheck: true,
  storageWarningMb: 250,
};

const SAFE_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,120}\.(sqlite|db)$/;
const SAFE_PREFIX_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;
const DB_ID = 'eclipse-primary-sqlite';

function sanitizeSegment(input: string, fallback: string, maxLen = 40): string {
  const cleaned = input.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const s = String(item ?? '').trim().replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 28);
    if (s) out.add(s);
    if (out.size >= 8) break;
  }
  return [...out];
}

function sanitizeNote(raw: unknown): string {
  return String(raw ?? '').replace(/\u0000/g, '').trim().slice(0, 400);
}

function formatStamp(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** Strict path confinement guard: prevents directory traversal and arbitrary file access. */
export function resolveSafeBackupPath(backupDir: string, filename: string): string {
  const name = String(filename ?? '').trim();
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || !SAFE_FILENAME_RE.test(name)) {
    throw new Error('Invalid backup filename.');
  }
  const base = path.resolve(backupDir);
  const resolved = path.resolve(base, name);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Backup path escapes the configured backup directory.');
  }
  return resolved;
}

/** Reject any backup directory located inside static web directories (public/ or dist/). */
function assertPrivateBackupDir(backupDir: string) {
  const resolved = path.resolve(backupDir);
  const segments = resolved.split(path.sep).map((s) => s.toLowerCase());
  if (segments.includes('public') || segments.includes('dist')) {
    throw new Error('SQLite backups must be stored outside public/ and dist/ web directories.');
  }
}

export interface IntegrityReport {
  ok: boolean;
  detail: string;
  compatible: boolean;
  tableCount: number;
  rowCount: number;
  collectionCount: number;
  sqliteVersion: string | null;
  tables: string[];
}

/** Open a SQLite file read-only and run PRAGMA integrity_check plus schema compatibility validation. */
export function inspectSqliteFile(filePath: string): IntegrityReport {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(filePath, { readOnly: true });
    const checks = db.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[];
    const results = checks.map((r) => String(Object.values(r)[0] ?? ''));
    const integrityOk = results.length === 1 && results[0].toLowerCase() === 'ok';
    const sv = db.prepare('SELECT sqlite_version() AS v').get() as { v?: string } | undefined;
    const rawTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    const tables = rawTables.map((t) => t.name);
    const hasKv = tables.includes('eclipse_store_kv');
    let rowCount = 0;
    let collectionCount = 0;
    if (hasKv) {
      const r1 = db.prepare('SELECT COUNT(*) AS c FROM eclipse_store_kv').get() as { c?: number } | undefined;
      const r2 = db.prepare('SELECT COUNT(DISTINCT collection) AS c FROM eclipse_store_kv').get() as { c?: number } | undefined;
      rowCount = Number(r1?.c ?? 0);
      collectionCount = Number(r2?.c ?? 0);
    } else {
      for (const name of tables) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) continue;
        const r = db.prepare(`SELECT COUNT(*) AS c FROM "${name}"`).get() as { c?: number } | undefined;
        rowCount += Number(r?.c ?? 0);
      }
    }
    return {
      ok: integrityOk,
      detail: integrityOk ? 'ok' : results.join('; ').slice(0, 300) || 'integrity_check failed',
      compatible: integrityOk && hasKv,
      tableCount: tables.length,
      rowCount,
      collectionCount,
      sqliteVersion: sv?.v ?? null,
      tables,
    };
  } catch (err) {
    return {
      ok: false,
      detail: (err as Error).message || 'Unable to open SQLite file.',
      compatible: false,
      tableCount: 0,
      rowCount: 0,
      collectionCount: 0,
      sqliteVersion: null,
      tables: [],
    };
  } finally {
    if (db) {
      try { db.close(); } catch {}
    }
  }
}

export class SqliteBackupManager {
  private readonly store: Store;
  private readonly backupDir: string;
  private readonly manifestPath: string;
  private readonly dbId: string;
  private scheduleTimer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(store: Store, backupDir: string, dbId = DB_ID) {
    assertPrivateBackupDir(backupDir);
    this.store = store;
    this.backupDir = path.resolve(backupDir);
    this.manifestPath = path.join(this.backupDir, 'manifest.json');
    this.dbId = dbId;
    fs.mkdirSync(this.backupDir, { recursive: true, mode: 0o700 });
    this.ensureManifest();
  }

  getDbId(): string {
    return this.dbId;
  }

  getStorageLabel(): string {
    return `private-vault/${path.basename(this.backupDir)}`;
  }

  private ensureManifest(): ManifestFile {
    if (fs.existsSync(this.manifestPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as Partial<ManifestFile>;
        return {
          version: 1,
          dbId: parsed.dbId || this.dbId,
          settings: { ...DEFAULT_BACKUP_SETTINGS, ...(parsed.settings ?? {}) },
          backups: Array.isArray(parsed.backups) ? parsed.backups : [],
          audit: Array.isArray(parsed.audit) ? parsed.audit : [],
          lastScheduledAt: typeof parsed.lastScheduledAt === 'number' ? parsed.lastScheduledAt : null,
        };
      } catch {
        // Corrupt manifest fallback: recover empty manifest without deleting SQLite backup files
      }
    }
    const fresh: ManifestFile = {
      version: 1,
      dbId: this.dbId,
      settings: { ...DEFAULT_BACKUP_SETTINGS },
      backups: [],
      audit: [],
      lastScheduledAt: null,
    };
    this.writeManifest(fresh);
    return fresh;
  }

  private writeManifest(data: ManifestFile) {
    fs.mkdirSync(this.backupDir, { recursive: true, mode: 0o700 });
    const tmp = path.join(this.backupDir, `.manifest.${crypto.randomBytes(6).toString('hex')}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.manifestPath);
  }

  private pushAudit(
    manifest: ManifestFile,
    event: Omit<SqliteBackupAuditEvent, 'id' | 'ts'>,
  ) {
    const rec: SqliteBackupAuditEvent = {
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      ts: Date.now(),
      ...event,
    };
    manifest.audit = [rec, ...manifest.audit].slice(0, 200);
    recordAction({
      guildId: 'global',
      actorId: event.actor,
      actionType: 'backup',
      category: 'server',
      source: 'operator',
      phase: event.ok ? 'ok' : 'fail',
      feature: `sqlite.backup.${event.action}`,
      detail: event.detail,
      metadata: {
        backupId: event.backupId,
        filename: event.filename,
        dbId: this.dbId,
      },
    });
  }

  /** Reconcile manifest records against physical files on disk. */
  private readReconciledManifest(): ManifestFile {
    const m = this.ensureManifest();
    let changed = false;
    for (const b of m.backups) {
      try {
        const p = resolveSafeBackupPath(this.backupDir, b.filename);
        if (!fs.existsSync(p)) {
          if (b.status !== 'missing') {
            b.status = 'missing';
            b.integrityStatus = 'failed';
            b.integrityDetail = 'Backup file missing from storage directory.';
            changed = true;
          }
        } else {
          const st = fs.statSync(p);
          if (b.sizeBytes !== st.size) {
            b.sizeBytes = st.size;
            changed = true;
          }
          if (b.status === 'missing') {
            b.status = 'completed';
            changed = true;
          }
        }
      } catch {
        if (b.status !== 'missing') {
          b.status = 'missing';
          changed = true;
        }
      }
    }
    if (changed) this.writeManifest(m);
    return m;
  }

  private buildFilename(settings: SqliteBackupSettings, type: SqliteBackupType, now: number, customName?: string): string {
    const basePrefix = SAFE_PREFIX_RE.test(settings.prefix) ? settings.prefix : DEFAULT_BACKUP_SETTINGS.prefix;
    const tag = type === 'pre-restore' ? 'prerestore' : type === 'scheduled' ? 'auto' : 'manual';
    const raw = customName
      ? sanitizeSegment(customName.replace(/\.(sqlite|db)$/i, ''), `${basePrefix}_${tag}`, 80)
      : `${basePrefix}_${sanitizeSegment(this.dbId, 'db', 24)}_${tag}_${formatStamp(now)}`;
    let candidate = `${raw}.sqlite`;
    let n = 1;
    while (fs.existsSync(path.join(this.backupDir, candidate))) {
      candidate = `${raw}-${n++}.sqlite`;
    }
    resolveSafeBackupPath(this.backupDir, candidate);
    return candidate;
  }

  /** Execute SQLite VACUUM INTO into a temp file with busy retries, then atomically rename into place. */
  private snapshotDatabaseToFile(targetPath: string) {
    const dbFile = this.store.getDbFile();
    const db = this.store.getDb();
    if (!dbFile || !db) {
      throw new Error('Local SQLite database is not active (store is running in memory-only mode).');
    }
    this.store.flushLocalSync();
    try {
      db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // Non-WAL databases ignore or return gracefully
    }

    const tmpPath = path.join(this.backupDir, `.tmp-${crypto.randomBytes(8).toString('hex')}.sqlite`);
    const escapedTmp = tmpPath.replace(/'/g, "''");
    let lastErr: unknown = null;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          // node:sqlite supports VACUUM INTO with a single-quoted literal path; tmpPath is generated strictly inside backupDir.
          db.exec(`VACUUM INTO '${escapedTmp}';`);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const msg = String((err as Error)?.message ?? '');
          if (!/locked|busy/i.test(msg) || attempt === 3) break;
        }
      }
      if (lastErr) throw lastErr;
      if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size === 0) {
        throw new Error('SQLite snapshot produced an empty file.');
      }
      fs.chmodSync(tmpPath, 0o600);
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      throw err;
    }
  }

  async createBackup(opts: {
    type?: SqliteBackupType;
    note?: string;
    labels?: string[];
    createdBy?: string;
    customName?: string;
    skipRetention?: boolean;
  } = {}): Promise<SqliteBackupRecord> {
    if (this.busy) {
      throw new Error('Another backup or restore operation is already in progress.');
    }
    this.busy = true;
    const now = Date.now();
    const type: SqliteBackupType = opts.type ?? 'manual';
    const actor = opts.createdBy || 'operator';
    try {
      const manifest = this.readReconciledManifest();
      const filename = this.buildFilename(manifest.settings, type, now, opts.customName);
      const targetPath = resolveSafeBackupPath(this.backupDir, filename);

      this.snapshotDatabaseToFile(targetPath);
      const stat = fs.statSync(targetPath);
      const sha256 = sha256File(targetPath);

      let integrityStatus: SqliteIntegrityStatus = 'unverified';
      let integrityDetail: string | null = null;
      let integrityCheckedAt: number | null = null;
      let tableCount = 0;
      let rowCount = 0;
      let collectionCount = 0;
      let sqliteVersion: string | null = null;

      if (manifest.settings.autoIntegrityCheck || type === 'pre-restore') {
        const report = inspectSqliteFile(targetPath);
        integrityCheckedAt = Date.now();
        integrityStatus = report.ok && report.compatible ? 'verified' : 'failed';
        integrityDetail = report.ok ? (report.compatible ? 'PRAGMA integrity_check passed (ok)' : 'Integrity ok, schema missing eclipse_store_kv') : report.detail;
        tableCount = report.tableCount;
        rowCount = report.rowCount;
        collectionCount = report.collectionCount;
        sqliteVersion = report.sqliteVersion;
      }

      const record: SqliteBackupRecord = {
        id: `bkp_${crypto.randomBytes(6).toString('hex')}`,
        filename,
        dbId: this.dbId,
        type,
        status: 'completed',
        integrityStatus,
        integrityDetail,
        integrityCheckedAt,
        createdAt: now,
        updatedAt: now,
        createdBy: actor,
        sizeBytes: stat.size,
        sha256,
        tableCount,
        rowCount,
        collectionCount,
        sqliteVersion,
        note: sanitizeNote(opts.note),
        labels: sanitizeLabels(opts.labels),
      };

      manifest.backups.unshift(record);
      if (type === 'scheduled') manifest.lastScheduledAt = now;
      this.pushAudit(manifest, {
        action: 'create',
        actor,
        backupId: record.id,
        filename: record.filename,
        ok: integrityStatus !== 'failed',
        detail: `Created ${type} backup (${record.sizeBytes} bytes, integrity=${integrityStatus})`,
      });
      this.writeManifest(manifest);

      if (!opts.skipRetention) {
        this.applyRetentionPolicyInternal(actor);
      }

      return record;
    } catch (err) {
      const manifest = this.ensureManifest();
      this.pushAudit(manifest, {
        action: 'create',
        actor,
        backupId: null,
        filename: null,
        ok: false,
        detail: `Backup creation failed: ${(err as Error).message}`,
      });
      this.writeManifest(manifest);
      throw err;
    } finally {
      this.busy = false;
    }
  }

  verifyBackup(id: string, actor = 'operator'): SqliteBackupRecord {
    const manifest = this.readReconciledManifest();
    const rec = manifest.backups.find((b) => b.id === id);
    if (!rec) throw new Error('Backup not found.');

    const filePath = resolveSafeBackupPath(this.backupDir, rec.filename);
    if (!fs.existsSync(filePath)) {
      rec.status = 'missing';
      rec.integrityStatus = 'failed';
      rec.integrityDetail = 'Backup file is missing from storage.';
      rec.integrityCheckedAt = Date.now();
      rec.updatedAt = Date.now();
      this.pushAudit(manifest, { action: 'verify', actor, backupId: rec.id, filename: rec.filename, ok: false, detail: 'File missing on disk' });
      this.writeManifest(manifest);
      return rec;
    }

    const actualSha = sha256File(filePath);
    const checksumMatch = !rec.sha256 || actualSha === rec.sha256;
    const report = inspectSqliteFile(filePath);
    const ok = checksumMatch && report.ok && report.compatible;

    rec.status = 'completed';
    rec.sizeBytes = fs.statSync(filePath).size;
    rec.integrityCheckedAt = Date.now();
    rec.updatedAt = Date.now();
    rec.tableCount = report.tableCount;
    rec.rowCount = report.rowCount;
    rec.collectionCount = report.collectionCount;
    rec.sqliteVersion = report.sqliteVersion;
    if (!checksumMatch) {
      rec.integrityStatus = 'failed';
      rec.integrityDetail = 'SHA-256 checksum mismatch: file may have been modified or corrupted.';
    } else if (!report.ok) {
      rec.integrityStatus = 'failed';
      rec.integrityDetail = `PRAGMA integrity_check failed: ${report.detail}`;
    } else if (!report.compatible) {
      rec.integrityStatus = 'failed';
      rec.integrityDetail = 'SQLite integrity passed, but required eclipse_store_kv table is missing.';
    } else {
      rec.integrityStatus = 'verified';
      rec.integrityDetail = 'SHA-256 checksum and PRAGMA integrity_check verified (ok).';
    }

    this.pushAudit(manifest, {
      action: 'verify',
      actor,
      backupId: rec.id,
      filename: rec.filename,
      ok,
      detail: rec.integrityDetail,
    });
    this.writeManifest(manifest);
    return rec;
  }

  updateBackup(
    id: string,
    patch: { filename?: string; note?: string; labels?: string[] },
    actor = 'operator',
  ): SqliteBackupRecord {
    const manifest = this.readReconciledManifest();
    const rec = manifest.backups.find((b) => b.id === id);
    if (!rec) throw new Error('Backup not found.');

    const changes: string[] = [];

    if (typeof patch.filename === 'string' && patch.filename.trim() && patch.filename.trim() !== rec.filename) {
      const desired = patch.filename.trim().endsWith('.sqlite') || patch.filename.trim().endsWith('.db')
        ? patch.filename.trim()
        : `${patch.filename.trim()}.sqlite`;
      const oldPath = resolveSafeBackupPath(this.backupDir, rec.filename);
      const newPath = resolveSafeBackupPath(this.backupDir, desired);
      if (fs.existsSync(newPath)) {
        throw new Error('A backup with that filename already exists.');
      }
      if (fs.existsSync(oldPath)) {
        fs.renameSync(oldPath, newPath);
      }
      const prevName = rec.filename;
      rec.filename = desired;
      changes.push(`renamed ${prevName} -> ${desired}`);
    }

    if (patch.note !== undefined) {
      rec.note = sanitizeNote(patch.note);
      changes.push('updated note');
    }

    if (patch.labels !== undefined) {
      rec.labels = sanitizeLabels(patch.labels);
      changes.push(`updated labels (${rec.labels.length})`);
    }

    rec.updatedAt = Date.now();
    this.pushAudit(manifest, {
      action: changes.some((c) => c.startsWith('renamed')) ? 'rename' : 'update',
      actor,
      backupId: rec.id,
      filename: rec.filename,
      ok: true,
      detail: changes.join(', ') || 'No metadata fields changed',
    });
    this.writeManifest(manifest);
    return rec;
  }

  deleteBackup(id: string, actor = 'operator', allowDeleteLastVerified = false): { deleted: SqliteBackupRecord } {
    const manifest = this.readReconciledManifest();
    const idx = manifest.backups.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Backup not found.');
    const target = manifest.backups[idx];

    const verifiedCompleted = manifest.backups.filter((b) => b.status === 'completed' && b.integrityStatus === 'verified');
    if (!allowDeleteLastVerified && target.integrityStatus === 'verified' && verifiedCompleted.length <= 1) {
      throw new Error('Cannot delete the only verified known-good recovery backup. Create and verify another backup first.');
    }

    const filePath = resolveSafeBackupPath(this.backupDir, target.filename);
    const activeDb = this.store.getDbFile() ? path.resolve(this.store.getDbFile()!) : null;
    if (activeDb && filePath === activeDb) {
      throw new Error('Refusing to delete the active SQLite database file.');
    }

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    manifest.backups.splice(idx, 1);
    this.pushAudit(manifest, {
      action: 'delete',
      actor,
      backupId: target.id,
      filename: target.filename,
      ok: true,
      detail: `Deleted backup ${target.filename} (${target.sizeBytes} bytes)`,
    });
    this.writeManifest(manifest);
    return { deleted: target };
  }

  getDownloadInfo(id: string, actor = 'operator'): { filePath: string; filename: string; sizeBytes: number; sha256: string } {
    const manifest = this.readReconciledManifest();
    const rec = manifest.backups.find((b) => b.id === id);
    if (!rec) throw new Error('Backup not found.');
    const filePath = resolveSafeBackupPath(this.backupDir, rec.filename);
    if (!fs.existsSync(filePath)) throw new Error('Backup file is missing on disk.');
    const sizeBytes = fs.statSync(filePath).size;
    this.pushAudit(manifest, {
      action: 'download',
      actor,
      backupId: rec.id,
      filename: rec.filename,
      ok: true,
      detail: `Authorized download of ${rec.filename} (${sizeBytes} bytes)`,
    });
    this.writeManifest(manifest);
    return { filePath, filename: rec.filename, sizeBytes, sha256: rec.sha256 };
  }

  previewRestore(id: string) {
    const manifest = this.readReconciledManifest();
    const rec = manifest.backups.find((b) => b.id === id);
    if (!rec) throw new Error('Backup not found.');
    const filePath = resolveSafeBackupPath(this.backupDir, rec.filename);
    if (!fs.existsSync(filePath)) throw new Error('Backup file is missing on disk.');

    const actualSha = sha256File(filePath);
    const checksumMatch = !rec.sha256 || actualSha === rec.sha256;
    const report = inspectSqliteFile(filePath);
    const current = this.store.getSqliteDiagnostics();

    const warnings: string[] = [];
    if (!checksumMatch) warnings.push('SHA-256 checksum does not match original manifest hash.');
    if (!report.ok) warnings.push(`PRAGMA integrity_check failed: ${report.detail}`);
    if (!report.compatible) warnings.push('Backup file does not contain the expected eclipse_store_kv schema.');
    if (!this.store.getDbFile()) warnings.push('Active store is running in memory-only mode; SQLite restore is unavailable.');
    if (this.store.backend === 'supabase') warnings.push('Supabase remote sync is active; local SQLite will be restored immediately and synced on next push.');

    return {
      backup: rec,
      targetDbId: this.dbId,
      canRestore: Boolean(this.store.getDbFile()) && checksumMatch && report.ok && report.compatible,
      checksumMatch,
      integrity: report,
      safetyBackupRequired: true,
      currentDatabase: {
        engine: current.engine,
        fileSizeBytes: current.fileSizeBytes,
        totalRecords: current.totalRecords,
        collectionCount: current.collections.length,
        tableCount: current.tables.length,
      },
      warnings,
      confirmationToken: `RESTORE ${rec.filename}`,
    };
  }

  async restoreBackup(
    id: string,
    opts: { confirmed: boolean; confirmText?: string; actor?: string },
  ): Promise<{
    ok: true;
    restoredBackupId: string;
    safetyBackup: SqliteBackupRecord;
    postRestoreIntegrity: IntegrityReport;
  }> {
    if (!opts.confirmed) {
      throw new Error('Explicit confirmation is required before restoring a SQLite database.');
    }
    const actor = opts.actor || 'operator';
    const preview = this.previewRestore(id);
    if (opts.confirmText !== undefined && opts.confirmText.trim() !== preview.confirmationToken) {
      throw new Error(`Confirmation text mismatch. Type "${preview.confirmationToken}" to confirm.`);
    }
    if (!preview.canRestore) {
      throw new Error(`Backup cannot be restored safely: ${preview.warnings.join(' ')}`);
    }

    const activeDbPath = this.store.getDbFile();
    if (!activeDbPath) {
      throw new Error('Cannot restore: active store has no local SQLite database file.');
    }

    const sourcePath = resolveSafeBackupPath(this.backupDir, preview.backup.filename);

    // Mandatory pre-restore safety backup BEFORE acquiring exclusive swap lock
    const safetyBackup = await this.createBackup({
      type: 'pre-restore',
      note: `Automatic safety backup created before restoring ${preview.backup.filename} (${preview.backup.id})`,
      labels: ['pre-restore', 'safety'],
      createdBy: actor,
      skipRetention: true,
    });

    if (safetyBackup.integrityStatus !== 'verified') {
      throw new Error('Restore aborted: automatic pre-restore safety backup failed integrity verification.');
    }

    return this.store.withWriteLock(async () => {
      if (this.busy) {
        throw new Error('Another backup or restore operation is already in progress.');
      }
      this.busy = true;
      const dbDir = path.dirname(activeDbPath);
      const stagingPath = path.join(dbDir, `.restore-staging-${crypto.randomBytes(6).toString('hex')}.db`);
      const rollbackPath = path.join(dbDir, `.restore-rollback-${crypto.randomBytes(6).toString('hex')}.db`);
      let swapped = false;

      try {
        // Stage copy and verify staging file before touching active DB
        fs.copyFileSync(sourcePath, stagingPath);
        const stageCheck = inspectSqliteFile(stagingPath);
        if (!stageCheck.ok || !stageCheck.compatible) {
          throw new Error(`Staged restore file failed verification: ${stageCheck.detail}`);
        }

        // Flush and close live SQLite handle
        this.store.flushLocalSync();
        this.store.closeDb();

        // Remove stale WAL/SHM files so SQLite opens cleanly from restored main file
        for (const suffix of ['-wal', '-shm']) {
          const sidecar = `${activeDbPath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            try { fs.unlinkSync(sidecar); } catch {}
          }
        }

        // Move active DB aside for instant rollback, then atomically rename staging file into place
        if (fs.existsSync(activeDbPath)) {
          fs.renameSync(activeDbPath, rollbackPath);
        }
        fs.renameSync(stagingPath, activeDbPath);
        swapped = true;

        // Reopen live handle & verify restored DB integrity
        this.store.reopenDb();
        const postCheck = inspectSqliteFile(activeDbPath);
        if (!postCheck.ok || !postCheck.compatible) {
          throw new Error(`Post-restore integrity verification failed: ${postCheck.detail}`);
        }

        // Cleanup rollback copy on confirmed success
        try { if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath); } catch {}

        const manifest = this.readReconciledManifest();
        this.pushAudit(manifest, {
          action: 'restore',
          actor,
          backupId: preview.backup.id,
          filename: preview.backup.filename,
          ok: true,
          detail: `Restored ${preview.backup.filename} (records=${postCheck.rowCount}, safetyBackup=${safetyBackup.id})`,
        });
        this.writeManifest(manifest);

        return {
          ok: true as const,
          restoredBackupId: preview.backup.id,
          safetyBackup,
          postRestoreIntegrity: postCheck,
        };
      } catch (err) {
        // Automatic rollback if swap occurred
        let rollbackStatus = 'not needed';
        if (swapped) {
          try {
            this.store.closeDb();
            for (const suffix of ['-wal', '-shm']) {
              const sidecar = `${activeDbPath}${suffix}`;
              if (fs.existsSync(sidecar)) try { fs.unlinkSync(sidecar); } catch {}
            }
            if (fs.existsSync(rollbackPath)) {
              if (fs.existsSync(activeDbPath)) fs.unlinkSync(activeDbPath);
              fs.renameSync(rollbackPath, activeDbPath);
            }
            this.store.reopenDb();
            rollbackStatus = 'succeeded';
          } catch (rbErr) {
            rollbackStatus = `failed: ${(rbErr as Error).message}`;
          }
        } else {
          try { if (!this.store.getDb()) this.store.reopenDb(); } catch {}
        }
        try { if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath); } catch {}

        const manifest = this.ensureManifest();
        this.pushAudit(manifest, {
          action: 'restore_rollback',
          actor,
          backupId: preview.backup.id,
          filename: preview.backup.filename,
          ok: false,
          detail: `Restore failed (${(err as Error).message}); rollback ${rollbackStatus}; safetyBackup=${safetyBackup.id}`,
        });
        this.writeManifest(manifest);
        throw new Error(`Restore failed (${(err as Error).message}). Automatic rollback ${rollbackStatus}.`);
      } finally {
        this.busy = false;
      }
    });
  }

  getSettings(): SqliteBackupSettings {
    return this.ensureManifest().settings;
  }

  updateSettings(patch: Partial<SqliteBackupSettings>, actor = 'operator'): SqliteBackupSettings {
    const manifest = this.readReconciledManifest();
    const cur = manifest.settings;
    const next: SqliteBackupSettings = { ...cur };

    if (patch.prefix !== undefined) {
      const p = String(patch.prefix).trim();
      if (!SAFE_PREFIX_RE.test(p)) {
        throw new Error('Prefix must be 1–32 alphanumeric, hyphen, or underscore characters.');
      }
      next.prefix = p;
    }
    if (patch.retentionDays !== undefined) {
      const d = Math.round(Number(patch.retentionDays));
      if (!Number.isFinite(d) || d < 0 || d > 3650) throw new Error('Retention days must be between 0 and 3650.');
      next.retentionDays = d;
    }
    if (patch.maxBackups !== undefined) {
      const m = Math.round(Number(patch.maxBackups));
      if (!Number.isFinite(m) || m < 1 || m > 500) throw new Error('Max backups must be between 1 and 500.');
      next.maxBackups = m;
    }
    if (patch.scheduleEnabled !== undefined) {
      next.scheduleEnabled = Boolean(patch.scheduleEnabled);
    }
    if (patch.scheduleIntervalHours !== undefined) {
      const h = Math.round(Number(patch.scheduleIntervalHours));
      if (!Number.isFinite(h) || h < 1 || h > 720) throw new Error('Schedule interval must be between 1 and 720 hours.');
      next.scheduleIntervalHours = h;
    }
    if (patch.autoIntegrityCheck !== undefined) {
      next.autoIntegrityCheck = Boolean(patch.autoIntegrityCheck);
    }
    if (patch.storageWarningMb !== undefined) {
      const mb = Math.round(Number(patch.storageWarningMb));
      if (!Number.isFinite(mb) || mb < 10 || mb > 100_000) throw new Error('Storage warning threshold must be between 10 and 100000 MB.');
      next.storageWarningMb = mb;
    }

    manifest.settings = next;
    this.pushAudit(manifest, {
      action: 'settings',
      actor,
      backupId: null,
      filename: null,
      ok: true,
      detail: `Updated backup settings (schedule=${next.scheduleEnabled ? `${next.scheduleIntervalHours}h` : 'off'}, max=${next.maxBackups}, retention=${next.retentionDays}d)`,
    });
    this.writeManifest(manifest);
    this.syncScheduleTimer();
    return next;
  }

  /** Dry-run preview of which backups would be removed by retention policy, always protecting the latest verified backup. */
  previewRetentionCleanup(candidate?: Partial<SqliteBackupSettings>) {
    const manifest = this.readReconciledManifest();
    const s: SqliteBackupSettings = { ...manifest.settings, ...(candidate ?? {}) };
    const sorted = [...manifest.backups].sort((a, b) => b.createdAt - a.createdAt);
    const latestVerified = sorted.find((b) => b.status === 'completed' && b.integrityStatus === 'verified');
    const cutoff = s.retentionDays > 0 ? Date.now() - s.retentionDays * 86_400_000 : 0;

    const toDelete: SqliteBackupRecord[] = [];
    let keptCount = 0;

    for (const b of sorted) {
      if (latestVerified && b.id === latestVerified.id) {
        keptCount++;
        continue;
      }
      const expired = cutoff > 0 && b.createdAt < cutoff;
      const exceedsMax = keptCount >= s.maxBackups;
      if (expired || exceedsMax) {
        toDelete.push(b);
      } else {
        keptCount++;
      }
    }

    return {
      protectedBackupId: latestVerified?.id ?? null,
      wouldDeleteCount: toDelete.length,
      wouldReclaimBytes: toDelete.reduce((n, b) => n + b.sizeBytes, 0),
      candidates: toDelete.map((b) => ({ id: b.id, filename: b.filename, createdAt: b.createdAt, sizeBytes: b.sizeBytes, type: b.type })),
    };
  }

  private applyRetentionPolicyInternal(actor: string): { deletedCount: number; reclaimedBytes: number } {
    const preview = this.previewRetentionCleanup();
    if (preview.wouldDeleteCount === 0) return { deletedCount: 0, reclaimedBytes: 0 };

    const manifest = this.readReconciledManifest();
    const removeIds = new Set(preview.candidates.map((c) => c.id));
    let deletedCount = 0;
    let reclaimedBytes = 0;
    const activeDb = this.store.getDbFile() ? path.resolve(this.store.getDbFile()!) : null;

    const remaining: SqliteBackupRecord[] = [];
    for (const b of manifest.backups) {
      if (!removeIds.has(b.id) || b.id === preview.protectedBackupId) {
        remaining.push(b);
        continue;
      }
      try {
        const p = resolveSafeBackupPath(this.backupDir, b.filename);
        if (activeDb && p === activeDb) {
          remaining.push(b);
          continue;
        }
        if (fs.existsSync(p)) fs.unlinkSync(p);
        deletedCount++;
        reclaimedBytes += b.sizeBytes;
      } catch {
        remaining.push(b);
      }
    }

    manifest.backups = remaining;
    if (deletedCount > 0) {
      this.pushAudit(manifest, {
        action: 'retention_cleanup',
        actor,
        backupId: null,
        filename: null,
        ok: true,
        detail: `Retention cleanup removed ${deletedCount} backup(s), reclaimed ${reclaimedBytes} bytes`,
      });
      this.writeManifest(manifest);
    }
    return { deletedCount, reclaimedBytes };
  }

  runRetentionCleanup(actor = 'operator') {
    return this.applyRetentionPolicyInternal(actor);
  }

  listBackups(filters: {
    search?: string;
    type?: string;
    integrity?: string;
    label?: string;
    page?: number;
    pageSize?: number;
  } = {}) {
    const manifest = this.readReconciledManifest();
    const q = (filters.search ?? '').trim().toLowerCase();
    const type = (filters.type ?? '').trim();
    const integrity = (filters.integrity ?? '').trim();
    const label = (filters.label ?? '').trim().toLowerCase();
    const page = Math.max(1, Math.floor(filters.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));

    let items = [...manifest.backups].sort((a, b) => b.createdAt - a.createdAt);
    if (q) {
      items = items.filter((b) =>
        b.filename.toLowerCase().includes(q)
        || b.id.toLowerCase().includes(q)
        || b.note.toLowerCase().includes(q)
        || b.labels.some((l) => l.toLowerCase().includes(q)),
      );
    }
    if (type && type !== 'all') items = items.filter((b) => b.type === type);
    if (integrity && integrity !== 'all') items = items.filter((b) => b.integrityStatus === integrity);
    if (label) items = items.filter((b) => b.labels.some((l) => l.toLowerCase() === label));

    const total = items.length;
    const start = (page - 1) * pageSize;
    return {
      total,
      page,
      pageSize,
      items: items.slice(start, start + pageSize),
    };
  }

  getBackup(id: string): SqliteBackupRecord | null {
    const manifest = this.readReconciledManifest();
    return manifest.backups.find((b) => b.id === id) ?? null;
  }

  getAudit(limit = 60): SqliteBackupAuditEvent[] {
    const manifest = this.ensureManifest();
    return manifest.audit.slice(0, Math.min(200, Math.max(1, limit)));
  }

  getOverview() {
    const manifest = this.readReconciledManifest();
    const backups = [...manifest.backups].sort((a, b) => b.createdAt - a.createdAt);
    const totalBytes = backups.reduce((n, b) => n + (b.status === 'completed' ? b.sizeBytes : 0), 0);
    const verifiedCount = backups.filter((b) => b.status === 'completed' && b.integrityStatus === 'verified').length;
    const failedCount = backups.filter((b) => b.status !== 'completed' || b.integrityStatus === 'failed').length;
    const unverifiedCount = backups.filter((b) => b.status === 'completed' && b.integrityStatus === 'unverified').length;
    const latest = backups[0] ?? null;
    const activeDiag = this.store.getSqliteDiagnostics();
    const warningBytes = manifest.settings.storageWarningMb * 1_048_576;
    const nextScheduledAt = manifest.settings.scheduleEnabled
      ? (manifest.lastScheduledAt ?? Date.now()) + manifest.settings.scheduleIntervalHours * 3_600_000
      : null;

    return {
      dbId: this.dbId,
      storageLabel: this.getStorageLabel(),
      sqliteAvailable: activeDiag.available,
      activeDbSizeBytes: activeDiag.fileSizeBytes,
      activeRecordCount: activeDiag.totalRecords,
      activeCollectionCount: activeDiag.collections.length,
      totalBackups: backups.length,
      verifiedCount,
      failedCount,
      unverifiedCount,
      totalBackupBytes: totalBytes,
      storageWarningMb: manifest.settings.storageWarningMb,
      storageWarningActive: totalBytes >= warningBytes,
      latestBackup: latest,
      scheduleEnabled: manifest.settings.scheduleEnabled,
      scheduleIntervalHours: manifest.settings.scheduleIntervalHours,
      lastScheduledAt: manifest.lastScheduledAt,
      nextScheduledAt,
      settings: manifest.settings,
      busy: this.busy,
    };
  }

  startSchedule() {
    this.syncScheduleTimer();
  }

  stopSchedule() {
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = null;
    }
  }

  private syncScheduleTimer() {
    this.stopSchedule();
    const settings = this.getSettings();
    if (!settings.scheduleEnabled || !this.store.getDbFile()) return;
    const checkMs = Math.min(15 * 60_000, Math.max(60_000, settings.scheduleIntervalHours * 3_600_000));
    this.scheduleTimer = setInterval(() => {
      const m = this.ensureManifest();
      if (!m.settings.scheduleEnabled) return;
      const intervalMs = m.settings.scheduleIntervalHours * 3_600_000;
      const due = !m.lastScheduledAt || Date.now() - m.lastScheduledAt >= intervalMs;
      if (due && !this.busy) {
        void this.createBackup({
          type: 'scheduled',
          note: `Scheduled automatic SQLite snapshot (every ${m.settings.scheduleIntervalHours}h)`,
          labels: ['scheduled'],
          createdBy: 'scheduler',
        }).catch((err) => {
          console.warn('[sqlite-backup] Scheduled backup failed:', (err as Error).message);
        });
      }
    }, checkMs);
    this.scheduleTimer.unref();
  }
}
