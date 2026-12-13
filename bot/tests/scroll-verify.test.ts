import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PAGES, newState, pagesOf, quizOK, scrollPage } from '../src/modules/verification/scroll.ts';

const rowsOf = (p: any) => p.components.flatMap((c: any) => c.toJSON().components.filter((x: any) => x.type === 1));
const ids = (p: any) => rowsOf(p).flatMap((r: any) => r.components.map((c: any) => `${c.custom_id}${c.disabled ? '(off)' : ''}`));
const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
test('the final step only appears on the last page', () => {
  const st = newState(() => 0.3), pages = pagesOf('scroll');
  assert.equal(pages.length, DEFAULT_PAGES.length);
  assert.deepEqual(ids(scrollPage('scroll', pages, 0, st, 'G')), ['verification:pg:-1(off)', 'verification:noop(off)', 'verification:pg:1']);
  assert.deepEqual(ids(scrollPage('scroll', pages, 3, st, 'G')), ['verification:pg:2', 'verification:noop(off)', 'verification:pg:4(off)', 'verification:ok']);
  assert.match(txt(scrollPage('scroll', pages, 0, st, 'G')), /Progress\*\* · (■□□□□□□□□□|■■■□□□□□□□) 1\/4/);
});
test('emoji challenge names one of five distinct emojis; quiz shows the question', () => {
  const st = newState(() => 0.5); assert.equal(new Set(st.choices).size, 5); assert.ok(st.target >= 0 && st.target < 5);
  const last = scrollPage('emoji', pagesOf('emoji'), 3, st, 'G');
  assert.ok(txt(last).includes(`Press the **${st.choices[st.target]}** button`)); assert.equal(ids(last).filter((x: string) => x.startsWith('verification:emo:')).length, 5);
  assert.match(txt(scrollPage('quiz', pagesOf('quiz'), 3, st, 'G', 'What is rule 1?')), /Final step.*What is rule 1\?/);
});
test('fast gate is one page with an instant verify; custom pages are respected', () => {
  const fast = pagesOf('fast', ['A', 'B']); assert.deepEqual(fast, ['A\n\nB']);
  assert.deepEqual(ids(scrollPage('fast', fast, 0, newState(), 'G')), ['verification:ok']);
});
test('quiz answers: case and spacing ignored, several answers allowed, empty never passes', () => {
  assert.equal(quizOK('  Be   RESPECTFUL ', 'be respectful|respect'), true); assert.equal(quizOK('respect', 'be respectful|respect'), true);
  assert.equal(quizOK('spam', 'be respectful'), false); assert.equal(quizOK('', '|'), false);
});

import { Store } from '../src/storage/store.ts';
import { saveQuarantine } from '../src/web/modules.ts';
test('dashboard: scroll gate settings are validated before saving', async () => {
  const s = new Store(null), role = (id: string) => ({ id, name: id, position: 1, managed: false, permissions: { bitfield: 0n, has: () => false } });
  const g: any = { id: 'g', ownerId: 'own', name: 'G', roles: { cache: new Map([['m', role('m')]]) }, channels: { cache: new Map([['c', { isSendable: () => true, send: async () => {} }]]) }, members: { me: { roles: { highest: { position: 9 } } } } };
  const own: any = { id: 'own', roles: { cache: new Map(), highest: { position: 99 } }, permissions: { has: () => true } }, d: any = { store: s, client: null };
  const base = { enabled: true, memberRole: 'm', channelId: 'c', pages: ['Rule one'] };
  assert.match((await saveQuarantine(d, g, own, { ...base, flow: 'nope' }, false) as any).error, /verification mode/);
  assert.match((await saveQuarantine(d, g, own, { ...base, flow: 'quiz' }, false) as any).error, /question/);
  assert.match((await saveQuarantine(d, g, own, { ...base, flow: 'scroll', pages: [] }, false) as any).error, /rules pages/);
  assert.equal((await saveQuarantine(d, g, own, { ...base, flow: 'quiz', question: 'Rule 1?', answer: 'one|1' }, false)).ok, true);
  assert.deepEqual([s.get<any>('cfg:verify', 'g').flow, s.get<any>('cfg:verify', 'g').answer, s.get<any>('cfg:verify', 'g').off], ['quiz', 'one|1', false]);
});
