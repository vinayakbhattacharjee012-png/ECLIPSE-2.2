import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { V2, auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';
import { navRow, onlyFor, pageOf, pager } from '../src/ui/nav.ts';
import { caseCard } from '../src/modules/casework/index.ts';
import { reportCard, summarize } from '../src/modules/modreport/index.ts';
import { PER_PAGE, component, listCard, type Appeal } from '../src/modules/appeals/index.ts';
import { COLOR } from '../src/ui/theme.ts';

const json = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const ok = (p: any) => { assert.ok(p.flags & V2); assert.equal(mixesLegacy(p), false); assert.deepEqual(auditV2(p.components).problems, []); };
const ids = (row: any) => row.toJSON().components.map((b: any) => b.custom_id);

test('pager clamps pages, keeps customIds unique and disables the ends', () => {
  assert.deepEqual(pageOf(25, 10, 9), { page: 2, pages: 3, start: 20 });
  assert.deepEqual(pageOf(0, 10, 'x'), { page: 0, pages: 1, start: 0 });
  assert.deepEqual(pageOf(25, 10, -4), { page: 0, pages: 3, start: 0 });
  assert.equal(pager('m:pg', 0, 1), null);
  const r = pager('m:pg', 0, 3)!.toJSON().components as any[];
  assert.deepEqual(r.map((b) => b.custom_id), ['m:pg:-1', 'm:pg:at', 'm:pg:1']);
  assert.equal(new Set(r.map((b) => b.custom_id)).size, 3);
  assert.deepEqual(r.map((b) => !!b.disabled), [true, true, false]);
  assert.equal(r[1].label, '1 of 3');
  assert.deepEqual((pager('m:pg', 2, 3)!.toJSON().components as any[]).map((b) => !!b.disabled), [false, true, true]);
});

test('Back/Home row and the owner check', async () => {
  assert.equal(navRow({}), null);
  assert.deepEqual(ids(navRow({ back: 'x:back', home: 'x:home' })), ['x:back', 'x:home']);
  let sent: any; const i = (uid: string) => ({ user: { id: uid }, reply: async (p: any) => { sent = p; } });
  assert.equal(await onlyFor(i('a'), 'a'), true); assert.ok(!sent);
  assert.equal(await onlyFor(i('b'), 'a'), false);
  assert.ok(sent.flags & MessageFlags.Ephemeral); assert.deepEqual(sent.allowedMentions, { parse: [] });
});

test('case view is an ephemeral V2 card with status tone and staff notes', () => {
  const c: any = { n: 4, type: 'ban', userId: 'u1', modId: 'm1', reason: 'raid\nsecond line', ts: 1_700_000_000_000 };
  const p = caseCard(c, { status: 'escalated', notes: [{ ts: 1, by: 'm2', t: 'checked alts' }], evidence: [{ ts: 1, by: 'm2', url: 'https://x.test/a', desc: 'shot [1]' }], log: [] }, 2);
  ok(p); assert.ok(p.flags & MessageFlags.Ephemeral);
  assert.equal(p.components[0].toJSON().accent_color, COLOR.danger);
  const s = json(p); assert.match(s, /Case #4 · BAN/); assert.match(s, /2 earlier cases/); assert.match(s, /checked alts/); assert.match(s, /\[shot 1\]\(https:\/\/x\.test\/a\)/); assert.match(s, /> second line/);
});

test('moderation report card: public for the schedule, ephemeral for /modreport view', () => {
  const now = 10 * 86_400_000, cases: any[] = [1, 2, 3].map((n) => ({ n, type: 'warn', userId: 'u1', modId: 'm1', reason: '', ts: now - n * 1000 }));
  const s = summarize(cases, now - 86_400_000, now);
  const pub = reportCard({ name: 'G' }, s, 1, 2), priv = reportCard({ name: 'G' }, s, 1, 2, true);
  ok(pub); ok(priv); assert.equal(pub.flags & MessageFlags.Ephemeral, 0); assert.ok(priv.flags & MessageFlags.Ephemeral);
  const j = json(pub); assert.match(j, /last 1 day/); assert.match(j, /2 items waiting/); assert.match(j, /Repeat offenders/); assert.match(j, /<@u1> · \*\*3\*\*/);
});

const appeal = (n: number, status: Appeal['status'] = 'open'): Appeal => ({ n, userId: `u${n}`, type: 'ban', reason: 'sorry', extra: '', status, ts: n * 1000 });

test('appeal list pages 10 at a time, newest first, and stays within V2 limits', () => {
  const all = Array.from({ length: 23 }, (_, k) => appeal(k + 1));
  const p0 = listCard(all, 0), p2 = listCard(all, 99);
  ok(p0); ok(p2); assert.equal(PER_PAGE, 10);
  assert.match(json(p0), /#23\*\*/); assert.doesNotMatch(json(p0), /#13\*\*/);
  assert.match(json(p2), /3 of 3/); assert.match(json(p2), /#1\*\*/);
  assert.doesNotMatch(json(listCard([], 0)), /appeals:pg/); // one page: no pager
  assert.match(json(listCard([], 0)), /No appeals yet/);
});

function fakeStore(rows: Record<string, any>) {
  return { get: (ns: string, k: string) => rows[`${ns}|${k}`], set: (ns: string, k: string, v: any) => { rows[`${ns}|${k}`] = v; },
    entries: (ns: string, pre: string) => Object.entries(rows).filter(([k]) => k.startsWith(`${ns}|${pre}`)).map(([k, v]) => [k.split('|')[1], v]),
    upd: () => ({ n: 1 }) } as any;
}
function click(customId: string, o: { mod?: boolean; v2msg?: boolean } = {}) {
  const calls: Record<string, any[]> = { update: [], followUp: [], reply: [] };
  const i: any = { customId, guildId: 'g', user: { id: 'staff' }, isModalSubmit: () => false, isButton: () => true,
    memberPermissions: { has: () => o.mod ?? true }, message: { flags: { has: (f: number) => !!o.v2msg && f === V2 } },
    guild: { id: 'g', name: 'G', members: { fetch: async () => null }, bans: { remove: async () => true } },
    client: { users: { fetch: async () => ({ send: async () => {} }) } },
    update: async (p: any) => { calls.update.push(p); }, followUp: async (p: any) => { calls.followUp.push(p); }, reply: async (p: any) => { calls.reply.push(p); } };
  return { i, calls };
}

test('appeal page click edits in place, and non-moderators are refused', async () => {
  const rows: Record<string, any> = {}; for (let n = 1; n <= 12; n++) rows[`appeals|g:${n}`] = appeal(n);
  const d: any = { store: fakeStore(rows) };
  const a = click('appeals:pg:1'); await component!(a.i, d);
  assert.equal(a.calls.update.length, 1); assert.equal(a.calls.update[0].files, undefined); assert.match(json(a.calls.update[0]), /2 of 2/);
  const b = click('appeals:pg:1', { mod: false }); await component!(b.i, d);
  assert.equal(b.calls.update.length, 0); assert.equal(b.calls.reply.length, 1);
});

test('appeal decision: card messages update in place; old embed messages get buttons off plus a result card', async () => {
  for (const v2msg of [true, false]) {
    const rows: Record<string, any> = { 'appeals|g:5': appeal(5) }, d: any = { store: fakeStore(rows) };
    const c = click('appeals:ok:5', { v2msg }); await component!(c.i, d);
    assert.equal(rows['appeals|g:5'].status, 'approved');
    const up = c.calls.update[0];
    if (v2msg) { ok({ ...up }); assert.match(json(up), /Result.*unbanned/); assert.equal(c.calls.followUp.length, 0); }
    else { assert.equal(up.flags, undefined); assert.ok(up.components[0].toJSON().components.every((b: any) => b.disabled)); ok(c.calls.followUp[0]); assert.match(json(c.calls.followUp[0]), /🟢 Approved/); }
    const again = click('appeals:ok:5', { v2msg }); await component!(again.i, d); // second click: already decided
    assert.equal(again.calls.update.length, 0);
  }
});
