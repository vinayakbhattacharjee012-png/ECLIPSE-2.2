import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearGuildCopies } from '../src/core/register.ts';

test('a global deploy clears old server-only copies, so each command shows once', async () => {
  const puts: string[] = [];
  const rest = {
    get: async (route: string) => {
      if (route.includes('/guilds/2/')) return [];
      if (route.includes('/guilds/3/')) throw Object.assign(new Error('Missing Access'), { code: 50001 });
      return [{ name: 'giveaway' }, { name: 'ban' }];
    },
    put: async (route: string, o: any) => { puts.push(`${route} ${JSON.stringify(o.body)}`); },
  };
  assert.equal(await clearGuildCopies(rest as any, 'app', new Set(['1', '2', '3'])), 1);
  assert.deepEqual(puts, ['/applications/app/guilds/1/commands []'], 'only the server that had copies is touched');
  assert.equal(await clearGuildCopies(rest as any, 'app'), 0, 'no server list: nothing to do');
});
