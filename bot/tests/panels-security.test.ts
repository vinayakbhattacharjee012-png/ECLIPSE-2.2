import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { V2, auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';
import { DEFAULT_PAGES, newState, pagesOf, scrollPage, verifyNote } from '../src/modules/verification/scroll.ts';
import { component, reviewCard, type Item } from '../src/modules/aimod/index.ts';
import { Store } from '../src/storage/store.ts';

const valid = (p: any) => { assert.ok(p.flags & V2); assert.equal(mixesLegacy(p), false); assert.deepEqual(auditV2(p.components).problems, []); };

test('verification pages and notes are private V2 cards with no attachments, even at the page-size limit', () => {
  const big = ['x'.repeat(3800)], st = newState(() => 0);
  for (const p of [scrollPage('scroll', DEFAULT_PAGES, 0, st, 'G'), scrollPage('emoji', pagesOf('emoji'), 3, st, 'G'), scrollPage('fast', big, 0, st, 'G'), verifyNote('success', '✅ Verified!', 'hi')]) {
    valid(p); assert.ok(p.flags & MessageFlags.Ephemeral); assert.equal(p.files, undefined);
  }
});

test('AI review: a queue item posted as an embed is upgraded to the card on decision', async () => {
  const store = new Store(null), it: Item = { id: 'a1', gid: 'g1', ch: 'c1', msg: 'm1', uid: 'u1', label: 'spam', confidence: 60, band: 'uncertain', reason: 'r', excerpt: 'e', status: 'pending', ts: 1 } as any;
  valid(reviewCard(it)); store.set('aiq', 'g1:a1', it);
  const edits: any[] = [];
  const i: any = { customId: 'aimod:act:a1:dismiss', guildId: 'g1', user: { id: 'mod' }, memberPermissions: { has: () => true },
    message: { flags: { has: () => false }, edit: async (p: any) => void edits.push(p) }, reply: async () => {} };
  await component!(i, { store, client: null } as any);
  assert.ok(edits[0].flags & V2); assert.equal(edits[0].content, null); assert.deepEqual(edits[0].embeds, []);
  assert.match(JSON.stringify(edits[0].components[0].toJSON()), /Outcome\*\* · Dismissed/);
});
