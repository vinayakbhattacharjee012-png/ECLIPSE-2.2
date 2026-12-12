// Approval queue and risk profile: four-eyes rule, permissions, honest failure, expiry, and facts-only scoring.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, PermissionFlagsBits as P } from 'discord.js';
import { cancel, cfgOf, decide, needsApproval, reqs, saveCfg, submit, TTL } from '../src/modules/modcenter/approval.ts';
import { riskOf } from '../src/modules/modcenter/risk.ts';
import { addCase } from '../src/modules/util.ts';
import { Store } from '../src/storage/store.ts';

const mem = (id: string, pos: number, perms: bigint[] = [P.BanMembers, P.KickMembers]) => ({ id, user: { tag: `u${id}`, username: `u${id}` }, roles: { highest: { position: pos }, cache: new Map() }, permissions: { has: (f: bigint) => perms.includes(f) }, kick: async () => { w.log.push(['kick', id]); } }) as any;
const w: any = { log: [] as any[], failBan: false };
function world() {
  w.log = []; w.failBan = false; const store = new Store(null), target = mem('t', 1), members = new Collection<string, any>([['t', target]]);
  const guild: any = { id: 'g', ownerId: 'owner', members: { me: { id: 'bot', roles: { highest: { position: 9 } }, permissions: { has: () => true } }, cache: members, fetch: async (id: string) => members.get(id) ?? null,
    ban: async (id: string, o: any) => { if (w.failBan) throw new Error('Missing Permissions'); w.log.push(['ban', id, o.reason]); }, unban: async () => {} } };
  return { store, guild, d: { store, client: { channels: { cache: new Map() } } } as any, members };
}
const mod = mem('mod', 5), boss = mem('boss', 6), nobody = mem('nobody', 5, []);

test('approval is off by default; only the owner bypasses it once on; config is validated', () => {
  const { store } = world(); assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'mod', 'ban'), false);
  assert.match(saveCfg(store, 'g', { actions: ['nuke'] })!, /Actions must be/); assert.equal(saveCfg(store, 'g', { on: true, actions: ['ban', 'kick'] }), null);
  assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'mod', 'ban'), true); assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'mod', 'softban'), false); assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'owner', 'ban'), false);
  assert.match(saveCfg(store, 'g', { actions: [] })!, /at least one/); assert.deepEqual(cfgOf(store, 'g').actions, ['ban', 'kick']);
});

test('a request does nothing until a different staff member with the permission approves, then it acts and records a case', async () => {
  const { store, guild, d } = world(), s = submit(store, 'g', { kind: 'ban', userId: 't', reason: 'spam', by: 'mod' }); assert.ok(s.ok); assert.equal(w.log.length, 0);
  assert.equal(submit(store, 'g', { kind: 'ban', userId: 't', reason: 'spam', by: 'mod' }).ok, false, 'no duplicate request');
  assert.match((await decide(d, guild, 1, mod, true) as any).error, /own request/); assert.match((await decide(d, guild, 1, nobody, true) as any).error, /permission/); assert.equal(w.log.length, 0);
  const r = await decide(d, guild, 1, boss, true) as any; assert.equal(r.req.status, 'approved'); assert.deepEqual(w.log[0].slice(0, 2), ['ban', 't']); assert.match(w.log[0][2], /approved by uboss/);
  const c = store.get<any>('cases', 'g:1'); assert.equal(c.type, 'ban'); assert.equal(c.modId, 'mod'); assert.match((await decide(d, guild, 1, boss, true) as any).error, /already approved/);
});

test('Discord refusal is recorded as failed, with no case; hierarchy blocks; deny and cancel change nothing', async () => {
  const { store, guild, d } = world(); submit(store, 'g', { kind: 'ban', userId: 't', reason: 'x', by: 'mod' }); w.failBan = true;
  const f = await decide(d, guild, 1, boss, true) as any; assert.equal(f.req.status, 'failed'); assert.match(f.req.note, /Missing Permissions/); assert.equal(store.entries('cases', 'g:').length, 0);
  submit(store, 'g', { kind: 'kick', userId: 't', reason: 'y', by: 'mod' }); const high = mem('high', 0); const lowApprover = await decide(d, guild, 2, high, true) as any; assert.equal(lowApprover.req.status, 'failed'); assert.match(lowApprover.req.note, /equal to or above/);
  submit(store, 'g', { kind: 'ban', userId: 't', reason: 'z', by: 'mod' }); assert.equal(((await decide(d, guild, 3, boss, false)) as any).req.status, 'denied');
  submit(store, 'g', { kind: 'ban', userId: 't', reason: 'q', by: 'mod' }); assert.match(cancel(store, 'g', 4, 'boss')!, /Only the person/); assert.equal(cancel(store, 'g', 4, 'mod'), null); assert.equal(w.log.length, 0);
});

test('old requests expire instead of acting, and the queue is capped', async () => {
  const { store, guild, d } = world(); submit(store, 'g', { kind: 'ban', userId: 't', reason: 'x', by: 'mod' }, Date.now() - TTL - 1000);
  assert.equal(((await decide(d, guild, 1, boss, true)) as any).req.status, 'expired'); assert.equal(w.log.length, 0);
  for (let i = 0; i < 25; i++) assert.ok(submit(store, 'g', { kind: 'kick', userId: `u${i}`, reason: 'r', by: 'mod' }).ok); assert.match((submit(store, 'g', { kind: 'kick', userId: 'z', reason: 'r', by: 'mod' }) as any).error, /full/);
  assert.equal(reqs(store, 'g').length, 26);
});

test('risk score lists every contributing fact and ignores old history', () => {
  const s = new Store(null), now = Date.now(); assert.deepEqual(riskOf(s, 'g', 'u').signals, []); assert.equal(riskOf(s, 'g', 'u').level, 'low');
  addCase(s, 'g', 'ban', 'u', 'm', 'x'); addCase(s, 'g', 'warn', 'u', 'm', 'x'); addCase(s, 'g', 'warn', 'u', 'm', 'x');
  const r = riskOf(s, 'g', 'u', { accountAgeDays: 2, timedOut: true }, now); assert.ok(r.signals.some((x) => x.id === 'case.ban') && r.signals.some((x) => x.id === 'repeat') && r.signals.some((x) => x.id === 'young') && r.signals.some((x) => x.id === 'timeout'));
  assert.equal(r.score, r.signals.reduce((a, x) => a + x.points, 0)); assert.equal(r.cases, 3);
  assert.equal(riskOf(s, 'g', 'u', {}, now + 90 * 86_400_000).signals.length, 0, 'cases older than 30 days add no points'); assert.equal(riskOf(s, 'g', 'other').cases, 0);
});

import * as web from '../src/web/modcenter.ts';
test('dashboard layer: config needs Administrator, deciding follows approval rules, member lookup lists real facts', async () => {
  const { store, guild, d } = world(), admin = { ...boss, permissions: { has: () => true } }, plain = { ...mod, permissions: { has: (f: bigint) => f === P.BanMembers } };
  assert.equal(((await Promise.resolve(web.configure(d, guild, plain as any, { on: true }))) as any).ok, false); assert.equal((web.configure(d, guild, admin as any, { on: true, actions: ['ban'] }) as any).ok, true);
  submit(store, 'g', { kind: 'ban', userId: 't', reason: 'r', by: 'mod' }); assert.equal(web.overview(d, guild).pending.length, 1);
  assert.equal(((await web.decideReq(d, guild, plain as any, 1, true, '')) as any).ok, false, 'self approval refused');
  const ok = await web.decideReq(d, guild, boss, 1, true, '') as any; assert.equal(ok.ok, true, JSON.stringify(ok)); assert.equal(ok.data.status, 'approved'); assert.equal(web.overview(d, guild).pending.length, 0);
  const m = await web.member(d, guild, 'ut') as any; assert.equal(m.ok, true); assert.equal(m.data.cases.length, 1); assert.equal(((await web.member(d, guild, '')) as any).ok, false);
});

import { applyProfile, freshSec, GUARDS, PROFILES } from '../src/modules/security/engine.ts';
test('protection profiles tune thresholds without touching punishment, and immediate guards stay immediate', () => {
  const c = freshSec(); c.punish = 'kick'; assert.match(applyProfile(c, 'wild')!, /Profile must be/);
  assert.equal(applyProfile(c, 'strict'), null); assert.equal(c.on, true); assert.equal(c.punish, 'kick'); assert.equal(c.autoLock, true); assert.equal(c.limits.channelDelete.limit, Math.round(GUARDS.channelDelete.limit * 0.5));
  assert.equal(c.limits.botAdd.limit, 0, 'limit-0 guards still trip on the first event'); applyProfile(c, 'relaxed'); assert.equal(c.limits.channelCreate.limit, 10); assert.equal(c.autoLock, false); assert.deepEqual(Object.keys(PROFILES), ['relaxed', 'balanced', 'strict']);
});

import { isFlagOn, setFlag } from '../src/core/flags.ts';
test('feature flags default on, can be switched per server, and the modcenter flag disables approval', () => {
  const { store } = world(); assert.equal(isFlagOn(store, 'g', 'modcenter'), true);
  assert.match(setFlag(store, 'g', 'nope', false)!, /Unknown flag/); assert.match(setFlag(store, 'g', 'modcenter', 'off')!, /true or false/);
  assert.equal(setFlag(store, 'g', 'modcenter', false), null); assert.equal(isFlagOn(store, 'g', 'modcenter'), false); assert.equal(isFlagOn(store, 'other', 'modcenter'), true, 'other servers unaffected');
  saveCfg(store, 'g', { on: true, actions: ['ban'] }); assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'mod', 'ban'), false, 'kill switch bypasses approval');
  setFlag(store, 'g', 'modcenter', true); assert.equal(needsApproval(store, { id: 'g', ownerId: 'owner' }, 'mod', 'ban'), true);
});

test('Mod Center screens are private cards inside Components V2 limits, with the queue and risk facts shown', async () => {
  const { H } = await import('../src/modules/modcenter/index.ts'), { auditV2 } = await import('../src/ui/componentsV2.ts');
  const { store, guild } = world(); saveCfg(store, 'g', { on: true, actions: ['ban', 'kick'] });
  for (let i = 0; i < 12; i++) submit(store, 'g', { kind: 'ban', userId: `t${i}`, reason: 'x'.repeat(300), by: 'mod' });
  const u: any = { id: 't', tag: 'target#1', createdTimestamp: Date.now(), displayAvatarURL: () => 'https://cdn.example/a.png' };
  const c: any = { store, guild, a: { user: u, moderator: undefined }, actor: mod, member: async () => null };
  const seen = async (k: string) => { const p: any = await H[k](c); assert.equal(p.embeds, undefined); assert.ok(p.flags & 64, `${k} is private`); assert.deepEqual(auditV2(p.components).problems, []); return JSON.stringify(p.components.map((x: any) => x.toJSON())); };
  assert.match(await seen('modcenter.queue'), /Approval queue[\s\S]*Waiting \(12\)/); assert.match(await seen('modcenter.member'), /Risk · target#1[\s\S]*Record/);
  for (const k of ['modcenter.stats', 'modcenter.settings', 'modcenter.logs']) await seen(k);
});
