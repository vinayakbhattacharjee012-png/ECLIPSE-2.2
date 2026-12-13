import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { V2, auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';
import { card } from '../src/modules/util.ts';
import { component as communityComponent } from '../src/modules/community.ts';
import { H as akiH, component as akiComponent } from '../src/modules/akinator.ts';
import { Store } from '../src/storage/store.ts';

const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const valid = (p: any) => { assert.ok(p.flags & V2); assert.equal(mixesLegacy(p), false); assert.deepEqual(auditV2(p.components).problems, []); };
const buttons = (p: any) => p.components[0].toJSON().components.filter((x: any) => x.type === 1).flatMap((r: any) => r.components);

test('card(): no bundled icon unless an avatar is given; image, buttons and private flag are optional', () => {
  const plain = card('T', 'x'.repeat(5000)); valid(plain); assert.equal(plain.files, undefined); assert.doesNotMatch(txt(plain), /"type":11/);
  const rich = card('T', 'd', undefined, { thumbUrl: 'https://x.test/a.png', image: 'https://x.test/b.png', ephemeral: true }); valid(rich);
  assert.match(txt(rich), /"type":11/); assert.match(txt(rich), /"type":12/); assert.ok(rich.flags & MessageFlags.Ephemeral);
  assert.equal(card('T').components[0].toJSON().accent_color, 0x7c3aed);
});

test('old /poll: a vote redraws the card with its buttons still on it (they live inside the card now)', async () => {
  const store = new Store(null); store.set('poll', 'm1', { opts: ['A', 'B'], votes: {}, q: 'Pick', end: Date.now() + 60_000 });
  let upd: any;
  await communityComponent!({ customId: 'community:poll:1', user: { id: 'u' }, message: { id: 'm1', flags: { has: () => true } }, update: async (p: any) => { upd = p; } } as any, { store } as any);
  valid(upd); assert.match(txt(upd), /B — 1/); assert.deepEqual(buttons(upd).map((b: any) => b.custom_id), ['community:poll:0', 'community:poll:1']);
});

test('akinator: the first card pings the player inside the card; answers redraw it in place', async () => {
  const store = new Store(null), sent: any[] = [];
  const channel = { send: async (p: any) => { sent.push(p); return { id: 'g1' }; } };
  await akiH.start({ a: {}, actor: { id: 'p1' }, channel, store } as any);
  valid(sent[0]); assert.match(txt(sent[0]), /<@p1>/); assert.deepEqual(sent[0].allowedMentions, { users: ['p1'] }); assert.equal(sent[0].content, undefined);
  let upd: any;
  await akiComponent!({ customId: 'akinator:a:0', user: { id: 'p1' }, guildId: 'g', message: { id: 'g1', flags: { has: () => true } }, update: async (p: any) => { upd = p; } } as any, { store } as any);
  assert.ok(upd.flags & V2); assert.equal(upd.files, undefined); assert.ok(buttons(upd).length >= 2);
});
