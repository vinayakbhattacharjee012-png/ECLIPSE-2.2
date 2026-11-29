import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, MessageFlags } from 'discord.js';
import { Limiter } from '../src/core/limiter.ts';
import { bindArgs, DEFAULT_PREFIX, hook as prefixHook, resolveBase, tokenize, usage } from '../src/modules/prefix/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { Store } from '../src/storage/store.ts';

const guild: any = {
  client: {
    users: {
      fetch: async (id: string) => {
        if (id !== '123456789012345678') throw new Error('nope');
        return { id };
      },
    },
  },
  roles: { cache: new Map() },
  channels: { cache: new Map() },
};

test('tokenize keeps quoted text together', () => {
  assert.deepEqual(tokenize('mod ban "bad guy" 2'), ['mod', 'ban', 'bad guy', '2']);
});

test('resolveBase finds grouped, single-feature and unknown commands', () => {
  assert.equal(resolveBase(['mod', 'kick'])?.base.handlerKey, 'moderation.mod.kick');
  assert.equal(resolveBase(['kick', 'kick'])?.base.root, 'kick');
  assert.equal(resolveBase(['nope']), undefined);

  // Every catalog base resolves via prefix tokens
  for (const b of catalog.bases) {
    const tokens = b.root === b.name ? [b.root] : [b.root, b.name];
    const r = resolveBase(tokens);
    assert.ok(r, `Missing prefix match for ${b.handlerKey}`);
    assert.equal(r!.base.handlerKey, b.handlerKey);
  }
});

test('bindArgs maps mentions, numbers and trailing text', async () => {
  const kick = resolveBase(['mod', 'kick'])!.base;
  const ok: any = await bindArgs(guild, kick, ['<@123456789012345678>', 'too', 'loud']);
  assert.equal(ok.a.user.id, '123456789012345678');
  assert.equal(ok.a.reason, 'too loud');
  assert.match(((await bindArgs(guild, kick, [])) as any).err, /Missing/);
  assert.equal(((await bindArgs(guild, kick, ['ghost'])) as any).err, '`user`: give a mention or user ID.');
  const gw = resolveBase(['giveaway', 'start'])!.base;
  const g: any = await bindArgs(guild, gw, tokenize('"Nitro" 10'));
  assert.equal(g.a.prize, 'Nitro');
  assert.equal(g.a.minutes, 10);
  assert.match(usage('e.', gw), /^Usage: `e\.giveaway start <prize> <minutes>/);

  // Duration shorthand also works on minutes option
  const gwDur: any = await bindArgs(guild, gw, tokenize('"Nitro" 2h'));
  assert.equal(gwDur.a.minutes, 120);
});

test('prefix hook executes commands and sends non-ephemeral Components V2 replies', async () => {
  const listeners: Record<string, ((...args: any[]) => any)[]> = {};
  const store = new Store(null);
  const replies: any[] = [];
  const me: any = { id: 'bot', roles: { highest: { position: 10 } }, permissions: { has: () => true } };
  const actor: any = {
    id: 'admin1',
    user: { id: 'admin1', tag: 'Admin#1', bot: false },
    roles: { highest: { position: 9 }, cache: new Collection() },
    permissions: { has: () => true },
  };
  const testGuild: any = {
    id: 'g1',
    name: 'Prefix Server',
    ownerId: 'admin1',
    shardId: 0,
    members: { me, fetchMe: async () => me, fetch: async () => actor },
    roles: { cache: new Collection() },
    channels: { cache: new Collection() },
  };
  const deps: any = {
    client: {
      user: { id: 'bot', username: 'Eclipse' },
      ws: { ping: 22, shards: { size: 1 } },
      guilds: { cache: new Collection([['g1', testGuild]]) },
      on: (ev: string, fn: (...a: any[]) => any) => {
        (listeners[ev] ??= []).push(fn);
      },
    },
    store,
    limiter: new Limiter(),
  };

  prefixHook!(deps);
  assert.equal(listeners.messageCreate.length, 1);

  const emitMsg = async (content: string) => {
    const msg: any = {
      content,
      guildId: 'g1',
      guild: testGuild,
      inGuild: () => true,
      author: actor.user,
      member: actor,
      channel: { id: 'c1' },
      reply: async (p: any) => {
        replies.push(p);
        return { id: 'r1' };
      },
    };
    await listeners.messageCreate[0](msg);
  };

  await emitMsg(`${DEFAULT_PREFIX}ping`);
  assert.equal(replies.length, 1);
  assert.ok((replies[0].flags & MessageFlags.IsComponentsV2) !== 0);
  assert.equal(replies[0].flags & MessageFlags.Ephemeral, 0);

  await emitMsg(`${DEFAULT_PREFIX}prefix set ?`);
  assert.equal(store.get('cfg:prefix', 'g1'), '?');

  await emitMsg('?logs panel');
  assert.ok((replies.at(-1).flags & MessageFlags.IsComponentsV2) !== 0);
  assert.equal(replies.at(-1).flags & MessageFlags.Ephemeral, 0);
});
