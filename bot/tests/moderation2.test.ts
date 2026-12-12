import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PermissionFlagsBits as P } from 'discord.js';
import { Store } from '../src/storage/store.ts';
import {
  addCaseNote2,
  editCaseReason2,
  getCase2,
  getMemberModHistory2,
  getModConfig2,
  getModerationOverview2,
  getStaffActivityStats2,
  listCases2,
  listScheduledModActions2,
  modFailureEmbed,
  modPartialEmbed,
  modSuccessEmbed,
  saveModConfig2,
} from '../src/modules/moderation2.ts';
import { H as MOD_H } from '../src/modules/moderation.ts';
import { mod2UpdateWarnConfig } from '../src/web/nebula2.ts';
import { COLOR } from '../src/ui/theme.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';

/** Colour bar and all text of a Components V2 reply; also checks it is a valid V2 payload with nothing legacy mixed in. */
const view = (p: any) => {
  assert.equal(p.embeds, undefined, 'no legacy embeds');
  assert.equal(p.content, undefined, 'no legacy content');
  assert.deepEqual(auditV2(p.components).problems, []);
  const j = p.components[0].toJSON(), texts: string[] = [];
  const walk = (n: any) => { if (n.type === 10) texts.push(n.content); (n.components ?? []).forEach(walk); if (n.accessory) walk(n.accessory); };
  walk(j);
  return { color: j.accent_color as number, text: texts.join('\n'), ephemeral: !!(p.flags & 64) };
};

function fakeCtx(store: Store, guildOverrides: any = {}, extra: any = {}) {
  const guild: any = {
    id: 'g1',
    name: 'NEBULA Test Guild',
    ownerId: 'owner1',
    members: {
      me: {
        permissions: { has: () => true },
        roles: { highest: { position: 99 } },
      },
      fetch: async () => null,
      ban: async () => {},
      unban: async () => {},
    },
    channels: { cache: new Map() },
    roles: { cache: new Map() },
    ...guildOverrides,
  };
  return {
    store,
    guild,
    me: guild.members.me,
    client: null,
    member: async (id: string) => guild.members.fetch(id),
    actor: {
      id: 'mod1',
      user: { id: 'mod1', tag: 'Mod#0001' },
      permissions: { has: () => true },
      roles: { highest: { position: 80 }, cache: new Map() },
    },
    channel: {
      id: 'ch1',
      isTextBased: () => true,
      bulkDelete: async () => new Map(),
      messages: { fetch: async () => new Map() },
      permissionsFor: () => ({ has: () => true }),
    },
    a: {},
    jobs: { schedule: () => 'job1' },
    ...extra,
  } as any;
}

test('shared NEBULA Moderation 2.0 embeds include structured fields and color coding', () => {
  const ok = modSuccessEmbed({
    action: 'Ban',
    targetLabel: 'BadActor',
    targetId: 'u99',
    moderatorId: 'mod1',
    reason: 'Raid attempt',
    caseId: 42,
    dmDelivered: true,
  }).toJSON();
  assert.equal(ok.color, COLOR.success);
  assert.match(ok.title ?? '', /Case #42/);
  assert.ok(ok.fields?.some((f) => f.name === 'Member DM' && f.value === 'Delivered'));

  const fail = modFailureEmbed({
    action: 'Timeout',
    error: 'Missing permissions',
    guidance: 'Grant Moderate Members',
  }).toJSON();
  assert.equal(fail.color, COLOR.danger);
  assert.ok(fail.fields?.some((f) => f.name === 'How to Fix'));

  const partial = modPartialEmbed({
    action: 'Softban',
    summary: 'Ban succeeded but unban failed.',
    completed: 'Banned user',
    incomplete: 'Unban failed',
    caseId: 7,
  }).toJSON();
  assert.equal(partial.color, COLOR.warn);
  assert.match(partial.title ?? '', /Partial Completion/);
});

test('Moderation 2.0 configuration validates appealUrl and persists across SQLite reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-mod2-'));
  const dbPath = path.join(dir, 'mod.sqlite');
  try {
    const s1 = new Store(dbPath);
    const bad = saveModConfig2(s1, 'g1', { appealUrl: 'javascript:alert(1)' }, 'admin1');
    assert.equal(bad.ok, false);

    const good = saveModConfig2(
      s1,
      'g1',
      {
        logChannelId: '999',
        purgeMaxLimit: 40,
        appealUrl: 'https://appeals.nebula.gg',
        exemptRoles: ['role-vip'],
        commands: { ban: { enabled: true, requireReason: true, dmOnAction: true, publicAnnouncement: true, confirmHighImpact: false } } as any,
      },
      'admin1'
    );
    assert.equal(good.ok, true);
    s1.flushLocalSync();
    s1.closeDb();

    const s2 = new Store(dbPath);
    const loaded = getModConfig2(s2, 'g1');
    assert.equal(loaded.logChannelId, '999');
    assert.equal(loaded.purgeMaxLimit, 40);
    assert.equal(loaded.appealUrl, 'https://appeals.nebula.gg/');
    assert.deepEqual(loaded.exemptRoles, ['role-vip']);
    assert.equal(loaded.commands.ban.requireReason, true);
    s2.closeDb();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Moderation 2.0 command policies enforce disabled command, requireReason, and exemptRoles', async () => {
  const s = new Store(null);
  saveModConfig2(s, 'g1', {
    exemptRoles: ['protected-role'],
    commands: {
      kick: { enabled: false, requireReason: false, dmOnAction: false, publicAnnouncement: true, confirmHighImpact: false },
      ban: { enabled: true, requireReason: true, dmOnAction: false, publicAnnouncement: true, confirmHighImpact: false },
      timeout: { enabled: true, requireReason: false, dmOnAction: false, publicAnnouncement: true, confirmHighImpact: false },
    } as any,
  });

  const targetMember: any = {
    id: 'u10',
    user: { id: 'u10', tag: 'Target#0001', send: async () => {} },
    roles: { highest: { position: 10 }, cache: new Map([['protected-role', { id: 'protected-role' }]]) },
    kickable: true,
    bannable: true,
    moderatable: true,
    timeout: async () => {},
  };

  // Disabled command blocked
  const kickRes: any = await MOD_H.kick(fakeCtx(s, { members: { me: { permissions: { has: () => true }, roles: { highest: { position: 99 } } }, fetch: async () => targetMember } }, { a: { user: { id: 'u10', tag: 'Target#0001' }, reason: 'spam' } }));
  assert.match(view(kickRes).text, /disabled/i);
  assert.equal(view(kickRes).ephemeral, true);

  // Require reason enforced
  const banNoReason: any = await MOD_H.ban(fakeCtx(s, {}, { a: { user: { id: 'u10', tag: 'Target#0001' } } }));
  assert.match(view(banNoReason).text, /reason/i);

  // Exempt role protected
  const timeoutExempt: any = await MOD_H.timeout(fakeCtx(s, { members: { me: { permissions: { has: () => true }, roles: { highest: { position: 99 } } }, fetch: async () => targetMember } }, { a: { user: { id: 'u10', tag: 'Target#0001' }, duration: '10m', reason: 'test' } }));
  assert.match(view(timeoutExempt).text, /exempt/i);
});

test('softban reports honest partial failure if ban succeeds and unban throws', async () => {
  const s = new Store(null);
  let banned = false;
  const ctx = fakeCtx(
    s,
    {
      members: {
        me: { permissions: { has: () => true }, roles: { highest: { position: 99 } } },
        fetch: async () => ({
          id: 'u20',
          user: { id: 'u20', tag: 'Spammer#1234', send: async () => {} },
          roles: { highest: { position: 5 }, cache: new Map() },
          bannable: true,
        }),
        ban: async () => {
          banned = true;
        },
        unban: async () => {
          throw new Error('Discord API timeout');
        },
      },
    },
    { a: { user: { id: 'u20', tag: 'Spammer#1234' }, reason: 'Clean spam' } }
  );

  const res: any = await MOD_H.softban(ctx);
  assert.equal(banned, true);
  const v = view(res);
  assert.equal(v.color, COLOR.warn, 'uses warning/partial color, never false green success');
  assert.match(v.text, /Partial Completion/i);
});

test('mod.untimeout removes timeout and records case; mod.purge enforces purgeMaxLimit', async () => {
  const s = new Store(null);
  saveModConfig2(s, 'g1', { purgeMaxLimit: 25 });

  let cleared = false;
  const timedOutMember: any = {
    id: 'u30',
    user: { id: 'u30', tag: 'Quiet#0001' },
    roles: { highest: { position: 5 }, cache: new Map() },
    moderatable: true,
    communicationDisabledUntilTimestamp: Date.now() + 60_000,
    timeout: async (val: any) => {
      if (val === null) cleared = true;
    },
  };

  const utRes: any = await MOD_H.untimeout(
    fakeCtx(s, { members: { me: { permissions: { has: () => true }, roles: { highest: { position: 99 } } }, fetch: async () => timedOutMember } }, { a: { user: { id: 'u30', tag: 'Quiet#0001' }, reason: 'Resolved' } })
  );
  assert.equal(cleared, true);
  assert.equal(view(utRes).color, COLOR.success);

  const purgeBlocked: any = await MOD_H.purge(fakeCtx(s, {}, { a: { amount: 50 } }));
  assert.equal(view(purgeBlocked).color, COLOR.danger);
  assert.match(view(purgeBlocked).text, /25/);
});

test('case reason revisions, private staff notes, member history, staff stats, scheduled jobs, and warnConfig validation', () => {
  const s = new Store(null);
  // Seed legacy-shaped case to verify backwards compatibility
  s.set('cases', 'g1:1', { n: 1, type: 'ban', userId: 'u50', modId: 'mod1', reason: 'Initial reason', ts: Date.now() });
  s.set('cases', 'g1:2', { n: 2, type: 'warn', userId: 'u50', modId: 'mod2', reason: 'Spamming links', ts: Date.now() });
  s.set('warns', 'g1:u50', [{ id: 1, userId: 'u50', modId: 'mod2', reason: 'Spamming links', ts: Date.now() }]);
  s.set('jobs', 'job-unban-1', { guildId: 'g1', kind: 'unban', runAt: Date.now() + 3_600_000, data: { userId: 'u50' } });

  const edit = editCaseReason2(s, 'g1', 1, 'admin1', 'Updated with raid evidence');
  assert.equal(edit.ok, true);
  const note = addCaseNote2(s, 'g1', 1, 'admin1', 'Confirmed alt account');
  assert.equal(note.ok, true);

  const c1 = getCase2(s, 'g1', 1);
  assert.equal(c1?.reason, 'Updated with raid evidence');
  assert.equal(c1?.reasonHistory?.length, 1);
  assert.equal(c1?.reasonHistory?.[0].prevReason, 'Initial reason');
  assert.equal(c1?.notes?.length, 1);

  assert.equal(listCases2(s, 'g1', { q: 'evidence' }).total, 1);
  const hist = getMemberModHistory2(s, 'g1', 'u50');
  assert.equal(hist.summary.totalCases, 2);
  assert.equal(hist.summary.activeWarnings, 1);
  assert.equal(hist.summary.scheduledActions, 1);

  const staff = getStaffActivityStats2(s, 'g1', 30);
  assert.equal(staff.length, 2);
  assert.equal(listScheduledModActions2(s, 'g1').length, 1);

  const ov = getModerationOverview2(s, 'g1');
  assert.equal(ov.totalCases, 2);
  assert.equal(ov.activeWarnings, 1);
  assert.equal(ov.activeScheduled, 1);

  const badWarn = mod2UpdateWarnConfig({ store: s }, 'g1', { expireDays: 999, thresholds: [] });
  assert.equal('error' in badWarn, true);
  const okWarn = mod2UpdateWarnConfig({ store: s }, 'g1', { expireDays: 30, dmUser: true, thresholds: [{ at: 3, action: 'timeout', minutes: 60 }] });
  assert.equal('ok' in okWarn && okWarn.ok, true);
  assert.equal(P.BanMembers > 0n, true);
});
