import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { applyPatch, canManage, readSettings } from '../src/web/dashboard.ts';

const g: any = { id: 'g', ownerId: 'own', name: 'G', memberCount: 9, iconURL: () => null };
const mem = (id: string, manage = true, roles: string[] = []) => ({ id, permissions: { has: () => manage }, roles: { cache: new Map(roles.map((r) => [r, {}])) } }) as any;

test('only owners and Manage Server members can open a server', () => {
  assert.equal(canManage(g, mem('own', false)), true); assert.equal(canManage(g, mem('x', true)), true); assert.equal(canManage(g, mem('x', false)), false);
});
test('permission rules match the slash commands', () => {
  const s = new Store(null);
  assert.deepEqual(applyPatch(s, null, g, mem('mod'), { antinuke: { on: true } }), { ok: false, error: 'Only the Owner and Extra Owners can change security settings.' });
  assert.equal(applyPatch(s, null, g, mem('mod'), { prefix: '!' }).ok, true, 'Manage Server can change the prefix');
  assert.equal(applyPatch(s, null, g, mem('mod'), { automod: { spam: true } }).ok, true);
  s.set('cfg:staff', 'g', { '1': { u: ['xo'], r: [] }, '2': { u: [], r: [] }, '3': { u: [], r: [] } });
  assert.equal(applyPatch(s, null, g, mem('xo'), { antinuke: { on: true, recovery: true } }).ok, true, 'Extra Owner can arm anti-nuke');
  assert.match((applyPatch(s, null, g, mem('xo'), { antinuke: { beast: true } }) as any).error, /server owner/);
  assert.equal(applyPatch(s, null, g, mem('own'), { antinuke: { beast: true, punish: 'ban' } }).ok, true);
  const r = readSettings(s, g, mem('own'));
  assert.deepEqual([r.prefix, r.antinuke.on, r.antinuke.recovery, r.antinuke.beast, r.antinuke.punish, r.automod.spam], ['!', true, true, true, 'ban', true]);
});
test('bad values are rejected, not stored', () => {
  const s = new Store(null);
  for (const p of [{ prefix: 'has space' }, { automod: { nope: true } }, { antinuke: { on: 'yes' } }, { backups: { hours: 5 } }, [], null, {}]) assert.equal(applyPatch(s, null, g, mem('own'), p as any).ok, false, JSON.stringify(p));
  assert.equal(s.get('cfg:prefix', 'g'), undefined);
});
