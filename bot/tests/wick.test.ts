import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUARDS, freshSec, tripped } from '../src/modules/security/engine.ts';
import { channelClone, roleClone, strike } from '../src/modules/security/index.ts';
import { Store } from '../src/storage/store.ts';

test('Beast Mode: first destructive action trips for everyone below command staff', () => {
  const c = { ...freshSec(), beast: true };
  assert.equal(tripped('channelDelete', 1, 4 as any, c), true);
  assert.equal(tripped('roleCreate', 1, 4 as any, c), true, 'trusted mods get no leniency');
  assert.equal(tripped('channelDelete', 9, 1 as any, c), false, 'extra owners stay exempt');
  assert.equal(tripped('channelDelete', 1, 4 as any, freshSec()), false, 'normal mode keeps the threshold');
});

test('new guards exist with Wick-like defaults', () => {
  assert.equal(GUARDS.prune.limit, 0);
  assert.ok(GUARDS.everyone);
});

test('recovery recreates a channel and a role the way they were', () => {
  const ow = new Map([['r1', { id: 'r1', type: 0, allow: { bitfield: 1024n }, deny: { bitfield: 2048n } }]]);
  const ch = channelClone({ name: 'rules', type: 0, parentId: 'cat', topic: 'read me', nsfw: false, rateLimitPerUser: 5, rawPosition: 3, permissionOverwrites: { cache: ow } });
  assert.deepEqual({ ...ch, permissionOverwrites: undefined }, { name: 'rules', type: 0, parent: 'cat', topic: 'read me', nsfw: false, rateLimitPerUser: 5, bitrate: undefined, userLimit: undefined, position: 3, reason: 'anti-nuke recovery', permissionOverwrites: undefined });
  assert.deepEqual(ch.permissionOverwrites, [{ id: 'r1', type: 0, allow: 1024n, deny: 2048n }]);
  assert.deepEqual(roleClone({ name: 'Admin', color: 5, hoist: true, mentionable: false, permissions: { bitfield: 8n }, rawPosition: 9 }), { name: 'Admin', color: 5, hoist: true, mentionable: false, permissions: 8n, position: 9, reason: 'anti-nuke recovery' });
});

test('strike: recovery runs at once, bans are undone and the attacker contained when the guard trips', async () => {
  const s = new Store(null), log: string[] = [];
  s.set('cfg:security', 'g', { ...freshSec(), on: true, recovery: true, punish: 'kick' });
  const m: any = { id: 'bad', roles: { cache: new Map(), highest: { position: 1 } }, kick: async () => { log.push('kicked'); } };
  const g: any = { id: 'g', ownerId: 'own', name: 'G', members: { me: { roles: { highest: { position: 10 } }, permissions: { has: () => true } } }, channels: { cache: new Map() } };
  const d: any = { store: s, client: { user: { id: 'bot' } } };
  await strike(d, g, m, 'channelDelete', { recover: async () => { log.push('channel back'); } });
  assert.deepEqual(log, ['channel back'], 'one delete is under the threshold but still recovered');
  for (let k = 0; k < 4; k++) await strike(d, g, m, 'ban', { undo: async () => { log.push('unban'); } });
  assert.deepEqual(log.slice(1), ['unban', 'unban', 'unban', 'unban', 'kicked'], 'the 4th ban trips: all 4 bans undone, attacker kicked');
});
