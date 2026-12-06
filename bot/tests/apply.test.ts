import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { POSITIONS, questionsFor, steps, blocked, decide, mayReview, component, H, type App } from '../src/modules/apply/index.ts';

const DAY = 86_400_000;
const app = (o: Partial<App> = {}): App => ({ id: 1, gid: 'g1', uid: 'u1', name: 'n', pos: 'moderator', answers: [], status: 'pending', ts: 0, hist: [], follow: [], ...o });

test('every position gets generated questions that fit a modal, in steps of at most 5', () => {
  assert.deepEqual(Object.keys(POSITIONS), ['moderator', 'administrator', 'support', 'community_manager', 'event_manager']);
  for (const pos of Object.keys(POSITIONS)) {
    const qs = questionsFor(pos); assert.ok(qs.length >= 6 && qs.every(Boolean), pos);
    assert.ok(qs.every((q) => q.label.length <= 45 && q.ph.length <= 100), `${pos}: modal limits`);
    assert.ok(steps(qs).every((s) => s.length <= 5) && steps(qs).flat().length === qs.length);
    assert.ok(qs.some((q) => q.id === 'avail') && qs.some((q) => q.id === 'exp'));
  }
});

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

test('guided application: pick a position, answer in two steps, one review card, no duplicates', async () => {
  const { s, d, guild, cards } = world(), q = questionsFor('moderator'), st = steps(q);
  const pick = ix(guild, 'apply:pos', { values: ['moderator'] }); await component!(pick, d); assert.equal(pick.modals.length, 1);
  const m0 = ix(guild, 'apply:m:0', { fields: { getTextInputValue: (id: string) => `answer ${id}` } }); await component!(m0, d);
  assert.match(String(m0.replies[0].content), /Step 1\/2 saved/); assert.equal(cards.length, 0, 'not submitted before the last step');
  const m1 = ix(guild, 'apply:m:1', { fields: { getTextInputValue: (id: string) => `answer ${id}` } }); await component!(m1, d);
  assert.equal(cards.length, 1); assert.match(String(m1.replies[0].content), /submitted/);
  const a = s.get<App>('app', 'g1:1')!; assert.equal(a.answers.length, st.flat().length); assert.equal(a.status, 'pending');
  assert.deepEqual(cards[0].allowedMentions.roles, ['rv'], 'only the reviewer role is pinged');
  const again = ix(guild, 'apply:pos', { values: ['support'] }); await component!(again, d);
  assert.match(String(again.replies[0].content), /already have an open application/); assert.equal(again.modals.length, 0);
});

test('reviewers decide from the card; the applicant cannot review themselves; the applicant is told', async () => {
  const { s, d, guild, dms } = world(); s.set('app', 'g1:1', app({ msg: 'm1' }));
  const own = ix(guild, 'apply:a:1:approve', { member: { roles: { cache: { has: () => true } }, permissions: { has: () => true } } }); await component!(own, d);
  assert.match(String(own.replies[0].content), /not the applicant|Only reviewers/); assert.equal(s.get<App>('app', 'g1:1')!.status, 'pending');
  const nobody = ix(guild, 'apply:a:1:approve', { user: { id: 'x', username: 'x' } }); await component!(nobody, d); assert.match(String(nobody.replies[0].content), /Only reviewers/);
  const rev = ix(guild, 'apply:a:1:approve', { user: { id: 'r1', username: 'r' }, member: { roles: { cache: { has: (r: string) => r === 'rv' } }, permissions: { has: () => false } } }); await component!(rev, d);
  assert.equal(s.get<App>('app', 'g1:1')!.status, 'approved'); assert.match(dms[0].p.content, /approved/); assert.equal(dms[0].id, 'u1');
});

test('role grants refuse administrator-level roles and unapproved applications', async () => {
  const { s } = world(); s.set('app', 'g1:1', app({ status: 'approved' })); s.set('app', 'g1:2', app({ id: 2, status: 'pending' }));
  const adminRole = { id: 'ro', name: 'Admin', permissions: { has: () => true, bitfield: 8n }, position: 1 };
  const c: any = { store: s, guild: { id: 'g1', roles: { cache: new Map() } }, actor: { id: 'r1', roles: { cache: { has: () => true } }, permissions: { has: () => true } }, a: { id: 1, role: adminRole }, member: async () => ({}), confirm: async () => true };
  assert.match(String(await H['recruit.grant']({ ...c, a: { id: 2, role: adminRole } })), /Only approved/);
  assert.match(String(await H['recruit.grant'](c)), /⛔/, 'refused before any role is given');
});
