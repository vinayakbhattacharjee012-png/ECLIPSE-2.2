import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoDefer, confirmUI, guardAnswer } from '../src/core/dispatch.ts';

// One interaction as discord.js and Discord treat it:
// - discord.js refuses a second answer only once `replied`/`deferred` are set, and sets them when the HTTP response is back;
// - Discord keeps the first acknowledgement that ARRIVES and rejects any other with 40060.
// Travel time is in event-loop hops: a panel update carries a body, so it arrives after an empty deferUpdate sent later.
const hop = () => new Promise<void>((r) => setImmediate(r));
const travel = async (n: number) => { for (let k = 0; k < n; k++) await hop(); };
const settled = () => travel(30);

function interaction(kind: 'button' | 'slash' = 'button') {
  const log = { accepted: [] as string[], rejected: [] as string[], edits: [] as any[], followUps: [] as any[] };
  let acked = false;
  const i: any = { deferred: false, replied: false, isMessageComponent: () => kind === 'button', isModalSubmit: () => false };
  const ack = async (type: string, hops: number) => {
    if (i.deferred || i.replied) throw Object.assign(new Error('already replied'), { code: 'InteractionAlreadyReplied' });
    await travel(hops);
    if (acked) { log.rejected.push(type); throw Object.assign(new Error('Interaction has already been acknowledged.'), { code: 40060 }); }
    acked = true; log.accepted.push(type);
    if (type.startsWith('defer')) i.deferred = true; else i.replied = true;
    return { resource: { message: { id: 'm1' } } };
  };
  i.update = () => ack('update', 6);
  i.reply = () => ack('reply', 6);
  i.deferUpdate = () => ack('deferUpdate', 1);
  i.deferReply = () => ack('deferReply', 1);
  i.showModal = () => ack('showModal', 2);
  i.editReply = async (p: any) => { if (!i.deferred && !i.replied) throw new Error('InteractionNotReplied'); await travel(2); log.edits.push(p); return { id: 'm1' }; };
  i.followUp = async (p: any) => { if (!i.deferred && !i.replied) throw new Error('InteractionNotReplied'); await travel(2); log.followUps.push(p); return { id: 'f1' }; };
  return { i, log };
}

test('the old after-handler acknowledgement raced the panel update and could win', async () => {
  const { i, log } = interaction();
  void i.update({ content: 'next page' }).catch(() => {}); // handlers answer with `return void i.update(...)`
  if (!i.replied && !i.deferred) await i.deferUpdate().catch(() => {}); // the old runtime fallback: flags are still false
  await settled();
  assert.deepEqual(log.accepted, ['deferUpdate']);
  assert.deepEqual(log.rejected, ['update'], 'the panel never changed: the button looked dead');
});

test('a handler that answers without awaiting keeps its answer; nothing else is sent', async () => {
  const { i, log } = interaction();
  const guard = guardAnswer(i);
  void i.update({ content: 'next page' });
  guard.settle();
  await settled();
  assert.deepEqual(log.accepted, ['update']);
  assert.deepEqual(log.rejected, []);
});

test('a handler that never answers is acknowledged once, so Discord shows no error', async () => {
  const { i, log } = interaction();
  guardAnswer(i).settle();
  await settled();
  assert.deepEqual(log.accepted, ['deferUpdate']);
});

test('a slow handler is deferred at 2s and its late update edits the panel, even mid-flight', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { i, log } = interaction();
  const guard = guardAnswer(i);
  t.mock.timers.tick(2000); // still working: the guard defers
  await i.update({ content: 'done' }); // answers while that deferral is still travelling
  guard.settle();
  await settled();
  assert.deepEqual(log.accepted, ['deferUpdate']);
  assert.deepEqual(log.rejected, []);
  assert.deepEqual(log.edits.map((e) => e.content), ['done']);
});

test('a confirm click is answered by its prompt; nothing acknowledges it first', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { i, log } = interaction();
  guardAnswer(i); // the runtime installs the guard, sees `cf:` and returns
  await i.update({ embeds: ['Confirmed'] }); // the prompt's collector answers the same interaction object
  t.mock.timers.tick(2000);
  await settled();
  assert.deepEqual(log.accepted, ['update']);
  assert.deepEqual(log.rejected, []);
});

test('a late confirm click nobody answers is acknowledged quietly after 2s', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { i, log } = interaction();
  guardAnswer(i);
  t.mock.timers.tick(2000);
  await settled();
  assert.deepEqual(log.accepted, ['deferUpdate']);
});

test('slash: a reply already on its way at 2s is not raced by the auto-defer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { i, log } = interaction('slash');
  const stop = autoDefer(i);
  const sent = i.reply({ content: 'hi' }); // in flight when the timer fires
  t.mock.timers.tick(2000);
  await sent; stop();
  await settled();
  assert.deepEqual(log.accepted, ['reply']);
  assert.deepEqual(log.rejected, []);
});

test('slash: after the auto-defer, a reply (even withResponse) becomes an edit of the deferred reply', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { i, log } = interaction('slash');
  const stop = autoDefer(i, true);
  t.mock.timers.tick(2000);
  const r = await i.reply({ content: 'Please confirm', withResponse: true, flags: 64 });
  stop();
  await settled();
  assert.deepEqual(log.accepted, ['deferReply']);
  assert.deepEqual(log.rejected, []);
  assert.equal(log.edits[0].content, 'Please confirm');
  assert.equal(log.edits[0].flags, undefined, 'an edit cannot carry the ephemeral flag');
  assert.equal(r.resource.message.id, 'm1', 'callers reading resource.message still work');
});

test('confirm: the click decides even when the prompt cannot be redrawn', async () => {
  const click = { customId: 'cf:ok', update: async () => { throw Object.assign(new Error('Interaction has already been acknowledged.'), { code: 40060 }); } };
  const prompt = { awaitMessageComponent: async () => click };
  const i = { user: { id: 'u' }, deferred: false, replied: false, reply: async () => ({ resource: { message: prompt } }), editReply: async () => {} };
  assert.equal(await confirmUI(i, 'Start the giveaway?'), true, 'before: reported "Timed out" and did nothing');
});
