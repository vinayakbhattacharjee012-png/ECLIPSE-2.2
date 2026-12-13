import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { mark, funnel, needsVerify, H, hook, type Prog } from '../src/modules/onboarding/index.ts';

const cfg = { channel: 'c1', rules: 'r', starter: [], interests: ['i1'], accepted: 0 };
const setup = (verify = false) => { const s = new Store(null); s.set('cfg:onboard', 'g1', cfg); if (verify) s.set('cfg:verify', 'g1', { role: 'vr' }); return s; };

test('progress is recorded once per step and nothing is tracked until onboarding is set up', () => {
  const none = new Store(null); assert.equal(mark(none, 'g1', 'u1', 'rules'), false); assert.equal(none.get('onbd', 'g1:u1'), undefined);
  const s = setup(); assert.equal(mark(s, 'g1', 'u1', 'rules', 100), true, 'rules alone completes when there is no verification');
  mark(s, 'g1', 'u1', 'rules', 999); assert.equal(s.get<Prog>('onbd', 'g1:u1')!.steps.rules, 100, 'first time is kept');
  assert.equal(s.get<Prog>('onbd', 'g1:u1')!.done, 100);
});

test('with a verification gate on, onboarding completes only after verification', () => {
  const s = setup(true); assert.equal(needsVerify(s, 'g1'), true);
  assert.equal(mark(s, 'g1', 'u1', 'rules', 1), false); assert.equal(mark(s, 'g1', 'u1', 'interests', 2), false);
  assert.equal(s.get<Prog>('onbd', 'g1:u1')!.done, undefined);
  assert.equal(mark(s, 'g1', 'u1', 'verified', 3), true); assert.equal(mark(s, 'g1', 'u1', 'verified', 4), false, 'completes once');
  s.set('cfg:verify', 'g1', { role: 'vr', off: true }); assert.equal(needsVerify(s, 'g1'), false, 'a disabled gate is not required');
});

test('the funnel reports real counts and the drop-off between steps', () => {
  const all: Prog[] = [{ joined: 1, steps: { rules: 1, verified: 1 }, done: 1 }, { joined: 1, steps: { rules: 1 } }, { joined: 1, steps: {} }, { joined: 1, steps: { rules: 1, interests: 1 } }];
  assert.deepEqual(funnel(all, true), { total: 4, rules: 3, interests: 1, verified: 1, done: 1, pending: 3, rate: 25 });
  assert.equal(funnel(all, false).verified, null); assert.equal(funnel([], false).rate, 0);
});

test('a new member gets one progress record on join; bots and unconfigured servers get none; restarts keep it', () => {
  const s = setup(), ons: Record<string, Function> = {}, d: any = { store: s, client: { on: (e: string, f: Function) => void (ons[e] = f) } };
  hook!(d); ons.guildMemberAdd({ user: { bot: false }, id: 'u1', guild: { id: 'g1' } }); ons.guildMemberAdd({ user: { bot: true }, id: 'b1', guild: { id: 'g1' } }); ons.guildMemberAdd({ user: { bot: false }, id: 'u2', guild: { id: 'g2' } });
  assert.ok(s.get('onbd', 'g1:u1')); assert.equal(s.get('onbd', 'g1:b1'), undefined); assert.equal(s.get('onbd', 'g2:u2'), undefined);
  mark(s, 'g1', 'u1', 'interests', 5); ons.guildMemberAdd({ user: { bot: false }, id: 'u1', guild: { id: 'g1' } });
  assert.equal(s.get<Prog>('onbd', 'g1:u1')!.steps.interests, 5, 'a repeat join event does not reset progress');
});

test('/onboard continue shows saved progress and picks up a verified role', async () => {
  const s = setup(true), guild = { id: 'g1', name: 'G', channels: { cache: new Map() } };
  const c: any = { store: s, guild, actor: { id: 'u1', joinedTimestamp: 50, roles: { cache: new Map([['vr', {}]]) } } };
  const r: any = await H['onboard.continue'](c), j = JSON.stringify(r.components.map((x: any) => x.toJSON())); assert.match(j, /✅ Verify/); assert.match(j, /⬜ Accept the rules/);
  assert.ok(s.get<Prog>('onbd', 'g1:u1')!.steps.verified); assert.equal(s.get<Prog>('onbd', 'g1:u1')!.joined, 50);
});
