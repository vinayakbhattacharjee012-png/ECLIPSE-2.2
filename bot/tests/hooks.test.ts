import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from 'discord.js';
import { HOOK_MODULES, loadModule } from '../src/core/modules.ts';
import { scopedClient } from '../src/core/scope.ts';
import { Limiter } from '../src/core/limiter.ts';
import { Store } from '../src/storage/store.ts';
import { outranked } from '../src/modules/staff/tiers.ts';

test('all gateway hooks register cleanly on a client', async () => {
  const client = new Client({ intents: [1] }), store = new Store(null), deps = { client, store, limiter: new Limiter() };
  for (const m of HOOK_MODULES) (await loadModule(m)).hook?.({ ...deps, client: scopedClient(client, m, store) });
  assert.ok(client.listenerCount('messageCreate') >= 3); assert.ok(client.listenerCount('guildMemberAdd') >= 2); assert.ok(client.listenerCount('roleUpdate') >= 1); void client.destroy();
});
test('per-guild module toggle silences hook listeners', () => {
  const client = new Client({ intents: [1] }), store = new Store(null); let n = 0;
  scopedClient(client, 'afk', store).on('messageCreate', () => { n++; });
  client.emit('messageCreate', { guildId: 'g1' } as any); store.set('cfg:cfg', 'g1', { disabled: ['afk'] }); client.emit('messageCreate', { guildId: 'g1' } as any); client.emit('messageCreate', { guildId: 'g2' } as any);
  assert.equal(n, 2); void client.destroy(); assert.equal(outranked(3, 3), true);
});
