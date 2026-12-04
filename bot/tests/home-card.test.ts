import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Limiter } from '../src/core/limiter.ts';
import { FEATURES, component, introCard } from '../src/modules/quick/index.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { Store } from '../src/storage/store.ts';

const json = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const client: any = { user: { username: 'Eclipse' }, ws: { ping: 120 }, guilds: { cache: new Map([['a', {}], ['b', {}]]) } };

test('home card: six feature buttons, All Commands, live stats and the server prefix, inside Discord limits', () => {
  const p: any = introCard(client, '?'), j = json(p);
  assert.deepEqual(auditV2(p.components).problems, []);
  assert.equal(FEATURES.length, 6);
  for (const f of FEATURES) assert.ok(j.includes(`"custom_id":"quick:home:${f.id}"`), f.label);
  for (const x of ['quick:home:all', 'Hi, I\'m Eclipse!', 'ECLIPSE 2.2', '`?`', '120 ms', 'Excellent', 'Servers** · 2', 'Up for']) assert.ok(j.includes(x), x);
  assert.doesNotMatch(j, /99\.9%|Growing/, 'no made-up numbers');
});

const press = (target: string, userId: string) => {
  const out: any = { replies: [] };
  out.i = { customId: `quick:home:${target}`, guildId: 'g1', inGuild: () => true, user: { id: userId, username: userId },
    guild: { id: 'g1', ownerId: 'owner' }, member: { id: userId, displayName: userId, roles: { cache: new Map() } }, memberPermissions: { has: () => false },
    reply: async (p: any) => void out.replies.push(p) };
  return out;
};
const deps = () => ({ store: new Store(null), client: null, limiter: new Limiter() }) as any;

test('feature buttons open that area privately; All Commands opens the directory', async () => {
  const m = press('mod', 'member'); await component!(m.i, deps());
  assert.match(json(m.replies[0]), /\*\*\/mod\*\*/); assert.ok(m.replies[0].flags & 64, 'ephemeral');
  const a = press('all', 'member'); await component!(a.i, deps()); assert.match(json(a.replies[0]), /Command Directory/);
});

test('the Dashboard tile keeps the dashboard staff-rank check', async () => {
  const no = press('dash', 'member'); await component!(no.i, deps()); assert.match(no.replies[0].content ?? JSON.stringify(no.replies[0]), /staff rank does not allow/);
  const yes = press('dash', 'owner'); await component!(yes.i, deps()); assert.match(json(yes.replies[0]), /Control Center/);
});
