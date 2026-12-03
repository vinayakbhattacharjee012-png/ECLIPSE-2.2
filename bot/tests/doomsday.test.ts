import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_MAX, DUP_MS, QUIET_MS, WINDOW_MS, decide, desiredFor, levelFor, levelOf, planApply, planRestore, policyPaths, recordSignal, score, type Flat, type SignalEvent } from '../src/modules/doomsday/engine.ts';

const T = 1_000_000_000_000;
const base: Flat = { 'security.on': false, 'security.autoLock': false, 'security.recovery': false, 'antiraid.on': false, 'antiraid.joins': 10, 'antiraid.autoLock': false,
  'security.limits.nuke.limit': 6, 'security.limits.webhook.limit': 4, 'automod.rules.spam.on': false, 'automod.rules.invites.on': false, 'automod.rules.caps.on': false, 'automod.rules.profanity.on': false };

test('states: names and parsing', () => {
  assert.deepEqual(['NORMAL', 'ALERT', 'DEFCON', 'DOOMSDAY'].map((n) => levelOf(n)), [0, 1, 2, 3]);
  assert.equal(levelOf('nope'), undefined);
});

test('scoring: one event never reaches DEFCON; several related signals do', () => {
  const one = recordSignal([], 'webhook', 'w1', T).events;
  assert.equal(levelFor(score(one, T).total), 1, 'a single webhook only raises ALERT');
  assert.equal(score(recordSignal([], 'role_perm', 'r1', T).events, T).total, 0, 'a single permission change scores nothing');
  let ev: SignalEvent[] = [];
  for (let i = 0; i < 5; i++) ev = recordSignal(ev, 'join_burst', `j${i}`, T).events;
  ev = recordSignal(ev, 'channel_change', 'c1', T).events; ev = recordSignal(ev, 'channel_change', 'c2', T).events; ev = recordSignal(ev, 'channel_change', 'c3', T).events;
  ev = recordSignal(ev, 'role_perm', 'r1', T).events; ev = recordSignal(ev, 'role_perm', 'r2', T).events;
  assert.equal(levelFor(score(ev, T).total), 2, 'join burst + channel burst + role changes reach DEFCON');
});

test('duplicates: the same event key within 10 seconds counts once; old events fall out of the window', () => {
  let ev = recordSignal([], 'webhook', 'same', T).events;
  const again = recordSignal(ev, 'webhook', 'same', T + DUP_MS - 1);
  assert.equal(again.added, false); assert.equal(again.events.length, 1);
  assert.equal(recordSignal(ev, 'webhook', 'same', T + DUP_MS + 1).added, true, 'after the dedupe window it counts again');
  assert.equal(score(ev, T + WINDOW_MS + 1).total, 0, 'outside the window it no longer scores');
});

test('escalation: automatic raises stop at DEFCON; higher levels are recommended, not applied', () => {
  assert.equal(decide(0, 'auto', 100, null, T).target, AUTO_MAX);
  const r = decide(2, 'auto', 95, null, T);
  assert.equal(r.action, 'recommend'); assert.equal(r.target, 2, 'DOOMSDAY is never set automatically');
});

test('de-escalation: only automatic levels drop, and only after the quiet period', () => {
  assert.equal(decide(2, 'auto', 0, T, T + QUIET_MS - 1).action, 'hold');
  const down = decide(2, 'auto', 0, T, T + QUIET_MS);
  assert.equal(down.action, 'lower'); assert.equal(down.target, 1);
  assert.equal(decide(2, 'manual', 0, T, T + QUIET_MS * 10).action, 'hold', 'an operator-set level is never lowered automatically');
});

test('policy: DEFCON tightens, DOOMSDAY tightens more, NORMAL is the baseline', () => {
  assert.deepEqual(desiredFor(0, base), base);
  const d2 = desiredFor(2, base), d3 = desiredFor(3, base);
  assert.equal(d2['security.limits.nuke.limit'], 3); assert.equal(d3['security.limits.nuke.limit'], 2);
  assert.equal(d2['security.on'], true); assert.equal(d2['antiraid.on'], true); assert.equal(d2['antiraid.joins'], 6);
  assert.equal(d2['automod.rules.spam.on'], true); assert.equal(d2['automod.rules.caps.on'], false, 'DEFCON does not turn on every AutoMod rule');
  assert.equal(d3['automod.rules.caps.on'], true, 'DOOMSDAY turns on the strongest AutoMod rules');
  assert.equal(d3['security.recovery'], true);
});

test('policy never touches trusted users, roles or incident history', () => {
  const flat: Flat = { ...base, 'security.trusted': 'x', 'security.incidents': 'y', 'security.lock': 'z', 'antiraid.patterns': 'p' };
  assert.deepEqual(policyPaths(flat).sort(), Object.keys(base).filter((k) => k !== 'antiraid.joins' || true).sort().filter((k) => policyPaths(base).includes(k)));
  for (const k of policyPaths(flat)) assert.ok(!/trusted|incidents|lock|patterns/.test(k), k);
});

test('apply then recover: DOOMSDAY changes are remembered and reverted exactly', () => {
  const up = planApply(base, desiredFor(3, base), {});
  assert.ok(Object.keys(up.applied).length > 0);
  const changed = { ...base, ...up.set };
  assert.deepEqual(planApply(changed, desiredFor(3, base), up.applied).set, {}, 'applying the same level again changes nothing');
  const back = planRestore(changed, up.applied);
  const restored = { ...changed, ...back.set };
  assert.deepEqual(restored, base, 'recovery returns every setting to its baseline');
  assert.deepEqual(back.kept, []);
});

test('recovery keeps administrator changes made after DOOMSDAY', () => {
  const up = planApply(base, desiredFor(3, base), {});
  const changed = { ...base, ...up.set, 'security.limits.nuke.limit': 9 }; // admin raised the nuke limit by hand
  const back = planRestore(changed, up.applied);
  assert.ok(back.kept.includes('security.limits.nuke.limit'), 'the admin change is kept');
  assert.equal(back.set['security.on'], false, 'settings DOOMSDAY set and nobody touched are restored');
});

test('escalation keeps the baseline, so de-escalating from DOOMSDAY to DEFCON works', () => {
  const up3 = planApply(base, desiredFor(3, base), {});
  const mid = { ...base, ...up3.set };
  const down = planApply(mid, desiredFor(2, base), up3.applied);
  const now = { ...mid, ...down.set };
  assert.equal(now['automod.rules.caps.on'], false, 'AutoMod rules DOOMSDAY added are released');
  assert.equal(now['security.limits.nuke.limit'], 3, 'DEFCON limits remain');
});
