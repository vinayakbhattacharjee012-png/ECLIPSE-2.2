import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { H as cleanupH, RAM_BUDGET_MB } from '../src/modules/cleanup/index.ts';
import { H as communityH } from '../src/modules/community.ts';
import { H as moderationH } from '../src/modules/moderation.ts';
import { renderWarningsPanel, warnMax } from '../src/modules/warnings.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { COLOR } from '../src/ui/theme.ts';

const text = (p: any) => JSON.stringify((p.components ?? []).map((c: any) => c.toJSON()));
const user = (id = '111111111111111111') => ({ id, tag: 'user#0001', username: 'user', createdAt: new Date('2024-01-01'), displayAvatarURL: () => 'https://cdn.example/a.png' });

test('/case: colour follows the action, three facts, shared footer, valid card', async () => {
  const s = new Store(null), c: any = (id: number) => ({ store: s, guild: { id: 'g1' }, a: { id } });
  s.set('cases', 'g1:1', { n: 1, type: 'ban', userId: '1', modId: '2', reason: 'raid', ts: 1e12 }); s.set('cases', 'g1:2', { n: 2, type: 'unban', userId: '1', modId: '2', reason: 'appeal', ts: 1e12 }); s.set('cases', 'g1:3', { n: 3, type: 'warn(s2)', userId: '1', modId: '2', reason: 'spam', ts: 1e12 });
  const r = async (n: number): Promise<any> => moderationH.case(c(n));
  const color = async (n: number) => (await r(n)).components[0].toJSON().accent_color;
  assert.equal(await color(1), COLOR.danger); assert.equal(await color(2), COLOR.success); assert.equal(await color(3), COLOR.warn);
  const p = await r(1), t = text(p); assert.equal(p.embeds, undefined); assert.deepEqual(auditV2(p.components).problems, []);
  assert.match(t, /Case #1 · BAN/); assert.match(t, /raid/); for (const k of ['User', 'Moderator', 'When']) assert.match(t, new RegExp(`\\*\\*${k}\\*\\*`)); assert.match(t, /Eclipse · Moderation/);
  assert.equal(await moderationH.case(c(99)), '⚠️ No such case.');
});
test('warnings card shows the points bar against the escalation limit', () => {
  const s = new Store(null); const g: any = { id: 'g1' }, u: any = user();
  s.set('warns', 'g1:111111111111111111', [{ id: 1, userId: u.id, modId: '2', reason: 'a', points: 2, ts: Date.now(), active: true }, { id: 2, userId: u.id, modId: '2', reason: 'b', points: 1, ts: Date.now(), active: true }]);
  const p: any = renderWarningsPanel(s, g, u, true), max = warnMax(s, 'g1'); assert.ok(max >= 5);
  assert.match(text(p), new RegExp(`■■■□□ 3/${max}|■■□□□ 3/${max}`)); assert.deepEqual(auditV2(p.components).problems, []);
});
test('/userinfo: structured card with quick-action buttons; /serverinfo: protection and boost bars', async () => {
  const s = new Store(null), u = user(), c: any = { store: s, guild: { id: 'g1', ownerId: 'o' }, a: { user: u }, actor: { user: u, id: u.id }, member: async () => null };
  const r: any = await communityH.user(c), j = text(r); assert.equal(r.components[0].toJSON().accent_color, COLOR.brand);
  for (const f of ['ID', 'Created', 'Joined', 'Top role', 'Roles', 'Warnings']) assert.match(j, new RegExp(`\\*\\*${f}\\*\\* · `)); assert.match(j, /Warnings\*\* · `□□□□□ 0\/\d+`/);
  const btns = r.components[0].toJSON().components.filter((x: any) => x.type === 1).flatMap((x: any) => x.components);
  assert.deepEqual(btns.map((b: any) => b.label), ['Avatar', 'Warnings']); assert.deepEqual(btns.map((b: any) => b.custom_id), [`community:ui:avatar:${u.id}`, `community:ui:warns:${u.id}`]);
  s.set('quar', `g1:${u.id}`, { roles: [] }); assert.match(text(await communityH.user(c)), /QUARANTINED/);
  const ch = new Collection<string, any>([['1', { isVoiceBased: () => false }], ['2', { isVoiceBased: () => true }], ['3', { isVoiceBased: () => false }]]);
  const sc: any = { store: s, guild: { id: 'g1', ownerId: 'o', name: 'Test', memberCount: 1234, channels: { cache: ch }, roles: { cache: new Collection([['r', {}]]) }, premiumTier: 2, premiumSubscriptionCount: 9, verificationLevel: 1, createdAt: new Date('2023-01-01'), iconURL: () => null } };
  const sj = text(await communityH.server(sc)); assert.match(sj, /PROTECTED □□□□□□ 0\/6 armed/); assert.equal((sj.match(/• \*\*/g) ?? []).length, 7);
  assert.match(sj, /Boost level\*\* · `■■□ Tier 2 · 9 boosts`/);
});
test('/botstats: RAM and storage bars, accent follows memory pressure', async () => {
  const s = new Store(null); s.set('a', 'b', 'x');
  const c: any = { store: s, guild: { id: 'g1' }, client: { guilds: { cache: new Collection([['g1', { memberCount: 10 }]]) }, channels: { cache: new Collection() }, users: { cache: new Collection() }, ws: { ping: 42 } } };
  const p: any = await cleanupH['botstats.botstats'](c), t = text(p); assert.match(t, /RAM/); assert.match(t, new RegExp(`[■□]{8} [\\d.]+ MB \\/ ${RAM_BUDGET_MB} MB`)); assert.match(t, /[■□]{8} [\d.]+ MB \/ 500 MB/); assert.deepEqual(auditV2(p.components).problems, []);
});
