import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { Limiter } from '../src/core/limiter.ts';
import { DAILY_RESET_MS, getLastDailyRamReset, resetDailyRam } from '../src/modules/cleanup/index.ts';
import { Store } from '../src/storage/store.ts';

test('DAILY_RESET_MS is exactly 24 hours', () => {
  assert.equal(DAILY_RESET_MS, 24 * 60 * 60 * 1000);
});

test('resetDailyRam clears limiter entries and sweeps Discord caches while preserving bot and owner', async () => {
  const limiter = new Limiter();
  limiter.cooldown('u:g1:u1:ping', 60_000);
  limiter.bucket('g:g1', 5, 60_000);

  const users = new Collection<string, any>([
    ['bot1', { id: 'bot1' }],
    ['u2', { id: 'u2' }],
    ['u3', { id: 'u3' }],
  ]);
  const members = new Collection<string, any>([
    ['bot1', { id: 'bot1' }],
    ['owner1', { id: 'owner1' }],
    ['u2', { id: 'u2' }],
  ]);
  const messages = new Collection<string, any>([
    ['m1', { id: 'm1' }],
    ['m2', { id: 'm2' }],
  ]);
  const channels = new Collection<string, any>([
    ['c1', { id: 'c1', messages: { cache: messages }, threads: { cache: new Collection([['t1', { id: 't1' }]]) } }],
  ]);
  const guilds = new Collection<string, any>([
    ['g1', { id: 'g1', ownerId: 'owner1', members: { cache: members }, presences: { cache: new Collection([['u2', {}]]) }, channels: { cache: channels } }],
  ]);
  const fakeClient: any = { user: { id: 'bot1' }, users: { cache: users }, guilds: { cache: guilds } };
  const store = new Store(null);

  const res = await resetDailyRam({ client: fakeClient, store, limiter });

  assert.equal(res.sweptMessages, 2);
  assert.equal(res.sweptUsers, 2);
  assert.equal(res.sweptMembers, 1);
  assert.ok(res.clearedTransientEntries >= 2);
  assert.equal(users.size, 1);
  assert.equal(users.has('bot1'), true);
  assert.equal(members.size, 2);
  assert.equal(members.has('bot1'), true);
  assert.equal(members.has('owner1'), true);
  assert.equal(messages.size, 0);
  assert.equal(getLastDailyRamReset()?.ts, res.ts);
});
