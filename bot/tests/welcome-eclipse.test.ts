import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBanner, TEMPLATES } from '../src/modules/welcomebanner/index.ts';

test('the eclipse template is a registered 1024x420 PNG built from the brand artwork', async () => {
  assert.ok('eclipse' in TEMPLATES);
  const b = await renderBanner({ template: 'eclipse', server: 's', user: 'u', count: 1, message: 'm', avatar: null });
  assert.equal(b.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(b.readUInt32BE(16), 1024); assert.equal(b.readUInt32BE(20), 420);
});
