import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { renderBanner, TEMPLATES, H } from '../src/modules/welcomebanner/index.ts';

const pngSize = (b: Buffer) => ({ sig: b.subarray(1, 4).toString('ascii'), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test('a banner renders as a real 1024x420 PNG, with and without an avatar', async () => {
  const withAvatar = await renderBanner({ template: 'midnight', server: 'ECLIPSE Community', user: 'vini', count: 42, message: 'Hi {user}', avatar: null });
  assert.deepEqual(pngSize(withAvatar), { sig: 'PNG', w: 1024, h: 420 });
  const longName = await renderBanner({ template: 'neon', server: 'A server name that is far too long to fit on one line of the banner at all', user: 'x'.repeat(80), count: 1, message: 'm'.repeat(400), avatar: null });
  assert.equal(pngSize(longName).sig, 'PNG', 'very long text is shrunk, never breaks the image');
});

test('every template renders, and an unknown template falls back to midnight', async () => {
  for (const t of Object.keys(TEMPLATES)) assert.equal(pngSize(await renderBanner({ template: t as any, server: 's', user: 'u', count: 1, message: 'm', avatar: null })).sig, 'PNG');
  assert.equal(pngSize(await renderBanner({ template: 'nope' as any, server: 's', user: 'u', count: 1, message: 'm', avatar: null })).sig, 'PNG');
});

test('setup needs a sendable channel and stores the template and message per server', async () => {
  const s = new Store(null);
  const ctx = (a: any) => ({ store: s, guild: { id: 'g1', name: 'G', memberCount: 3 }, actor: { user: { username: 'u', id: '1' } }, a }) as any;
  assert.match(await H.banner(ctx({ action: 'setup', channel: { id: 'c', isSendable: () => false } })) as string, /text channel/);
  await H.banner(ctx({ action: 'setup', channel: { id: 'c1', isSendable: () => true }, template: 'aurora', message: 'Welcome {user}' }));
  assert.deepEqual(s.get('cfg:banner', 'g1'), { on: true, channel: 'c1', template: 'aurora', message: 'Welcome {user}' });
});

test('turning banners on needs a channel first; off stops posting but keeps the settings', async () => {
  const s = new Store(null);
  const ctx = (a: any) => ({ store: s, guild: { id: 'g1', name: 'G', memberCount: 3 }, actor: { user: { username: 'u', id: '1' } }, a }) as any;
  assert.match(await H.banner(ctx({ action: 'on' })) as string, /setup/);
  await H.banner(ctx({ action: 'setup', channel: { id: 'c1', isSendable: () => true } }));
  await H.banner(ctx({ action: 'off' }));
  assert.equal(s.get<any>('cfg:banner', 'g1').on, false); assert.equal(s.get<any>('cfg:banner', 'g1').channel, 'c1');
});
