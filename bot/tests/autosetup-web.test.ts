// Dashboard side of Auto Setup: admin-only mutation, explicit confirmation, no internals leaked, live overview.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PermissionFlagsBits as P } from 'discord.js';
import * as web from '../src/web/setup.ts';
import { Store } from '../src/storage/store.ts';

function world() {
  const store = new Store(null), channels = new Map<string, any>(), roles = new Map<string, any>(); let n = 1000;
  const me = { id: 'bot', permissions: { has: () => true }, roles: { highest: { position: 5 } } };
  const mk = (map: Map<string, any>, o: any, extra: any) => { const x: any = { id: String(++n), name: o.name, isSendable: () => false, ...extra, delete: async () => { map.delete(x.id); } }; map.set(x.id, x); return x; };
  const guild: any = { id: 'g1', name: 'Test', memberCount: 50, ownerId: 'owner', members: { me }, premiumSubscriptionCount: 0,
    channels: { cache: channels, create: async (o: any) => mk(channels, o, { type: o.type, parentId: o.parent ?? null, lastMessageId: null }), fetch: async (id: string) => channels.get(id) ?? null },
    roles: { cache: roles, everyone: { id: 'g1' }, create: async (o: any) => mk(roles, o, { managed: false, position: 1, members: { size: 0 } }), fetch: async (id: string) => roles.get(id) ?? null } };
  return { store, guild, d: { store, client: { guilds: { cache: new Map() }, channels: { cache: channels } } } as any };
}
const member = (admin: boolean) => ({ id: 'u1', permissions: { has: (f: bigint) => admin && f === P.Administrator } }) as any;

test('overview reflects real configuration and lists presets and modules', () => {
  const w = world(), o = web.overview(w.d, w.guild);
  assert.equal(o.guild.name, 'Test'); assert.equal(o.progress, 0); assert.equal(o.presets.length, 6); assert.ok(o.modules.length >= 13);
  w.store.set('cfg:logs', 'g1', { channel: 'c1' }); assert.equal(web.overview(w.d, w.guild).checklist.find((c) => c.id === 'logs')!.done, true);
});

test('plan validates input; run needs Administrator and confirm:true', async () => {
  const w = world();
  assert.equal(web.plan(w.d, w.guild, 'nope', undefined).ok, false); assert.equal(web.plan(w.d, w.guild, 'gaming', 'x').ok, false);
  assert.equal(web.plan(w.d, w.guild, 'gaming', ['logs']).ok, true);
  assert.match((web.run(w.d, w.guild, member(false), { preset: 'gaming', confirm: true }) as any).error, /administrators/);
  assert.match((web.run(w.d, w.guild, member(true), { preset: 'gaming' }) as any).error, /Confirm/);
  assert.equal(w.store.entries('autosetup:run').length, 0, 'nothing started without admin + confirm');
});

test('a confirmed admin run completes, is visible without internals, and can be undone only by admins', async () => {
  const w = world(), r = web.run(w.d, w.guild, member(true), { preset: 'support', modules: ['logs'], confirm: true }) as any; assert.equal(r.ok, true);
  for (let i = 0; i < 200 && (web.runById(w.d, w.guild, r.data.id) as any).data?.status === 'running'; i++) await new Promise((x) => setTimeout(x, 25));
  const got = (web.runById(w.d, w.guild, r.data.id) as any).data; assert.equal(got.status, 'done'); assert.ok(got.steps.every((s: any) => !('bind' in s) && !('rid' in s)));
  assert.equal(web.runs(w.d, w.guild).runs.length, 1);
  assert.equal(((await web.undo(w.d, w.guild, member(false), r.data.id, true)) as any).ok, false); assert.equal(((await web.undo(w.d, w.guild, member(true), r.data.id, false)) as any).ok, false);
  const u = (await web.undo(w.d, w.guild, member(true), r.data.id, true)) as any; assert.equal(u.ok, true); assert.ok(u.data.undone > 0);
  assert.equal(web.runById(w.d, w.guild, 'missing').ok, false);
});
