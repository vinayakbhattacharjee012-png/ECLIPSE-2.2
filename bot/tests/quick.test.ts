import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags } from 'discord.js';
import { loadModule } from '../src/core/modules.ts';
import { ALIASES } from '../src/modules/quick/aliases.ts';
import { H, introCard } from '../src/modules/quick/index.ts';
import { mixesLegacy } from '../src/ui/componentsV2.ts';

test('every alias delegates to a real existing handler', async () => {
  for (const a of ALIASES) assert.equal(typeof (await loadModule(a.to[0])).H[a.to[1]], 'function', `${a.root} -> ${a.to.join('.')}`);
});
test('ping, commands and intro are Components V2 with no legacy content', async () => {
  const client: any = { user: { username: 'Eclipse' }, ws: { ping: 42 }, guilds: { cache: new Map([['g', {}]]) } };
  for (const p of [introCard(client), await H['ping.ping']({ client } as any) as any, await H['commands.commands']({} as any) as any]) {
    assert.ok(Number(p.flags) & MessageFlags.IsComponentsV2); assert.equal(mixesLegacy(p), false);
  }
});
