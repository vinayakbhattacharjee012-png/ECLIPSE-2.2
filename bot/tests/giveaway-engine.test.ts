// ECLIPSE Giveaway Engine 3.0: lifecycle, entry rules, draws, claims, scheduling, recovery and migration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Limiter } from '../src/core/limiter.ts';
import { schedule } from '../src/core/scheduler.ts';
import * as eng from '../src/modules/giveaways/engine.ts';
import { H, component, jobs } from '../src/modules/giveaways/index.ts';
import { migrateAll } from '../src/modules/giveaways/migrate.ts';
import { LIMITS, blank, canMove, move, type Giveaway } from '../src/modules/giveaways/model.ts';
import { claimOf, claimsOf, enter, entriesOf, getG, leave, listG, resolveId, saveG, settingsOf, saveSettings, trail } from '../src/modules/giveaways/repo.ts';
import { qualifies, tickets, type Facts } from '../src/modules/giveaways/rules.ts';
import { analytics, exportCsv, leaderboard, overview } from '../src/modules/giveaways/stats.ts';
import { applyEdit, applyRules, build, parseWhen } from '../src/modules/giveaways/validate.ts';
import { card } from '../src/modules/giveaways/view.ts';
import { conduct, digestOf, drawWinners } from '../src/modules/giveaways/winners.ts';
import { saveWallet, wallet } from '../src/modules/util.ts';
import { Store } from '../src/storage/store.ts';
import { createGiveaway, endGiveaway, giveawayAction, giveawayStats, listGiveaways, participants } from '../src/web/modules.ts';

const R = (n: number) => String(100000000000000000n + BigInt(n)); // snowflake-sized role/user ids
const HOUR = 3_600_000, NOW = Date.parse('2026-12-02T12:00:00Z');

/** A fake Discord: one guild, one channel, members you add, and a record of everything the bot sent or edited. */
function world(memberCount = 100) {
  const store = new Store(null), sent: any[] = [], edits: any[] = [], msgs = new Map<string, any>(), members = new Map<string, any>(); let seq = 0, canPost = true;
  const ch: any = { id: 'c1', guildId: 'g1', isSendable: () => canPost, permissionsFor: () => ({ has: () => true }),
    send: async (p: any) => { const m = { id: R(1000 + ++seq), edit: async (e: any) => void edits.push(e) }; msgs.set(m.id, m); sent.push(p); return m; },
    messages: { fetch: async (id: string) => { const m = msgs.get(id); if (!m) throw new Error('Unknown Message'); return m; } } };
  const guild: any = { id: 'g1', get client() { return client; }, name: 'G', ownerId: 'owner', memberCount, roles: { cache: new Map() }, members: { me: { id: 'bot' }, cache: members, fetch: async (o: any) => { const out = new Map(); for (const id of o.user) if (members.has(id)) out.set(id, members.get(id)); return out; } }, channels: { cache: new Map([['c1', ch]]) } };
  const client: any = { user: { id: 'bot' }, guilds: { cache: new Map([['g1', guild]]) }, channels: { cache: new Map([['c1', ch]]), fetch: async () => null }, users: { cache: new Map(), fetch: async () => ({ send: async () => ({}) }) } };
  const d: any = { store, client, limiter: new Limiter() };
  const join = (id: string, roles: string[] = [], over: any = {}) => { members.set(id, { id, user: { createdTimestamp: NOW - 400 * 86_400_000 }, joinedTimestamp: NOW - 60 * 86_400_000, roles: { cache: new Map(roles.map((r) => [r, {}])) }, ...over }); return id; };
  return { store, d, guild, ch, client, sent, edits, members, join, post: (v: boolean) => { canPost = v; } };
}
const facts = (uid: string, over: Partial<Facts> = {}): Facts => ({ uid, roles: new Set(), accountDays: 400, serverDays: 60, level: 0, coins: 0, invites: 0, msgs: 0, weekMsgs: 0, now: Date.now(), ...over });
const live = async (w: ReturnType<typeof world>, input: any = {}) => { const r = await eng.create(w.d, w.guild, 'host', { prize: 'Nitro', durationMs: HOUR, channelId: 'c1', ...input }, 'publish'); assert.ok(r.ok, (r as any).error); return r.g; };

// ── lifecycle ────────────────────────────────────────────────────────────────
test('lifecycle: only the allowed moves work, and a finished or cancelled giveaway cannot be resurrected', () => {
  assert.ok(canMove('draft', 'scheduled') && canMove('active', 'paused') && canMove('paused', 'active') && canMove('drawing', 'pending_verification') && canMove('completed', 'drawing'));
  assert.ok(!canMove('active', 'completed') && !canMove('completed', 'active') && !canMove('cancelled', 'active') && !canMove('ending', 'cancelled') && !canMove('draft', 'completed'));
  const g = blank({ id: 'a', gid: 'g1', prize: 'p', host: 'h', ch: 'c' });
  assert.throws(() => move(g, 'completed'), /Invalid giveaway transition: draft → completed/);
  move(g, 'starting'); move(g, 'failed'); assert.equal(g.failedFrom, 'starting'); move(g, 'starting'); move(g, 'active'); assert.equal(g.status, 'active');
});

test('ending twice does not complete twice: the second call is refused and nothing is announced again', async () => {
  const w = world(), g = await live(w); w.join('u1'); enter(w.store, g.id, facts('u1'));
  const [a, b] = await Promise.all([eng.end(w.d, g.id, 'staff'), eng.end(w.d, g.id, 'staff')]);
  assert.equal([a, b].filter((r) => r.ok).length, 1, 'exactly one completion'); assert.match((a.ok ? b : a as any).error, /cannot be ended/);
  assert.equal(getG(w.store, g.id)!.draws.length, 1); assert.equal(w.sent.filter((p) => JSON.stringify(p).includes('Winners announced')).length, 1);
});

// ── validation ───────────────────────────────────────────────────────────────
test('creation validates every type and its limits', () => {
  const ok = (i: any, memberCount = 100) => build({ prize: 'P', durationMs: HOUR, ...i }, { id: 'x', gid: 'g1', actor: 'h', ch: 'c', now: NOW, memberCount });
  assert.ok('g' in ok({}));
  for (const [i, re] of [[{ prize: '' }, /needs a prize/], [{ durationMs: 5 }, /Invalid duration/], [{ winners: 21 }, /Winners must be 1 to 20/], [{ kind: 'nope' }, /Unknown type/], [{ kind: 'multi' }, /at least 2 winners/], [{ kind: 'role' }, /required role/], [{ kind: 'invite' }, /min_invites/],
    [{ kind: 'activity' }, /message requirement/], [{ kind: 'custom' }, /at least one requirement/], [{ kind: 'sponsored' }, /needs a sponsor/], [{ kind: 'scheduled' }, /start time/], [{ kind: 'recurring' }, /repeat interval/], [{ kind: 'recurring', repeatEveryMs: 2 * HOUR, durationMs: 5 * HOUR }, /at least as long/],
    [{ kind: 'milestone', milestoneMembers: 50 }, /already has 100 members/], [{ imageUrl: 'http://x.com/a.png' }, /Invalid image/], [{ accent: 'zzz' }, /Invalid color/], [{ startAt: NOW + 1000 }, /in the future/], [{ role: 'x' }, /role is invalid/], [{ repeatEveryMs: HOUR }, /Only the recurring type/]] as [any, RegExp][]) assert.match((ok(i) as any).error, re, JSON.stringify(i));
  assert.ok('g' in ok({ kind: 'multi', winners: 3 }) && 'g' in ok({ kind: 'role', role: R(1) }) && 'g' in ok({ kind: 'invite', minInvites: 3 }) && 'g' in ok({ kind: 'milestone', milestoneMembers: 500 }) && 'g' in ok({ kind: 'scheduled', startAt: NOW + HOUR }) && 'g' in ok({ kind: 'recurring', repeatEveryMs: 2 * HOUR }));
  assert.match((ok({ reqs: Array.from({ length: 13 }, () => ({ t: 'level', n: 1 })) }) as any).error, /Too many rules/);
  assert.equal(parseWhen('2h', NOW), NOW + 2 * HOUR); assert.equal(parseWhen('2026-12-24 18:00', NOW), Date.UTC(2026, 11, 24, 18)); assert.equal(parseWhen('soon', NOW), null);
});

test('edits keep the duration math right and refuse what would be unfair', () => {
  const g = blank({ id: 'a', gid: 'g1', prize: 'p', host: 'h', ch: 'c' }, NOW); Object.assign(g, { status: 'active', endAt: NOW + HOUR, count: 5 });
  assert.equal(applyEdit(g, { addMs: HOUR }, NOW), null); assert.equal(g.endAt, NOW + 2 * HOUR);
  assert.match(applyEdit(g, { maxEntries: 3 }, NOW)!, /below the 5 members/); assert.match(applyEdit(g, { winners: 0 }, NOW)!, /Winners/); assert.match(applyEdit(g, { durationMs: 1 }, NOW)!, /Invalid duration/);
  assert.match(applyRules(g, { minLevel: 5 })!, /draft or scheduled/, 'rules are frozen once entries are open');
  g.status = 'draft'; assert.equal(applyRules(g, { minLevel: 5, minInvites: 2, bonusRole: R(2), bonusN: 3 }), null); assert.equal(g.reqs.length, 1); assert.equal(g.activity.reqs.length, 1); assert.equal(g.bonuses.length, 1);
  assert.equal(applyRules(g, { minLevel: 0 }), null); assert.equal(g.reqs.length, 0, '0 removes a rule');
});

// ── entry rules ──────────────────────────────────────────────────────────────
test('requirements: roles, exclusions that bypass cannot lift, activity any/all, and clear reasons', () => {
  const g = blank({ id: 'a', gid: 'g1', prize: 'p', host: 'h', ch: 'c' });
  g.reqs = [{ t: 'role', role: R(1) }, { t: 'no_role', role: R(9) }, { t: 'acct_days', n: 30 }]; g.bypassRoles = [R(5)];
  const bad: any = qualifies(g, facts('u', { accountDays: 3 })); assert.equal(bad.ok, false); assert.equal(bad.reasons.length, 2);
  assert.equal(qualifies(g, facts('u', { roles: new Set([R(1)]) })).ok, true);
  assert.equal(qualifies(g, facts('u', { roles: new Set([R(5)]), accountDays: 1 })).ok, true, 'bypass skips the checks');
  assert.equal(qualifies(g, facts('u', { roles: new Set([R(5), R(9)]) })).ok, false, 'an excluded role is never bypassed');
  g.reqs = []; g.activity = { mode: 'any', reqs: [{ t: 'invites', n: 5 }, { t: 'msgs', n: 100 }] };
  assert.equal(qualifies(g, facts('u', { msgs: 100 })).ok, true); assert.match((qualifies(g, facts('u')) as any).reasons[0], /One of/);
  g.activity.mode = 'all'; assert.equal(qualifies(g, facts('u', { msgs: 100 })).ok, false);
});

test('tickets: base, role, verified, activity blocks, event window, and the hard cap, each with a breakdown', () => {
  const g = blank({ id: 'a', gid: 'g1', prize: 'p', host: 'h', ch: 'c' });
  g.bonuses = [{ t: 'role', role: R(1), n: 2 }, { t: 'verified', n: 1 }, { t: 'invites', per: 5 }, { t: 'event', n: 3, from: NOW - 1000, to: NOW + 1000 }];
  const t = tickets(g, facts('u', { roles: new Set([R(1), 'ver']), verifiedRole: 'ver', invites: 12, now: NOW }));
  assert.equal(t.weight, 1 + 2 + 1 + 2 + 3); assert.ok(t.lines[0].includes('base') && t.lines.length === 5);
  assert.equal(tickets(g, facts('u', { now: NOW + 5000 })).weight, 1, 'outside the event window nothing applies');
  g.bonuses = Array.from({ length: 8 }, () => ({ t: 'role', role: R(1), n: 10 }) as any); assert.equal(tickets(g, facts('u', { roles: new Set([R(1)]) })).weight, LIMITS.weightCap);
});

test('entry: one row per member, so repeated and simultaneous clicks cannot inflate anything', async () => {
  const w = world(), g = await live(w, { maxEntries: 3 });
  assert.equal(enter(w.store, g.id, facts('u1')).ok, true);
  const again: any = enter(w.store, g.id, facts('u1')); assert.equal(again.ok, false); assert.equal(again.kind, 'dup');
  const burst = await Promise.all(Array.from({ length: 50 }, () => Promise.resolve().then(() => enter(w.store, g.id, facts('u2')))));
  assert.equal(burst.filter((r) => r.ok).length, 1); assert.equal(entriesOf(w.store, g.id).length, 2); assert.equal(getG(w.store, g.id)!.count, 2);
  const many = await Promise.all(Array.from({ length: 10 }, (_, i) => Promise.resolve().then(() => enter(w.store, g.id, facts(`n${i}`)))));
  assert.equal(many.filter((r) => r.ok).length, 1, 'only one seat was left under the cap'); assert.equal(getG(w.store, g.id)!.count, 3);
  assert.match((enter(w.store, g.id, facts('late')) as any).reason, /full/);
});

test('entry refuses closed, paused, ended and unqualified members; coin tickets are charged once and refunded on leave', async () => {
  const w = world(), g = await live(w, { entryCost: 50, role: R(1) });
  assert.match((enter(w.store, g.id, facts('u1')) as any).reason, /Requirements not met/);
  const f = facts('u1', { roles: new Set([R(1)]) }); assert.match((enter(w.store, g.id, f) as any).reason, /Entry costs \*\*50\*\*/);
  saveWallet(w.store, 'g1', 'u1', { coins: 80, lastDaily: 0, lastWork: 0, xp: 0, msgTs: 0, items: {} });
  const r: any = enter(w.store, g.id, f); assert.equal(r.ok, true); assert.equal(wallet(w.store, 'g1', 'u1').coins, 30); assert.equal(r.entry.paid, 50);
  assert.equal(enter(w.store, g.id, f).ok, false); assert.equal(wallet(w.store, 'g1', 'u1').coins, 30, 'no double charge');
  assert.ok(leave(w.store, g.id, 'u1')); assert.equal(wallet(w.store, 'g1', 'u1').coins, 80); assert.equal(getG(w.store, g.id)!.count, 0);
  await eng.setPaused(w.d, g.id, true, 'staff'); assert.match((enter(w.store, g.id, f) as any).reason, /paused/);
  await eng.setPaused(w.d, g.id, false, 'staff'); assert.equal(enter(w.store, g.id, { ...f, now: Date.now() + 2 * HOUR }).ok, false, 'after the end time');
});

// ── winners ──────────────────────────────────────────────────────────────────
test('draw: secure, unique, weighted, and a reroll never repeats a previous winner', () => {
  const real = Math.random; Math.random = () => { throw new Error('Math.random must not pick winners'); };
  try {
    assert.equal(new Set(drawWinners(['a', 'b', 'c', 'a'], 5)).size, 3); assert.deepEqual(drawWinners([], 3), []);
    let wins = 0; for (let i = 0; i < 4000; i++) if (drawWinners({ a: 1, b: 9 }, 1)[0] === 'b') wins++; assert.ok(wins > 3400 && wins < 3800, `b won ${wins}/4000`);
  } finally { Math.random = real; }
  assert.deepEqual(drawWinners({ a: 5, b: 1 }, 2, () => 0, ['a']), ['b'], 'excluded winners are never picked, even if that means fewer winners');
  const rec = conduct({ a: 1, b: 3 }, { n: 1, requested: 1, kind: 'initial', exclude: [], dropped: 2, by: 'x' });
  assert.equal(rec.eligible, 2); assert.equal(rec.weight, 4); assert.equal(rec.method, 'secure-weighted'); assert.equal(rec.dropped, 2); assert.equal(rec.digest, digestOf({ b: 3, a: 1 }));
  assert.notEqual(digestOf({ a: 1 }), digestOf({ a: 2 }));
});

test('end → draw: valid entrants only, members who left or stopped qualifying are dropped, and the draw is recorded', async () => {
  const w = world(), g = await live(w, { winners: 2, minInvites: 3, revalidate: true });
  w.store.set('invstats', 'g1', { keep1: { j: 5, l: 0 }, keep2: { j: 4, l: 0 }, short: { j: 5, l: 0 } });
  for (const u of ['keep1', 'keep2', 'short']) { w.join(u); enter(w.store, g.id, facts(u, { invites: 5 })); }
  enter(w.store, g.id, facts('gone', { invites: 5 })); w.store.set('invstats', 'g1', { keep1: { j: 5, l: 0 }, keep2: { j: 4, l: 0 }, short: { j: 1, l: 0 } });
  const r: any = await eng.end(w.d, g.id, 'staff'); assert.ok(r.ok);
  const f = getG(w.store, g.id)!; assert.equal(f.status, 'completed'); assert.deepEqual([...f.won].sort(), ['keep1', 'keep2']);
  assert.equal(f.count, 2, 'valid entries only'); assert.equal(f.draws[0].dropped, 2); assert.equal(f.draws[0].eligible, 2);
  assert.ok(trail(w.store, g.id).some((x) => x.act === 'drawn')); assert.ok(w.sent.some((p) => JSON.stringify(p).includes('Winners announced')));
});

test('reroll excludes everyone drawn before; disqualify draws a fresh replacement', async () => {
  const w = world(), g = await live(w, { winners: 1 });
  for (let i = 0; i < 4; i++) { w.join(`u${i}`); enter(w.store, g.id, facts(`u${i}`)); }
  await eng.end(w.d, g.id, 'staff'); const first = getG(w.store, g.id)!.won[0];
  const r: any = await eng.reroll(w.d, g.id, 'staff'); assert.ok(r.ok); const second = getG(w.store, g.id)!.won[0]; assert.notEqual(second, first);
  const dq: any = await eng.disqualify(w.d, g.id, second, 'staff', true); assert.ok(dq.ok);
  const now = getG(w.store, g.id)!; assert.ok(!now.won.includes(second) && !now.won.includes(first) && now.won.length === 1); assert.ok(now.dq.includes(second));
  assert.equal(now.draws.map((x) => x.kind).join(','), 'initial,reroll,replace'); assert.equal(now.status, 'completed');
  const none: any = await eng.reroll(w.d, g.id, 'staff', 10); assert.ok(none.ok); assert.ok(getG(w.store, g.id)!.won.length <= 2, 'only never-drawn members remain');
  assert.match(((await eng.reroll(w.d, 'zzzzzz', 'staff')) as any).error, /not found/);
});

// ── winner verification ──────────────────────────────────────────────────────
test('claims: winners confirm, staff approve or reject, rejected claims trigger a replacement, expiry escalates', async () => {
  const w = world(), g = await live(w, { winners: 2, claimHours: 1, claimReview: true });
  for (let i = 0; i < 6; i++) { w.join(`u${i}`); enter(w.store, g.id, facts(`u${i}`)); }
  await eng.end(w.d, g.id, 'staff'); let cur = getG(w.store, g.id)!; assert.equal(cur.status, 'pending_verification'); assert.equal(claimsOf(w.store, g.id).length, 2);
  const [a, b] = cur.won; const outsider = ['u0', 'u1', 'u2', 'u3', 'u4', 'u5'].find((u) => !cur.won.includes(u))!;
  assert.match(((await eng.claimPrize(w.d, g.id, outsider)) as any).error, /Only the winners/);
  const c: any = await eng.claimPrize(w.d, g.id, a); assert.ok(c.ok && c.needsReview); assert.equal(claimOf(w.store, g.id, a)!.status, 'confirmed');
  assert.match(((await eng.claimPrize(w.d, g.id, a)) as any).error, /already claimed/);
  assert.ok((await eng.reviewClaim(w.d, g.id, a, true, 'staff')).ok); assert.equal(claimOf(w.store, g.id, a)!.status, 'approved');
  assert.equal(getG(w.store, g.id)!.status, 'pending_verification', 'still waiting for the other winner');
  const rej: any = await eng.reviewClaim(w.d, g.id, b, false, 'staff'); assert.ok(rej.ok); cur = getG(w.store, g.id)!;
  assert.ok(!cur.won.includes(b) && cur.dq.includes(b) && cur.won.length === 2, 'replaced'); const repl = cur.won.find((x) => x !== a)!; assert.equal(claimOf(w.store, g.id, repl)!.status, 'pending');
  await eng.tick(w.d, g.id, Date.now() + 2 * HOUR); assert.equal(claimOf(w.store, g.id, repl)!.status, 'expired'); assert.equal(getG(w.store, g.id)!.status, 'completed', 'every claim has an outcome');
  assert.ok(w.sent.some((p) => JSON.stringify(p).includes('did not claim')), 'staff are told once');
  await eng.tick(w.d, g.id, Date.now() + 3 * HOUR); assert.equal(w.sent.filter((p) => JSON.stringify(p).includes('did not claim')).length, 1, 'no repeat escalation');
});

test('unclaimed prizes can replace themselves automatically, up to a limit', async () => {
  const w = world(), g = await live(w, { winners: 1, claimHours: 1 }); saveSettings(w.store, 'g1', { ...settingsOf(w.store, 'g1'), autoReplace: true });
  for (let i = 0; i < 8; i++) { w.join(`u${i}`); enter(w.store, g.id, facts(`u${i}`)); }
  await eng.end(w.d, g.id, 'staff'); for (let k = 1; k <= 5; k++) { await eng.tick(w.d, g.id, Date.now() + k * 2 * HOUR); }
  assert.ok(getG(w.store, g.id)!.draws.filter((x) => x.kind === 'replace').length <= 3, 'bounded automatic replacements');
});

// ── scheduling, restarts and failures ────────────────────────────────────────
test('scheduled and recurring giveaways: one persisted job each, re-arming never duplicates, the next round spawns once', async () => {
  const w = world(), r: any = await eng.create(w.d, w.guild, 'host', { prize: 'Weekly', durationMs: HOUR, channelId: 'c1', kind: 'recurring', repeatEveryMs: 2 * HOUR, repeatCount: 3, startAt: Date.now() + 10 * 60_000 }, 'publish');
  assert.ok(r.ok); const g = r.g as Giveaway; assert.equal(g.status, 'scheduled'); assert.equal(w.store.entries('jobs').length, 1);
  for (let i = 0; i < 5; i++) eng.arm(w.d, g.id); assert.equal(w.store.entries('jobs').length, 1, 'still one job');
  await eng.tick(w.d, g.id, g.startAt + 1); assert.equal(getG(w.store, g.id)!.status, 'active'); assert.ok(w.sent.length >= 1);
  w.join('u1'); enter(w.store, g.id, facts('u1')); await eng.end(w.d, g.id, 'staff');
  const rounds = () => listG(w.store, 'g1').filter((x) => x.status === 'scheduled'); assert.equal(rounds().length, 1); assert.equal(rounds()[0].repeat!.left, 2);
  await eng.recover(w.d); await eng.recover(w.d); assert.equal(rounds().length, 1, 'recovery does not spawn a second round');
  assert.equal(w.store.entries('jobs').filter(([, j]: any) => j.data.id === rounds()[0].id).length, 1);
});

test('a restart finishes what was interrupted: stuck starts, endings, overdue giveaways and swallowed announcements', async () => {
  const w = world(); w.join('u1');
  const mk = (id: string, over: Partial<Giveaway>) => saveG(w.store, { ...blank({ id, gid: 'g1', prize: id, host: 'h', ch: 'c1' }), ...over } as Giveaway);
  mk('starts', { status: 'starting', msg: R(777) }); mk('ending', { status: 'ending', endAt: Date.now() - 1000, count: 1, weight: 1 }); w.store.set('gw3e:ending', 'u1', { uid: 'u1', w: 1, ts: 1, lines: [] });
  mk('overdue', { status: 'active', msg: R(778), endAt: Date.now() - 5000 }); mk('swallowed', { status: 'completed', won: ['u1'], draws: [conduct({ u1: 1 }, { n: 1, requested: 1, kind: 'initial', exclude: [], dropped: 0, by: 'x' })], fired: {} });
  const n = await eng.recover(w.d); assert.equal(n, 4);
  assert.equal(getG(w.store, 'starts')!.status, 'active'); assert.equal(getG(w.store, 'ending')!.status, 'completed'); assert.deepEqual(getG(w.store, 'ending')!.won, ['u1']); assert.equal(getG(w.store, 'overdue')!.status, 'completed');
  assert.equal(getG(w.store, 'swallowed')!.fired.done, true); const before = w.sent.length; await eng.recover(w.d); assert.equal(w.sent.length, before, 'a second restart announces nothing twice');
});

test('a draw that dies mid-way is restored, and a failed start can be retried once the problem is fixed', async () => {
  const w = world(), g = await live(w); w.join('u1'); enter(w.store, g.id, facts('u1')); await eng.end(w.d, g.id, 'staff'); const before = getG(w.store, g.id)!.won.slice();
  const orig = w.guild.members.fetch; w.guild.members.fetch = async () => { throw new Error('gateway down'); };
  w.guild.members.cache.set('u1', w.members.get('u1')); const r: any = await eng.reroll(w.d, g.id, 'staff', 1); assert.ok(r.ok || /failed|eligible/.test(r.error)); w.guild.members.fetch = orig;
  assert.ok(['completed', 'pending_verification'].includes(getG(w.store, g.id)!.status), 'never stuck in drawing');
  w.post(false); const f = await eng.create(w.d, w.guild, 'host', { prize: 'X', durationMs: HOUR, channelId: 'c1' }, 'publish'); assert.equal(f.ok, false); assert.match((f as any).error, /cannot post/);
  w.post(true); const d1: any = await eng.create(w.d, w.guild, 'host', { prize: 'X', durationMs: HOUR, channelId: 'c1' }, 'draft'); assert.ok(d1.ok); w.post(false);
  assert.equal((await eng.publish(w.d, d1.g.id, 'host')).ok, false); assert.equal(getG(w.store, d1.g.id)!.status, 'failed'); assert.ok(getG(w.store, d1.g.id)!.error);
  w.post(true); const again = await eng.retry(w.d, d1.g.id, 'host'); assert.ok(again.ok); assert.equal(getG(w.store, d1.g.id)!.status, 'active'); assert.equal(before.length, 1);
});

test('community milestone: waits for the member target, then starts by itself', async () => {
  const w = world(90), r: any = await eng.create(w.d, w.guild, 'host', { prize: 'Party', durationMs: HOUR, channelId: 'c1', kind: 'milestone', milestoneMembers: 100 }, 'publish');
  assert.ok(r.ok); await eng.tick(w.d, r.g.id); assert.equal(getG(w.store, r.g.id)!.status, 'scheduled'); w.guild.memberCount = 100; await eng.tick(w.d, r.g.id);
  const g = getG(w.store, r.g.id)!; assert.equal(g.status, 'active'); assert.ok(g.endAt - g.startAt === HOUR);
});

test('automations fire once: upcoming notice and ending-soon reminder', async () => {
  const w = world(); saveSettings(w.store, 'g1', { ...settingsOf(w.store, 'g1'), upcomingMin: 60, soonMin: 30 });
  const r: any = await eng.create(w.d, w.guild, 'host', { prize: 'Soon', durationMs: 4 * HOUR, channelId: 'c1', startAt: Date.now() + 30 * 60_000 }, 'publish');
  await eng.tick(w.d, r.g.id); await eng.tick(w.d, r.g.id); assert.equal(w.sent.filter((p) => String(p.content).includes('Coming up')).length, 1);
  await eng.tick(w.d, r.g.id, r.g.startAt + 1); const id = r.g.id, g = getG(w.store, id)!; const before = w.sent.length;
  await eng.tick(w.d, id, g.endAt - 10 * 60_000); await eng.tick(w.d, id, g.endAt - 9 * 60_000); assert.equal(w.sent.slice(before).filter((p) => String(p.content).includes('ends')).length, 1);
});

test('live card updates are coalesced: a burst of entries costs one Discord edit', async () => {
  const w = world(), g = await live(w); const before = w.edits.length;
  for (let i = 0; i < 40; i++) eng.touch(w.d, g.id, 20); await new Promise((r) => setTimeout(r, 120)); assert.equal(w.edits.length - before, 1);
  getG(w.store, g.id)!.msg = R(31337); await eng.render(w.d, g.id); // a deleted message is not an error
});

// ── permissions and interactions ─────────────────────────────────────────────
test('only staff reach management buttons; members can only touch their own entry and claim', async () => {
  const w = world(), g = await live(w); const replies: any[] = [];
  const member: any = { id: 'u9', user: { tag: 'u#9' }, roles: { highest: { position: 1 }, cache: new Map() }, permissions: { has: () => false } };
  const i = (customId: string, extra: any = {}): any => ({ customId, guildId: 'g1', guild: w.guild, member, user: { id: 'u9', createdTimestamp: NOW - 400 * 86_400_000 }, memberPermissions: { has: () => false }, message: { id: g.msg }, channel: w.ch, reply: async (p: any) => void replies.push(p), update: async (p: any) => void replies.push(p), followUp: async (p: any) => void replies.push(p), deferUpdate: async () => {}, ...extra });
  for (const id of [`giveaways:act:end:${g.id}`, `giveaways:act:cancelok:${g.id}`, `giveaways:rv:a:${g.id}:u9`, 'giveaways:new', 'giveaways:hist:all:0']) { replies.length = 0; w.d.limiter = new Limiter(); await component!(i(id), w.d); assert.match(String(replies[0].content), /Only staff/, id); }
  assert.equal(getG(w.store, g.id)!.status, 'active', 'nothing changed');
  replies.length = 0; w.d.limiter = new Limiter(); await component!(i('giveaways:enter'), w.d); assert.equal(getG(w.store, g.id)!.count, 1); assert.match(String(replies[0].content), /ticket/);
  replies.length = 0; w.d.limiter = new Limiter(); await component!(i(`giveaways:claim:${g.id}`, { member }), w.d); assert.match(String(replies[0].content), /Only the winners/);
  assert.equal(typeof H['giveaway.create'], 'function'); assert.equal(typeof jobs!.gwtick, 'function');
});

// ── migration from the previous system ───────────────────────────────────────
test('migration: live and finished giveaways carry over once, nothing is deleted, and old and new timers never both run', async () => {
  const w = world(), legacy = { gid: 'g1', ch: 'c1', prize: 'Old Nitro', host: 'h', end: Date.now() + HOUR, startedAt: Date.now() - HOUR, winners: 2, role: R(3), minLevel: 2, bonusRole: R(4), bonusN: 2, entries: { a: 1, b: 3 }, ended: false, won: [], claimH: 24 };
  w.store.set('giveaway', R(500), legacy); w.store.set('giveaway', R(501), { ...legacy, prize: 'Done', ended: true, won: ['a'], end: Date.now() - 5 * 86_400_000, entries: { a: 1 } }); w.store.set('giveaway', R(502), { ...legacy, prize: 'Cancelled', ended: true, cancelled: true, entryCost: 10, entries: { a: 1 } });
  schedule(w.d, { at: Date.now() + HOUR, kind: 'gwend', module: 'giveaways', guildId: 'g1', data: { id: R(500), token: 't' } });
  const r = migrateAll(w.d); assert.deepEqual(r, { migrated: 3, skipped: 0 });
  const all = listG(w.store, 'g1'), live1 = all.find((g) => g.prize === 'Old Nitro')!;
  assert.equal(live1.status, 'active'); assert.equal(live1.count, 2); assert.equal(live1.weight, 4); assert.equal(live1.msg, R(500)); assert.deepEqual(live1.reqs.map((x) => x.t).sort(), ['level', 'role']); assert.equal(live1.bonuses[0].t, 'role'); assert.equal(live1.claim.hours, 24);
  assert.equal(all.find((g) => g.prize === 'Done')!.status, 'completed'); assert.deepEqual(all.find((g) => g.prize === 'Done')!.won, ['a']); assert.equal(all.find((g) => g.prize === 'Cancelled')!.status, 'cancelled');
  assert.ok(entriesOf(w.store, all.find((g) => g.prize === 'Cancelled')!.id).every((e) => !e.paid), 'no second refund for an already-cancelled giveaway');
  const jobsLeft = w.store.entries<any>('jobs'); assert.equal(jobsLeft.filter(([, j]) => j.kind === 'gwend').length, 0, 'the old timer is gone'); assert.equal(jobsLeft.filter(([, j]) => j.kind === 'gwtick').length, 1, 'exactly one new timer');
  assert.equal(w.store.entries('giveaway').length, 3, 'old records are kept'); assert.ok(w.store.get<any>('giveaway', R(500)).migrated);
  assert.deepEqual(migrateAll(w.d), { migrated: 0, skipped: 3 }, 'idempotent'); assert.equal(listG(w.store, 'g1').length, 3);
  assert.equal(resolveId(w.store, 'g1', R(500))!.id, live1.id, 'the old message id still finds it');
  await component!({ customId: 'giveaways:enter', guildId: 'g1', guild: w.guild, member: { id: 'z', roles: { cache: new Map([[R(3), {}]]), highest: { position: 1 } }, permissions: { has: () => false }, joinedTimestamp: NOW - 40 * 86_400_000 }, user: { id: 'z', createdTimestamp: NOW - 400 * 86_400_000 }, message: { id: R(500) }, reply: async () => {}, deferUpdate: async () => {} } as any, w.d);
  assert.equal(getG(w.store, live1.id)!.count, 2, 'z lacks the level, so the old card still enforces the old rules');
});

// ── analytics and dashboard compatibility ────────────────────────────────────
test('analytics come from real records; exports neutralise spreadsheet formulas', async () => {
  const w = world(), a = await live(w, { prize: '=HYPERLINK("x")', winners: 1 }); for (const u of ['u1', 'u2', 'u3']) { w.join(u); enter(w.store, a.id, facts(u)); } await eng.end(w.d, a.id, 'staff');
  const b = await live(w, { prize: 'B' }); enter(w.store, b.id, facts('u1')); enter(w.store, b.id, facts('u2')); await eng.end(w.d, b.id, 'staff');
  const o = overview(w.store, 'g1'); assert.equal(o.completed, 2); assert.equal(o.entrants, 5); assert.equal(o.avgEntrants, 3); assert.equal(o.prizesAwarded, 2); assert.equal(o.completionRate, 100);
  const an = analytics(w.store, 'g1', 30); assert.equal(an.current.giveaways, 2); assert.equal(an.participants, 3); assert.equal(an.returning, 2); assert.equal(an.series.length, 1); assert.equal(analytics(w.store, 'g2', 30).current.giveaways, 0);
  const lb = leaderboard(w.store, 'g1'); assert.equal(lb.entries[0].n, 2); assert.ok(lb.wins.length >= 1);
  const csv = exportCsv(w.store, 'g1'); assert.ok(csv.includes(`"'=HYPERLINK`), 'formula neutralised'); assert.ok(!csv.includes(`,"=HYPERLINK`));
  assert.equal(listG(w.store, 'g2').length, 0, 'other servers see nothing');
});

test('dashboard actions use the same engine and keep their response shapes', async () => {
  const w = world(), m: any = { id: 'mgr', user: { tag: 'm#1' }, roles: { cache: new Map() } };
  const bad: any = await createGiveaway(w.d, w.guild, m, { reward: '', days: 1, hours: 0, channelId: 'c1' }); assert.equal(bad.ok, false);
  const ok: any = await createGiveaway(w.d, w.guild, m, { reward: 'Web prize', days: 0, hours: 2, channelId: 'c1', winners: 2 }); assert.ok(ok.ok && ok.data.id);
  const list = listGiveaways(w.d, w.guild); assert.equal(list.length, 1); assert.deepEqual(Object.keys(list[0]).sort(), ['channelId', 'end', 'entries', 'host', 'hostId', 'id', 'paused', 'reward', 'startedAt', 'status', 'winners']);
  enter(w.store, ok.data.id, facts('u1')); assert.deepEqual(participants(w.d, w.guild, ok.data.id), { ok: true, data: [{ id: 'u1', name: 'u1', entries: 1 }] });
  assert.equal(((await endGiveaway(w.d, w.guild, m, 'nope')) as any).ok, false); assert.ok(((await endGiveaway(w.d, w.guild, m, ok.data.id)) as any).ok);
  assert.equal(((await endGiveaway(w.d, w.guild, m, ok.data.id)) as any).ok, false, 'already ended');
  const p2: any = await createGiveaway(w.d, w.guild, m, { reward: 'Rules', days: 0, hours: 2, channelId: 'c1', kind: 'role', role: R(1), minLevel: 3, description: 'hi' }); assert.ok(p2.ok, p2.error);
  assert.deepEqual(getG(w.store, p2.data.id)!.reqs.map((x) => x.t).sort(), ['level', 'role']);
  assert.equal(((await createGiveaway(w.d, w.guild, m, { reward: 'Bad', days: 0, hours: 2, channelId: 'c1', kind: 'role' })) as any).ok, false, 'engine validation still applies');
  assert.equal(((await giveawayAction(w.d, w.guild, m, p2.data.id, 'pause')) as any).ok, true); assert.equal(getG(w.store, p2.data.id)!.status, 'paused');
  assert.equal(((await giveawayAction(w.d, w.guild, m, p2.data.id, 'resume')) as any).ok, true); assert.equal(((await giveawayAction(w.d, w.guild, m, p2.data.id, 'nuke')) as any).ok, false);
  assert.equal(((await giveawayAction(w.d, w.guild, m, p2.data.id, 'cancel')) as any).ok, true); assert.equal(getG(w.store, p2.data.id)!.status, 'cancelled');
  assert.equal(giveawayStats(w.d, w.guild, 30).overview.completed, 1);
});

test('the card never breaks Components V2 limits and survives hostile text', async () => {
  const w = world(), g = await live(w, { description: '@everyone '.repeat(60), sponsor: '[x](http://evil)'.repeat(5) });
  const p: any = card(g); assert.deepEqual(p.allowedMentions, { parse: [] }); assert.ok(JSON.stringify(p.components.map((c: any) => c.toJSON())).includes('Enter Giveaway'));
});
