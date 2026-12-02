import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { hook, reactionMap, REACTION_EMOJIS, rolePanelCard } from '../src/modules/community.ts';
import { Store } from '../src/storage/store.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const role = (id: string, position: number) => ({ id, name: id, position, color: 0, managed: false, permissions: { bitfield: 0n } });

test('reaction board card: one emoji per role, dash after it, no decorative title emoji', () => {
  const map = reactionMap(['r1', 'r2']); assert.deepEqual(map, { r1: REACTION_EMOJIS[0], r2: REACTION_EMOJIS[1] });
  const p: any = rolePanelCard('Self Roles', '', [{ id: 'r1', color: 0, emoji: '🎉' }, { id: 'r2', color: 0, emoji: '📢' }], {}, []);
  const j = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  assert.match(j, /• 🎉 — <@&r1>/); assert.match(j, /React to get a role/); assert.doesNotMatch(j, /🎭/);
  assert.equal(reactionMap(Array.from({ length: 30 }, (_, k) => `x${k}`)) && Object.keys(reactionMap(Array.from({ length: 30 }, (_, k) => `x${k}`))).length, 20, 'capped at 20 reactions');
});

test('reaction roles: react to get, remove the reaction to drop, pick-one swaps, bots ignored', async () => {
  const store = new Store(null), client: any = new EventEmitter(); client.guilds = { cache: new Map() };
  hook!({ client, store, limiter: null } as any);
  store.set('rpanel', 'm1', { gid: 'g1', roles: ['r1', 'r2'], exclusive: true, emojis: { r1: '🎉', r2: '📢' } });
  const log: string[] = [], held = new Map<string, any>([['r2', {}]]);
  const member = { id: 'u1', roles: { cache: held, add: async (r: string) => void log.push(`+${r}`), remove: async (r: string) => void log.push(`-${r}`) } };
  const reactionsUsers: Record<string, string[]> = {};
  const message: any = { id: 'm1', guildId: 'g1', partial: false, inGuild: () => true,
    guild: { id: 'g1', members: { me: { roles: { highest: { position: 9 } } }, fetch: async () => member }, roles: { cache: new Map([['r1', role('r1', 2)], ['r2', role('r2', 3)]]) } },
    reactions: { cache: new Map(['🎉', '📢'].map((e) => [e, { users: { remove: async (uid: string) => void (reactionsUsers[e] = [...(reactionsUsers[e] ?? []), uid]) } }])) } };
  const react = (name: string, user = { id: 'u1', bot: false }) => ({ emoji: { name }, message });
  client.emit('messageReactionAdd', react('🎉'), { id: 'u1', bot: false }); await sleep(20);
  assert.deepEqual(log, ['-r2', '+r1'], 'picking 🎉 swaps out r2 and gives r1');
  assert.deepEqual(reactionsUsers['📢'], ['u1'], 'the other reaction is removed so the board stays one-pick');
  log.length = 0; held.set('r1', {}); held.delete('r2');
  client.emit('messageReactionRemove', react('🎉'), { id: 'u1', bot: false }); await sleep(20);
  assert.deepEqual(log, ['-r1'], 'removing the reaction drops the role');
  log.length = 0; client.emit('messageReactionAdd', react('🎉'), { id: 'bot1', bot: true }); await sleep(20);
  assert.deepEqual(log, [], 'bot reactions do nothing');
  client.emit('messageReactionAdd', react('🙂'), { id: 'u1', bot: false }); await sleep(20);
  assert.deepEqual(log, [], 'emoji not on the board does nothing');
});
