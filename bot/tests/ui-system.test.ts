import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STALE, confirmUI, friendlyError, unanswerable } from '../src/core/dispatch.ts';
import { BRAND_ICON, COLOR, KINDS, brandFooter } from '../src/ui/theme.ts';
import { notice, statusCard } from '../src/ui/cards.ts';
import { MessageFlags } from 'discord.js';
const T = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));


test('the ten standard card types: colour, title and branded footer with a live time', () => {
  assert.equal(Object.keys(KINDS).length, 10);
  for (const [kind, k] of Object.entries(KINDS)) {
    const p = notice(kind as any, `${k.icon} Title`, 'Body'), j = p.components[0].toJSON() as any;
    assert.equal(j.accent_color, COLOR[k.tone], kind); assert.ok(T(p).includes(`## ${k.icon} Title`), kind);
    assert.match(T(p), new RegExp(`Eclipse · ${k.label} · <t:\\d+:R>`), kind); assert.equal(p.files, undefined, 'notices never upload');
  }
  assert.deepEqual(brandFooter('X'), { text: 'Eclipse · X', iconURL: BRAND_ICON });
});

test('refusal, cooldown, problem, expired and success cards; problems are private, results public', () => {
  const tone = (p: any) => p.components[0].toJSON().accent_color;
  assert.match(T(statusCard('⛔ No')), /Not permitted/); assert.equal(tone(statusCard('⛔ No')), COLOR.danger);
  assert.match(T(statusCard('⏳ Wait')), /Cooling down/); assert.match(T(statusCard('⌛ Old')), /Expired/);
  assert.match(T(statusCard('⚠️ Fix')), /Needs a fix/);
  assert.match(T(statusCard(STALE)), /Run its command again/);
  assert.equal(statusCard('hello'), null);
  assert.match(T(statusCard('✅ Saved')), /Done/); assert.match(T(statusCard('🗑️ Gone')), /## 🗑️ Removed/);
  assert.ok(statusCard('⛔ No')!.flags & MessageFlags.Ephemeral); assert.equal(statusCard('✅ Saved')!.flags & MessageFlags.Ephemeral, 0);
  assert.equal(statusCard('⛔ No', false)!.flags & MessageFlags.Ephemeral, 0, 'message replies cannot be ephemeral');
});

test('errors are explained in plain words, and expired interactions are not answered', () => {
  assert.match(friendlyError({ code: 50013 }), /missing a Discord permission/);
  assert.match(friendlyError({ code: 50001 }), /can't see that channel/);
  assert.match(friendlyError({ code: 10008 }), /message no longer exists/);
  assert.match(friendlyError({ code: 429 }), /rate-limiting/);
  assert.match(friendlyError(new Error('TypeError: x is undefined at foo.ts:12')), /Something went wrong on my side/);
  assert.doesNotMatch(friendlyError(new Error('secret stack at foo.ts:12')), /foo\.ts|stack/, 'no internals leak');
  assert.equal(unanswerable({ code: 10062 }), true); assert.equal(unanswerable({ code: 50013 }), false);
});

const fakeConfirm = (answer: 'cf:ok' | 'cf:no' | 'timeout') => {
  const seen: any = { prompt: null, after: null, timedOut: null };
  const msg = { awaitMessageComponent: async () => { if (answer === 'timeout') throw new Error('time'); return { customId: answer, update: async (p: any) => { seen.after = p; } }; } };
  const i = { user: { id: 'u' }, deferred: false, replied: false, reply: async (p: any) => { seen.prompt = p; return { resource: { message: msg } }; }, editReply: async (p: any) => { seen.timedOut = p; } };
  return { i, seen };
};
test('confirmation prompt: a styled card; confirm, cancel and timeout each say what happened', async () => {
  const ok = fakeConfirm('cf:ok'); assert.equal(await confirmUI(ok.i, 'Ban everyone?'), true);
  assert.match(T(ok.seen.prompt), /Please confirm/); assert.match(T(ok.seen.prompt), /Ban everyone\?/); assert.match(T(ok.seen.prompt), /cf:ok.*cf:no/);
  assert.match(T(ok.seen.after), /Confirmed/); assert.equal(ok.seen.after.files, undefined);
  const no = fakeConfirm('cf:no'); assert.equal(await confirmUI(no.i, 'x'), false); assert.match(T(no.seen.after), /Cancelled/); assert.doesNotMatch(T(no.seen.after), /cf:ok/, 'buttons gone after a decision');
  const late = fakeConfirm('timeout'); assert.equal(await confirmUI(late.i, 'x'), false); assert.match(T(late.seen.timedOut), /Timed out/);
});
