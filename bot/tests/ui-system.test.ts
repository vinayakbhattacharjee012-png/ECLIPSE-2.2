import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STALE, confirmUI, friendlyError, unanswerable } from '../src/core/dispatch.ts';
import { BRAND_ICON, COLOR, KINDS, brandFooter, doneCard, eclipseEmbed, problemCard } from '../src/ui/theme.ts';

test('the ten standard embed types: colour, icon title and branded plain-text footer', () => {
  assert.equal(Object.keys(KINDS).length, 10);
  for (const [kind, k] of Object.entries(KINDS)) {
    const e = eclipseEmbed(kind as any, 'Title', 'Body').toJSON();
    assert.equal(e.color, COLOR[k.tone], kind); assert.equal(e.title, `${k.icon} Title`, kind);
    assert.equal(e.footer!.text, `Eclipse · ${k.label}`, kind); assert.doesNotMatch(e.footer!.text, /<:/, 'no raw custom emoji in footers');
    assert.ok(e.timestamp, kind);
  }
  assert.deepEqual(brandFooter('X'), { text: 'Eclipse · X', iconURL: BRAND_ICON });
});

test('refusal, cooldown, problem, expired and success cards', () => {
  assert.match(problemCard('⛔ No')!.toJSON().title!, /Not permitted$/); assert.equal(problemCard('⛔ No')!.toJSON().color, COLOR.danger);
  assert.match(problemCard('⏳ Wait')!.toJSON().title!, /Cooling down$/);
  assert.match(problemCard('⚠️ Fix')!.toJSON().title!, /Needs a fix$/);
  const exp = problemCard(STALE)!.toJSON(); assert.match(exp.title!, /Needs a fix$/); assert.match(exp.description!, /Run its command again/);
  assert.equal(problemCard('hello'), null);
  assert.match(doneCard('✅ Saved')!.toJSON().title!, /Done$/); assert.equal(doneCard('🗑️ Gone')!.toJSON().title, '🗑️ Removed');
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
  assert.match(ok.seen.prompt.embeds[0].toJSON().title, /Please confirm$/); assert.match(ok.seen.prompt.embeds[0].toJSON().description, /Ban everyone\?/);
  assert.match(ok.seen.after.embeds[0].toJSON().title, /Confirmed$/);
  const no = fakeConfirm('cf:no'); assert.equal(await confirmUI(no.i, 'x'), false); assert.match(no.seen.after.embeds[0].toJSON().title, /Cancelled$/);
  const late = fakeConfirm('timeout'); assert.equal(await confirmUI(late.i, 'x'), false); assert.match(late.seen.timedOut.embeds[0].toJSON().title, /Timed out$/);
});
