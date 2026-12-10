import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import * as web from '../src/web/stafftasks.ts';

const mk = () => {
  const s = new Store(null), d = { store: s, client: null } as any;
  const g = (id: string) => ({ id, ownerId: 'own', roles: { cache: new Map() }, members: { cache: new Map() } }) as any;
  const mem = (id: string, roles: string[] = []) => ({ id, roles: { cache: new Map(roles.map((r) => [r, r])) } }) as any;
  return { s, d, g, mem };
};

test('only Trusted Mods and above (and the owner) can view, add, finish or remove tasks', () => {
  const { d, g, mem } = mk(), guild = g('g1'), outsider = mem('u9'), owner = mem('own');
  assert.equal((web.list(d, guild, outsider) as any).ok, false);
  assert.equal((web.add(d, guild, outsider, { title: 'x' }) as any).ok, false);
  assert.equal((web.add(d, guild, owner, { title: 'Review appeals' }) as any).ok, true);
  assert.equal((web.finish(d, guild, outsider, 1) as any).ok, false);
  assert.equal((web.drop(d, guild, outsider, 1) as any).ok, false);
});

test('input is validated: empty titles refused, assignee must be a user id, ids must be integers', () => {
  const { d, g, mem } = mk(), guild = g('g1'), owner = mem('own');
  assert.match((web.add(d, guild, owner, { title: '  ' }) as any).error, /title/);
  assert.equal((web.add(d, guild, owner, { title: 'ok', assignee: '<script>' }) as any).ok, true);
  assert.equal((web.list(d, guild, owner) as any).data.tasks[0].assignee, null, 'a non-ID assignee is dropped, not stored');
  assert.equal((web.finish(d, guild, owner, NaN) as any).ok, false);
  assert.equal((web.drop(d, guild, owner, 99) as any).ok, false);
});

test('tasks are per server: g2 sees and can change none of g1’s tasks', () => {
  const { d, g, mem } = mk(), g1 = g('g1'), g2 = g('g2'), owner = mem('own');
  web.add(d, g1, owner, { title: 'secret to g1' });
  assert.equal((web.list(d, g2, owner) as any).data.tasks.length, 0);
  assert.equal((web.finish(d, g2, owner, 1) as any).ok, false);
  assert.equal((web.drop(d, g2, owner, 1) as any).ok, false);
  assert.equal((web.list(d, g1, owner) as any).data.tasks.length, 1);
});
