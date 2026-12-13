// Batch 02 UI: slowmode, pardon/clear warnings and role changes reply with cards; /mod role and /role share one handler; "already has" changes nothing and logs nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { H as modH } from '../src/modules/moderation.ts';
import { H as warnH } from '../src/modules/warnings.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';

const text = (p: any) => { assert.equal(p.embeds, undefined); assert.equal(p.content, undefined); assert.deepEqual(auditV2(p.components).problems, []); return JSON.stringify(p.components.map((x: any) => x.toJSON())); };
const cases = (s: Store) => s.entries<any>('cases', 'g1:').map(([, v]) => v);
function ctx(store: Store, extra: any = {}) {
  const guild: any = { id: 'g1', name: 'Test', ownerId: 'owner', roles: { everyone: { id: 'g1' } }, members: { me: { id: 'bot', permissions: { has: () => true }, roles: { highest: { position: 99 }, cache: new Map() } }, fetch: async () => null } };
  return { store, guild, me: guild.members.me, client: null, member: async () => extra.member ?? null, actor: { id: 'mod1', user: { tag: 'mod#1' }, roles: { highest: { position: 99 }, cache: new Map() }, permissions: { has: () => true } }, a: extra.a ?? {}, channel: extra.channel ?? null, confirm: async () => true };
}

test('slowmode replies with a card showing the delay, and "off" when it is 0', async () => {
  const set: number[] = [];
  const ch: any = { toString: () => '<#c1>', setRateLimitPerUser: async (n: number) => { set.push(n); } };
  const on = text(await modH.slowmode({ ...ctx(new Store(null)), a: { seconds: 30, channel: ch } } as any));
  assert.match(on, /Slowmode on/); assert.match(on, /<#c1>/); assert.match(on, /30/); assert.equal(set.at(-1), 30);
  const off = text(await modH.slowmode({ ...ctx(new Store(null)), a: { seconds: 0, channel: ch } } as any));
  assert.match(off, /Slowmode off/); assert.match(off, /Off/); assert.equal(set.at(-1), 0);
});

test('warnings remove (the /unwarn command) and clear reply with cards; a missing warning is a plain warning card', async () => {
  const s = new Store(null); s.set('warns', 'g1:u1', [{ id: 1, userId: 'u1', modId: 'm', reason: 'spam', points: 2, ts: Date.now(), active: true }]);
  const u = { id: 'u1', tag: 'user#1' };
  const miss = text(await warnH['warnings.remove']({ ...ctx(s), a: { user: u, id: 9 } } as any));
  assert.match(miss, /No active warning/); assert.match(miss, /#9/);
  const hit = text(await warnH['warnings.remove']({ ...ctx(s), a: { user: u, id: 1 } } as any));
  assert.match(hit, /Warning pardoned/); assert.match(hit, /#1/); assert.match(hit, /Active points now/);
  const none = text(await warnH['warnings.clear']({ ...ctx(s), a: { user: u } } as any));
  assert.match(none, /no active warnings/i);
  s.set('warns', 'g1:u1', [{ id: 2, userId: 'u1', modId: 'm', reason: 'x', points: 1, ts: Date.now(), active: true }]);
  const cleared = text(await warnH['warnings.clear']({ ...ctx(s), a: { user: u } } as any));
  assert.match(cleared, /Warnings cleared/); assert.match(cleared, /Cleared/);
});

test('/mod role and /role add share one path: a member who already has the role gets a card and no case', async () => {
  const s = new Store(null); const roles = new Map<string, unknown>(); let added = 0;
  const member: any = { id: 't1', user: { id: 't1', tag: 'target#1', displayAvatarURL: () => 'https://cdn.example/a.png' }, roles: { highest: { position: 2 }, cache: roles, add: async (r: any) => { added++; roles.set(r.id, {}); }, remove: async () => {} }, permissions: { has: () => false }, moderatable: true };
  const role = { id: 'r1', name: 'Mods', position: 5 };
  const c: any = { ...ctx(s, { member, a: { user: member.user, role } }) };
  assert.match(text(await modH.role(c)), /Role Added/); assert.equal(cases(s).length, 1); assert.equal(added, 1);
  const again = text(await modH.role(c));
  assert.match(again, /already has/i); assert.equal(cases(s).length, 1, 'no case for a no-op'); assert.equal(added, 1);
  assert.match(text(await modH['role.add']({ ...c, a: { user: member.user, role } })), /already has/i);
});
