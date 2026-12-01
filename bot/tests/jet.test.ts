import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { lockdown, recover } from '../src/modules/security/lockdown.ts';
import { Store } from '../src/storage/store.ts';

test('Jet Mode: locks every text channel, deletes every invite, and recover undoes the lock', async () => {
  const s = new Store(null), deleted: string[] = [];
  const ch = (id: string) => ({ id, type: ChannelType.GuildText, permissionOverwrites: { cache: new Map(), edit: async () => {} } });
  const chans = new Map([['c1', ch('c1')], ['c2', ch('c2')]]);
  const invs = new Map([['a', { delete: async () => { deleted.push('a'); } }], ['b', { delete: async () => { deleted.push('b'); } }]]);
  const g: any = { id: 'g', roles: { everyone: { id: 'e' } }, channels: { cache: Object.assign(chans, { filter: (f: any) => new Map([...chans].filter(([, v]) => f(v))) }) }, members: { me: { permissions: { has: (p: bigint) => p === P.ManageChannels } } },
    disableInvites: async () => {}, invites: { fetch: async () => invs } };
  const d: any = { store: s, client: null };
  const r: any = await lockdown(d, g, 'owner', 'raid');
  assert.deepEqual([r.ok, r.n, r.revoked], [true, 2, 2]); assert.deepEqual(deleted.sort(), ['a', 'b']);
  assert.equal((await lockdown(d, g, 'owner', 'again') as any).ok, false, 'a second Jet Mode is refused while one is active');
  assert.equal((await recover(d, g, 'owner') as any).ok, true);
});
