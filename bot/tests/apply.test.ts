import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { POSITIONS, DEFAULT_QS, qsOf, bar, answerCheck, parseScores, totalOf, csvApps, blocked, decide, mayReview, component, hook, jobs, H, type App, type Iv } from '../src/modules/apply/index.ts';
const T = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));

const DAY = 86_400_000;
const app = (o: Partial<App> = {}): App => ({ id: 1, gid: 'g1', uid: 'u1', name: 'n', pos: 'moderator', answers: [], status: 'pending', ts: 0, hist: [], follow: [], ...o });

test('one open application at a time, and a cooldown only after a decision', () => {
  assert.match(String(blocked([app()], 'u1', 14)), /already have an open application \(#1\)/);
  assert.equal(blocked([app()], 'u2', 14), null);
  const done = app({ status: 'rejected', decided: 100 * DAY });
  assert.match(String(blocked([done], 'u1', 14, 105 * DAY)), /apply again/); assert.equal(blocked([done], 'u1', 14, 115 * DAY), null); assert.equal(blocked([done], 'u1', 0, 101 * DAY), null);
  assert.equal(blocked([app({ status: 'withdrawn', decided: 1 })], 'u1', 14, 50 * DAY), null);
});

test('decisions follow the rules: no self-review, notes where needed, no changes after a final decision', () => {
  assert.match(String(decide(app(), 'approve', 'u1', undefined)), /own application/);
  assert.match(String(decide(app(), 'info', 'r1', ' ')), /question/); assert.match(String(decide(app(), 'interview', 'r1', '')), /proposed time/);
  const a = app(); assert.equal(decide(a, 'interview', 'r1', 'Sat 18:00'), null); assert.deepEqual([a.status, a.reviewer, a.iv?.status], ['interview', 'r1', 'requested']);
  assert.equal(decide(a, 'approve', 'r2', undefined), null); assert.equal(a.reviewer, 'r1', 'first reviewer stays assigned'); assert.ok(a.decided);
  assert.match(String(decide(a, 'reject', 'r2', 'x')), /already approved/); assert.equal(a.hist.length, 2);
});

test('only the reviewer role or Manage Server may review', () => {
  const m = (roles: string[], manage = false) => ({ roles: { cache: { has: (r: string) => roles.includes(r) } }, permissions: { has: () => manage } });
  assert.equal(mayReview({ reviewer: 'rv', cooldown: 1, roles: {}, next: 0 }, m(['rv'])), true); assert.equal(mayReview({ reviewer: 'rv', cooldown: 1, roles: {}, next: 0 }, m(['x'])), false);
  assert.equal(mayReview({ cooldown: 1, roles: {}, next: 0 }, m([], true)), true);
});

const world = () => {
  const s = new Store(null), cards: any[] = [], dms: any[] = [];
  const review = { isSendable: () => true, send: async (m: any) => { cards.push(m); return { id: 'm' + cards.length, edit: async () => {} }; }, messages: { fetch: async () => ({ edit: async () => {} }) } };
  const guild = { id: 'g1', name: 'G', channels: { cache: new Map([['rc', review]]) } };
  const d: any = { store: s, client: { guilds: { cache: new Map([['g1', guild]]) }, users: { fetch: async (id: string) => ({ send: async (p: any) => void dms.push({ id, p }) }) } } };
  s.set('cfg:recruit', 'g1', { review: 'rc', reviewer: 'rv', cooldown: 14, roles: {}, next: 0 });
  return { s, d, guild, cards, dms };
};
const ix = (guild: any, customId: string, o: any = {}) => { const out: any = { replies: [], modals: [] }; return Object.assign(out, { customId, guild, guildId: 'g1', user: { id: 'u1', username: 'alice' }, member: { roles: { cache: { has: () => false } }, permissions: { has: () => false } },
  isModalSubmit: () => !!o.fields, reply: async (r: any) => void out.replies.push(r), showModal: async (m: any) => void out.modals.push(m), update: async () => {}, ...o }); };

test('reviewers decide from the card; the applicant cannot review themselves; the applicant is told', async () => {
  const { s, d, guild, dms } = world(); s.set('app', 'g1:1', app({ msg: 'm1' }));
  const own = ix(guild, 'apply:a:1:approve', { member: { roles: { cache: { has: () => true } }, permissions: { has: () => true } } }); await component!(own, d);
  assert.match(String(own.replies[0].content), /not the applicant|Only reviewers/); assert.equal(s.get<App>('app', 'g1:1')!.status, 'pending');
  const nobody = ix(guild, 'apply:a:1:approve', { user: { id: 'x', username: 'x' } }); await component!(nobody, d); assert.match(String(nobody.replies[0].content), /Only reviewers/);
  const rev = ix(guild, 'apply:a:1:approve', { user: { id: 'r1', username: 'r' }, member: { roles: { cache: { has: (r: string) => r === 'rv' } }, permissions: { has: () => false } } }); await component!(rev, d);
  assert.equal(s.get<App>('app', 'g1:1')!.status, 'approved'); assert.match(T(dms[0].p), /APPROVED/); assert.equal(dms[0].id, 'u1');
});

test('role grants refuse administrator-level roles and unapproved applications', async () => {
  const { s } = world(); s.set('app', 'g1:1', app({ status: 'approved' })); s.set('app', 'g1:2', app({ id: 2, status: 'pending' }));
  const adminRole = { id: 'ro', name: 'Admin', permissions: { has: () => true, bitfield: 8n }, position: 1 };
  const c: any = { store: s, guild: { id: 'g1', roles: { cache: new Map() } }, actor: { id: 'r1', roles: { cache: { has: () => true } }, permissions: { has: () => true } }, a: { id: 1, role: adminRole }, member: async () => ({}), confirm: async () => true };
  assert.match(String(await H['recruit.grant']({ ...c, a: { id: 2, role: adminRole } })), /Only approved/);
  assert.match(String(await H['recruit.grant'](c)), /⛔/, 'refused before any role is given');
});


test('six staff positions and exactly ten questions worth 50 points each (500 total), editable per server', () => {
  for (const k of ['trial_moderator', 'moderator', 'senior_moderator', 'administrator', 'support', 'event_manager']) assert.ok(POSITIONS[k], k);
  assert.equal(DEFAULT_QS.length, 10); assert.equal(new Set(DEFAULT_QS.map((q) => q.cat)).size, 10);
  assert.equal(qsOf({})[2].q, DEFAULT_QS[2].q); assert.equal(qsOf({ qs: [{ q: 'Custom?', cat: 'X' }] })[0].q, 'Custom?'); assert.equal(qsOf({ qs: [{ q: 'Custom?', cat: 'X' }] }).length, 10);
});

test('answers, progress and scoring helpers never invent numbers', () => {
  assert.equal(bar(6, 10), '██████░░░░ 6/10'); assert.match(String(answerCheck('too short')), /more detail/); assert.equal(answerCheck('I want to help manage the community.'), null); assert.match(String(answerCheck('x'.repeat(1501))), /too long/);
  const ok = parseScores('[{"score": 61, "note": "great"}, {"score": 12.4, "note": "ok"}]', 3); assert.deepEqual(ok.map((x) => x.s), [50, 12, null], 'clamped to 50; a missing item stays unscored');
  assert.deepEqual(parseScores('not json at all', 2).map((x) => x.s), [null, null]);
  assert.equal(totalOf({ scores: [{ s: 40, note: '' }, { s: 10, note: '' }] }), 50); assert.equal(totalOf({ scores: [{ s: null, note: '' }] }), null); assert.equal(totalOf({ scores: [{ s: 40, note: '' }], override: 480 }), 480, 'reviewer has the final say');
  assert.match(csvApps([app({ name: '=cmd()' })]), /"'=cmd\(\)"/, 'formula injection is neutralised');
});

test('DM interview: one question at a time, answers saved immediately, resumes, then one scored-or-unscored review card', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 });
  const { s, d, guild, cards, dms } = world(); const handlers: any[] = []; d.client.on = (_e: string, f: any) => handlers.push(f); hook!(d);
  const say = async (txt: string) => { t.mock.timers.tick(2000); await handlers[0]({ guildId: null, author: { id: 'u1', bot: false }, content: txt }); await new Promise((r) => setImmediate(r)); };
  const pick = ix(guild, 'apply:pos', { values: ['moderator'], deferReply: async () => {}, editReply: async (x: any) => void pick.replies.push(x) }); await component!(pick, d);
  assert.match(String(pick.replies[0]), /Check your DMs/); assert.equal(s.get<Iv>('iv', 'u1')!.n, 0);
  assert.match(T(dms.at(-1).p), /QUESTION 01\/10/);
  const sent = dms.length; await say('short'); assert.equal(s.get<Iv>('iv', 'u1')!.n, 0, 'a too-short answer does not advance'); assert.match(T(dms.at(-1).p), /NOT SAVED/); assert.equal(dms.length, sent + 1);
  await say('I want to help manage the community and support members.'); const iv = s.get<Iv>('iv', 'u1')!; assert.equal(iv.n, 1); assert.equal(iv.a.length, 1, 'saved before the next question');
  const last = dms.at(-1).p; assert.equal(last.components.length, 2); assert.match(T({ components: [last.components[0]] }), /Answer received/); assert.match(T({ components: [last.components[1]] }), /QUESTION 02\/10/);
  const dup = ix(guild, 'apply:pos', { values: ['support'], deferReply: async () => {}, editReply: async (x: any) => void dup.replies.push(x) }); await component!(dup, d); assert.match(String(dup.replies[0]), /already have an interview/);
  for (let n = 1; n < 10; n++) await say(`Answer number ${n + 1} with enough detail to be accepted.`);
  assert.equal(cards.length, 1); assert.equal(s.get<Iv>('iv', 'u1'), undefined, 'interview state removed after submit');
  const a = s.get<App>('app', 'g1:1')!; assert.equal(a.answers.length, 10); assert.equal(a.status, 'pending'); assert.equal(a.scores!.every((x) => x.s === null), true, 'no AI configured: unscored, not faked');
  assert.match(T(cards[0]), /not scored/); assert.match(T(cards[0]), /<@&rv> new application/); assert.deepEqual(cards[0].allowedMentions.roles, ['rv']);
  assert.ok(dms.some((x) => /SUBMITTED/.test(x.p.components ? T(x.p) : '')));
  await say('more messages after submitting'); assert.equal(cards.length, 1, 'no duplicate submission');
});

test('interviews can be cancelled, expire after inactivity, and are refused when closed, blacklisted or DMs fail', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { s, d, guild, dms } = world(); const handlers: any[] = []; d.client.on = (_e: string, f: any) => handlers.push(f); hook!(d);
  const go = async () => { const i = ix(guild, 'apply:pos', { values: ['moderator'], deferReply: async () => {}, editReply: async (x: any) => void i.replies.push(x) }); await component!(i, d); return String(i.replies[0]); };
  s.set('cfg:recruit', 'g1', { ...s.get<any>('cfg:recruit', 'g1'), closed: true }); assert.match(await go(), /closed/);
  s.set('cfg:recruit', 'g1', { ...s.get<any>('cfg:recruit', 'g1'), closed: false, black: ['u1'] }); assert.match(await go(), /cannot apply/);
  s.set('cfg:recruit', 'g1', { ...s.get<any>('cfg:recruit', 'g1'), black: [] });
  const real = d.client.users.fetch; d.client.users.fetch = async () => ({ send: async () => { throw new Error('closed DMs'); } }); assert.match(await go(), /could not DM/); assert.equal(s.get('iv', 'u1'), undefined); d.client.users.fetch = real;
  assert.match(await go(), /Check your DMs/); const first = s.get<Iv>('iv', 'u1')!;
  await jobs!.ivt!({ id: 'j', at: 0, kind: 'ivt', module: 'apply', guildId: 'g1', data: { uid: 'u1', last: first.last - 1 } } as any, d); assert.ok(s.get('iv', 'u1'), 'a stale timeout does nothing');
  await jobs!.ivt!({ id: 'j', at: 0, kind: 'ivt', module: 'apply', guildId: 'g1', data: { uid: 'u1', last: first.last } } as any, d); assert.equal(s.get('iv', 'u1'), undefined); assert.match(T(dms.at(-1).p), /EXPIRED/);
  assert.match(await go(), /Check your DMs/); t.mock.timers.tick(2000); await handlers[0]({ guildId: null, author: { id: 'u1', bot: false }, content: 'cancel' }); await new Promise((r) => setImmediate(r));
  assert.equal(s.get('iv', 'u1'), undefined); assert.match(T(dms.at(-1).p), /CANCELLED/);
});
