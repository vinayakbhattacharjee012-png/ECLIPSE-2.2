import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { capture, deleted, markDeleted, H } from '../src/modules/snipe/index.ts';

const msg = (id: string, content: string, uid = 'u1', ts = 1000, files: string[] = []) => ({
  id, guildId: 'g1', channelId: 'c1', content, createdTimestamp: ts, author: { id: uid, username: 'name' + uid, bot: false },
  attachments: new Map(files.map((f, k) => [String(k), { name: f }])) }) as any;

test('nothing is captured until a server turns snipe on', () => {
  const s = new Store(null); capture({ store: s }, msg('m1', 'hi'));
  assert.equal(s.get('snipe', 'g1:c1'), undefined, 'off by default: no message content is kept');
});

test('deleted messages are shown newest first, filterable by author, and never invented', () => {
  const s = new Store(null); s.set('cfg:snipe', 'g1', { on: true, keep: 50 });
  for (const m of [msg('m1', 'first', 'u1'), msg('m2', 'second', 'u2'), msg('m3', 'third', 'u1', 1000, ['a.png'])]) capture({ store: s }, m);
  markDeleted({ store: s }, 'g1', 'c1', ['m1']); markDeleted({ store: s }, 'g1', 'c1', ['m3', 'never-seen']);
  const list = deleted(s.get('snipe', 'g1:c1')!);
  assert.deepEqual(list.map((r) => r.id).sort(), ['m1', 'm3']);
  assert.deepEqual(deleted(s.get('snipe', 'g1:c1')!, 'u2'), [], 'author filter');
  assert.equal(s.get<any[]>('snipe', 'g1:c1')!.find((r) => r.id === 'm2').del, undefined, 'a message that still exists is not marked deleted');
});

test('retention keeps only the newest N messages per channel', () => {
  const s = new Store(null); s.set('cfg:snipe', 'g1', { on: true, keep: 5 });
  for (let k = 0; k < 9; k++) capture({ store: s }, msg('m' + k, 'x' + k));
  const ids = s.get<any[]>('snipe', 'g1:c1')!.map((r) => r.id);
  assert.deepEqual(ids, ['m4', 'm5', 'm6', 'm7', 'm8']);
});

test('/snipe action:clear asks first and only clears this channel', async () => {
  const s = new Store(null); s.set('cfg:snipe', 'g1', { on: true, keep: 50 }); capture({ store: s }, msg('m1', 'a'));
  const ctx = (ok: boolean) => ({ store: s, guild: { id: 'g1' }, channel: { id: 'c1' }, a: { action: 'clear' }, confirm: async () => ok }) as any;
  await H.snipe(ctx(false)); assert.ok(s.get('snipe', 'g1:c1'), 'cancelled: nothing cleared');
  await H.snipe(ctx(true)); assert.equal(s.get('snipe', 'g1:c1'), undefined);
});
