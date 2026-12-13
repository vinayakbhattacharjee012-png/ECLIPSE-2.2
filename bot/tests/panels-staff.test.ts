import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { V2, auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';
import { MAX_Q, panelCard, questionMsg, reviewCard } from '../src/modules/apply/index.ts';
import { appCard } from '../src/modules/applications/index.ts';

const txt = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const valid = (p: any) => { assert.ok(p.flags & V2); assert.equal(mixesLegacy(p), false); assert.deepEqual(auditV2(p.components).problems, []); };
const long = 'a'.repeat(1500);

test('recruitment review card: ten maxed answers, scores, notes, ping and history fit V2 limits; full view is private and read-only', () => {
  const a: any = { id: 7, gid: 'g', uid: 'u1', name: 'bob', pos: 'moderator', status: 'pending', ts: 1_700_000_000_000, started: 1_699_999_000_000,
    answers: Array.from({ length: MAX_Q }, (_, k) => ({ q: `Question ${k} ${'q'.repeat(200)}`, a: long })), scores: Array.from({ length: MAX_Q }, () => ({ s: 40, note: 'n'.repeat(200) })),
    cats: Array(MAX_Q).fill('Judgement'), notes: [{ by: 'm', t: long }, { by: 'm2', t: long }], iv: { status: 'requested', note: long, alt: long },
    hist: Array.from({ length: 30 }, (_, k) => ({ ts: k, by: 'm', what: 'note', note: 'x'.repeat(80) })), follow: [] };
  const card = reviewCard(a, { name: 'G' }, { ping: '<@&rv> new application' }); valid(card);
  assert.match(txt(card), /<@&rv> new application/); assert.match(txt(card), /apply:a:7:approve/); assert.match(txt(card), /apply:full:7/);
  const full = reviewCard(a, { name: 'G' }, { full: true }); valid(full);
  assert.ok(full.flags & MessageFlags.Ephemeral); assert.doesNotMatch(txt(full), /apply:a:7/);
  valid(panelCard({ name: 'G' })); assert.match(txt(panelCard({ name: 'G' }, { closed: true, cooldown: 14, hours: 24 })), /Closed/);
  const q = questionMsg({ n: 0, qs: [{ q: 'Why?', cat: 'Motivation' }] as any }); valid(q); assert.equal(q.files, undefined);
});

test('staff application card: eight long answers fit, buttons switch off after a decision', () => {
  const app: any = { id: '3', uid: 'u', tag: 'bob', accountAgeDays: 400, ts: 1, status: 'pending', answers: Array.from({ length: 8 }, (_, k) => ({ question: `Q${k}`, answer: long })) };
  const open = appCard(app, { name: 'G' }); valid(open);
  const off = appCard({ ...app, status: 'approved', reviewer: 'm' }, { name: 'G' }); valid(off);
  assert.match(txt(off), /Reviewed by\*\* · <@m>/); assert.match(txt(off), /"custom_id":"staffapp:approve:3"[^}]*"disabled":true|"disabled":true[^}]*"custom_id":"staffapp:approve:3"/);
});
