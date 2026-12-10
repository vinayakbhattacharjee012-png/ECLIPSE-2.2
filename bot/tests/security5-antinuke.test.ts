import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import {
  decidePendingApproval5,
  getAdminActivity,
  getAntiNuke5Config,
  getIncidents5,
  getPendingApprovals,
  getSecurityAudit,
  processAdminEvent5,
  resetAntiNuke5Memory,
  saveAntiNuke5Config,
  setEmergencyMode5,
  toggleEmergencyChecklistItem,
  updateIncident5,
} from '../src/modules/security5/antinuke5.ts';
import {
  simulateAntiNukeDrill5,
  updateProtectedAccess5,
} from '../src/web/security5.ts';

const GID = '222222222222222222';

test('Anti-Nuke 5.0 enforces single-event safety, detects bursts, deduplicates, and honors response cooldown', () => {
  resetAntiNuke5Memory();
  const store = new Store(null);
  const cfg = getAntiNuke5Config(store, GID);
  cfg.enabled = true;
  cfg.categories.channel.threshold = 3;
  cfg.categories.channel.windowSec = 30;
  cfg.categories.channel.responses = ['createIncident', 'alertStaff', 'recordEvidence', 'stripPermissions'];
  cfg.categories.channel.requireHumanApprovalForHighImpact = true;
  cfg.neverAutoPunishSingleEvent = true;
  cfg.responseCooldownSec = 60;
  saveAntiNuke5Config(store, GID, cfg, 'op1');

  const base = 20_000_000;

  // 1st isolated event -> logged, never triggers incident
  const e1 = processAdminEvent5(store, {
    guildId: GID,
    category: 'channel',
    eventType: 'channelDelete',
    actorId: '333333333333333333',
    auditLogId: 'aud_1',
    attribution: 'verified',
    detail: 'Deleted #temp-1',
    now: base,
  });
  assert.equal(e1.anomalous, false);
  assert.equal(e1.deduplicated, false);
  assert.equal(e1.incident, null);

  // Duplicate auditLogId within dedupe window -> suppressed
  const dup = processAdminEvent5(store, {
    guildId: GID,
    category: 'channel',
    eventType: 'channelDelete',
    actorId: '333333333333333333',
    auditLogId: 'aud_1',
    attribution: 'verified',
    detail: 'Duplicate gateway echo',
    now: base + 500,
  });
  assert.equal(dup.deduplicated, true);

  // 2nd & 3rd events -> breaches threshold=3, creates incident + queues approval for high-impact actions
  processAdminEvent5(store, {
    guildId: GID,
    category: 'channel',
    eventType: 'channelDelete',
    actorId: '333333333333333333',
    auditLogId: 'aud_2',
    attribution: 'verified',
    detail: 'Deleted #temp-2',
    now: base + 1000,
  });
  const e3 = processAdminEvent5(store, {
    guildId: GID,
    category: 'channel',
    eventType: 'channelDelete',
    actorId: '333333333333333333',
    auditLogId: 'aud_3',
    attribution: 'verified',
    detail: 'Deleted #temp-3',
    now: base + 2000,
  });
  assert.equal(e3.anomalous, true);
  assert.ok(e3.incident);
  assert.equal(e3.incident!.attribution, 'verified');
  assert.ok(e3.pendingApproval, 'high-impact actions should queue human approval');

  // 4th event immediately after -> cooldown prevents duplicate incident loop
  const e4 = processAdminEvent5(store, {
    guildId: GID,
    category: 'channel',
    eventType: 'channelDelete',
    actorId: '333333333333333333',
    auditLogId: 'aud_4',
    attribution: 'verified',
    detail: 'Deleted #temp-4',
    now: base + 3000,
  });
  assert.equal(e4.incident, null);
  assert.match(e4.suppressedReason ?? '', /cooldown/i);

  // Approval decision workflow
  const pending = getPendingApprovals(store, GID);
  assert.ok(pending.length > 0);
  const decided = decidePendingApproval5(store, GID, pending[0].id, 'owner1', 'approved', 'Verified hostile compromise');
  assert.equal(decided?.status, 'approved');
});

test('Anti-Nuke 5.0 maintains honest attribution when audit logs are unavailable and never fabricates actor or auto-punishes', () => {
  resetAntiNuke5Memory();
  const store = new Store(null);
  const cfg = getAntiNuke5Config(store, GID);
  cfg.enabled = true;
  cfg.categories.webhook.threshold = 2;
  saveAntiNuke5Config(store, GID, cfg, 'op1');

  const base = 30_000_000;
  processAdminEvent5(store, {
    guildId: GID,
    category: 'webhook',
    eventType: 'webhooksUpdate',
    actorId: null,
    attribution: 'unavailable',
    detail: 'Audit log delayed',
    now: base,
  });
  const second = processAdminEvent5(store, {
    guildId: GID,
    category: 'webhook',
    eventType: 'webhooksUpdate',
    actorId: null,
    attribution: 'unavailable',
    detail: 'Audit log still delayed',
    now: base + 3000,
  });
  assert.equal(second.anomalous, true);
  assert.ok(second.incident);
  assert.equal(second.incident?.actorId, null);
  assert.equal(second.incident?.attribution, 'unavailable');
  assert.equal(second.incident?.actionsTaken.includes('stripPermissions'), false);
  assert.equal(second.incident?.actionsTaken.includes('quarantine'), false);
});

test('Anti-Nuke 5.0 Protected Administrators remain logged & monitored and record access change history', () => {
  resetAntiNuke5Memory();
  const store = new Store(null);
  const deps = { store, client: null };
  const cfg = getAntiNuke5Config(store, GID);
  cfg.enabled = true;
  saveAntiNuke5Config(store, GID, cfg, 'op1');

  // Invalid snowflake rejected
  const bad = updateProtectedAccess5(deps, GID, 'owner1', { action: 'add_admin', targetId: 'not-a-snowflake' });
  assert.equal(bad.ok, false);

  // Valid trusted admin added
  const added = updateProtectedAccess5(deps, GID, 'owner1', {
    action: 'add_admin',
    targetId: '444444444444444444',
    label: 'Senior SRE',
    maxActionsPerMinute: 12,
  });
  assert.equal(added.ok, true);
  assert.equal(added.protectedAccess?.trustedAdmins[0].stillMonitored, true);
  assert.equal(added.protectedAccess?.history.length, 1);

  // Trusted admin actions are STILL logged in activity feed
  const ev = processAdminEvent5(store, {
    guildId: GID,
    category: 'role',
    eventType: 'roleDelete',
    actorId: '444444444444444444',
    auditLogId: 'aud_trusted_1',
    attribution: 'verified',
    detail: 'Cleaned up deprecated role',
    now: 40_000_000,
  });
  assert.equal(ev.anomalous, false);
  assert.ok(getAdminActivity(store, GID).some((a) => a.actorId === '444444444444444444'));
});

test('Anti-Nuke 5.0 Emergency Security Mode requires explicit confirmation, tracks checklist, and builds SHA-256 hash chain', () => {
  resetAntiNuke5Memory();
  const store = new Store(null);

  assert.throws(() => {
    setEmergencyMode5(store, GID, 'op1', { active: true, confirmed: false, reason: 'Oops' });
  }, /explicit confirmation/i);

  const on = setEmergencyMode5(store, GID, 'op1', {
    active: true,
    confirmed: true,
    reason: 'Suspected compromised moderator token',
  });
  assert.equal(on.active, true);
  assert.ok(on.checklist.length >= 4);

  const updatedChecklist = toggleEmergencyChecklistItem(store, GID, 'op1', on.checklist[0].id, true);
  assert.equal(updatedChecklist.checklist[0].done, true);

  const off = setEmergencyMode5(store, GID, 'op1', { active: false, confirmed: true, reason: 'Verified clean' });
  assert.equal(off.active, false);

  const audit = getSecurityAudit(store, GID);
  assert.ok(audit.length >= 3);
  assert.ok(audit.every((row) => /^[a-f0-9]{24}$/.test(row.immutableHash)));
});

test('Anti-Nuke 5.0 Incident Investigation lifecycle, evidence URL validation, and safe non-destructive drill', () => {
  resetAntiNuke5Memory();
  const store = new Store(null);
  const deps = { store, client: null };

  // Disarmed drill gives honest error
  const disarmed = simulateAntiNukeDrill5(deps, GID, 'op1', 'role');
  assert.equal(disarmed.ok, false);

  // Arm Anti-Nuke and run drill
  const cfg = getAntiNuke5Config(store, GID);
  cfg.enabled = true;
  saveAntiNuke5Config(store, GID, cfg, 'op1');

  const drill = simulateAntiNukeDrill5(deps, GID, 'op1', 'role');
  assert.equal(drill.ok, true);
  const incidents = getIncidents5(store, GID);
  assert.ok(incidents.length >= 1);

  const incId = incidents[0].id;
  const inv = updateIncident5(store, GID, incId, 'op1', { action: 'investigate', note: 'Checking audit log' });
  assert.equal(inv?.status, 'investigating');

  const withNote = updateIncident5(store, GID, incId, 'op1', { action: 'note', note: 'Verified simulated drill' });
  assert.equal(withNote?.notes.length, 1);

  // Unsafe javascript: evidence URL must be rejected
  assert.throws(() => {
    updateIncident5(store, GID, incId, 'op1', {
      action: 'evidence',
      evidenceLabel: 'Unsafe Link',
      evidenceDetail: 'Attempted XSS scheme',
      evidenceUrl: 'javascript:alert(1)',
    });
  }, /http:\/\/ or https:\/\//i);

  // Valid https evidence URL succeeds
  const withEv = updateIncident5(store, GID, incId, 'op1', {
    action: 'evidence',
    evidenceLabel: 'Forensic Dump',
    evidenceDetail: 'JSON export',
    evidenceUrl: 'https://example.org/audit/123',
  });
  assert.ok(withEv?.evidence.some((e) => e.url === 'https://example.org/audit/123'));

  const resolved = updateIncident5(store, GID, incId, 'op1', { action: 'resolve', note: 'Drill complete' });
  assert.equal(resolved?.status, 'resolved');
  assert.ok(resolved!.resolutionHistory.length >= 2);
});
