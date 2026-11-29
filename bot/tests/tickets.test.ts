import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags } from 'discord.js';
import { MAX_TYPES, PRESETS, formatTranscript, isStaff, parseReasons, slug, ticketName, validPattern, validateType, freshCfg, type Ticket, type TicketType } from '../src/modules/tickets/config.ts';
import { H, panelPayload, ticketCard } from '../src/modules/tickets/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';

const mk = (i: number): TicketType => ({ id: `type-${i}`, label: `Label ${i} `.repeat(8).trim().slice(0, 80), emoji: '🎫', description: 'd'.repeat(100), roles: ['111111111111111111'], reasons: Array.from({ length: 10 }, (_, k) => `Reason ${k} `.repeat(10).trim().slice(0, 80)), welcome: 'w'.repeat(500), priority: 'high' });
const cfgWith = (n: number) => { const c = freshCfg(); for (let i = 0; i < n; i++) c.types[`type-${i}`] = mk(i); return c; };

test('type fields are validated before they can break a panel', () => {
  assert.equal(validateType(mk(1)), null);
  assert.match(validateType({ ...mk(1), id: '' })!, /id/); assert.match(validateType({ ...mk(1), label: '' })!, /Label/); assert.match(validateType({ ...mk(1), description: 'x'.repeat(101) })!, /Description/);
  assert.match(validateType({ ...mk(1), emoji: 'not-an-emoji' })!, /Emoji/); assert.equal(validateType({ ...mk(1), emoji: '<:wave:123456789012345678>' }), null);
  assert.match(validateType({ ...mk(1), priority: 'asap' as any })!, /Priority/);
  for (const p of PRESETS) assert.equal(validateType({ ...p, roles: [] }), null, p.id);
});
test('ids, reasons, names and patterns are sanitised', () => {
  assert.equal(slug('  Ban Appeal!! '), 'ban-appeal'); assert.equal(slug('Ünï Cödé'), 'uni-code'); assert.equal(slug('!!!'), '');
  assert.deepEqual(parseReasons('Billing | Bug\nBilling |  | Other'), ['Billing', 'Bug', 'Other']); assert.equal(parseReasons('a|b|c|d|e|f|g|h|i|j|k|l').length, 10);
  assert.equal(ticketName('{type}-{number}', 'support', 7, 'Bob'), 'support-0007'); assert.equal(ticketName('{user}-{number}', 'x', 12, 'Bob The Builder!'), 'bob-the-builder-0012');
  assert.equal(ticketName('@everyone', 'x', 3, 'u'), 'everyone'); assert.equal(ticketName('{user}', 'x', 5, '###'), 'ticket-0005');
  assert.ok(validPattern('{type}-{number}')); assert.ok(!validPattern('{type}')); assert.ok(!validPattern('{number}'.repeat(10)));
});
test('staff means Manage Messages or a handler role of that type', () => {
  assert.ok(isStaff([], { roles: [] }, true)); assert.ok(isStaff(['r1'], { roles: ['r1', 'r2'] }, false)); assert.ok(!isStaff(['r3'], { roles: ['r1'] }, false)); assert.ok(!isStaff(['r1'], undefined, false));
});
test('transcript has a header, every line and attachments', () => {
  const t = formatTranscript(['Ticket #0001'], [{ ts: '2026-01-01T00:00:00Z', author: 'a#1', content: 'hi', attachments: ['https://x/y.png'] }]);
  assert.match(t, /^Ticket #0001\n-{48}\n\[2026-01-01T00:00:00Z\] a#1: hi https:\/\/x\/y\.png$/); assert.match(formatTranscript(['h'], []), /\(no messages\)/);
});
test('panel (10 buttons / 25 select) and ticket card stay inside Components V2 limits', () => {
  for (const [n, style] of [[10, 'buttons'], [25, 'select']] as const) {
    const cfg = cfgWith(n), p: any = panelPayload(cfg, Object.keys(cfg.types), style, 'T'.repeat(100), 'D'.repeat(500)), a = auditV2(p.components);
    assert.deepEqual(a.problems, [], `${style}: ${a.problems}`); assert.ok(Number(p.flags) & MessageFlags.IsComponentsV2); assert.equal(mixesLegacy(p), false);
    const ids = JSON.stringify(p.components.map((c: any) => c.toJSON())).match(/"custom_id":"([^"]+)"/g)!.map((m) => m.slice(13, -1)); assert.ok(ids.every((i) => i.length <= 100)); assert.ok(ids.length >= 1);
  }
  const t: Ticket = { gid: 'g', owner: '222222222222222222', type: 'type-1', number: 9999, reason: 'r'.repeat(100), details: 'x'.repeat(1000), priority: 'urgent', created: Date.now(), claimed: '333333333333333333', shot: 'https://cdn.example/' + 'a'.repeat(200) + '.png' };
  const c: any = ticketCard(t, mk(1)); assert.deepEqual(auditV2(c.components).problems, []); assert.match(JSON.stringify(c.components.map((x: any) => x.toJSON())), /Unclaim/);
  assert.match(JSON.stringify((ticketCard({ ...t, claimed: undefined }, undefined) as any).components.map((x: any) => x.toJSON())), /"label":"Claim"/);
});
test('every ticket command is registered, has a handler, and fits Discord limits', () => {
  const subs = catalog.bases.filter((b) => b.root === 'ticket'); assert.ok(subs.length >= 15 && subs.length <= 25, String(subs.length));
  for (const n of ['setup', 'quicksetup', 'type-add', 'type-edit', 'type-remove', 'types', 'panel', 'claim', 'unclaim', 'transfer', 'close', 'transcript', 'adduser', 'removeuser', 'rename', 'priority', 'move', 'info', 'list']) { assert.ok(subs.some((b) => b.name === n), n); assert.equal(typeof H[`ticket.${n}`], 'function', n); }
  const add = subs.find((b) => b.name === 'type-add')!; assert.ok(add.opts.some((o) => o.n === 'category' && o.t === 'c') && add.opts.some((o) => o.n === 'reasons') && add.opts.length <= 25);
  assert.equal(MAX_TYPES, 25);
});
