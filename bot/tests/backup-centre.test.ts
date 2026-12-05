import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { takeSnapshot, H } from '../src/modules/backups/index.ts';
import { centreView, checksum, metaOf, validate, fmtBytes, sizeOf } from '../src/modules/backups/centre.ts';

const guild = (): any => ({ id: 'g1', name: 'T', ownerId: 'o', verificationLevel: 0, defaultMessageNotifications: 0, explicitContentFilter: 0, afkTimeout: 0, preferredLocale: 'en-US', premiumProgressBarEnabled: false,
  roles: { cache: new Map([['r1', { id: 'r1', name: 'Mod', color: 0, hoist: false, mentionable: false, permissions: { bitfield: 8n }, position: 1, managed: false }]]) },
  channels: { cache: new Map([['c1', { id: 'c1', name: 'general', type: 0, parentId: null }]]) } });

test('every new backup gets a unique code and a matching SHA-256 checksum', () => {
  const s = new Store(null), g = guild(), a = takeSnapshot({ store: s }, g, false, 'u1'), b = takeSnapshot({ store: s }, g, true);
  const ma = metaOf(s, 'g1', a)!, mb = metaOf(s, 'g1', b)!;
  assert.match(ma.code, /^ECLIPSE-BKP-[0-9A-F]{8}$/); assert.notEqual(ma.code, mb.code);
  assert.equal(ma.by, 'u1'); assert.equal(ma.auto, false); assert.equal(mb.auto, true);
  const snap = s.get<any>('snap', `g1:${a}`); assert.equal(ma.sum, checksum(snap));
  assert.equal(validate(snap, ma).ok, true);
});

test('validate catches changed data, broken structure, and old backups without a checksum', () => {
  const s = new Store(null), n = takeSnapshot({ store: s }, guild()), snap = s.get<any>('snap', `g1:${n}`), m = metaOf(s, 'g1', n)!;
  assert.match(validate({ ...snap, roles: [] }, m).text, /mismatch/);
  assert.equal(validate({ v: 2 } as any, m).ok, false);
  assert.match(validate(snap, undefined).text, /No checksum/);
});

test('retention and delete remove the metadata with the backup', async () => {
  const s = new Store(null), g = guild(); s.set('cfg:backup', 'g1', { hours: 0, keep: 2 });
  for (let k = 0; k < 3; k++) takeSnapshot({ store: s }, g);
  assert.equal(s.get('snapMeta', 'g1:1'), undefined, 'oldest pruned with its meta');
  await H['backup.delete']({ store: s, client: null, guild: g, actor: { id: 'o' }, a: { id: 2 } } as any);
  assert.equal(s.get('snap', 'g1:2'), undefined); assert.equal(s.get('snapMeta', 'g1:2'), undefined);
});

test('Backup Centre stats come from the stored backups', () => {
  const s = new Store(null), g = guild(); takeSnapshot({ store: s }, g); takeSnapshot({ store: s }, g, true);
  const txt = JSON.stringify(centreView({ store: s }, g).components[0].toJSON());
  const bytes = sizeOf(s.get<any>('snap', 'g1:1')) + sizeOf(s.get<any>('snap', 'g1:2'));
  assert.match(txt, /Backups\*\* · 2\/10/); assert.match(txt, /Manual \/ auto\*\* · 1 \/ 1/); assert.ok(txt.includes(fmtBytes(bytes)));
  assert.ok(!/ECLIPSE-BKP-[0-9A-F]{8}/.test(txt), 'codes are never shown on the panel');
  const auto = JSON.stringify(centreView({ store: s }, g, 0, 'auto').components[0].toJSON());
  assert.ok(auto.includes('**#2**') && !auto.includes('**#1**'));
});
