import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits as P } from 'discord.js';
import { ACTION_SPECS, evalCond, execute, health, neutralise, nextRun, render, TEMPLATES, triggerMatches, validateDef, type Ctx, type Def, type Step } from '../src/modules/automation/engine.ts';
import { act, checkRefs, history, list, save, test as dryTest } from '../src/web/automation.ts';
import { histOf, pendingJob, record, wfOf } from '../src/modules/automation/index.ts';
import { Store } from '../src/storage/store.ts';

const ID = (n: number) => String(100000000000000000n + BigInt(n)); // BigInt: Numbers lose precision at this size
const ctx = (over: Partial<Ctx> = {}): Ctx => ({ server: { id: '1', name: 'Srv', members: 200 }, user: { id: ID(1), name: 'sam', ageDays: 3, roles: [ID(50)] }, channel: { id: ID(9), name: 'general' }, message: { id: ID(7), content: 'Join discord.gg/abc now' }, now: 0, prev: null, ...over });
const step = (type: any, p: any): Step => ({ kind: 'action', id: 'x', type, p });
const def = (steps: Step[], trigger: any = { type: 'message_create' }, vars = {}): Def => ({ trigger, steps, vars });

test('variables are plain substitution; untrusted values cannot ping or inject', () => {
  const c = ctx({ user: { id: ID(1), name: '@everyone <@123456789012345678>', ageDays: 1, roles: [] } });
  const out = render('hi {{user.name}} / {{user.mention}} / {{nope}} / {{ message.content }}', c);
  assert.ok(!/@everyone/.test(out) && !out.includes('<@123456789012345678>'));
  assert.ok(out.includes(`<@${ID(1)}>`)); assert.ok(out.includes(' /  / ')); // unknown variable renders empty
  assert.equal(render('{{var.x}}', c, { x: '@here' }).includes('@here'), false);
  assert.equal(neutralise('a'.repeat(500), 300).length, 300);
});
test('conditions: AND/OR/nesting, missing data is false, previous-action results', () => {
  const c = ctx();
  assert.equal(evalCond({ op: 'and', items: [{ t: 'contains', words: 'discord.gg' }, { t: 'account_age_lt', days: 7 }] }, c), true);
  assert.equal(evalCond({ op: 'and', items: [{ t: 'contains', words: 'discord.gg' }, { t: 'has_role', roleId: ID(99) }] }, c), false);
  assert.equal(evalCond({ op: 'or', items: [{ t: 'has_role', roleId: ID(99) }, { op: 'and', items: [{ t: 'channel_is', channelId: ID(9) }, { t: 'no_role', roleId: ID(99) }] }] }, c), true);
  assert.equal(evalCond({ op: 'and', items: [] }, c), false);
  assert.equal(evalCond({ t: 'ticket_priority', priority: 'high' }, c), false); // no ticket in this context
  assert.equal(evalCond({ t: 'members_multiple_of', n: 100 }, c), true);
  assert.equal(evalCond({ t: 'prev_failed' }, { ...c, prev: false }), true); assert.equal(evalCond({ t: 'prev_ok' }, c), false);
});
test('validation: data availability, limits, ids, variables and depth', () => {
  assert.equal(validateDef(def([step('send_message', { channelId: ID(9), content: 'hi {{user.name}}' })])), null);
  assert.match(validateDef(def([step('send_dm', { content: 'x' })], { type: 'message_delete' }))!, /needs a user/);
  assert.match(validateDef(def([step('send_message', { channelId: ID(9), content: '{{ticket.id}}' })]))!, /not available/);
  assert.match(validateDef(def([step('send_message', { channelId: 'abc', content: 'x' })]))!, /pick a channel/);
  assert.match(validateDef(def([step('send_message', { channelId: ID(9), content: '{{var.zzz}}' })]))!, /unknown custom variable/);
  assert.match(validateDef(def([step('timeout', { minutes: 99999 })]))!, /Minutes/);
  assert.match(validateDef(def(Array.from({ length: 26 }, () => step('delete_message', {}))))!, /at most 25/);
  assert.match(validateDef(def([step('add_role', { roleId: ID(5) })], { type: 'role_added' }))!, /role this trigger watches/);
  let inner: Step = { kind: 'if', id: 'a', cond: { op: 'and', items: [{ t: 'prev_ok' }] }, then: [], else: [] };
  for (let i = 0; i < 4; i++) inner = { kind: 'if', id: 'b', cond: { op: 'and', items: [{ t: 'prev_ok' }] }, then: [inner], else: [] };
  assert.match(validateDef(def([inner]))!, /nested/);
  assert.match(validateDef(def([], { type: 'schedule', schedule: { kind: 'interval', minutes: 1 } }))!, /5 minutes/);
});
test('every template is valid once its channels and roles are picked', () => {
  for (const t of TEMPLATES) {
    const d = t.def(), fill = (steps: Step[]) => steps.forEach((s) => { if (s.kind === 'if') { fill(s.then); fill(s.else); } else for (const f of ACTION_SPECS[s.type].fields) if ((f.kind === 'channel' || f.kind === 'role') && f.req) s.p[f.k] = ID(3); else if (f.kind === 'role') delete s.p[f.k]; });
    fill(d.steps); assert.equal(validateDef(d), null, t.id);
  }
});
test('trigger filters', () => {
  assert.equal(triggerMatches({ type: 'message_create', channelId: ID(9) }, { type: 'message_create', channelId: ID(9) }), true);
  assert.equal(triggerMatches({ type: 'message_create', channelId: ID(9) }, { type: 'message_create', channelId: ID(8) }), false);
  assert.equal(triggerMatches({ type: 'role_added', roleId: ID(5) }, { type: 'role_added', roleId: ID(6) }), false);
  assert.equal(triggerMatches({ type: 'reaction_add', emoji: '✅' }, { type: 'reaction_add', emoji: '✅' }), true);
  assert.equal(triggerMatches({ type: 'member_join' }, { type: 'member_leave' }), false);
});
test('schedules: daily and weekly respect the time zone and DST; once and interval', () => {
  const t = (s: string) => Date.parse(s);
  assert.equal(nextRun({ kind: 'daily', time: '09:00', tz: 'UTC' }, t('2026-01-10T08:00:00Z')), t('2026-01-10T09:00:00Z'));
  assert.equal(nextRun({ kind: 'daily', time: '09:00', tz: 'UTC' }, t('2026-01-10T09:00:00Z')), t('2026-01-11T09:00:00Z'));
  assert.equal(nextRun({ kind: 'daily', time: '09:00', tz: 'America/New_York' }, t('2026-01-10T00:00:00Z')), t('2026-01-10T14:00:00Z')); // EST
  assert.equal(nextRun({ kind: 'daily', time: '09:00', tz: 'America/New_York' }, t('2026-07-10T00:00:00Z')), t('2026-07-10T13:00:00Z')); // EDT
  assert.equal(nextRun({ kind: 'weekly', dow: 1, time: '10:30', tz: 'UTC' }, t('2026-01-10T00:00:00Z')), t('2026-01-12T10:30:00Z')); // Saturday → Monday
  assert.equal(nextRun({ kind: 'once', at: 5 }, 10), null); assert.equal(nextRun({ kind: 'once', at: 20 }, 10), 20); assert.equal(nextRun({ kind: 'interval', minutes: 10 }, 0), 600_000);
});
test('runner: failures do not stop the run, branches can react, action cap holds, never throws', async () => {
  const calls: string[] = [];
  const d = def([step('send_message', { channelId: ID(1), content: 'a' }), { kind: 'if', id: 'i', cond: { op: 'and', items: [{ t: 'prev_failed' }] }, then: [step('notify_staff', { channelId: ID(2), content: 'it failed' })], else: [step('delete_message', {})] }]);
  const r = await execute(d, ctx(), async (a) => { calls.push(a.type); if (a.type === 'send_message') throw new Error('no permission'); return 'ok'; });
  assert.equal(r.ok, false); assert.deepEqual(calls, ['send_message', 'notify_staff']); assert.equal(r.steps[0].err, 'no permission'); assert.equal(r.steps[2].ok, true);
  const many = def(Array.from({ length: 25 }, () => step('delete_message', {}))), n = { c: 0 };
  assert.equal((await execute(many, ctx(), async () => (n.c++, 'x'))).ok, true); assert.equal(n.c, 25);
});
test('health reflects only recent real runs', () => {
  assert.equal(health([]), 'idle'); assert.equal(health([{ ok: true, dry: true }]), 'idle');
  assert.equal(health(Array.from({ length: 20 }, () => ({ ok: true }))), 'healthy');
  assert.equal(health([...Array.from({ length: 4 }, () => ({ ok: false })), ...Array.from({ length: 16 }, () => ({ ok: true }))]), 'degraded');
  assert.equal(health(Array.from({ length: 20 }, () => ({ ok: false }))), 'failing');
});

// ── dashboard layer with a fake guild ──────────────────────────────────────────
const role = (id: string, position: number, perms = 0n, managed = false) => ({ id, name: `r${position}`, position, managed, permissions: { bitfield: perms } });
function world(editorTop = 10) {
  const roles = new Map([[ID(50), role(ID(50), 3)], [ID(51), role(ID(51), 20)], [ID(52), role(ID(52), 2, P.BanMembers)]]);
  const chan = { id: ID(9), name: 'general', type: 0, isSendable: () => true, permissionsFor: () => ({ has: () => true }) };
  const me = { id: ID(777), roles: { highest: { position: 15 } } };
  const g: any = { id: '1', name: 'Srv', ownerId: ID(900), memberCount: 200, roles: { cache: roles }, channels: { cache: new Map([[ID(9), chan]]) }, members: { me, cache: new Map() } };
  const m: any = { id: ID(2), user: { username: 'ed', createdTimestamp: 0 }, roles: { highest: { position: editorTop }, cache: new Map() }, permissions: { has: (p: bigint) => p === P.ManageGuild } };
  return { g, m, d: { store: new Store(null), client: {} as any } };
}
const addRoleDef = (roleId: string): Def => ({ trigger: { type: 'member_join' }, vars: {}, steps: [step('add_role', { roleId })] });

test('editors cannot grant roles above them, dangerous roles, or actions they lack permission for', () => {
  const { g, m, d } = world();
  assert.equal(checkRefs(g, m, addRoleDef(ID(50))), null);
  assert.match(checkRefs(g, m, addRoleDef(ID(51)))!, /above your highest/);
  assert.match(checkRefs(g, m, addRoleDef(ID(52)))!, /dangerous/);
  assert.match(checkRefs(g, m, addRoleDef(ID(404)))!, /no longer exists/);
  assert.match(checkRefs(g, m, { trigger: { type: 'member_join' }, vars: {}, steps: [step('timeout', { minutes: 5 })] })!, /Timeout Members/);
  assert.match(checkRefs(g, m, { trigger: { type: 'message_create' }, vars: {}, steps: [step('delete_message', {})] })!, /Manage Messages/);
  assert.match(checkRefs(g, m, { trigger: { type: 'member_join' }, vars: {}, steps: [step('send_message', { channelId: ID(404), content: 'x' })] })!, /no longer exists/);
});
test('save creates a draft only; publish goes live and schedules exactly one job; pause removes it', async () => {
  const { g, m, d } = world();
  const sched: Def = { trigger: { type: 'schedule', schedule: { kind: 'interval', minutes: 30 } }, vars: {}, steps: [step('send_message', { channelId: ID(9), content: 'tick' })] };
  const r: any = save(d, g, m, { name: 'Ticker', def: sched }); assert.equal(r.ok, true);
  let w = wfOf(d.store, '1', r.data.id)!; assert.equal(w.status, 'draft'); assert.equal(w.live, undefined); assert.equal(pendingJob(d.store, w.id), undefined);
  assert.equal((save(d, g, m, { name: 'ticker', def: sched }) as any).ok, false); // duplicate name
  assert.equal((save(d, g, m, { name: '', def: sched }) as any).ok, false);
  assert.equal((act(d, g, m, w.id, 'publish') as any).ok, true); act(d, g, m, w.id, 'publish');
  w = wfOf(d.store, '1', w.id)!; assert.equal(w.status, 'active'); assert.equal(w.version, 2);
  assert.equal(d.store.entries('jobs').filter(([, j]: any) => j.data?.id === w.id).length, 1); // double publish never doubles jobs
  act(d, g, m, w.id, 'pause'); assert.equal(wfOf(d.store, '1', w.id)!.status, 'paused'); assert.equal(pendingJob(d.store, w.id), undefined);
  assert.equal((act(d, g, m, w.id, 'resume') as any).ok, true); assert.ok(pendingJob(d.store, w.id));
  const l = list(d, g); assert.equal(l.items[0].status, 'active'); assert.equal(l.items[0].dirty, false);
  const dup: any = act(d, g, m, w.id, 'duplicate'); assert.equal(wfOf(d.store, '1', dup.data.id)!.name, 'Ticker (copy)');
  act(d, g, m, w.id, 'delete'); assert.equal(wfOf(d.store, '1', w.id), undefined); assert.equal(pendingJob(d.store, w.id), undefined);
});
test('dry run evaluates and checks but never sends or records', async () => {
  const { g, m, d } = world(); let sent = 0; (g.channels.cache.get(ID(9)) as any).send = async () => { sent++; };
  const df: Def = { trigger: { type: 'message_create' }, vars: { who: 'friend' }, steps: [{ kind: 'if', id: 'i', cond: { op: 'and', items: [{ t: 'contains', words: 'hello' }] }, then: [step('send_message', { channelId: ID(9), content: 'hi {{var.who}}' })], else: [] }] };
  const id = (save(d, g, m, { name: 'T', def: df }) as any).data.id;
  const hit: any = await dryTest(d, g, m, id, { sample: 'hello there' }); assert.equal(hit.ok, true); assert.match(hit.data.steps[1].detail, /Would post in #general: hi friend/);
  const miss: any = await dryTest(d, g, m, id, { sample: 'nothing' }); assert.equal(miss.data.steps.length, 1);
  assert.equal(sent, 0); assert.equal(histOf(d.store, '1').length, 0);
});
test('history filters and paginates; retry only for recorded failures', () => {
  const { g, d } = world();
  for (let i = 0; i < 30; i++) record(d.store, '1', { id: `r${i}`, wf: 'wA', name: 'A', trigger: 'member_join', ts: i, ms: 5, ok: i % 3 !== 0, steps: [] });
  assert.equal(history(d, g, {}).total, 30); assert.equal(history(d, g, {}).items.length, 25); assert.equal(history(d, g, { status: 'failed' }).total, 10); assert.equal(history(d, g, { page: 2 }).items.length, 5);
  assert.equal(history(d, g, { wf: 'nope' }).total, 0); assert.equal(history(d, g, { status: 'failed' }).items.every((r: any) => !r.ok), true);
});

import { launch } from '../src/modules/automation/index.ts';
import { Limiter } from '../src/core/limiter.ts';
test('launch: runs once per event key, records the run, and throttles floods', async () => {
  const { g, d } = world(), deps: any = { store: d.store, client: d.client, limiter: new Limiter() };
  const w: any = { id: 'wX', gid: '1', name: 'Warn', status: 'active', version: 1 }, df: Def = { trigger: { type: 'member_join' }, vars: {}, steps: [step('create_case', { type: 'note', reason: 'joined {{user.name}}' })] };
  const first = await launch(deps, g, w, df, ctx(), 'evt-1'); assert.equal(first?.ok, true); assert.equal(await launch(deps, g, w, df, ctx(), 'evt-1'), null); // same Discord event delivered twice
  assert.equal(d.store.entries('cases', '1:').length, 1); assert.equal(d.store.get('cases', '1:1').reason, 'joined sam');
  let throttled = 0; for (let i = 0; i < 60; i++) { const r = await launch(deps, g, w, df, ctx(), `flood-${i}`); if (r && !r.ok && /Rate limit/.test(r.err ?? '')) throttled++; }
  assert.equal(throttled, 1); // one note per minute, not one per skipped run
  assert.ok(d.store.entries('cases', '1:').length <= 30); assert.ok(histOf(d.store, '1').length <= 31);
});
