import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/storage/store.ts';

test('local store saves only changed keys and survives a reopen', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'eclipse-delta-')), 'store.json');
  const a = new Store(file);
  a.set('cfg:x', 'g1', { on: true });
  a.set('cases', 'g1:1', { n: 1 });
  a.set('cases', 'g1:2', { n: 2 });
  a.flush();
  a.set('cases', 'g1:1', { n: 1, reason: 'edited' });
  a.del('cases', 'g1:2');
  a.flush();

  const b = new Store(file);
  assert.deepEqual(b.get('cfg:x', 'g1'), { on: true });
  assert.deepEqual(b.get('cases', 'g1:1'), { n: 1, reason: 'edited' });
  assert.equal(b.get('cases', 'g1:2'), undefined);
});
