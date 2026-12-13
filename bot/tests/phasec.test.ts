import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { buttonPlan, rolePanelCard } from '../src/modules/community.ts';
import { component as onboardComponent, usable } from '../src/modules/onboarding/index.ts';
import { H as suggestH, card, component as suggestComponent, vote } from '../src/modules/suggestions/index.ts';
import { needsReminder, parseQuestions, ratingStats } from '../src/modules/tickets/config.ts';
import { component as ticketComponent } from '../src/modules/tickets/index.ts';
import { Store } from '../src/storage/store.ts';

const btnsOf = (p: any) => p.components[0].toJSON().components.filter((x: any) => x.type === 1).flatMap((r: any) => r.components);
const textOf = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
test('suggestion votes: one per person, same button removes, other button switches', () => {
  let s = { up: [] as string[], down: [] as string[] };
  s = vote(s, 'a', 'up'); assert.deepEqual([s.up, s.down], [['a'], []]);
  s = vote(s, 'a', 'down'); assert.deepEqual([s.up, s.down], [[], ['a']]);
  s = vote(s, 'a', 'down'); assert.deepEqual([s.up, s.down], [[], []]);
});

test('suggestions: submit posts a card, voting updates it, staff approval closes voting', async () => {
  const store = new Store(null), sent: any[] = [], edits: any[] = [];
  const msg = { id: 'm1', startThread: async () => null, edit: async (p: any) => void edits.push(p) };
  const ch = { id: 'c1', isSendable: () => true, send: async (p: any) => { sent.push(p); return msg; }, messages: { fetch: async () => msg } };
  const guild: any = { id: 'g1', name: 'Test', channels: { cache: new Map([['c1', ch]]) } };
  const actor = (staff: boolean) => ({ id: staff ? 'mod' : 'u1', permissions: { has: () => staff }, roles: { cache: new Map() } });
  const client: any = { users: { fetch: async () => ({ send: async () => null }) } };
  const ctx = (a: any, staff = false): any => ({ a, guild, actor: actor(staff), store, client, channel: ch });
  await suggestH['suggest.setup'](ctx({ channel: ch, post: false }, true));
  const r: any = await suggestH['suggest.submit'](ctx({ idea: 'Add a memes channel please', anonymous: true }));
  assert.match(r.content, /#1/); assert.equal(sent.length, 1);
  assert.match(textOf(sent[0]), /\*\*From\*\* · Anonymous/);
  assert.match(String(await suggestH['suggest.submit'](ctx({ idea: 'short' })).then((x: any) => x.content)), /at least 10/);
  let upd: any; await suggestComponent!({ customId: 'suggestions:v:1:up', guildId: 'g1', guild, user: { id: 'u2' }, message: { flags: { has: () => true } }, update: async (p: any) => { upd = p; } }, { store, client } as any);
  assert.equal(btnsOf(upd)[0].label, '1'); assert.equal(upd.files, undefined);
  assert.match(String(await suggestH['suggest.approve'](ctx({ id: 1 }))), /Only staff/);
  assert.match(String(await suggestH['suggest.approve'](ctx({ id: 1, reason: 'Good idea' }, true))), /Approved/);
  const last = edits.at(-1); assert.equal(btnsOf(last)[0].disabled, true, 'voting closed'); assert.deepEqual(last.embeds, [], 'old embed message upgraded');
  let reply: any; await suggestComponent!({ customId: 'suggestions:v:1:up', guildId: 'g1', guild, user: { id: 'u3' }, reply: async (p: any) => { reply = p; } }, { store, client } as any);
  assert.match(reply.content, /closed/);
  assert.ok(card(store.get('suggestion', 'g1:1')!, guild));
});

test('self-role panel rules: exclusive swaps, max blocks, removing always works', () => {
  const p = { gid: 'g', roles: ['a', 'b', 'c'] };
  assert.deepEqual(buttonPlan({ ...p, exclusive: true }, new Set(['a']), 'b'), { add: 'b', remove: ['a'] });
  assert.match((buttonPlan({ ...p, max: 1 }, new Set(['a']), 'b') as any).error, /at most 1/);
  assert.deepEqual(buttonPlan({ ...p, max: 1 }, new Set(['a']), 'a'), { remove: ['a'] });
  assert.deepEqual(buttonPlan(p, new Set(['x']), 'c'), { add: 'c', remove: [] });
});

const role = (id: string, position: number, extra: any = {}) => ({ id, name: id, position, managed: false, permissions: { bitfield: 0n }, ...extra });
test('onboarding: only safe roles below the bot are handed out; accept gives starter roles once and counts', async () => {
  const roles = new Map([['ok', role('ok', 2)], ['high', role('high', 9)], ['admin', role('admin', 1, { permissions: { bitfield: 8n } })], ['bot', role('bot', 1, { managed: true })], ['int', role('int', 3)]]);
  const guild: any = { id: 'g1', roles: { cache: roles }, members: { me: { roles: { highest: { position: 5 } } } } };
  assert.deepEqual(usable(guild, ['ok', 'high', 'admin', 'bot', 'gone']).map((r) => r.id), ['ok']);
  const store = new Store(null); store.set('cfg:onboard', 'g1', { channel: 'c', rules: 'Be nice', starter: ['ok', 'high'], interests: ['int'], accepted: 0 });
  const added: any[] = []; let reply: any;
  const i: any = { customId: 'onboarding:accept', guildId: 'g1', guild, user: { id: 'u1' }, member: { roles: { cache: new Map(), add: async (r: any) => void added.push(r.map((x: any) => x.id)) } }, reply: async (p: any) => { reply = p; } };
  await onboardComponent!(i, { store, client: null } as any);
  assert.deepEqual(added, [['ok']]); assert.match(reply.content, /Thanks/); assert.ok(reply.components?.length, 'interest picker shown');
  await onboardComponent!(i, { store, client: null } as any); assert.equal(store.get<any>('cfg:onboard', 'g1').accepted, 1, 'counted once');
});

test('tickets: form questions, inactivity reminders and rating stats', () => {
  assert.deepEqual(parseQuestions(' Your IGN? | Server region | extra '), ['Your IGN?', 'Server region']);
  const h = 3_600_000;
  assert.equal(needsReminder({}, 'm1', 0, 25 * h, 24), true);
  assert.equal(needsReminder({ reminded: 'm1' }, 'm1', 0, 25 * h, 24), false, 'already reminded for this message');
  assert.equal(needsReminder({}, 'm1', 0, 2 * h, 24), false); assert.equal(needsReminder({}, 'm1', 0, 99 * h, undefined), false);
  const st = ratingStats([{ score: 5, owner: 'a', claimed: 's1', ts: 0 }, { score: 4, owner: 'b', claimed: 's1', ts: 0 }, { score: 1, owner: 'c', ts: 0 }]);
  assert.deepEqual(st, { n: 3, avg: 3.3, staff: [{ id: 's1', n: 2, avg: 4.5 }] });
});

test('ticket rating button: only the opener, only once', async () => {
  const store = new Store(null); store.set('ticketRate', 'g1:7', { owner: 'u1', claimed: 's1', ts: 0, score: 0 });
  const d: any = { store, client: null }; let out: any;
  const i = (uid: string, n: number): any => ({ customId: `tickets:rate:g1:7:${n}`, user: { id: uid }, reply: async (p: any) => { out = p; }, update: async (p: any) => { out = p; } });
  await ticketComponent!(i('other', 5), d); assert.match(out.content, /not available/);
  await ticketComponent!(i('u1', 4), d); assert.equal(store.get<any>('ticketRate', 'g1:7').score, 4);
  await ticketComponent!(i('u1', 1), d); assert.match(out.content, /already rated/); assert.equal(store.get<any>('ticketRate', 'g1:7').score, 4);
});

test('self-role card: Eclipse V2 layout, fits Discord limits with 25 roles', () => {
  const roles = Array.from({ length: 25 }, (_, k) => ({ id: String(1000 + k), color: k ? 0 : 0xff0000 }));
  const rows = Array.from({ length: 5 }, (_, r) => new ActionRowBuilder<ButtonBuilder>().addComponents(roles.slice(r * 5, r * 5 + 5).map((x) => new ButtonBuilder().setCustomId(`community:rp:${x.id}`).setLabel('Role').setStyle(ButtonStyle.Secondary))));
  const p: any = rolePanelCard('Colours', '', roles, { exclusive: true, hours: 24 }, rows);
  const j = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  assert.ok(!p.embeds && !p.content, 'no legacy embed'); assert.match(j, /Pick one/); assert.match(j, /expires after 24h/); assert.match(j, /<@&1000>/); assert.match(j, /Self Roles · 25 roles/);
  assert.equal(p.components[0].toJSON().accent_color, 0xff0000, 'takes the first coloured role');
  assert.deepEqual(p.allowedMentions, { parse: [] }, 'listing roles never pings them');
});
