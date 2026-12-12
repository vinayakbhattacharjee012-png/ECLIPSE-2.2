import assert from 'node:assert/strict';
import { test } from 'node:test';
import { H } from '../src/modules/moderation.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { factCard } from '../src/ui/cards.ts';

const long = 'x'.repeat(1200), user = { id: '111111111111111111', tag: 'user#0001', createdTimestamp: 1e12, displayAvatarURL: () => 'https://cdn.example/a.png' };
const ok = (p: any) => { assert.equal(p.embeds, undefined); assert.equal(p.content, undefined); assert.deepEqual(auditV2(p.components).problems, []); return JSON.stringify(p.components.map((c: any) => c.toJSON())); };

test('staff lists stay inside Components V2 limits with worst-case data, and are private', async () => {
  const s = new Store(null), c: any = { store: s, guild: { id: 'g1' }, a: { user, moderator: undefined }, actor: { id: '9', user: { tag: 'mod#1' } }, member: async () => null };
  s.set('mnotes', `g1:${user.id}`, Array.from({ length: 25 }, (_, i) => ({ by: '9', ts: 1e12 + i, text: long })));
  for (let i = 1; i <= 30; i++) s.set('cases', `g1:${i}`, { n: i, type: 'ban', userId: user.id, modId: '9', reason: long, ts: 1e12 + i });
  for (const k of ['notes', 'cases', 'modlog', 'history'] as const) { const p: any = await H[k](c); ok(p); assert.ok(p.flags & 64, `${k} is ephemeral`); }
  const n: any = await H.notes(c); assert.equal(n.files, undefined, 'avatar is a URL, nothing to upload'); assert.match(ok(n), /cdn\.example\/a\.png/);
});

test('fact values: plain text boxed, mentions kept, backticks cannot break the box, multi-line quoted', () => {
  const t = ok(factCard({ tone: 'brand', title: 'T', fields: [['A', 'plain `x` text'], ['B', '<@1>'], ['C', 'one\ntwo']] }));
  assert.match(t, /`plain 'x' text`/); assert.match(t, /\*\*B\*\* · <@1>/); assert.match(t, /> one\\n> two/);
});
