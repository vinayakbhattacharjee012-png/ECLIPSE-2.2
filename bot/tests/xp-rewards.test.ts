import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { grantXp } from '../src/modules/economy.ts';

// A minimal guild/member pair: enough for grantXp's role checks.
function world() {
  const s = new Store(null); s.set('rewards', 'g1', { 2: 'rA' });
  const roles = new Map([['rA', { id: 'rA', name: 'Regular', position: 1, managed: false, permissions: { bitfield: 0n } }]]);
  const me = { roles: { highest: { position: 10 } } };
  const given: string[] = [];
  const member: any = { id: 'u1', roles: { cache: new Map<string, any>() } };
  member.roles.add = async (r: any) => { given.push(r.id); member.roles.cache.set(r.id, r); };
  const guild: any = { id: 'g1', name: 'T', client: null, members: { me }, roles: { cache: roles } };
  return { s, guild, member, given };
}

test('a level reward is given once, even if XP keeps coming in after the level-up', async () => {
  const { s, guild, member, given } = world();
  await grantXp({ store: s }, guild, member, 250);   // XP 250 => level 2
  await grantXp({ store: s }, guild, member, 500);   // still level 3+, reward must not repeat
  assert.deepEqual(given, ['rA']);
});

test('every level-up is written to the audit log; plain XP gains are not', async () => {
  const { s, guild, member } = world();
  await grantXp({ store: s }, guild, member, 10);     // level 0, no level-up
  await grantXp({ store: s }, guild, member, 240);    // level 2
  const log = s.get<any[]>('audit', 'g1') ?? [];
  assert.equal(log.length, 1); assert.equal(log[0].feature, 'xp.levelup'); assert.match(log[0].detail, /level 0 → 2/);
});
