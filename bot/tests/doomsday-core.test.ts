import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canOperate, stateOf, signal, transition } from '../src/modules/doomsday/index.ts';
import { cfgOf as secCfg, saveSec } from '../src/modules/security/engine.ts';
import { Store } from '../src/storage/store.ts';

const guild = (id: string, owner = 'owner') => ({ id, ownerId: owner, name: id, channels: { cache: new Map() }, roles: { cache: new Map() },
  members: { me: { permissions: { has: () => false }, roles: { highest: { position: 9 } } } } }) as any;
const client: any = { user: { id: 'bot' }, channels: { cache: new Map() } };
const member = (id: string, roles: string[] = []) => ({ id, roles: { cache: new Map(roles.map((r) => [r, {}])) } }) as any;

test('operators: the owner and trusted users or roles can act; everyone else cannot', () => {
  const s = new Store(null), g = guild('g1');
  saveSec(s, 'g1', { ...secCfg(s, 'g1'), trusted: ['trusted-user', 'trusted-role'] });
  assert.equal(canOperate(s, g, member('owner')), true);
  assert.equal(canOperate(s, g, member('trusted-user')), true);
  assert.equal(canOperate(s, g, member('someone', ['trusted-role'])), true);
  assert.equal(canOperate(s, g, member('regular', ['other'])), false, 'a regular member cannot');
});

test('DEFCON then recovery: settings DOOMSDAY changed go back to exactly what they were', async () => {
  const s = new Store(null), g = guild('g2'), d = { client, store: s };
  const before = JSON.stringify(secCfg(s, 'g2'));
  const up = await transition(d, g, 2, 'manual', 'raid test', 'owner');
  assert.equal(up.ok, true); assert.ok(up.changed.length > 0);
  assert.equal(secCfg(s, 'g2').on, true, 'anti-nuke turned on for DEFCON');
  const down = await transition(d, g, 0, 'manual', 'all clear', 'owner');
  assert.equal(down.ok, true);
  assert.equal(JSON.stringify(secCfg(s, 'g2')), before, 'the Anti-Nuke config is back to its starting values');
  assert.equal(stateOf(s, 'g2').level, 0);
});

test('a failed channel lock is recorded and reported, not hidden', async () => {
  const s = new Store(null), g = guild('g3'), d = { client, store: s };
  const r = await transition(d, g, 3, 'manual', 'emergency test', 'owner');
  assert.equal(r.ok, false); assert.match(r.error ?? '', /Channel lock failed/);
  const st = stateOf(s, 'g3');
  assert.equal(st.level, 3, 'the level still moves, so the settings are applied');
  assert.ok(st.log.some((x) => x.kind === 'failed' && /Channel lock failed/.test(x.detail)), 'the failure is in the history');
});

test('recovery keeps an administrator change made during DEFCON', async () => {
  const s = new Store(null), g = guild('g4'), d = { client, store: s };
  await transition(d, g, 2, 'manual', 'test', 'owner');
  const cfg = secCfg(s, 'g4'), guard = Object.keys(cfg.limits)[0]; cfg.limits[guard].limit = 99; saveSec(s, 'g4', cfg); // an admin sets their own limit
  const r = await transition(d, g, 0, 'manual', 'done', 'owner');
  assert.ok(r.kept.includes(`security.limits.${guard}.limit`), 'the admin change is kept');
  assert.equal(secCfg(s, 'g4').limits[guard].limit, 99);
});

test('server isolation: escalating one server leaves another untouched', async () => {
  const s = new Store(null), d = { client, store: s };
  await transition(d, guild('gA'), 2, 'manual', 'a', 'owner');
  assert.equal(stateOf(s, 'gB').level, 0); assert.equal(secCfg(s, 'gB').on, false);
});

test('a duplicate Discord event counts once, so it cannot escalate by itself', async () => {
  const s = new Store(null), g = guild('g5'), d = { client, store: s };
  for (let i = 0; i < 5; i++) await signal(d, g, 'webhook', 'same-hook');
  assert.equal(stateOf(s, 'g5').events.length, 1);
  assert.equal(stateOf(s, 'g5').level, 1, 'one webhook can raise ALERT at most');
});

test('automatic escalation never sets DOOMSDAY; it logs a recommendation instead', async () => {
  const s = new Store(null), g = guild('g6'), d = { client, store: s };
  const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  for (const k of keys) { await signal(d, g, 'join_burst', `j${k}`); await signal(d, g, 'webhook', `w${k}`); await signal(d, g, 'important_setting', `v${k}`); await signal(d, g, 'role_perm', `r${k}`); await signal(d, g, 'channel_change', `c${k}`); }
  const st = stateOf(s, 'g6');
  assert.ok(st.level <= 2, `automatic level is ${st.level}, not DOOMSDAY`);
  assert.ok(st.log.some((x) => x.kind === 'recommend'), 'the operator recommendation is logged');
});
