import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The standalone entry used to log in unconditionally, so running it beside the server doubled every reply.
test('the standalone bot logs in only from the instance lease callback', () => {
  const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('new InstanceLeaseManager('), 'standalone entry must claim the lease');
  assert.equal(/void client\.login\(/.test(src), false, 'no unconditional login');
  assert.equal((src.match(/client\.login\(env\.token\)/g) ?? []).length, 2, 'login only in takeover and reconnect paths');
});
