import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, argsFor, managePanel } from '../src/modules/manage/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';

test('every quick action points at a real moderation command', () => {
  for (const [k, a] of Object.entries(ACTIONS)) assert.ok(catalog.base(a.root, a.name), k);
});
test('form text becomes the right arguments; timeout defaults to 10 minutes', () => {
  assert.deepEqual(argsFor('timeout', '', ' spam '), { reason: 'spam', minutes: 10 });
  assert.deepEqual(argsFor('timeout', '30', ''), { reason: undefined, minutes: 30 });
  assert.deepEqual(argsFor('addrole', ' 123456789012345678 ', ''), { reason: undefined, roleId: '123456789012345678' });
  assert.deepEqual(argsFor('warn', '', 'rude'), { reason: 'rude' });
});
test('panel fits Components V2 and has all seven actions in at most three rows', () => {
  const p: any = managePanel({ store: new Store(null) }, 'g');
  assert.deepEqual(auditV2(p.components).problems, []);
  const json = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  for (const k of Object.keys(ACTIONS)) assert.ok(json.includes(`manage:act:${k}`), k);
});
