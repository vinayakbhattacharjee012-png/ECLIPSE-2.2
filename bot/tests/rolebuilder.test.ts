import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { boardId, builderCard, builderComponent, type Board } from '../src/modules/rolebuilder.ts';
import { Store } from '../src/storage/store.ts';

const role = (id: string, position: number, bits = 0n) => ({ id, name: `R${id}`, position, color: 0, managed: false, permissions: { bitfield: bits } });
const setup = () => {
  const store = new Store(null), sent: any[] = [], edits: any[] = [], deleted: string[] = [];
  const msg = { id: 'live1', edit: async (p: any) => { edits.push(p); return msg; } };
  const ch = { id: 'c1', isSendable: () => true, send: async (p: any) => { sent.push(p); return msg; }, messages: { fetch: async () => msg, delete: async (id: string) => void deleted.push(id) } };
  const roles = new Map<string, any>([['1', role('1', 2)], ['2', role('2', 3)], ['adm', role('adm', 2, 8n)], ['top', role('top', 9)]]);
  const guild: any = { id: 'g1', ownerId: 'o', roles: { cache: roles }, channels: { cache: new Map([['c1', ch]]) }, members: { me: { roles: { highest: { position: 5 } } } } };
  const member = { id: 'm', roles: { highest: { position: 8 } } };
  let shown: any = null, notes: string[] = [];
  const i = (customId: string, extra: any = {}): any => ({ customId, guildId: 'g1', guild, member, user: { id: 'm' }, memberPermissions: { has: () => true },
    update: async (p: any) => { shown = p; }, reply: async (p: any) => void notes.push(p.content), followUp: async (p: any) => void notes.push(p.content), ...extra });
  const run = (action: string, extra?: any) => builderComponent(i(`community:rb:${action}:roles`, extra), { store, client: null } as any, action, 'roles');
  return { store, sent, edits, deleted, guild, run, notes, get shown() { return shown; } };
};

test('board ids are safe slugs', () => { assert.equal(boardId('My Roles!'), 'myroles'); assert.equal(boardId(undefined), 'main'); });

test('builder: add skips unsafe roles, publish posts once, later publishes edit the same message, delete removes it', async () => {
  const s = setup();
  await s.run('add', { values: ['1', '2', 'adm', 'top'] });
  let b = s.store.get<Board>('rboard', 'g1:roles')!; assert.deepEqual(b.roles, ['1', '2']);
  assert.match(s.notes.join(' '), /Radm has dangerous permissions/); assert.match(s.notes.join(' '), /Rtop/);
  await s.run('pub'); assert.match(s.notes.at(-1)!, /Choose a channel/); assert.equal(s.sent.length, 0);
  await s.run('ch', { values: ['c1'] }); await s.run('rule'); await s.run('pub');
  assert.equal(s.sent.length, 1); b = s.store.get<Board>('rboard', 'g1:roles')!; assert.equal(b.msg, 'live1'); assert.equal(b.dirty, false);
  assert.deepEqual(s.store.get('rpanel', 'live1'), { gid: 'g1', roles: ['1', '2'], exclusive: true }, 'click rules saved for the live message');
  await s.run('rm', { values: ['2'] }); await s.run('style'); await s.run('pub');
  assert.equal(s.sent.length, 1, 'no second post'); assert.equal(s.edits.length, 1, 'edited in place'); assert.deepEqual(s.store.get<any>('rpanel', 'live1').roles, ['1']);
  await s.run('del'); assert.deepEqual(s.deleted, ['live1']); assert.equal(s.store.get('rboard', 'g1:roles'), undefined); assert.equal(s.store.get('rpanel', 'live1'), undefined);
});

test('builder: needs Manage Roles; card stays inside Components V2 limits when full', async () => {
  const s = setup(); let out: any;
  await builderComponent({ customId: 'community:rb:add:x', memberPermissions: { has: () => false }, reply: async (p: any) => { out = p; } }, { store: s.store } as any, 'add', 'x');
  assert.match(out.content, /Manage Roles/);
  for (let k = 0; k < 25; k++) s.guild.roles.cache.set(`r${k}`, role(`r${k}`, 1));
  const b: Board = { id: 'x', gid: 'g1', title: 'T', description: 'D', style: 'buttons', rule: 'any', roles: [...s.guild.roles.cache.keys()].filter((k: string) => k.startsWith('r')), channel: 'c1', msg: 'm', ch: 'c1', dirty: true };
  const p: any = builderCard(b, s.guild); assert.deepEqual(auditV2(p.components).problems, []);
  assert.match(JSON.stringify(p.components.map((c: any) => c.toJSON())), /unpublished changes/);
});
