import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { V2, auditV2, editFor, mixesLegacy, panel } from '../src/ui/componentsV2.ts';
import { card as pollCard, component as pollComponent, historyCard, type Poll } from '../src/modules/polls/index.ts';
import { card as eventCard } from '../src/modules/events/index.ts';
import { isSticky, stickyCard } from '../src/modules/sticky/index.ts';
import { Store } from '../src/storage/store.ts';

const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const valid = (p: any) => { assert.ok(p.flags & V2); assert.equal(mixesLegacy(p), false); assert.deepEqual(auditV2(p.components).problems, []); };

test('editFor: V2 messages get a plain edit; embed messages are switched in place with old fields cleared', () => {
  const p = panel({ title: 'x', body: ['y'] });
  const same = editFor({ flags: { has: (f: number) => f === V2 } }, p) as any;
  assert.equal(same.files, undefined); assert.equal('embeds' in same, false);
  const up = editFor({ flags: { has: () => false } }, p) as any;
  assert.ok(up.flags & V2); assert.equal(up.content, null); assert.deepEqual(up.embeds, []); assert.ok(up.files.length, 'icon uploaded for the thumbnail');
  assert.deepEqual(editFor(null, p), up, 'unknown message: treated as an embed message');
});

const poll = (o: Partial<Poll> = {}): Poll => ({ id: 1, gid: 'g1', ch: 'c', by: 'u', q: 'Best fruit?', desc: '', opts: Array.from({ length: 10 }, (_, k) => `Option ${k + 1} ${'x'.repeat(90)}`), mode: 'single', max: 1, anon: false, hide: false, roles: [], status: 'open', end: 0, created: 1, ...o } as any);

test('poll card: ten long options, an image and both control rows stay within V2 limits; private view has no controls', () => {
  const p = pollCard(poll({ img: 'https://x.test/a.png', desc: 'd'.repeat(600) }), {}, { name: 'G' });
  valid(p); assert.match(txt(p), /"type":12/, 'image shown as a media gallery'); assert.match(txt(p), /polls:s:1/);
  const view = pollCard(poll(), {}, { name: 'G' }, {}); valid(view);
  assert.ok(view.flags & MessageFlags.Ephemeral); assert.doesNotMatch(txt(view), /polls:s:1/);
  assert.match(txt(pollCard(poll(), {}, { name: 'G' }, { extra: '**Voters**\n<@u1> → A' })), /Voters/);
});

test('poll history pages with buttons that update in place', async () => {
  const s = new Store(null); for (let n = 1; n <= 10; n++) s.set('poll', `g1:${n}`, poll({ id: n, status: 'closed' }));
  const first = historyCard(s, 'g1', 0); valid(first); assert.match(txt(first), /1 of 2/); assert.match(txt(first), /#10\*\*/);
  let upd: any; await pollComponent!({ customId: 'polls:hist:1', guildId: 'g1', update: async (p: any) => { upd = p; } } as any, { store: s } as any);
  assert.match(txt(upd), /2 of 2/); assert.equal(upd.files, undefined);
  assert.match(txt(historyCard(new Store(null), 'g1', 0)), /No closed polls yet/);
});

test('event card: public with buttons, private view without; sticky card is found again after a restart', () => {
  const e: any = { n: 3, gid: 'g', ch: 'c', title: 'Movie night', desc: '', cat: 'fun', host: 'h', co: [], start: 1_700_000_000_000, end: 0, cap: 2, going: ['a', 'b'], wait: ['c'], here: [], status: 'open', reminded: [], ts: 1 };
  const pub = eventCard(e, { name: 'G' }), priv = eventCard(e, { name: 'G' }, true);
  valid(pub); valid(priv); assert.match(txt(pub), /Join waitlist/); assert.match(txt(pub), /Full · waitlist open/); assert.doesNotMatch(txt(priv), /events:r:3/);
  const sc = stickyCard({ text: 'Read the rules' }); valid(sc); assert.equal(sc.files, undefined);
  assert.ok(isSticky({ flags: { has: () => true }, components: sc.components }));
  assert.ok(isSticky({ embeds: [{ footer: { text: '📌 Sticky message' } }] }), 'old embed sticky still found');
  assert.equal(isSticky({ flags: { has: () => true }, components: [] }), false);
});
