import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import {
  buildPingDetailCard,
  buildPingStatusCard,
  canAccessSensitivePingView,
  collectPingMetrics,
  component,
  H,
  NEBULA_VERSION,
  PING_SECTIONS,
} from '../src/modules/quick/index.ts';
import { auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';
import { Store } from '../src/storage/store.ts';

function mockClient(ping = 38) {
  return {
    user: { username: 'NEBULA' },
    ws: { ping },
    isReady: () => true,
    guilds: { cache: new Map([['g1', {}], ['g2', {}]]) },
    channels: { cache: new Map([['c1', {}]]) },
  } as any;
}

test('ping command renders NEBULA SYSTEM STATUS Components V2 card with separate latencies and controls', async () => {
  const store = new Store(null);
  const client = mockClient(41);
  const payload = (await H['ping.ping']({
    client,
    store,
    interaction: { createdTimestamp: Date.now() - 25 },
  } as any)) as any;

  assert.ok(Number(payload.flags) & MessageFlags.IsComponentsV2);
  assert.equal(mixesLegacy(payload), false);
  assert.deepEqual(auditV2(payload.components).problems, []);

  const serialized = JSON.stringify(payload);
  assert.match(serialized, /NEBULA SYSTEM STATUS/);
  assert.match(serialized, new RegExp(NEBULA_VERSION));
  assert.match(serialized, /WebSocket Heartbeat/);
  assert.match(serialized, /41 ms/);
  assert.match(serialized, /API Round-Trip/);
  assert.match(serialized, /quick:ping:databases/);
  assert.match(serialized, /quick:ping:backups/);
  assert.match(serialized, /quick:ping:security/);
  assert.match(serialized, /quick:ping:refresh/);
  assert.match(serialized, /quick:ping:menu/);

  for (const s of PING_SECTIONS) {
    assert.ok(serialized.includes(`"value":"${s.id}"`), `Missing ping select option: ${s.id}`);
  }
});

test('ping status card adapts cleanly when client is offline or elevated latency', () => {
  const elevated = buildPingStatusCard(collectPingMetrics(mockClient(320), new Store(null), 55));
  assert.deepEqual(auditV2(elevated.components).problems, []);
  assert.match(JSON.stringify(elevated), /Elevated Latency/);

  const offline = buildPingStatusCard({
    online: false,
    wsHeartbeatMs: null,
    apiLatencyMs: null,
    dbBackend: 'unavailable',
    supabaseConnected: false,
    aiReady: false,
    guildCount: 0,
    uptimeSec: 12,
    version: NEBULA_VERSION,
    timestampSec: Math.floor(Date.now() / 1000),
  });
  assert.deepEqual(auditV2(offline.components).problems, []);
  assert.match(JSON.stringify(offline), /Offline \/ Connecting/);
});

test('ping interactive controls enforce Manage Server / Owner permissions on sensitive views', async () => {
  const store = new Store(null);
  const client = mockClient(30);
  const replies: any[] = [];

  const unprivileged = {
    customId: 'quick:ping:databases',
    user: { id: 'u-regular' },
    guildId: 'g1',
    guild: { id: 'g1', ownerId: 'u-owner' },
    memberPermissions: { has: () => false },
    reply: async (p: any) => { replies.push(p); },
  };

  assert.equal(canAccessSensitivePingView(unprivileged, store), false);
  await component(unprivileged, { client, store });
  assert.equal(replies.length, 1);
  assert.ok(Number(replies[0].flags) & MessageFlags.Ephemeral);
  assert.match(JSON.stringify(replies[0]), /Access Restricted/);

  // Public section works for unprivileged user
  const publicReplies: any[] = [];
  await component(
    {
      ...unprivileged,
      customId: 'quick:ping:menu',
      values: ['monitoring'],
      reply: async (p: any) => { publicReplies.push(p); },
    },
    { client, store },
  );
  assert.equal(publicReplies.length, 1);
  assert.ok(Number(publicReplies[0].flags) & MessageFlags.Ephemeral);
  assert.match(JSON.stringify(publicReplies[0]), /System Monitoring/);
});

test('authorized admin receives all sensitive ping sections ephemerally without leaking host paths', async () => {
  const store = new Store(null);
  const client = mockClient(24);
  const adminInteraction = {
    user: { id: 'u-admin' },
    guildId: 'g1',
    guild: { id: 'g1', ownerId: 'u-owner' },
    memberPermissions: { has: (bit: bigint) => bit === P.ManageGuild },
  };

  assert.equal(canAccessSensitivePingView(adminInteraction, store), true);

  for (const section of PING_SECTIONS) {
    const replies: any[] = [];
    await component(
      {
        ...adminInteraction,
        customId: 'quick:ping:menu',
        values: [section.id],
        reply: async (p: any) => { replies.push(p); },
      },
      { client, store },
    );
    assert.equal(replies.length, 1, `Expected 1 reply for section ${section.id}`);
    assert.ok(Number(replies[0].flags) & MessageFlags.Ephemeral);
    assert.deepEqual(auditV2(replies[0].components).problems, []);
    const serialized = JSON.stringify(replies[0]);
    assert.doesNotMatch(serialized, /\/app\/applet/i);
    assert.doesNotMatch(serialized, /SUPABASE_SERVICE_ROLE_KEY/i);
  }
});

test('ping refresh updates in place and gracefully swallows expired interaction error 10062', async () => {
  const store = new Store(null);
  const client = mockClient(19);
  const updates: any[] = [];

  await component(
    {
      customId: 'quick:ping:refresh',
      createdTimestamp: Date.now() - 15,
      update: async (p: any) => { updates.push(p); },
    },
    { client, store },
  );
  assert.equal(updates.length, 1);
  assert.match(JSON.stringify(updates[0]), /NEBULA SYSTEM STATUS/);

  // Expired interaction (Discord error 10062) should not throw
  await assert.doesNotReject(async () => {
    await component(
      {
        customId: 'quick:ping:refresh',
        createdTimestamp: Date.now() - 15,
        update: async () => {
          const err: any = new Error('Unknown interaction');
          err.code = 10062;
          throw err;
        },
      },
      { client, store },
    );
  });

  // Direct buildPingDetailCard for every section passes auditV2
  for (const s of PING_SECTIONS) {
    const card = buildPingDetailCard(s.id, client, store, 'g1');
    assert.deepEqual(auditV2(card.components).problems, []);
  }
});
