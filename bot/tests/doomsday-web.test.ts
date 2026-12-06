import test from 'node:test';
import assert from 'node:assert/strict';
import { webConfirm, webStart, webView } from '../src/modules/doomsday/index.ts';
import { Store } from '../src/storage/store.ts';

const guild: any = { id: '1', ownerId: 'owner', channels: { cache: new Map() } };
const mem = (id: string): any => ({ id, roles: { cache: new Map() } });
const deps = () => ({ store: new Store(null), client: {} as any });

test('non-operators cannot start or confirm', async () => {
  const d = deps();
  assert.equal((await webStart(d, guild, mem('rando'), 2, '') as any).ok, false);
  assert.equal((await webConfirm(d, guild, mem('rando'), 'x', '') as any).ok, false);
  assert.equal(webView(d.store, guild, mem('rando')).canOperate, false);
});
test('operator gets a preview and DOOMSDAY needs the typed word', async () => {
  const d = deps(), o = mem('owner');
  const r: any = await webStart(d, guild, o, 3, 'test');
  assert.equal(r.ok, true); assert.equal(r.typed, true); assert.equal(r.done, false);
  assert.equal((await webConfirm(d, guild, o, r.nonce, 'nope') as any).ok, false);
  assert.equal((await webConfirm(d, guild, o, 'wrong', 'DOOMSDAY') as any).ok, false);
});
test('a different operator cannot confirm someone else\'s request', async () => {
  const d = deps(); d.store.set('cfg:security', '1', { on: true, trusted: ['t2'], limits: {} });
  const r: any = await webStart(d, guild, mem('owner'), 3, '');
  assert.match((await webConfirm(d, guild, mem('t2'), r.nonce, 'DOOMSDAY') as any).error, /operator who asked|trusted|valid/);
});
test('invalid level and already-normal recovery are rejected', async () => {
  const d = deps(), o = mem('owner');
  assert.equal((await webStart(d, guild, o, 9, '') as any).ok, false);
  assert.equal((await webStart(d, guild, o, 0, '') as any).ok, false);
});
