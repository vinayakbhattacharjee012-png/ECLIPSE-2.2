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
  assert.match(sent.owner.files[0].name, /^eclipse-backup-g1-1\.json$/); const j = JSON.stringify(sent.owner.components.map((c: any) => c.toJSON())); assert.match(j, /Vault sealed · backup #1/); assert.match(j, /📬 Automatic backup of \*\*Test\*\*/); assert.equal(sent.owner.content, undefined);
  assert.deepEqual(s.get<any>('cfg:backup', 'g1').dm, ['owner'], 'the non-owner is dropped from the list');
});

import { exportPayload } from '../src/modules/backups/index.ts';
import { bindArgs } from '../src/modules/prefix/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { ECLIPSE_EMOJIS as EM } from '../src/ui/emojis.ts';
test('Vault backup card: own wording, 3-column grid, both restore commands', async () => {
  const g: any = { id: 'g1', name: 'Robloxy Community', iconURL: () => null, members: { me: { permissions: { has: () => false } } } };
  const p: any = await exportPayload(g, { v: 1, ts: Date.UTC(2026, 10, 30, 14, 34), guild: {}, roles: new Array(61), channels: new Array(115) } as any, 7, 'v.');
  const j = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  assert.ok(!('embeds' in p)); assert.equal(p.files.length, 1); assert.match(p.files[0].name, /eclipse-backup-g1-7\.json/);
  assert.ok(j.includes(`${EM.system.eclipse} Vault sealed · backup #7`));
  for (const k of ['🎭 **Roles** `61`', '🗂️ **Channels** `115`', '🪝 **Webhooks**', '🕰️ **Captured**', '📦 **File**', '🏰 **Server**', '♻️ Bring it back']) assert.ok(j.includes(k), k);
  assert.match(j, /`v\.antinuke restore` or `\/antinuke restore`/);
  assert.ok(j.includes('attachment://eclipse-backup-g1-7.json'), 'file is shown inside the card');
  assert.ok(j.includes('Eclipse · Vault · 2026-11-30 14:34 UTC'));
});
test('prefix commands take file options from the message attachments', async () => {
  const base = catalog.base('antinuke', 'restore')!, file = { url: 'https://cdn/x.json', name: 'x.json', size: 10 };
  assert.deepEqual(((await bindArgs({} as any, base, [], [file])) as any).a.file, file);
  assert.match(((await bindArgs({} as any, base, [])) as any).err, /Attach a file/);
});
