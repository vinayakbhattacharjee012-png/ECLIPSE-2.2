import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { dmBackup } from '../src/modules/backups/index.ts';

test('auto-backup DMs go to the owner only while they hold owner rank, with the .json attached', async () => {
  const s = new Store(null), sent: Record<string, any> = {};
  const member = (id: string) => ({ id, roles: { cache: new Map() }, send: async (p: any) => { sent[id] = p; } });
  const g: any = { id: 'g1', ownerId: 'owner', name: 'Test', iconURL: () => null, members: { me: { permissions: { has: () => false } }, fetch: async (id: string) => member(id) } };
  s.set('snap', 'g1:1', { v: 1, ts: 1, guild: {}, roles: [{ name: 'a' }], channels: [] });
  s.set('cfg:backup', 'g1', { hours: 24, keep: 10, dm: ['owner', 'random'] });
  await dmBackup({ store: s, client: {} as any }, g, 1);
  assert.ok(sent.owner, 'owner gets the backup'); assert.equal(sent.random, undefined, 'a non-owner gets nothing');
  assert.match(sent.owner.files[0].name, /^eclipse-backup-g1-1\.json$/); assert.match(sent.owner.embeds[0].toJSON().title, /Snapshot Ready/);
  assert.deepEqual(s.get<any>('cfg:backup', 'g1').dm, ['owner'], 'the non-owner is dropped from the list');
});
