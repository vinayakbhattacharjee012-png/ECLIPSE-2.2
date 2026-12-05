import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { bucket, board, progress, rankOf, recordXp, renderRankCard } from '../src/modules/xpboard.ts';
import { grantXp, H } from '../src/modules/economy.ts';

const WED = Date.UTC(2026, 11, 9, 12), MON = Date.UTC(2026, 11, 7, 0, 5); // 9 Dec 2026 is a Wednesday, 7 Dec the Monday before it

test('weekly buckets start on Monday (UTC); monthly on the 1st', () => {
  assert.equal(bucket('week', WED), '2026-12-07');
  assert.equal(bucket('week', MON), '2026-12-07');
  assert.equal(bucket('month', WED), '2026-12');
});

test('text and voice XP are kept apart per week, and a new week starts empty', () => {
  const s = new Store(null);
  recordXp(s, 'g1', 'a', 30, 'text', WED); recordXp(s, 'g1', 'a', 10, 'voice', WED); recordXp(s, 'g1', 'b', 50, 'voice', WED);
  assert.deepEqual(board(s, 'g1', 'week', 'text', WED), [['a', 30]]);
  assert.deepEqual(board(s, 'g1', 'week', 'voice', WED), [['b', 50], ['a', 10]]);
  assert.deepEqual(board(s, 'g1', 'week', 'all', WED), [['b', 50], ['a', 40]]);
  assert.deepEqual(board(s, 'g1', 'week', 'all', Date.UTC(2026, 11, 14)), [], 'next week is empty');
});

test('rank and progress follow the level curve', () => {
  const s = new Store(null);
  s.set('wallet', 'g1:a', { xp: 500 }); s.set('wallet', 'g1:b', { xp: 900 }); s.set('wallet', 'g2:z', { xp: 9999 });
  assert.equal(rankOf(s, 'g1', 'a'), 2); assert.equal(rankOf(s, 'g1', 'b'), 1); assert.equal(rankOf(s, 'g1', 'nobody'), 3);
  const p = progress(500); // level 3 starts at 450, level 4 at 800
  assert.equal(p.level, 3); assert.equal(p.start, 450); assert.equal(p.next, 800); assert.ok(Math.abs(p.pct - 50 / 350) < 1e-9);
});

test('a level-up announcement goes to the configured channel, and can be switched off', async () => {
  const s = new Store(null), sent: Record<string, string> = {};
  const chan = (id: string) => ({ id, isSendable: () => true, send: async (x: any) => { sent[id] = x.content; } });
  const guild: any = { id: 'g1', name: 'G', members: { me: { roles: { highest: { position: 99 } } } }, roles: { cache: new Map() }, channels: { cache: new Map([['announce', chan('announce')]]) } };
  const member: any = { id: 'u1', roles: { cache: new Map() } };
  s.set('cfg:levels', 'g1', { channel: 'announce' });
  await grantXp({ store: s }, guild, member, 300, chan('chat'));  // level 2
  assert.ok(sent.announce, 'posted to the configured channel'); assert.equal(sent.chat, undefined);
  s.set('cfg:levels', 'g1', { announce: false }); await grantXp({ store: s }, guild, member, 600, chan('chat'));
  assert.equal(sent.chat, undefined, 'switched off: no announcement');
});

test('/level config refuses a minimum above the maximum and saves valid settings', async () => {
  const s = new Store(null);
  const ctx = (a: any) => ({ store: s, guild: { id: 'g1' }, a }) as any;
  assert.match(await H['level.config'](ctx({ min: 30, max: 10 })) as string, /minimum/);
  await H['level.config'](ctx({ min: 5, max: 9, cooldown: 30, voice: 2 }));
  const saved = s.get<any>('cfg:levels', 'g1'); assert.equal(saved.min, 5); assert.equal(saved.max, 9); assert.equal(saved.cooldownSec, 30); assert.equal(saved.voice, 2); assert.equal(saved.announce, true);
});

test('a rank card renders as a real PNG, even without an avatar', async () => {
  const user: any = { id: '1', username: 'vinayak', displayAvatarURL: () => 'http://127.0.0.1:1/none.png' };
  const buf = await renderRankCard({ user, xp: 600, rank: 4, color: '8b5cf6' });
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG'); assert.equal(buf.readUInt32BE(16), 900); assert.equal(buf.readUInt32BE(20), 300);
});
