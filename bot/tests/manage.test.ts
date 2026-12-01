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
test('panel: member dropdown first; after a pick, every action is bound to that member and it fits V2 limits', () => {
  const before: any = managePanel({ store: new Store(null) }, 'g');
  assert.deepEqual(auditV2(before.components).problems, []);
  assert.ok(JSON.stringify(before.components.map((c: any) => c.toJSON())).includes('manage:pick'));
  const uid = '123456789012345678', p: any = managePanel({ store: new Store(null) }, 'g', uid);
  assert.deepEqual(auditV2(p.components).problems, []);
  const json = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  for (const k of Object.keys(ACTIONS)) assert.ok(json.includes(`manage:act:${k}:${uid}`), k);
});

import { assign as assignStaff } from '../src/modules/staff/index.ts';
import { emptyStaff } from '../src/modules/staff/tiers.ts';
import { STAFF } from '../src/modules/manage/index.ts';
test('staff buttons: owner can add Extra Owners, Extra Owners cannot; bots and the owner are refused', () => {
  const o = { ownerId: 'own', everyoneId: 'g', botIds: ['bot'] };
  assert.deepEqual(assignStaff(emptyStaff(), 0, STAFF.ext.slot, ['u1'], [], o) !== 'string' && (assignStaff(emptyStaff(), 0, STAFF.ext.slot, ['u1'], [], o) as any)['1'].u, ['u1']);
  assert.match(assignStaff(emptyStaff(), 1, '1', ['u1'], [], o) as string, /Server Owner/);
  assert.match(assignStaff(emptyStaff(), 0, '1', ['bot'], [], o) as string, /Bots/);
  assert.match(assignStaff(emptyStaff(), 0, '2', ['own'], [], o) as string, /Server Owner/);
  assert.deepEqual(Object.values(STAFF).map((s) => s.slot), ['1', '2']);
});
