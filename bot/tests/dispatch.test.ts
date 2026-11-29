import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { direct, exec, findEntry } from '../src/core/dispatch.ts';
import { clearRuntimeEnv, setRuntimeEnv } from '../src/core/env.ts';
import { Limiter } from '../src/core/limiter.ts';
import { registerCommands } from '../src/core/register.ts';
import { catalog } from '../src/registry/defs.ts';
import { Store } from '../src/storage/store.ts';

const mk = (perms: boolean) => {
  const store = new Store(null), calls: string[] = [];
  const me = { id: 'bot', roles: { highest: { position: 10 } }, permissions: { has: () => true } };
  const guild: any = { id: 'g1', ownerId: 'o', members: { me, fetchMe: async () => me, fetch: async () => null }, client: {} };
  const actor: any = { id: 'u1', user: { tag: 'u#1' }, roles: { highest: { position: 5 }, cache: new Map() }, permissions: { has: () => perms } };
  const deps: any = { client: Object.assign(new EventEmitter(), { channels: { cache: new Map() } }), store, limiter: new Limiter() };
  return { store, deps, guild, actor, calls };
};
const base = (root: string, name: string) => catalog.base(root, name)!;

test('missing permission is denied and audited; handler never runs', async () => {
  const { deps, guild, actor, store } = mk(false);
  const r = await exec(deps, { guild, actor, channel: null }, direct(base('mod', 'kick')), { user: { id: 't' } });
  assert.match(String(r), /do not allow/); assert.equal(store.get<any[]>('audit', 'g1')![0].phase, 'deny');
});
test('disabled module is blocked', async () => {
  const { deps, guild, actor, store } = mk(true); store.set('cfg:cfg', 'g1', { disabled: ['games'] });
  assert.match(String(await exec(deps, { guild, actor, channel: null }, direct(base('game', 'dice')), {})), /disabled/);
});
test('per-user cooldown applies; consequential action writes intent before result', async () => {
  const { deps, guild, actor, store } = mk(true);
  const e = direct(base('game', 'dice')); assert.match(String(await exec(deps, { guild, actor, channel: null }, e, {})), /🎲/);
  assert.match(String(await exec(deps, { guild, actor, channel: null }, e, {})), /Cooldown/);
  const k = direct(base('mod', 'unmute')); await exec(deps, { guild, actor, channel: null }, k, { user: { id: 't' } });
  const phases = store.get<any[]>('audit', 'g1')!.map((x) => x.phase); assert.equal(phases[0], 'intent'); assert.ok(['ok', 'fail'].includes(phases[1]));
});
test('presets resolve by id/name and cannot nest run', async () => {
  const e = findEntry('tempban hours=24 reason=raid days=1')!; assert.equal(e.vars.hours, 24); assert.equal(findEntry(String(e.id))!.id, e.id);
  const { deps, guild, actor } = mk(true), run = catalog.entry(catalog.offsets[catalog.baseIndex(base('eclipse', 'run'))])!;
  assert.match(String(await exec(deps, { guild, actor, channel: null, depth: 1 }, run, {})), /cannot be nested/);
});
test('delegated rank: Extra Mod may timeout without Discord perms but not ban; Trusted Mod may ban', async () => {
  const { deps, guild, actor, store } = mk(false); store.set('cfg:staff', 'g1', { '1': { u: [], r: [] }, '2': { u: [], r: [] }, '3': { u: ['u1'], r: [] } });
  const ban = await exec(deps, { guild, actor, channel: null }, direct(base('mod', 'ban')), { user: { id: 't' } }); assert.match(String(ban), /do not allow/);
  const to = await exec(deps, { guild, actor, channel: null }, direct(base('mod', 'timeout')), { user: { id: 't', bot: false }, minutes: 5 }); assert.doesNotMatch(String(to), /do not allow/);
  store.set('cfg:staff', 'g1', { '1': { u: [], r: [] }, '2': { u: ['u1'], r: [] }, '3': { u: [], r: [] } }); deps.limiter.sweep();
  assert.doesNotMatch(String(await exec(deps, { guild, actor, channel: null }, direct(base('mod', 'ban')), { user: { id: 't' } })), /do not allow/);
});

test('hard-tier features ignore Discord Administrator: owner-only restore', async () => {
  const { deps, guild, actor } = mk(true); // actor "has" every Discord permission
  assert.match(String(await exec(deps, { guild, actor, channel: null }, direct(base('backup', 'restore')), { id: 1 })), /do not allow/);
  guild.ownerId = 'u1'; assert.doesNotMatch(String(await exec(deps, { guild, actor, channel: null, confirmed: false }, direct(base('backup', 'list')), {})), /do not allow/);
});

test('dispatch translates Discord 50001 Missing Access into actionable guidance', async () => {
  const { deps, guild, actor } = mk(true);
  guild.members.ban = async () => { const err: any = new Error('Missing Access'); err.code = 50001; throw err; };
  const r = await exec(deps, { guild, actor, channel: null, confirmed: true }, direct(base('mod', 'ban')), { user: { id: 't', tag: 't#1', bot: false } });
  assert.match(String(r), /Missing Access \(Discord 50001\)/);
  assert.match(String(r), /applications\.commands/);
});

test('registerCommands rejects mismatched CLIENT_ID and unknown DEV_GUILD_ID before REST call', async () => {
  setRuntimeEnv({ token: 'fake-token-for-unit-test', clientId: '111111111111111111', devGuildId: '' });
  await assert.rejects(
    () => registerCommands({ applicationId: '222222222222222222', guildIds: new Set(['333']) }),
    /does not match the connected bot's Application ID/,
  );
  setRuntimeEnv({ token: 'fake-token-for-unit-test', clientId: '222222222222222222', devGuildId: '999' });
  await assert.rejects(
    () => registerCommands({ applicationId: '222222222222222222', guildIds: new Set(['333']) }),
    /not a Discord server Eclipse has joined/,
  );
  clearRuntimeEnv();
});
