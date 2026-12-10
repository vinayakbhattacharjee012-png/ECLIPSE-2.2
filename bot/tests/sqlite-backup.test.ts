import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Store } from '../src/storage/store.ts';
import {
  inspectSqliteFile,
  resolveSafeBackupPath,
  sha256File,
  SqliteBackupManager,
} from '../src/storage/sqlite-backup.ts';

function makeTempEnv(prefix: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `nebula-${prefix}-`));
  const dataDir = path.join(root, 'data');
  const dbFile = path.join(dataDir, 'eclipse.db');
  const backupDir = path.join(root, 'vault');
  fs.mkdirSync(dataDir, { recursive: true });
  return { root, dataDir, dbFile, backupDir };
}

test('resolveSafeBackupPath confines filenames strictly inside backupDir and blocks traversal', () => {
  const base = path.join(os.tmpdir(), 'nebula-path-test');
  const ok = resolveSafeBackupPath(base, 'nebula_2026.sqlite');
  assert.equal(ok, path.resolve(base, 'nebula_2026.sqlite'));

  for (const bad of ['../evil.sqlite', '..\\evil.sqlite', 'sub/evil.sqlite', 'evil.txt', '.hidden.sqlite', '']) {
    assert.throws(() => resolveSafeBackupPath(base, bad), /Invalid backup filename/);
  }
});

test('SqliteBackupManager rejects backup directories inside public/ or dist/', () => {
  const store = new Store(null);
  assert.throws(() => new SqliteBackupManager(store, '/tmp/app/public/backups'), /outside public\/ and dist\//);
  assert.throws(() => new SqliteBackupManager(store, '/tmp/app/dist/backups'), /outside public\/ and dist\//);
});

test('SQLite backup creation, SHA-256 verification, integrity check, rename, notes, and download info work end-to-end', async () => {
  const env = makeTempEnv('create');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.set('guildCfg', 'g1', { prefix: '!', welcome: true });
    store.set('cases', 'g1:1', { action: 'warn', reason: 'test' });
    store.flushLocalSync();

    const mgr = new SqliteBackupManager(store, env.backupDir);
    const rec = await mgr.createBackup({
      type: 'manual',
      customName: 'release-snap',
      note: 'Pre-upgrade snapshot',
      labels: ['release', 'verified-test'],
      createdBy: 'tester',
    });

    assert.equal(rec.status, 'completed');
    assert.equal(rec.integrityStatus, 'verified');
    assert.equal(rec.filename, 'release-snap.sqlite');
    assert.ok(rec.sizeBytes > 0);
    assert.equal(rec.sha256.length, 64);
    assert.equal(rec.rowCount, 2);
    assert.equal(rec.collectionCount, 2);
    assert.equal(rec.note, 'Pre-upgrade snapshot');
    assert.deepEqual(rec.labels, ['release', 'verified-test']);

    const filePath = resolveSafeBackupPath(env.backupDir, rec.filename);
    assert.equal(sha256File(filePath), rec.sha256);

    const report = inspectSqliteFile(filePath);
    assert.equal(report.ok, true);
    assert.equal(report.compatible, true);

    // Metadata update & safe rename
    const updated = mgr.updateBackup(rec.id, {
      filename: 'release-renamed.sqlite',
      note: 'Updated note',
      labels: ['production'],
    }, 'tester');
    assert.equal(updated.filename, 'release-renamed.sqlite');
    assert.equal(updated.note, 'Updated note');
    assert.deepEqual(updated.labels, ['production']);
    assert.equal(fs.existsSync(path.join(env.backupDir, 'release-snap.sqlite')), false);
    assert.equal(fs.existsSync(path.join(env.backupDir, 'release-renamed.sqlite')), true);

    // Download metadata + audit log
    const dl = mgr.getDownloadInfo(rec.id, 'tester');
    assert.equal(dl.filename, 'release-renamed.sqlite');
    assert.equal(dl.sha256, rec.sha256);
    assert.ok(mgr.getAudit(10).some((a) => a.action === 'download' && a.backupId === rec.id));
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('tampered backup fails SHA-256 verification and is blocked from restore', async () => {
  const env = makeTempEnv('corrupt');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.set('guildCfg', 'g1', { v: 1 });
    store.flushLocalSync();

    const mgr = new SqliteBackupManager(store, env.backupDir);
    const rec = await mgr.createBackup({ type: 'manual', createdBy: 'tester' });
    const filePath = resolveSafeBackupPath(env.backupDir, rec.filename);

    // Corrupt file on disk
    const buf = fs.readFileSync(filePath);
    buf[buf.length - 1] = buf[buf.length - 1] ^ 0xff;
    fs.writeFileSync(filePath, buf);

    const verified = mgr.verifyBackup(rec.id, 'tester');
    assert.equal(verified.integrityStatus, 'failed');
    assert.match(verified.integrityDetail ?? '', /checksum mismatch/i);

    const preview = mgr.previewRestore(rec.id);
    assert.equal(preview.canRestore, false);
    assert.equal(preview.checksumMatch, false);

    await assert.rejects(
      () => mgr.restoreBackup(rec.id, { confirmed: true, confirmText: preview.confirmationToken }),
      /cannot be restored safely/i,
    );
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('safe restore enforces confirmation, creates mandatory pre-restore safety backup, and restores active SQLite data', async () => {
  const env = makeTempEnv('restore');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.set('guildCfg', 'g1', { stage: 'v1', count: 10 });
    store.flushLocalSync();

    const mgr = new SqliteBackupManager(store, env.backupDir);
    const snapV1 = await mgr.createBackup({
      type: 'manual',
      customName: 'snap-v1',
      createdBy: 'tester',
    });

    // Mutate active store to v2
    store.set('guildCfg', 'g1', { stage: 'v2', count: 99 });
    store.set('guildCfg', 'g2', { extra: true });
    store.flushLocalSync();
    assert.equal((store.get('guildCfg', 'g1') as any).stage, 'v2');

    // Missing confirmation rejected
    await assert.rejects(
      () => mgr.restoreBackup(snapV1.id, { confirmed: false }),
      /Explicit confirmation is required/i,
    );

    // Wrong confirmation phrase rejected
    await assert.rejects(
      () => mgr.restoreBackup(snapV1.id, { confirmed: true, confirmText: 'WRONG' }),
      /Confirmation text mismatch/i,
    );

    const preview = mgr.previewRestore(snapV1.id);
    assert.equal(preview.canRestore, true);
    assert.equal(preview.safetyBackupRequired, true);

    const result = await mgr.restoreBackup(snapV1.id, {
      confirmed: true,
      confirmText: preview.confirmationToken,
      actor: 'tester',
    });

    assert.equal(result.ok, true);
    assert.equal(result.safetyBackup.type, 'pre-restore');
    assert.equal(result.safetyBackup.integrityStatus, 'verified');
    assert.equal(result.postRestoreIntegrity.ok, true);

    // Active store now contains v1 data and g2 is gone
    assert.deepEqual(store.get('guildCfg', 'g1'), { stage: 'v1', count: 10 });
    assert.equal(store.get('guildCfg', 'g2'), undefined);

    // Safety backup preserves v2 state so operator can roll forward if needed
    const safetyPreview = mgr.previewRestore(result.safetyBackup.id);
    assert.equal(safetyPreview.canRestore, true);
    assert.equal(safetyPreview.integrity.rowCount, 2);
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('delete protection blocks removing the only verified backup and retention protects latest verified snapshot', async () => {
  const env = makeTempEnv('retention');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.set('guildCfg', 'g1', { a: 1 });
    store.flushLocalSync();

    const mgr = new SqliteBackupManager(store, env.backupDir);
    const b1 = await mgr.createBackup({ type: 'manual', customName: 'b1', skipRetention: true });

    // Cannot delete the only verified backup
    assert.throws(() => mgr.deleteBackup(b1.id, 'tester'), /only verified known-good recovery backup/i);

    const b2 = await mgr.createBackup({ type: 'manual', customName: 'b2', skipRetention: true });
    const b3 = await mgr.createBackup({ type: 'manual', customName: 'b3', skipRetention: true });

    // Preview retention with maxBackups = 1 protects the newest verified backup
    const preview = mgr.previewRetentionCleanup({ maxBackups: 1, retentionDays: 0 });
    assert.equal(preview.protectedBackupId, b3.id);
    assert.equal(preview.wouldDeleteCount, 2);

    mgr.updateSettings({ maxBackups: 2, retentionDays: 0 }, 'tester');
    const cleanup = mgr.runRetentionCleanup('tester');
    assert.equal(cleanup.deletedCount, 1);

    const remaining = mgr.listBackups().items;
    assert.equal(remaining.length, 2);
    assert.ok(remaining.some((b) => b.id === b3.id));
    assert.ok(remaining.some((b) => b.id === b2.id));
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('Store browseCollection redacts auth and dashSession collections and sensitive fields', async () => {
  const env = makeTempEnv('redaction');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.set('auth', 'operator', { passHash: 'secret-hash' });
    store.set('dashSession', 's1', { token: 'discord-secret' });
    store.set('guildCfg', 'g1', { prefix: 'e.', apiKey: 'should-redact', safe: 'ok' });

    const authBrowse = store.browseCollection('auth');
    assert.equal(authBrowse.redacted, true);
    assert.equal(authBrowse.items.length, 0);

    const sessBrowse = store.browseCollection('dashSession');
    assert.equal(sessBrowse.redacted, true);
    assert.equal(sessBrowse.items.length, 0);

    const cfgBrowse = store.browseCollection('guildCfg');
    assert.equal(cfgBrowse.redacted, false);
    assert.equal(cfgBrowse.items.length, 1);
    assert.match(cfgBrowse.items[0].preview, /\[REDACTED\]/);
    assert.doesNotMatch(cfgBrowse.items[0].preview, /should-redact/);
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('SQLite backup produces verified consistent snapshot when database is in WAL journal mode', async () => {
  const env = makeTempEnv('wal');
  const store = new Store(env.dbFile);
  try {
    await store.load();
    store.getDb()?.exec('PRAGMA journal_mode = WAL;');
    store.set('guildCfg', 'wal-guild', { wal: true, count: 42 });
    store.flushLocalSync();

    const diag = store.getSqliteDiagnostics();
    assert.equal(diag.available, true);
    assert.equal(String(diag.journalMode).toLowerCase(), 'wal');

    const mgr = new SqliteBackupManager(store, env.backupDir);
    const snap = await mgr.createBackup({ type: 'manual', customName: 'wal-snap', createdBy: 'tester' });
    assert.equal(snap.integrityStatus, 'verified');
    assert.equal(snap.rowCount, 1);

    // Verify independent copy opens cleanly without sidecar WAL files
    const snapPath = resolveSafeBackupPath(env.backupDir, snap.filename);
    assert.equal(fs.existsSync(`${snapPath}-wal`), false);
    const report = inspectSqliteFile(snapPath);
    assert.equal(report.ok, true);
    assert.equal(report.compatible, true);
    assert.equal(report.rowCount, 1);
  } finally {
    store.closeDb();
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

