import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  FileCheck2,
  HardDrive,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  RestorePreview,
  RetentionPreview,
  SqliteBackupAuditEvent,
  SqliteBackupOverview,
  SqliteBackupRecord,
  SqliteBackupSettings,
} from '../types.ts';

interface SqliteBackupCenterProps {
  sessionToken: string | null;
  onUnlockClick: () => void;
  onDatabaseRestored?: () => void;
}

type BackupSubTab = 'history' | 'settings' | 'audit';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
}

function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString();
}

export function SqliteBackupCenter({
  sessionToken,
  onUnlockClick,
  onDatabaseRestored,
}: SqliteBackupCenterProps) {
  const [subTab, setSubTab] = useState<BackupSubTab>('history');
  const [overview, setOverview] = useState<SqliteBackupOverview | null>(null);
  const [backups, setBackups] = useState<SqliteBackupRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [integrityFilter, setIntegrityFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Backup dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createNote, setCreateNote] = useState('');
  const [createLabels, setCreateLabels] = useState('');
  const [creating, setCreating] = useState(false);

  // Detail Drawer state
  const [selected, setSelected] = useState<SqliteBackupRecord | null>(null);
  const [editFilename, setEditFilename] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editLabels, setEditLabels] = useState('');
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);

  // Multi-step Restore Modal state
  const [restoreTarget, setRestoreTarget] = useState<SqliteBackupRecord | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreAck, setRestoreAck] = useState(false);
  const [restoreInput, setRestoreInput] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<{ safetyBackupId: string; rowCount: number } | null>(null);

  // Settings & Retention Preview state
  const [settingsForm, setSettingsForm] = useState<SqliteBackupSettings | null>(null);
  const [retentionPreview, setRetentionPreview] = useState<RetentionPreview | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [cleanupConfirm, setCleanupConfirm] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  // Audit trail state
  const [auditEvents, setAuditEvents] = useState<SqliteBackupAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) h.Authorization = `Bearer ${sessionToken}`;
    return h;
  }, [sessionToken]);

  const fetchBackups = useCallback(async () => {
    if (!sessionToken) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        search,
        type: typeFilter,
        integrity: integrityFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      const res = await fetch(`/api/nebula/backups?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to load backups (${res.status})`);
      setOverview(data.overview ?? null);
      setBackups(Array.isArray(data.items) ? data.items : []);
      setTotal(Number(data.total ?? 0));
      if (data.overview?.settings && !settingsForm) {
        setSettingsForm(data.overview.settings);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to load SQLite backups.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, search, typeFilter, integrityFilter, page, pageSize, settingsForm]);

  const fetchSettings = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/nebula/backups/settings', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load settings');
      setSettingsForm(data.settings);
      setRetentionPreview(data.retentionPreview);
    } catch (err) {
      setError((err as Error).message || 'Unable to load backup settings.');
    }
  }, [sessionToken]);

  const fetchAudit = useCallback(async () => {
    if (!sessionToken) return;
    setAuditLoading(true);
    try {
      const res = await fetch('/api/nebula/backups/audit?limit=80', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load backup audit');
      setAuditEvents(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError((err as Error).message || 'Unable to load backup audit trail.');
    } finally {
      setAuditLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return;
    void fetchBackups();
  }, [sessionToken, fetchBackups]);

  useEffect(() => {
    if (!sessionToken) return;
    if (subTab === 'settings') void fetchSettings();
    if (subTab === 'audit') void fetchAudit();
  }, [sessionToken, subTab, fetchSettings, fetchAudit]);

  function openDetail(rec: SqliteBackupRecord) {
    setSelected(rec);
    setEditFilename(rec.filename);
    setEditNote(rec.note || '');
    setEditLabels(rec.labels.join(', '));
    setDeleteConfirmId(null);
    setCopiedSha(false);
  }

  async function handleCreateBackup(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionToken) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const labels = createLabels
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/nebula/backups', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          customName: createName.trim() || undefined,
          note: createNote.trim(),
          labels,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Backup creation failed.');
      setCreateOpen(false);
      setCreateName('');
      setCreateNote('');
      setCreateLabels('');
      setNotice(`Backup ${data.backup.filename} created (${formatBytes(data.backup.sizeBytes)}, integrity: ${data.backup.integrityStatus}).`);
      await fetchBackups();
    } catch (err) {
      setError((err as Error).message || 'Backup creation failed.');
    } finally {
      setCreating(false);
    }
  }

  async function handleVerify(id: string) {
    if (!sessionToken) return;
    setDrawerBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(id)}/verify`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      if (selected?.id === id) setSelected(data.backup);
      setNotice(`Verification complete for ${data.backup.filename}: ${data.backup.integrityStatus} (${data.backup.integrityDetail ?? ''})`);
      await fetchBackups();
    } catch (err) {
      setError((err as Error).message || 'Verification failed.');
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionToken || !selected) return;
    setDrawerBusy(true);
    setError(null);
    setNotice(null);
    try {
      const labels = editLabels
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          filename: editFilename.trim(),
          note: editNote,
          labels,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update backup metadata.');
      setSelected(data.backup);
      setEditFilename(data.backup.filename);
      setEditNote(data.backup.note || '');
      setEditLabels((data.backup.labels || []).join(', '));
      setNotice(`Updated backup metadata for ${data.backup.filename}.`);
      await fetchBackups();
    } catch (err) {
      setError((err as Error).message || 'Failed to update backup metadata.');
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDownload(rec: SqliteBackupRecord) {
    if (!sessionToken) return;
    setError(null);
    try {
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(rec.id)}/download`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = rec.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Downloaded ${rec.filename} (${formatBytes(rec.sizeBytes)}).`);
    } catch (err) {
      setError((err as Error).message || 'Download failed.');
    }
  }

  async function handleDelete(id: string) {
    if (!sessionToken) return;
    setDrawerBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete backup.');
      setSelected(null);
      setDeleteConfirmId(null);
      setNotice(`Deleted backup ${data.deleted?.filename ?? id}.`);
      await fetchBackups();
    } catch (err) {
      setError((err as Error).message || 'Failed to delete backup.');
    } finally {
      setDrawerBusy(false);
    }
  }

  async function openRestoreModal(rec: SqliteBackupRecord) {
    if (!sessionToken) return;
    setRestoreTarget(rec);
    setRestorePreview(null);
    setRestoreAck(false);
    setRestoreInput('');
    setRestoreResult(null);
    setRestoreLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(rec.id)}/restore-preview`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to inspect restore preview.');
      setRestorePreview(data.preview);
    } catch (err) {
      setError((err as Error).message || 'Unable to load restore preview.');
      setRestoreTarget(null);
    } finally {
      setRestoreLoading(false);
    }
  }

  async function executeRestore() {
    if (!sessionToken || !restoreTarget || !restorePreview) return;
    setRestoring(true);
    setError(null);
    try {
      const res = await fetch(`/api/nebula/backups/${encodeURIComponent(restoreTarget.id)}/restore`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          confirmed: true,
          confirmText: restoreInput.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Database restore failed.');
      setRestoreResult({
        safetyBackupId: data.safetyBackup?.id ?? 'recorded',
        rowCount: data.postRestoreIntegrity?.rowCount ?? 0,
      });
      setNotice(`Database restored from ${restoreTarget.filename}. Automatic safety backup created (${data.safetyBackup?.id}).`);
      await fetchBackups();
      onDatabaseRestored?.();
    } catch (err) {
      setError((err as Error).message || 'Database restore failed.');
    } finally {
      setRestoring(false);
    }
  }

  async function previewSettingsRetention(nextSettings: SqliteBackupSettings) {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/nebula/backups/retention/preview', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(nextSettings),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.preview) setRetentionPreview(data.preview);
    } catch {
      // Non-fatal preview error
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionToken || !settingsForm) return;
    setSettingsSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/nebula/backups/settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(settingsForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      setSettingsForm(data.settings);
      setRetentionPreview(data.retentionPreview);
      if (data.overview) setOverview(data.overview);
      setNotice('Backup schedule and retention policy saved.');
    } catch (err) {
      setError((err as Error).message || 'Failed to save settings.');
    } finally {
      setSettingsSaving(false);
    }
  }

  async function handleRunCleanup() {
    if (!sessionToken) return;
    setCleanupBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/nebula/backups/retention/run', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ confirmed: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Retention cleanup failed.');
      setCleanupConfirm(false);
      setNotice(`Retention cleanup completed: removed ${data.result?.deletedCount ?? 0} backup(s), reclaimed ${formatBytes(data.result?.reclaimedBytes ?? 0)}.`);
      await fetchBackups();
      await fetchSettings();
    } catch (err) {
      setError((err as Error).message || 'Retention cleanup failed.');
    } finally {
      setCleanupBusy(false);
    }
  }

  if (!sessionToken) {
    return (
      <section className="nebula-surface rounded-xl p-8 text-center max-w-2xl mx-auto">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 text-[#8B5CF6]">
          <ShieldCheck className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold text-[#F8FAFC]">Operator Authentication Required</h2>
        <p className="mt-2 text-sm text-[#A1AABD] max-w-md mx-auto">
          SQLite backups contain full database state. Unlock the Operator Console with your admin secret key to create snapshots, verify integrity, download files, or execute recovery.
        </p>
        <button
          type="button"
          onClick={onUnlockClick}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-4 py-2.5 text-sm font-medium text-white transition-colors"
        >
          <KeyRound className="w-4 h-4" aria-hidden="true" />
          <span>Unlock Operator Console</span>
        </button>
      </section>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const storagePct = overview
    ? Math.min(100, Math.round((overview.totalBackupBytes / Math.max(1, overview.storageWarningMb * 1_048_576)) * 100))
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">SQLite Backup &amp; Recovery Center</h1>
          <p className="mt-1 text-sm text-[#A1AABD]">
            Atomic <code className="text-xs text-[#22D3EE]">VACUUM INTO</code> snapshots, SHA-256 verification, <code className="text-xs text-[#22D3EE]">PRAGMA integrity_check</code>, and rollback-safe restore.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              void fetchBackups();
              if (subTab === 'settings') void fetchSettings();
              if (subTab === 'audit') void fetchAudit();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#101421] hover:bg-[#151B2B] px-3 py-2 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={overview ? !overview.sqliteAvailable : false}
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create Backup</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="text-[#FCA5A5] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice" className="text-[#86EFAC] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Overview Metrics Strip (Single-Elevation) */}
      <section className="nebula-surface rounded-xl p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#A1AABD]">
              <Database className="w-3.5 h-3.5 text-[#8B5CF6]" aria-hidden="true" />
              <span>Active SQLite Database</span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
              {overview ? formatBytes(overview.activeDbSizeBytes) : '—'}
            </div>
            <div className="mt-1 text-xs text-[#A1AABD] tabular-nums">
              {overview
                ? overview.sqliteAvailable
                  ? `${overview.activeRecordCount.toLocaleString()} records · ${overview.activeCollectionCount} collections`
                  : 'SQLite unavailable (memory mode)'
                : 'Loading diagnostics…'}
            </div>
          </div>

          <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#A1AABD]">
              <Archive className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>Stored Snapshots</span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
              {overview ? overview.totalBackups.toLocaleString() : '—'}
            </div>
            <div className="mt-1 text-xs text-[#A1AABD] tabular-nums">
              {overview
                ? `${overview.verifiedCount} verified · ${overview.unverifiedCount} unverified · ${overview.failedCount} failed`
                : '—'}
            </div>
          </div>

          <div className="lg:border-l lg:border-[#252D40] lg:pl-5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#A1AABD]">
              <HardDrive className="w-3.5 h-3.5 text-[#6366F1]" aria-hidden="true" />
              <span>Backup Storage Used</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
                {overview ? formatBytes(overview.totalBackupBytes) : '—'}
              </span>
              {overview && (
                <span className="font-mono text-xs text-[#A1AABD] tabular-nums">
                  / {overview.storageWarningMb} MB
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-[#151B2B] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  overview?.storageWarningActive ? 'bg-[#F59E0B]' : 'bg-[#8B5CF6]'
                }`}
                style={{ width: `${Math.max(storagePct, overview?.totalBackups ? 3 : 0)}%` }}
              />
            </div>
          </div>

          <div className="sm:border-l sm:border-[#252D40] sm:pl-5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#A1AABD]">
              <Clock className="w-3.5 h-3.5 text-[#22C55E]" aria-hidden="true" />
              <span>Schedule &amp; Latest Backup</span>
            </div>
            <div className="mt-2 text-sm font-semibold text-[#F8FAFC]">
              {overview?.scheduleEnabled
                ? `Auto every ${overview.scheduleIntervalHours}h`
                : 'Manual Only'}
            </div>
            <div className="mt-1 font-mono text-xs text-[#A1AABD] tabular-nums truncate">
              {overview?.latestBackup
                ? `Last: ${new Date(overview.latestBackup.createdAt).toLocaleString()}`
                : 'No backups created yet'}
            </div>
          </div>
        </div>
      </section>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-[#252D40]">
        {(
          [
            { id: 'history', label: 'Backup History', Icon: Archive },
            { id: 'settings', label: 'Schedule & Retention', Icon: Settings },
            { id: 'audit', label: 'Backup Audit Trail', Icon: History },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#8B5CF6] text-[#F8FAFC]'
                  : 'border-transparent text-[#A1AABD] hover:text-[#F8FAFC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: BACKUP HISTORY */}
      {subTab === 'history' && (
        <section className="nebula-surface rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#252D40] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#A1AABD] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by filename, ID, note, or label…"
                aria-label="Search backups"
                className="w-full rounded-lg border border-[#252D40] pl-9 pr-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter by backup type"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#252D40] px-3 py-2 text-xs"
              >
                <option value="all">All Types</option>
                <option value="manual">Manual</option>
                <option value="scheduled">Scheduled</option>
                <option value="pre-restore">Pre-Restore Safety</option>
              </select>

              <select
                aria-label="Filter by integrity status"
                value={integrityFilter}
                onChange={(e) => {
                  setIntegrityFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#252D40] px-3 py-2 text-xs"
              >
                <option value="all">All Integrity</option>
                <option value="verified">Verified</option>
                <option value="unverified">Unverified</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#252D40]">
                  <th className="py-3 px-4">Snapshot</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Integrity</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4 text-right">Records</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252D40] text-xs">
                {loading && backups.length === 0 ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={7} className="py-3.5 px-4">
                        <div className="h-4 w-full rounded bg-[#151B2B]" />
                      </td>
                    </tr>
                  ))
                ) : backups.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 px-6 text-center">
                      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#151B2B] text-[#A1AABD]">
                        <Archive className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="text-sm font-medium text-[#F8FAFC]">No SQLite backups match your view</div>
                      <p className="mt-1 text-xs text-[#A1AABD]">
                        Create a verified snapshot of the active SQLite database to establish a safe recovery point.
                      </p>
                      <button
                        type="button"
                        onClick={() => setCreateOpen(true)}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Create First Backup</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  backups.map((b) => (
                    <tr key={b.id} className="group">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => openDetail(b)}
                          className="text-left hover:text-[#8B5CF6] transition-colors"
                        >
                          <div className="font-mono font-medium text-[#F8FAFC] group-hover:text-[#A78BFA] truncate max-w-[260px]">
                            {b.filename}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#A1AABD] truncate max-w-[260px]">
                            <span className="font-mono">{b.id}</span>
                            {b.note ? ` · ${b.note}` : ''}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#A1AABD] whitespace-nowrap">
                        {b.type}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium ${
                            b.integrityStatus === 'verified'
                              ? 'text-[#22C55E]'
                              : b.integrityStatus === 'failed'
                                ? 'text-[#EF4444]'
                                : 'text-[#F59E0B]'
                          }`}
                        >
                          {b.integrityStatus === 'verified' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : b.integrityStatus === 'failed' ? (
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{b.integrityStatus}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F8FAFC] whitespace-nowrap">
                        {formatBytes(b.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#A1AABD] whitespace-nowrap">
                        {b.rowCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#A1AABD] whitespace-nowrap">
                        {formatDateTime(b.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleVerify(b.id)}
                            title="Verify SHA-256 & PRAGMA integrity_check"
                            className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6]/60 px-2 py-1 text-[11px] font-medium text-[#F8FAFC] transition-colors"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownload(b)}
                            title="Download backup file"
                            className="rounded-md border border-[#252D40] bg-[#151B2B] hover:border-[#22D3EE]/60 p-1.5 text-[#A1AABD] hover:text-[#F8FAFC] transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void openRestoreModal(b)}
                            title="Restore database from this backup"
                            className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 px-2 py-1 text-[11px] font-medium text-[#F59E0B] transition-colors"
                          >
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetail(b)}
                            className="rounded-md border border-[#252D40] bg-[#151B2B] hover:bg-[#1E263D] px-2 py-1 text-[11px] font-medium text-[#A1AABD] hover:text-[#F8FAFC] transition-colors"
                          >
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {total > pageSize && (
            <div className="px-4 py-3 border-t border-[#252D40] flex items-center justify-between text-xs text-[#A1AABD]">
              <span className="font-mono tabular-nums">
                Page {page} of {totalPages} · {total.toLocaleString()} total
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-[#252D40] px-2.5 py-1 hover:bg-[#151B2B] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-md border border-[#252D40] px-2.5 py-1 hover:bg-[#151B2B] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: BACKUP SETTINGS & RETENTION */}
      {subTab === 'settings' && settingsForm && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSaveSettings} className="lg:col-span-2 nebula-surface rounded-xl p-6 space-y-5">
            <div className="border-b border-[#252D40] pb-4">
              <h2 className="text-base font-semibold text-[#F8FAFC]">Backup Policy &amp; Schedule</h2>
              <p className="mt-1 text-xs text-[#A1AABD]">
                Retention cleanup strictly preserves the active SQLite database and the latest verified recovery snapshot.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="bkp-prefix" className="block text-xs font-medium text-[#F8FAFC] mb-1.5">
                  Backup Filename Prefix
                </label>
                <input
                  id="bkp-prefix"
                  type="text"
                  value={settingsForm.prefix}
                  onChange={(e) => setSettingsForm({ ...settingsForm, prefix: e.target.value })}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label htmlFor="bkp-storage-warn" className="block text-xs font-medium text-[#F8FAFC] mb-1.5">
                  Storage Warning Threshold (MB)
                </label>
                <input
                  id="bkp-storage-warn"
                  type="number"
                  min={10}
                  max={100000}
                  value={settingsForm.storageWarningMb}
                  onChange={(e) => setSettingsForm({ ...settingsForm, storageWarningMb: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="bkp-ret-days" className="block text-xs font-medium text-[#F8FAFC] mb-1.5">
                  Retention Window (Days, 0 = Keep Forever)
                </label>
                <input
                  id="bkp-ret-days"
                  type="number"
                  min={0}
                  max={3650}
                  value={settingsForm.retentionDays}
                  onChange={(e) => {
                    const next = { ...settingsForm, retentionDays: Number(e.target.value) };
                    setSettingsForm(next);
                    void previewSettingsRetention(next);
                  }}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="bkp-max-count" className="block text-xs font-medium text-[#F8FAFC] mb-1.5">
                  Maximum Retained Backups
                </label>
                <input
                  id="bkp-max-count"
                  type="number"
                  min={1}
                  max={500}
                  value={settingsForm.maxBackups}
                  onChange={(e) => {
                    const next = { ...settingsForm, maxBackups: Number(e.target.value) };
                    setSettingsForm(next);
                    void previewSettingsRetention(next);
                  }}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#252D40]">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.scheduleEnabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, scheduleEnabled: e.target.checked })}
                  className="mt-0.5 rounded border-[#252D40] accent-[#8B5CF6]"
                />
                <span>
                  <span className="block text-xs font-medium text-[#F8FAFC]">Enable Scheduled Snapshots</span>
                  <span className="block text-[11px] text-[#A1AABD]">Runs automatically in the background while server is online</span>
                </span>
              </label>

              <div>
                <label htmlFor="bkp-interval" className="block text-xs font-medium text-[#F8FAFC] mb-1.5">
                  Schedule Interval (Hours)
                </label>
                <input
                  id="bkp-interval"
                  type="number"
                  min={1}
                  max={720}
                  disabled={!settingsForm.scheduleEnabled}
                  value={settingsForm.scheduleIntervalHours}
                  onChange={(e) => setSettingsForm({ ...settingsForm, scheduleIntervalHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono tabular-nums disabled:opacity-45"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm.autoIntegrityCheck}
                onChange={(e) => setSettingsForm({ ...settingsForm, autoIntegrityCheck: e.target.checked })}
                className="mt-0.5 rounded border-[#252D40] accent-[#8B5CF6]"
              />
              <span>
                <span className="block text-xs font-medium text-[#F8FAFC]">Auto-Verify Integrity After Every Snapshot</span>
                <span className="block text-[11px] text-[#A1AABD]">Runs PRAGMA integrity_check and SHA-256 verification before marking verified</span>
              </span>
            </label>

            <div className="pt-3 border-t border-[#252D40] flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={settingsSaving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition-colors"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{settingsSaving ? 'Saving…' : 'Save Policy'}</span>
              </button>
            </div>
          </form>

          {/* Retention Dry-Run Preview Card */}
          <div className="nebula-surface rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Retention Cleanup Preview</h3>
              <p className="mt-1 text-xs text-[#A1AABD]">
                Dry-run impact of current policy before removing any old backup files.
              </p>
            </div>

            <div className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#A1AABD]">Protected Verified Backup</span>
                <span className="font-mono text-[#22C55E]">{retentionPreview?.protectedBackupId ?? 'None yet'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A1AABD]">Eligible for Removal</span>
                <span className="font-mono tabular-nums text-[#F8FAFC]">{retentionPreview?.wouldDeleteCount ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A1AABD]">Space to Reclaim</span>
                <span className="font-mono tabular-nums text-[#22D3EE]">
                  {formatBytes(retentionPreview?.wouldReclaimBytes ?? 0)}
                </span>
              </div>
            </div>

            {retentionPreview && retentionPreview.candidates.length > 0 && (
              <div className="max-h-40 overflow-y-auto space-y-1.5 border border-[#252D40] rounded-lg p-2.5 bg-[#0B0F1A]">
                {retentionPreview.candidates.map((c) => (
                  <div key={c.id} className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#A1AABD] truncate pr-2">{c.filename}</span>
                    <span className="text-[#F8FAFC] shrink-0 tabular-nums">{formatBytes(c.sizeBytes)}</span>
                  </div>
                ))}
              </div>
            )}

            {!cleanupConfirm ? (
              <button
                type="button"
                disabled={!retentionPreview || retentionPreview.wouldDeleteCount === 0}
                onClick={() => setCleanupConfirm(true)}
                className="w-full rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 disabled:opacity-40 px-3.5 py-2 text-xs font-medium text-[#F59E0B] transition-colors"
              >
                Run Retention Cleanup Now
              </button>
            ) : (
              <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 space-y-2.5">
                <p className="text-xs text-[#FCA5A5]">
                  Permanently delete {retentionPreview?.wouldDeleteCount ?? 0} expired backup(s)? The protected verified snapshot will be kept.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cleanupBusy}
                    onClick={() => void handleRunCleanup()}
                    className="flex-1 rounded-md bg-[#EF4444] hover:bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {cleanupBusy ? 'Cleaning…' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCleanupConfirm(false)}
                    className="rounded-md border border-[#252D40] px-3 py-1.5 text-xs text-[#A1AABD] hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BACKUP AUDIT TRAIL */}
      {subTab === 'audit' && (
        <section className="nebula-surface rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#252D40] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Backup &amp; Recovery Audit Log</h2>
              <p className="text-xs text-[#A1AABD]">Every create, verify, rename, download, delete, restore, and rollback event.</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchAudit()}
              className="rounded-lg border border-[#252D40] bg-[#151B2B] px-3 py-1.5 text-xs text-[#F8FAFC]"
            >
              {auditLoading ? 'Loading…' : 'Reload'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#252D40]">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4">Snapshot</th>
                  <th className="py-2.5 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252D40] text-xs">
                {auditEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#A1AABD]">
                      No backup audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#A1AABD] whitespace-nowrap">
                        {formatDateTime(ev.ts)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#F8FAFC] whitespace-nowrap">{ev.action}</td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                        <span className={ev.ok ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                          {ev.ok ? 'ok' : 'failed'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#A1AABD] whitespace-nowrap">{ev.filename || '—'}</td>
                      <td className="py-2.5 px-4 text-[#F8FAFC]">{ev.detail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* CREATE BACKUP MODAL */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create SQLite Backup"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <form
            onSubmit={handleCreateBackup}
            className="w-full max-w-md rounded-xl border border-[#252D40] bg-[#101421] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#252D40] pb-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#8B5CF6]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#F8FAFC]">Create SQLite Backup</h2>
              </div>
              <button
                type="button"
                onClick={() => !creating && setCreateOpen(false)}
                aria-label="Close modal"
                className="text-[#A1AABD] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#A1AABD]">
              Executes a safe SQLite <code className="text-[#22D3EE]">VACUUM INTO</code> snapshot into private storage, computes SHA-256, and verifies integrity.
            </p>

            <div>
              <label htmlFor="create-bkp-name" className="block text-xs font-medium text-[#F8FAFC] mb-1">
                Custom Filename (Optional)
              </label>
              <input
                id="create-bkp-name"
                type="text"
                placeholder="e.g. pre-migration-release"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="create-bkp-note" className="block text-xs font-medium text-[#F8FAFC] mb-1">
                Description / Notes
              </label>
              <textarea
                id="create-bkp-note"
                rows={2}
                placeholder="Why this snapshot is being created…"
                value={createNote}
                onChange={(e) => setCreateNote(e.target.value)}
                className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="create-bkp-labels" className="block text-xs font-medium text-[#F8FAFC] mb-1">
                Labels (Comma-separated)
              </label>
              <input
                id="create-bkp-labels"
                type="text"
                placeholder="release, production, checkpoint"
                value={createLabels}
                onChange={(e) => setCreateLabels(e.target.value)}
                className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs"
              />
            </div>

            {creating && (
              <div className="rounded-lg border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 px-3 py-2.5 text-xs text-[#C4B5FD] flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Writing SQLite snapshot &amp; verifying integrity…</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[#252D40] px-3.5 py-2 text-xs font-medium text-[#A1AABD] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                {creating ? 'Creating…' : 'Create Snapshot'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BACKUP DETAIL DRAWER */}
      {selected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setSelected(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Backup Details"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg h-full overflow-y-auto border-l border-[#252D40] bg-[#101421] p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#252D40] pb-4">
              <div className="min-w-0">
                <div className="font-mono text-xs text-[#22D3EE]">{selected.id}</div>
                <h2 className="mt-1 font-mono text-base font-semibold text-[#F8FAFC] break-all">{selected.filename}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close drawer"
                className="rounded-md p-1 text-[#A1AABD] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Metadata summary */}
            <dl className="grid grid-cols-2 gap-3 text-xs border border-[#252D40] rounded-lg bg-[#0B0F1A] p-4">
              <div>
                <dt className="text-[#A1AABD]">Integrity Status</dt>
                <dd
                  className={`mt-0.5 font-mono font-semibold ${
                    selected.integrityStatus === 'verified'
                      ? 'text-[#22C55E]'
                      : selected.integrityStatus === 'failed'
                        ? 'text-[#EF4444]'
                        : 'text-[#F59E0B]'
                  }`}
                >
                  {selected.integrityStatus}
                </dd>
              </div>
              <div>
                <dt className="text-[#A1AABD]">Snapshot Size</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#F8FAFC]">{formatBytes(selected.sizeBytes)}</dd>
              </div>
              <div>
                <dt className="text-[#A1AABD]">Records / Collections</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#F8FAFC]">
                  {selected.rowCount.toLocaleString()} / {selected.collectionCount}
                </dd>
              </div>
              <div>
                <dt className="text-[#A1AABD]">Type / Creator</dt>
                <dd className="mt-0.5 font-mono text-[#F8FAFC]">
                  {selected.type} · {selected.createdBy}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#A1AABD]">Integrity Detail</dt>
                <dd className="mt-0.5 text-[#F8FAFC]">{selected.integrityDetail || 'Not yet verified'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#A1AABD] flex items-center justify-between">
                  <span>SHA-256 Checksum</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(selected.sha256).catch(() => {});
                      setCopiedSha(true);
                      setTimeout(() => setCopiedSha(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[#22D3EE] hover:underline"
                  >
                    {copiedSha ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSha ? 'Copied' : 'Copy'}</span>
                  </button>
                </dt>
                <dd className="mt-1 font-mono text-[11px] text-[#A1AABD] break-all">{selected.sha256}</dd>
              </div>
            </dl>

            {/* Quick actions */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={drawerBusy}
                onClick={() => void handleVerify(selected.id)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-2 text-xs font-medium text-[#F8FAFC]"
              >
                <FileCheck2 className="w-3.5 h-3.5 text-[#22C55E]" aria-hidden="true" />
                <span>Verify</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownload(selected)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#22D3EE] px-3 py-2 text-xs font-medium text-[#F8FAFC]"
              >
                <Download className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => void openRestoreModal(selected)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 px-3 py-2 text-xs font-medium text-[#F59E0B]"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restore</span>
              </button>
            </div>

            {/* Rename / Edit Notes / Labels */}
            <form onSubmit={handleSaveMetadata} className="space-y-3 border-t border-[#252D40] pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A1AABD]">Rename &amp; Annotate</h3>
              <div>
                <label htmlFor="edit-bkp-filename" className="block text-xs text-[#F8FAFC] mb-1">
                  Filename (.sqlite or .db)
                </label>
                <input
                  id="edit-bkp-filename"
                  type="text"
                  value={editFilename}
                  onChange={(e) => setEditFilename(e.target.value)}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="edit-bkp-note" className="block text-xs text-[#F8FAFC] mb-1">
                  Notes
                </label>
                <textarea
                  id="edit-bkp-note"
                  rows={2}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="edit-bkp-labels" className="block text-xs text-[#F8FAFC] mb-1">
                  Labels (comma-separated)
                </label>
                <input
                  id="edit-bkp-labels"
                  type="text"
                  value={editLabels}
                  onChange={(e) => setEditLabels(e.target.value)}
                  className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={drawerBusy}
                className="w-full rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                {drawerBusy ? 'Saving…' : 'Save Changes'}
              </button>
            </form>

            {/* Danger Zone: Delete Backup */}
            <div className="border-t border-[#252D40] pt-4">
              {deleteConfirmId !== selected.id ? (
                <button
                  type="button"
                  onClick={() => setDeleteConfirmId(selected.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EF4444] hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete Backup Snapshot</span>
                </button>
              ) : (
                <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 space-y-2.5">
                  <p className="text-xs text-[#FCA5A5]">
                    Permanently delete <strong className="font-mono">{selected.filename}</strong>? The server will block deletion if this is the only verified recovery backup.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={drawerBusy}
                      onClick={() => void handleDelete(selected.id)}
                      className="rounded-md bg-[#EF4444] hover:bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Confirm Permanent Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmId(null)}
                      className="rounded-md border border-[#252D40] px-3 py-1.5 text-xs text-[#A1AABD] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MULTI-STEP SAFE RESTORE MODAL */}
      {restoreTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Restore SQLite Database"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-[#252D40] bg-[#101421] p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#252D40] pb-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#F8FAFC]">Safe SQLite Database Restore</h2>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                aria-label="Close restore modal"
                className="text-[#A1AABD] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {restoreLoading || !restorePreview ? (
              <div className="py-8 text-center text-xs text-[#A1AABD] flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[#8B5CF6]" aria-hidden="true" />
                <span>Verifying snapshot checksum, PRAGMA integrity_check, and schema compatibility…</span>
              </div>
            ) : restoreResult ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 p-4 text-xs text-[#86EFAC] space-y-1.5">
                  <div className="font-semibold text-sm flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
                    <span>SQLite Database Restored &amp; Verified</span>
                  </div>
                  <p>Post-restore integrity check passed with {restoreResult.rowCount.toLocaleString()} records loaded into memory.</p>
                  <p className="font-mono">Pre-Restore Safety Backup ID: {restoreResult.safetyBackupId}</p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(null)}
                    className="rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3.5 space-y-1">
                    <div className="text-[11px] uppercase tracking-wider text-[#A1AABD]">Current Active DB</div>
                    <div className="font-mono text-[#F8FAFC]">{restorePreview.targetDbId}</div>
                    <div className="font-mono text-[#A1AABD] tabular-nums">
                      {formatBytes(restorePreview.currentDatabase.fileSizeBytes)} · {restorePreview.currentDatabase.totalRecords.toLocaleString()} records
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#8B5CF6]/40 bg-[#8B5CF6]/5 p-3.5 space-y-1">
                    <div className="text-[11px] uppercase tracking-wider text-[#A1AABD]">Selected Backup</div>
                    <div className="font-mono text-[#F8FAFC] truncate">{restorePreview.backup.filename}</div>
                    <div className="font-mono text-[#22D3EE] tabular-nums">
                      {formatBytes(restorePreview.backup.sizeBytes)} · {restorePreview.integrity.rowCount.toLocaleString()} records
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-[#252D40] bg-[#0B0F1A] p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#A1AABD]">SHA-256 Checksum</span>
                    <span className={`font-mono ${restorePreview.checksumMatch ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {restorePreview.checksumMatch ? 'Verified Match' : 'Mismatch'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A1AABD]">PRAGMA integrity_check</span>
                    <span className={`font-mono ${restorePreview.integrity.ok ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {restorePreview.integrity.ok ? 'ok' : restorePreview.integrity.detail}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A1AABD]">Schema Compatibility</span>
                    <span className={`font-mono ${restorePreview.integrity.compatible ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {restorePreview.integrity.compatible ? 'Compatible (eclipse_store_kv)' : 'Incompatible'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A1AABD]">Automatic Pre-Restore Safety Backup</span>
                    <span className="font-mono text-[#22D3EE]">Mandatory (Enabled)</span>
                  </div>
                </div>

                {restorePreview.warnings.length > 0 && (
                  <div className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D] space-y-1">
                    {restorePreview.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {restorePreview.canRestore && (
                  <div className="space-y-3 border-t border-[#252D40] pt-4">
                    <label className="flex items-start gap-2.5 text-xs text-[#F8FAFC] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restoreAck}
                        onChange={(e) => setRestoreAck(e.target.checked)}
                        className="mt-0.5 accent-[#F59E0B]"
                      />
                      <span>
                        I understand that this will create a safety backup of the current SQLite database, pause writes briefly, atomically replace the active SQLite file, and roll back automatically if post-restore verification fails.
                      </span>
                    </label>

                    <div>
                      <label htmlFor="restore-confirm-phrase" className="block text-xs text-[#A1AABD] mb-1.5">
                        Type <code className="font-mono text-[#F8FAFC]">{restorePreview.confirmationToken}</code> to enable restore:
                      </label>
                      <input
                        id="restore-confirm-phrase"
                        type="text"
                        value={restoreInput}
                        onChange={(e) => setRestoreInput(e.target.value)}
                        placeholder={restorePreview.confirmationToken}
                        className="w-full rounded-lg border border-[#252D40] px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => setRestoreTarget(null)}
                    className="rounded-lg border border-[#252D40] px-3.5 py-2 text-xs font-medium text-[#A1AABD] hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      restoring
                      || !restorePreview.canRestore
                      || !restoreAck
                      || restoreInput.trim() !== restorePreview.confirmationToken
                    }
                    onClick={() => void executeRestore()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-40 px-4 py-2 text-xs font-semibold text-[#080A12]"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${restoring ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{restoring ? 'Restoring Safely…' : 'Execute Safe Restore'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
