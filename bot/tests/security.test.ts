import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorize, canAssign, emptyStaff, exemptMultiplier, outranked, tierOf } from '../src/modules/staff/tiers.ts';
import { assign } from '../src/modules/staff/index.ts';
import { GUARDS, freshSec, slide, tripped } from '../src/modules/security/engine.ts';
import { freshRaid, scoreJoin, surge } from '../src/modules/security/raid.ts';
import { check, makeChallenge, needsChallenge } from '../src/modules/verification/challenge.ts';
import { diff, serialize, type GuildLike } from '../src/modules/backups/snapshot.ts';
import { drawWinners } from '../src/modules/giveaways/index.ts';

test('staff tiers: owner > extra owner > trusted mod > extra mod, highest wins', () => {
  const c = emptyStaff(); c['1'].u.push('eo'); c['2'].r.push('rTM'); c['3'].u.push('em', 'eo');
  assert.deepEqual([['o'], ['eo'], ['x', 'rTM'], ['em'], ['nobody']].map(([u, r]) => tierOf(c, 'o', u, r ? [r] : [])), [0, 1, 2, 3, 4]);
  assert.equal(tierOf(c, 'o', 'eo', []), 1); // listed in two tiers → best one
});
test('authorize: delegated grant vs hard tier', () => {
  const ban = { perms: 4n, grant: 2 }, restore = { perms: 0n, tier: 0 };
  assert.ok(authorize(ban, 4, true)); assert.ok(authorize(ban, 2, false)); assert.ok(!authorize(ban, 3, false)); assert.ok(!authorize(restore, 1, true)); assert.ok(authorize(restore, 0, false));
});
test('assignment rules: only owner makes Extra Owners; no owner/bots/@everyone; one tier per principal', () => {
  const o = { ownerId: 'o', everyoneId: 'e' }, c = emptyStaff();
  assert.match(assign(c, 1, '1', ['x'], [], o) as string, /Only the Server Owner/); assert.match(assign(c, 4, '2', ['x'], [], o) as string, /Only/);
  assert.match(assign(c, 0, '2', ['o'], [], o) as string, /Owner/); assert.match(assign(c, 0, '2', ['b'], [], { ...o, botIds: ['b'] }) as string, /Bots/); assert.match(assign(c, 0, '2', [], ['e'], o) as string, /everyone/);
  const a = assign(c, 0, '2', ['x'], [], o) as any; const b = assign(a, 1, '3', ['x'], [], o) as any; assert.deepEqual([b['2'].u, b['3'].u], [[], ['x']]);
  assert.equal(canAssign(1, '1'), false); assert.equal(canAssign(1, '3'), true); assert.equal(outranked(2, 2), true); assert.equal(outranked(0, 1), false); assert.equal(outranked(3, 4), false); assert.equal(outranked(4, 3), true);
});
test('anti-nuke trips on count > limit, with rank multipliers and exemptions', () => {
  const cfg = freshSec(), arr: number[] = []; const counts = [0, 1000, 2000, 3000].map((t) => slide(arr, t, 10_000));
  assert.deepEqual(counts, [1, 2, 3, 4]); // channelDelete limit 3
  assert.deepEqual([3, 4].map((n) => tripped('channelDelete', n, 4, cfg)), [false, true]);
  assert.equal(tripped('channelCreate', 9, 2, cfg), false); assert.equal(tripped('channelCreate', 11, 2, cfg), true); // trusted mod: low severity x2
  assert.equal(tripped('channelDelete', 4, 2, cfg), true); // …but destructive actions are not relaxed
  assert.equal(tripped('channelDelete', 99, 1, cfg), false); assert.equal(exemptMultiplier(0, 'high'), Infinity);
  assert.equal(tripped('botAdd', 1, 4, cfg), true); assert.equal(tripped('vanity', 1, 4, cfg), true); assert.equal(tripped('vanity', 1, 1, cfg), false);
  for (const k of ['channelCreate', 'channelDelete', 'channelUpdate', 'categoryCreate', 'categoryDelete', 'categoryUpdate', 'roleCreate', 'roleDelete', 'roleUpdate', 'dangerousPerm', 'webhook', 'ban', 'kick', 'unban', 'botAdd', 'vanity']) assert.ok(GUARDS[k], k);
});
test('anti-raid: surge velocity + explainable risk score', () => {
  const r = freshRaid(), a: number[] = []; assert.deepEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000].map((t) => surge(a, t, r)), [false, false, false, false, false, false, false, true]);
  assert.deepEqual(scoreJoin({ ageDays: 400, defaultAvatar: false, badges: 2, username: 'alice' }, r), { score: 0, reasons: [] });
  const bad = scoreJoin({ ageDays: 0.2, defaultAvatar: true, badges: 0, username: 'freenitro_giver', duringRaid: true }, r); assert.ok(bad.score >= r.scoreAt); assert.ok(bad.reasons.length >= 4);
  assert.equal(scoreJoin({ ageDays: 30, defaultAvatar: false, badges: 1, username: 'x' }, { minAgeDays: 7, patterns: ['(a+)+'] }).score, 0); // ReDoS pattern ignored
});
test('verification challenges are solvable, hybrid auto-passes old accounts', () => {
  const seq = [0.1, 0.5, 0.9, 0.3, 0.7, 0.2, 0.8]; let k = 0; const r = () => seq[k++ % seq.length];
  for (const diff of ['easy', 'medium', 'hard'] as const) { const m = makeChallenge('math', diff, r); assert.ok(/^-?\d+$/.test(m.answer)); assert.ok(check(m.answer, m.answer)); const c = makeChallenge('code', diff, r); assert.equal(c.answer.length, { easy: 4, medium: 5, hard: 6 }[diff]); assert.ok(check(c.answer.toLowerCase().split('').join(' '), c.answer)); assert.ok(!check('nope', c.answer)); }
  assert.equal(needsChallenge('button', 0, 30), false); assert.equal(needsChallenge('captcha', 999, 30), true); assert.equal(needsChallenge('hybrid', 100, 30), false); assert.equal(needsChallenge('hybrid', 1, 30), true);
});
test('backup snapshot serialises (bigint-safe JSON), round-trips and diffs', () => {
  const role = (id: string, name: string, pos: number, managed = false) => ({ id, name, color: 255, hoist: true, mentionable: false, permissions: { bitfield: 8n }, position: pos, managed });
  const ch = (id: string, name: string, type: number, parentId: string | null, ow: any[] = []) => ({ id, name, type, parentId, rawPosition: 1, topic: type === 0 ? 't' : null, permissionOverwrites: { cache: new Map(ow.map((o) => [o.id, o])) } });
  const live = (extra: any[] = []): GuildLike => ({ id: 'g', name: 'G', verificationLevel: 2, defaultMessageNotifications: 1, explicitContentFilter: 2, afkTimeout: 300, preferredLocale: 'en-US', premiumProgressBarEnabled: false,
    roles: { cache: new Map([role('g', '@everyone', 0), role('r1', 'Mod', 5), role('r2', 'Bot', 6, true), ...extra].map((r) => [r.id, r])) },
    channels: { cache: new Map([ch('c1', 'General', 4, null), ch('c2', 'chat', 0, 'c1', [{ id: 'r1', type: 0, allow: { bitfield: 1024n }, deny: { bitfield: 2048n } }]), ch('c3', 'th', 11, 'c2')].map((c) => [c.id, c])) } });
  const snap = serialize(live(), 123); assert.equal(snap.roles.length, 1); assert.deepEqual(snap.roles[0], { id: 'r1', name: 'Mod', color: 255, hoist: true, mentionable: false, perms: '8', pos: 5 });
  assert.equal(snap.channels.length, 2); assert.equal(snap.channels[0].type, 4); assert.deepEqual(snap.channels[1].ow, [{ type: 0, id: 'r1', allow: '1024', deny: '2048' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap); assert.equal(snap.guild.verificationLevel, 2);
  const g2 = live(); g2.roles.cache.delete('r1'); g2.channels.cache.delete('c2'); const d = diff(snap, g2); assert.deepEqual([d.missingRoles.map((r) => r.name), d.missingChannels.map((c) => c.name)], [['Mod'], ['chat']]);
  assert.deepEqual(diff(snap, live()).missingChannels, []);
});
test('giveaway weighted draw: bonus entries bias, winners unique', () => {
  let wins = 0; for (let i = 0; i < 4000; i++) if (drawWinners({ a: 1, b: 9 }, 1)[0] === 'b') wins++; assert.ok(wins > 3400 && wins < 3800, `b won ${wins}/4000`);
  const w = drawWinners({ a: 1, b: 1, c: 1 }, 5); assert.equal(new Set(w).size, 3);
});
