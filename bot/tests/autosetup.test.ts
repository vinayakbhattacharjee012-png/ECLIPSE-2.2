// Auto Setup: plan accuracy, safe execution, idempotency, retries, cancellation and rollback against a fake Discord.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PermissionFlagsBits as P } from 'discord.js';
import { applyBind, hasMap, revertBind } from '../src/modules/autosetup/bind.ts';
import { buildPlan, LIMITS, norm, type Snap } from '../src/modules/autosetup/plan.ts';
import { MODULES, PRESETS } from '../src/modules/autosetup/presets.ts';
import { cancelRun, historyOf, isRunning, planFor, rollback, runOf, startRun, withRetry } from '../src/modules/autosetup/run.ts';
import { Store } from '../src/storage/store.ts';

const nowait = async () => {};
function world(perms: bigint[] = [P.Administrator]) {
  const store = new Store(null), channels = new Map<string, any>(), roles = new Map<string, any>(); let n = 1000; const has = new Set(perms);
  const w: any = { calls: [] as any[], failChannel: null as null | ((o: any, i: number) => void), noConfirm: false };
  const me = { id: 'bot', permissions: { has: (f: bigint) => has.has(f) || has.has(P.Administrator) }, roles: { highest: { position: 5 } } };
  const mk = (map: Map<string, any>, o: any, extra: any) => { const x: any = { id: String(++n), name: o.name, isSendable: () => false, ...extra, delete: async () => { map.delete(x.id); } }; if (!w.noConfirm) map.set(x.id, x); return x; };
  let ci = 0;
  const guild: any = { id: 'g1', name: 'Test', memberCount: 50, ownerId: 'owner', members: { me }, premiumSubscriptionCount: 0,
    channels: { cache: channels, create: async (o: any) => { w.calls.push(['channel', o.name]); w.failChannel?.(o, ci++); return mk(channels, o, { type: o.type, parentId: o.parent ?? null, lastMessageId: null }); }, fetch: async (id: string) => channels.get(id) ?? null },
    roles: { cache: roles, everyone: { id: 'g1' }, create: async (o: any) => { w.calls.push(['role', o.name]); return mk(roles, o, { managed: false, position: 1, members: { size: 0 } }); }, fetch: async (id: string) => roles.get(id) ?? null } };
  const d: any = { store, client: { guilds: { cache: new Map() }, channels: { cache: channels } } };
  return Object.assign(w, { store, d, guild, channels, roles, perms: has });
}
const put = (w: any, name: string, type: number, extra: any = {}) => { const id = String(Math.random()).slice(2, 10); w.channels.set(id, { id, name, type, parentId: null, isSendable: () => false, ...extra }); return id; };
const GT = 0, GV = 2, GC = 4; // text, voice, category channel types
const errStatus = (status: number, message = 'x') => Object.assign(new Error(message), { status });

test('catalog: every preset only references real modules and unique names', () => {
  const mods = new Set(MODULES.map((m) => m.id));
  for (const p of PRESETS) { assert.ok(p.modules.every((m) => mods.has(m)), p.id); const names = p.extra.map((e) => norm(e.name)); assert.equal(new Set(names).size, names.length, p.id); }
  assert.deepEqual(PRESETS.map((p) => p.id).sort(), ['community', 'creator', 'developer', 'gaming', 'general', 'support']);
});

test('plan on an empty server: creates what the preset needs, categories only when something goes inside, binds are offered', () => {
  const w = world(), plan = planFor(w.d, w.guild, 'gaming');
  const created = plan.items.filter((i) => i.status === 'create').map((i) => i.name);
  for (const n of ['mod-logs', 'welcome', 'game-chat', 'looking-for-group', 'clips', 'Lounge', 'Verified', 'Moderator', 'Info', 'Community', 'Staff']) assert.ok(created.includes(n), n);
  assert.ok(plan.items.every((i) => i.kind !== 'category' || plan.items.some((k) => k.parent === i.id)), 'no empty categories');
  assert.ok(plan.items.some((i) => i.id === 'bind.logs' && i.status === 'set') && plan.items.some((i) => i.id === 'bind.automod' && i.status === 'set'));
  assert.equal(plan.canRun, true); assert.deepEqual(plan.blockers, []); assert.equal(plan.items[0].kind, 'category', 'categories come first');
  assert.ok(plan.items.find((i) => i.id === 'logs.channel')!.private && plan.items.find((i) => i.id === 'cat.staff')!.private);
  const sub = planFor(w.d, w.guild, 'gaming', ['logs']); assert.deepEqual(sub.items.map((i) => i.id).sort(), ['bind.logs', 'cat.staff', 'logs.channel']);
  assert.throws(() => planFor(w.d, w.guild, 'nope'), /Unknown preset/);
});

test('plan reuses what exists, flags clashes and role hierarchy, and never duplicates', () => {
  const w = world(); put(w, 'welcome', GT); put(w, 'Mod Logs', GT); put(w, 'verify', GV); const r = { id: 'r1', name: 'verified', managed: false, position: 9 }; w.roles.set('r1', r);
  const plan = planFor(w.d, w.guild, 'gaming'), by = (id: string) => plan.items.find((i) => i.id === id)!;
  assert.equal(by('welcome.channel').status, 'exists'); assert.equal(by('logs.channel').status, 'exists', 'name match ignores case and spaces');
  assert.equal(by('verification.channel').status, 'blocked'); assert.match(by('verification.channel').reason!, /voice channel named "verify"/);
  assert.equal(by('verification.role').status, 'exists'); assert.equal(by('verification.role').warn, undefined, 'admin bot has no hierarchy problem');
  const w2 = world([P.ManageChannels, P.ManageRoles, P.ViewChannel, P.SendMessages]); w2.roles.set('r1', r); const p2 = planFor(w2.d, w2.guild, 'gaming');
  assert.match(p2.items.find((i) => i.id === 'verification.role')!.warn!, /above ECLIPSE/); assert.equal(p2.checks.find((c) => c.id === 'hierarchy')!.ok, false);
  assert.equal(p2.checks.find((c) => c.id === 'names')!.ok, true);
});

test('plan reports missing permissions exactly and blocks only what cannot be done', () => {
  const none = world([P.ViewChannel]), p = planFor(none.d, none.guild, 'community');
  assert.ok(p.items.filter((i) => i.kind !== 'config').every((i) => i.status === 'blocked'));
  assert.match(p.blockers.join(' '), /Manage Channels/); assert.match(p.blockers.join(' '), /Manage Roles/); assert.equal(p.canRun, true, 'config binds like automod need no permissions');
  const rolesOnly = world([P.ManageRoles, P.ViewChannel, P.SendMessages]), q = planFor(rolesOnly.d, rolesOnly.guild, 'community');
  assert.equal(q.items.find((i) => i.id === 'staff.mod')!.status, 'create'); assert.equal(q.items.find((i) => i.id === 'welcome.channel')!.status, 'blocked');
  assert.equal(q.items.find((i) => i.id === 'bind.welcome')!.status, 'blocked', 'a bind is blocked when its channel cannot be made');
  assert.equal(q.items.find((i) => i.id === 'cat.info'), undefined, 'no category when nothing can go in it');
});

test('plan respects Discord server limits', () => {
  const w = world(); for (let i = 0; i < LIMITS.channels - 1; i++) w.channels.set(`c${i}`, { id: `c${i}`, name: `x${i}`, type: GT });
  const p = planFor(w.d, w.guild, 'community'); assert.ok(p.items.filter((i) => i.kind === 'text').every((i) => i.status === 'blocked')); assert.equal(p.checks.find((c) => c.id === 'limits')!.ok, false);
});

test('run: creates exactly what the plan said, confirms each item, binds settings, and journals it', async () => {
  const w = world(), r: any = startRun(w.d, w.guild, 'admin1', 'community', undefined, { wait: nowait }); assert.ok(r.ok);
  assert.equal(isRunning('g1'), true); assert.equal(startRun(w.d, w.guild, 'admin1', 'community', undefined).ok, false, 'second run refused while one is active');
  const run = await r.done; assert.equal(run.status, 'done'); assert.equal(isRunning('g1'), false);
  const names = [...w.channels.values()].map((c: any) => c.name); for (const n of ['mod-logs', 'welcome', 'goodbye', 'general', 'introductions', 'Lounge', 'Staff', 'Info']) assert.ok(names.includes(n), n);
  assert.equal(w.channels.size, w.calls.filter((c: any) => c[0] === 'channel').length); assert.ok([...w.roles.values()].some((x: any) => x.name === 'Moderator'));
  const logs = w.store.get('cfg:logs', 'g1'), welcome = w.store.get('cfg:welcome', 'g1'); const logId = [...w.channels.values()].find((c: any) => c.name === 'mod-logs').id;
  assert.equal(logs.mode, 'single'); assert.equal(logs.singleChannel, logId); assert.ok(welcome.welcome.ch && welcome.leave.ch);
  assert.equal(w.store.get('cfg:antiraid', 'g1').on, true); assert.equal(w.store.get('cfg:antiraid', 'g1').action, 'flag'); assert.equal(w.store.get('cfg:automod', 'g1').rules.spam.on, true);
  assert.ok(run.steps.filter((s: any) => s.status === 'created').every((s: any) => s.rid)); assert.equal(historyOf(w.store, 'g1')[0].id, r.id); assert.equal(runOf(w.store, 'g1', r.id)!.status, 'done');
  const staff = [...w.channels.values()].find((c: any) => c.name === 'mod-logs'); assert.ok(staff.parentId, 'placed inside its category');
});

test('run is idempotent: a second run creates nothing and changes nothing', async () => {
  const w = world(); await (startRun(w.d, w.guild, 'a', 'community', undefined, { wait: nowait }) as any).done;
  const before = w.calls.length, cfg = JSON.stringify([...w.store.entries('cfg:logs')]);
  const again: any = startRun(w.d, w.guild, 'a', 'community', undefined, { wait: nowait }); assert.equal(again.ok, false); assert.match(again.error, /already has these/);
  assert.equal(w.calls.length, before); assert.equal(JSON.stringify([...w.store.entries('cfg:logs')]), cfg);
});

test('run never overwrites existing settings or existing resources', async () => {
  const w = world(); w.store.set('cfg:logs', 'g1', { mode: 'single', singleChannel: 'mine', channels: {}, enabled: {} }); w.store.set('cfg:welcome', 'g1', { welcome: { ch: 'keep', msg: 'hi' } }); w.store.set('cfg:antiraid', 'g1', { on: false, joins: 3 });
  const existing = put(w, 'general', GT, { topic: 'my topic' }); const run = await (startRun(w.d, w.guild, 'a', 'community', undefined, { wait: nowait }) as any).done;
  assert.equal(w.store.get('cfg:logs', 'g1').singleChannel, 'mine'); assert.equal(w.store.get('cfg:welcome', 'g1').welcome.ch, 'keep'); assert.equal(w.store.get('cfg:antiraid', 'g1').joins, 3); assert.equal(w.store.get('cfg:antiraid', 'g1').on, false);
  assert.ok(!w.calls.some((c: any) => c[1] === 'general')); assert.equal(w.channels.get(existing).topic, 'my topic');
  assert.equal(run.steps.find((s: any) => s.id === 'bind.logs').status, 'kept'); assert.equal(run.steps.find((s: any) => s.id === 'community.general').status, 'reused');
});

test('retries: transient failures are retried, permission failures are not, and nothing is called done unless Discord confirms', async () => {
  let n = 0; assert.equal(await withRetry(async () => { if (++n < 3) throw errStatus(500); return 'ok'; }, { wait: nowait }), 'ok'); assert.equal(n, 3);
  n = 0; await assert.rejects(withRetry(async () => { n++; throw errStatus(403, 'Missing Permissions'); }, { wait: nowait }), /Missing/); assert.equal(n, 1);
  n = 0; await assert.rejects(withRetry(async () => { n++; throw errStatus(500); }, { wait: nowait }), /x/); assert.equal(n, 3, 'gives up after three tries');
  const w = world(); w.failChannel = (o: any, i: number) => { if (o.name === 'game-chat') throw errStatus(403, 'Missing Access'); if (i === 0) throw errStatus(502); };
  const run = await (startRun(w.d, w.guild, 'a', 'gaming', undefined, { wait: nowait }) as any).done;
  assert.equal(run.status, 'partial'); const bad = run.steps.find((s: any) => s.name === 'game-chat'); assert.equal(bad.status, 'failed'); assert.match(bad.note, /Missing Access/); assert.ok(!bad.rid);
  assert.ok(run.steps.filter((s: any) => s.status === 'created').length > 5, 'the rest carried on');
  const w2 = world(); w2.noConfirm = true; const r2 = await (startRun(w2.d, w2.guild, 'a', 'general', ['logs'], { wait: nowait }) as any).done;
  assert.equal(r2.status, 'failed'); assert.ok(r2.steps.some((s: any) => s.status === 'failed' && /did not confirm/.test(s.note))); assert.ok(!r2.steps.some((s: any) => s.status === 'created')); assert.equal(w2.store.get('cfg:logs', 'g1'), undefined, 'no setting bound to a channel that does not exist');
});

test('a failed run can be repeated: only the missing pieces are retried', async () => {
  const w = world(); w.failChannel = (o: any) => { if (o.name === 'clips') throw errStatus(403, 'nope'); };
  const a = await (startRun(w.d, w.guild, 'a', 'gaming', undefined, { wait: nowait }) as any).done; assert.equal(a.status, 'partial'); const calls = w.calls.length;
  w.failChannel = null; const b = await (startRun(w.d, w.guild, 'a', 'gaming', undefined, { wait: nowait }) as any).done; assert.equal(b.status, 'done');
  assert.deepEqual(w.calls.slice(calls), [['channel', 'clips']], 'only the failed channel was created');
});

test('cancel stops further steps and leaves what exists in place', async () => {
  const w = world(); let rid = ''; w.failChannel = (o: any) => { if (o.name === 'announcements') cancelRun(w.d, 'g1', rid); };
  const r: any = startRun(w.d, w.guild, 'a', 'community', undefined, { wait: nowait }); rid = r.id; const run = await r.done;
  assert.equal(run.status, 'cancelled'); assert.ok(run.steps.some((s: any) => s.status === 'created') && run.steps.some((s: any) => s.status === 'skipped' && /Cancelled/.test(s.note)));
  assert.equal(w.store.get('cfg:logs', 'g1'), undefined, 'binds that had not run stay unset'); assert.equal(cancelRun(w.d, 'g1', rid), false, 'finished runs cannot be cancelled');
});

test('rollback removes only what is safe: empty channels, memberless roles, untouched settings', async () => {
  const w = world(); const r: any = startRun(w.d, w.guild, 'a', 'community', undefined, { wait: nowait }); await r.done;
  const gen = [...w.channels.values()].find((c: any) => c.name === 'general'); gen.lastMessageId = '123';
  const mod = [...w.roles.values()].find((x: any) => x.name === 'Moderator'); mod.members = { size: 2 };
  w.store.set('cfg:antiraid', 'g1', { ...w.store.get('cfg:antiraid', 'g1'), joins: 99 });
  const rb: any = await rollback(w.d, w.guild, r.id, 'a'); assert.ok(rb.ok); assert.ok(rb.kept >= 3 && rb.undone > 5);
  const by = (id: string) => rb.run.steps.find((s: any) => s.id === id);
  assert.equal(by('community.general').status, 'kept_on_rollback'); assert.match(by('community.general').note, /posted/); assert.ok(w.channels.has(gen.id));
  assert.equal(by('staff.mod').status, 'kept_on_rollback'); assert.ok(w.roles.has(mod.id)); assert.equal(by('bind.antiraid').status, 'kept_on_rollback'); assert.equal(w.store.get('cfg:antiraid', 'g1').joins, 99);
  assert.equal(by('bind.logs').status, 'rolled_back'); assert.equal(w.store.get('cfg:logs', 'g1'), undefined); assert.ok(![...w.channels.values()].some((c: any) => c.name === 'mod-logs'));
  assert.equal(by('cat.community').status, 'kept_on_rollback', 'a category that still holds channels is kept'); assert.notEqual(runOf(w.store, 'g1', r.id)!.status, 'rolled_back', 'partial rollback is not reported as complete');
  const clean = world(); const c: any = startRun(clean.d, clean.guild, 'a', 'general', undefined, { wait: nowait }); await c.done; const full: any = await rollback(clean.d, clean.guild, c.id, 'a');
  assert.equal(full.kept, 0); assert.equal(clean.channels.size, 0); assert.equal(clean.roles.size, 0); assert.equal(runOf(clean.store, 'g1', c.id)!.status, 'rolled_back');
  assert.equal(((await rollback(clean.d, clean.guild, c.id, 'a')) as any).ok, false); assert.equal(((await rollback(clean.d, clean.guild, 'zzzz', 'a')) as any).ok, false);
});

test('servers are isolated: runs, history and settings never cross', async () => {
  const a = world(), b = world(); b.guild.id = 'g2'; await (startRun(a.d, a.guild, 'a', 'general', undefined, { wait: nowait }) as any).done;
  assert.equal(historyOf(a.store, 'g1').length, 1); assert.equal(historyOf(a.store, 'g2').length, 0); assert.equal(runOf(a.store, 'g2', historyOf(a.store, 'g1')[0].id), null);
  const shared = world(); const other: any = { ...shared.guild, id: 'g2' }; await (startRun(shared.d, shared.guild, 'a', 'general', undefined, { wait: nowait }) as any).done;
  assert.equal(shared.store.get('cfg:logs', 'g2'), undefined); assert.equal(hasMap(shared.store, 'g2').logs, false); assert.equal(hasMap(shared.store, 'g1').logs, true); assert.ok(other);
});

test('binds restore the previous value only when nothing changed since', () => {
  const s = new Store(null); const ids = { 'events.channel': 'c9' };
  s.set('cfg:events', 'g', { remind: [5], next: 7 }); const r: any = applyBind(s, 'g', 'events', ids); assert.equal(r.after.ch, 'c9'); assert.equal(r.after.next, 7); assert.equal(revertBind(s, 'g', 'events', r), 'reverted'); assert.deepEqual(s.get('cfg:events', 'g'), { remind: [5], next: 7 });
  const r2: any = applyBind(s, 'g', 'events', ids); s.set('cfg:events', 'g', { ...r2.after, remind: [1] }); assert.equal(revertBind(s, 'g', 'events', r2), 'changed');
  assert.ok('skipped' in applyBind(s, 'g', 'events', ids), 'already configured'); assert.ok('skipped' in applyBind(new Store(null), 'g', 'logs', {}), 'no channel yet');
});

test('anti-nuke bind arms it when unset and never overrides an explicit choice', () => {
  const w = world(); const r = applyBind(w.store, 'g1', 'antinuke', {}); assert.ok('after' in r); assert.equal(w.store.get('cfg:security', 'g1').on, true);
  const off = world(); off.store.set('cfg:security', 'g1', { on: false }); assert.ok('skipped' in applyBind(off.store, 'g1', 'antinuke', {})); assert.equal(off.store.get('cfg:security', 'g1').on, false);
});
