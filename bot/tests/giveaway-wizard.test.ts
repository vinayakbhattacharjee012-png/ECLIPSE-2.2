// ECLIPSE giveaway builder: the four-step wizard, driven through the real giveaway router and engine with a fake Discord.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags } from 'discord.js';
import { H as buildersH } from '../src/modules/builders/index.ts';
import { H as giveawayH, component } from '../src/modules/giveaways/index.ts';
import { listG } from '../src/modules/giveaways/repo.ts';
import { ruleLines } from '../src/modules/giveaways/rules.ts';
import { build } from '../src/modules/giveaways/validate.ts';
import { card } from '../src/modules/giveaways/view.ts';
import * as wz from '../src/modules/giveaways/wizard.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2, mixesLegacy } from '../src/ui/componentsV2.ts';

const R = (n: number) => String(100000000000000000n + BigInt(n)); // snowflake-sized role ids
const HOUR = 3_600_000;

/** One guild, one text channel, three roles (R(2) cannot be mentioned), and a record of everything the bot posted. */
function world() {
  const store = new Store(null), sent: any[] = [], msgs = new Map<string, any>(); let seq = 0, canPost = true;
  const ch: any = { id: 'c1', type: 0, guildId: 'g1', isSendable: () => canPost, permissionsFor: () => ({ has: () => true }),
    send: async (p: any) => { const m = { id: R(1000 + ++seq), edit: async () => {} }; msgs.set(m.id, m); sent.push(p); return m; },
    messages: { fetch: async (id: string) => { const m = msgs.get(id); if (!m) throw new Error('Unknown Message'); return m; } } };
  const guild: any = { id: 'g1', get client() { return client; }, name: 'G', ownerId: 'owner', memberCount: 100,
    roles: { cache: new Map([[R(1), { id: R(1), mentionable: true }], [R(2), { id: R(2), mentionable: false }], [R(3), { id: R(3), mentionable: true }]]) },
    members: { me: { id: 'bot', permissions: { has: () => false } }, cache: new Map(), fetch: async () => new Map() }, channels: { cache: new Map([['c1', ch]]) } };
  const client: any = { user: { id: 'bot' }, guilds: { cache: new Map([['g1', guild]]) }, channels: { cache: new Map([['c1', ch]]), fetch: async () => null }, users: { cache: new Map(), fetch: async () => ({ send: async () => ({}) }) } };
  const d: any = { store, client, limiter: { cooldown: () => 0, bucket: () => true } };
  return { store, d, guild, ch, sent, post: (v: boolean) => { canPost = v; } };
}
type W = ReturnType<typeof world>;
type Tap = { uid?: string; staff?: boolean; values?: string[]; fields?: Record<string, string> };

/** A fake button, menu or modal interaction that records how the bot answered it. */
function tap(w: W, customId: string, o: Tap = {}) {
  const calls: { kind: string; p?: any }[] = [], uid = o.uid ?? 'u1', staff = o.staff ?? true;
  const i: any = { customId, guildId: 'g1', guild: w.guild, channelId: 'c1', channel: w.ch, user: { id: uid }, member: { id: uid, roles: { cache: new Map() }, permissions: { has: () => staff } }, memberPermissions: { has: () => staff },
    deferred: false, replied: false, values: o.values, fields: { getTextInputValue: (k: string) => o.fields?.[k] ?? '' }, inGuild: () => true, isModalSubmit: () => !!o.fields, isStringSelectMenu: () => false,
    update: async (p: any) => { i.replied = true; calls.push({ kind: 'update', p }); }, deferUpdate: async () => { i.deferred = true; calls.push({ kind: 'defer' }); },
    editReply: async (p: any) => void calls.push({ kind: 'editReply', p }), reply: async (p: any) => { i.replied = true; calls.push({ kind: 'reply', p }); },
    followUp: async (p: any) => void calls.push({ kind: 'followUp', p }), showModal: async (m: any) => void calls.push({ kind: 'modal', p: m }) };
  return { i, calls, run: () => component!(i, w.d), shown: () => calls.filter((c) => ['update', 'editReply', 'reply'].includes(c.kind)).at(-1)?.p };
}
const click = async (w: W, nonce: string, act: string, o: Tap = {}) => { const t = tap(w, `giveaways:wz:${nonce}:${act}`, o); await t.run(); return t; };

const flat = (p: any): any[] => { const out: any[] = []; const walk = (n: any) => { const j = n?.toJSON ? n.toJSON() : n; out.push(j); (j.components ?? []).forEach(walk); if (j.accessory) walk(j.accessory); }; (p.components ?? []).forEach(walk); return out; };
const ids = (p: any) => flat(p).map((n) => n.custom_id).filter(Boolean) as string[];
const words = (p: any) => flat(p).filter((n) => n.type === 10).map((n) => n.content).join('\n');
const button = (p: any, re: RegExp) => flat(p).find((n) => n.type === 2 && re.test(n.custom_id ?? n.label ?? ''));
const nonceOf = (p: any) => ids(p).find((x) => x.startsWith('giveaways:wz:'))!.split(':')[2];
const opener = (w: W, uid = 'u1') => buildersH['giveaway.builder']({ actor: { id: uid, permissions: { has: () => true } }, guild: w.guild, channel: w.ch } as any) as Promise<any>;
/** A builder at step 4 with a prize, the current channel and default timing. */
const ready = async (w: W, extra?: (n: string) => Promise<void>) => {
  const n = nonceOf(await opener(w)); await click(w, n, 'prizem', { fields: { prize: 'Nitro' } }); await click(w, n, 'next:1'); if (extra) await extra(n); await click(w, n, 'next:2'); await click(w, n, 'next:3'); return n;
};

// ── what members and staff see ───────────────────────────────────────────────
test('wizard: every step is a valid Components V2 message, even with every field filled in', () => {
  const w = world(), dr = wz.start(w.guild, 'u1', w.ch);
  Object.assign(dr, { prize: 'P'.repeat(200), description: 'D'.repeat(300), imageUrl: 'https://example.com/a.png', sponsor: 'S'.repeat(80), winners: 20, channelId: 'c1', pingRole: R(1), durationMs: 5 * HOUR + 1_234_000,
    startAt: Date.now() + HOUR, role: R(1), excludedRole: R(2), minLevel: 1000, minAgeDays: 3650, minServerDays: 3650, maxEntries: 100_000 });
  for (const step of [1, 2, 3, 4] as const) {
    dr.step = step; const p: any = wz.view(dr, w.guild, { notice: 'x'.repeat(300) }), a = auditV2(p.components), all = ids(p);
    assert.deepEqual(a.problems, [], `step ${step}`); assert.ok(a.total <= 40 && a.top <= 10); assert.ok(!mixesLegacy(p)); assert.ok(p.flags & MessageFlags.Ephemeral, 'private to the staff member');
    assert.equal(new Set(all).size, all.length, `step ${step}: unique custom ids`); assert.ok(all.every((x) => x.length <= 100));
    for (const n of flat(p)) { if (n.type === 2 && n.label) assert.ok(n.label.length <= 80); if (n.placeholder) assert.ok(n.placeholder.length <= 150); }
  }
});

test('wizard: the live preview is the real card, without buttons that would point at a giveaway that does not exist yet', () => {
  const m: any = build({ prize: 'Nitro', durationMs: HOUR, role: R(1) }, { id: 'abc123', gid: 'g1', actor: 'u1', ch: 'c1' }); m.g.status = 'active';
  const live = card(m.g), pre = card(m.g, { preview: true });
  assert.ok(button(live, /giveaways:enter/) && !button(live, /giveaways:enter/).disabled, 'the live card still opens entries'); assert.ok(button(live, /giveaways:req/) && button(live, /giveaways:info/));
  assert.ok(!ids(pre).some((x) => /enter|req|info|pp:|leave/.test(x)), 'preview has no live buttons'); assert.ok(button(pre, /giveaways:noop/).disabled);
  assert.match(words(pre), /Nitro/); assert.match(words(pre), /Preview/); assert.ok(!words(pre).includes('abc123'));
});

test('wizard: Next stays disabled until the step has what it needs, and the review explains what blocks publishing', async () => {
  const w = world(), p1: any = await opener(w), n = nonceOf(p1);
  assert.ok(button(p1, /:next:1$/).disabled, 'no prize yet'); assert.match(words(p1), /Start with the prize/);
  const forced = await click(w, n, 'next:1'); assert.match(words(forced.shown()), /Add a prize first/); assert.equal(wz.draftOf(n)!.step, 1, 'a forged click cannot skip the prize');
  await click(w, n, 'prizem', { fields: { prize: 'Nitro' } });
  const s2 = (await click(w, n, 'next:1')).shown(); assert.match(words(s2), /Channel and timing/); assert.equal(flat(s2).find((n) => n.type === 8).default_values[0].id, 'c1', 'the channel it was opened in is preselected');
  const d = wz.draftOf(n)!; d.channelId = undefined; d.step = 4;
  const s4 = (await click(w, n, 'back:4')).shown(); assert.ok(s4, 'back works from the review'); d.step = 4;
  const rev: any = wz.view(d, w.guild); assert.ok(button(rev, /:go:4$/).disabled && button(rev, /:draft:4$/).disabled); assert.match(words(rev), /Pick a channel in step 2/);
});

// ── the full flow ────────────────────────────────────────────────────────────
test('wizard: the whole flow builds what /giveaway create would, publishes it once, and a second click does nothing', async () => {
  const w = world(), n = nonceOf(await opener(w));
  const prize = await click(w, n, 'prizem', { fields: { prize: 'Nitro', winners: '3', description: 'Boost month', image: 'https://example.com/a.png', sponsor: '' } });
  assert.match(words(prize.shown()), /Nitro/); assert.match(words(prize.shown()), /Winners\*\* · 3/, 'the preview already shows 3 winners');
  await click(w, n, 'next:1'); await click(w, n, 'ch', { values: ['c1'] }); await click(w, n, 'dur', { values: [String(2 * HOUR)] }); await click(w, n, 'ping', { values: [R(1)] });
  assert.match(words((await click(w, n, 'next:2')).shown()), /Who can enter/);
  await click(w, n, 'req', { values: [R(3)] }); const lim = await click(w, n, 'minm', { fields: { level: '5', age: '30', server: '', max: '' } }); assert.match(words(lim.shown()), /level 5\+ · account 30d\+/);
  const rev = (await click(w, n, 'next:3')).shown(); assert.match(words(rev), /Review and publish/); assert.ok(!button(rev, /:go:4$/).disabled, 'nothing blocks publishing');
  assert.equal(listG(w.store, 'g1').length, 0, 'nothing exists until you publish'); assert.equal(w.sent.length, 0);

  const go = await click(w, n, 'go:4'); assert.deepEqual(go.calls.map((c) => c.kind), ['defer', 'editReply'], 'acknowledged once, then edited once');
  const [g] = listG(w.store, 'g1'); assert.equal(listG(w.store, 'g1').length, 1);
  assert.deepEqual([g.prize, g.winners, g.durMs, g.ch, g.pingRole, g.host, g.status, g.imageUrl, g.description, g.sponsor], ['Nitro', 3, 2 * HOUR, 'c1', R(1), 'u1', 'active', 'https://example.com/a.png', 'Boost month', undefined]);
  assert.deepEqual(g.reqs, [{ t: 'role', role: R(3) }, { t: 'level', n: 5 }, { t: 'acct_days', n: 30 }]);
  assert.match(words(go.shown()), /Giveaway published/); assert.ok(button(go.shown(), /Open giveaway/)?.url?.includes(`/channels/g1/c1/${g.msg}`), 'links to the posted card'); assert.ok(ids(go.shown()).includes(`giveaways:act:refresh:${g.id}`));
  assert.equal(w.sent.length, 2, 'the card, then the role ping'); assert.ok(w.sent[0].flags & 1 << 15, 'the card is a Components V2 message'); assert.match(w.sent[1].content, new RegExp(R(1)));
  for (const line of ruleLines(g)) { assert.ok(words(w.sent[0]).includes(line), `the posted card shows "${line}"`); assert.ok(words(rev).includes(line), `and so did the preview`); }
  const slash: any = build({ prize: 'Nitro', durationMs: 2 * HOUR, winners: 3, channelId: 'c1', description: 'Boost month', imageUrl: 'https://example.com/a.png', pingRole: R(1), role: R(3), minLevel: 5, minAgeDays: 30, host: 'u1' }, { id: g.id, gid: 'g1', actor: 'u1', ch: 'c1', memberCount: 100 });
  assert.deepEqual([g.kind, g.reqs, g.activity, g.bonuses, g.winners, g.durMs], [slash.g.kind, slash.g.reqs, slash.g.activity, slash.g.bonuses, slash.g.winners, slash.g.durMs], 'same giveaway as /giveaway create');

  const again = await click(w, n, 'go:4'); assert.match(words(again.shown()), /expired/); assert.equal(listG(w.store, 'g1').length, 1, 'no second giveaway'); assert.equal(w.sent.length, 2);
  assert.equal(wz.draftOf(n), undefined, 'the finished draft is gone');
});

test('wizard: save as draft posts nothing, and a start time schedules instead of posting', async () => {
  const w = world(), n = await ready(w);
  const saved = await click(w, n, 'draft:4'); const [g] = listG(w.store, 'g1');
  assert.equal(g.status, 'draft'); assert.equal(w.sent.length, 0, 'a draft is not posted'); assert.match(words(saved.shown()), /Draft saved/); assert.ok(ids(saved.shown()).includes(`giveaways:act:publish:${g.id}`), 'it can be published from the result');

  const w2 = world(), n2 = await ready(w2, async (x) => { const t = await click(w2, x, 'timem', { fields: { duration: '1d', start: '2h' } }); assert.match(words(t.shown()), /Starts\*\* · <t:/); });
  const rev: any = wz.view(wz.draftOf(n2)!, w2.guild); assert.ok(!button(rev, /:draft:4$/), 'a scheduled giveaway cannot also be a draft'); assert.match(button(rev, /:go:4$/).label, /Schedule giveaway/);
  const sched = await click(w2, n2, 'go:4'); const [s] = listG(w2.store, 'g1');
  assert.equal(s.status, 'scheduled'); assert.equal(s.kind, 'scheduled'); assert.equal(w2.sent.length, 0, 'nothing is posted before the start time'); assert.match(words(sched.shown()), /Giveaway scheduled/); assert.ok(s.startAt > Date.now() + HOUR);
});

test('wizard: a sponsor makes it a sponsored giveaway, like the old New giveaway button did', async () => {
  const w = world(), n = nonceOf(await opener(w)); await click(w, n, 'prizem', { fields: { prize: 'Keyboard', sponsor: 'Acme' } }); await click(w, n, 'next:1'); await click(w, n, 'next:2'); await click(w, n, 'next:3'); await click(w, n, 'go:4');
  assert.deepEqual(listG(w.store, 'g1').map((g) => [g.kind, g.sponsor]), [['sponsored', 'Acme']]);
});

// ── bad input is explained, never applied ────────────────────────────────────
test('wizard: invalid input keeps the old value and says how to fix it', async () => {
  const w = world(), n = nonceOf(await opener(w));
  const p = await click(w, n, 'prizem', { fields: { prize: 'Nitro', winners: '99', image: 'http://insecure.example/a.png', description: 'ok' } });
  assert.match(words(p.shown()), /Winners must be a whole number from 1 to 20/); assert.match(words(p.shown()), /direct https:\/\/ link/); assert.deepEqual([wz.draftOf(n)!.prize, wz.draftOf(n)!.winners, wz.draftOf(n)!.imageUrl, wz.draftOf(n)!.description], ['Nitro', 1, undefined, 'ok'], 'the valid parts were still saved');
  await click(w, n, 'next:1');
  const t = await click(w, n, 'timem', { fields: { duration: 'banana', start: 'whenever' } }); assert.match(words(t.shown()), /That length is not valid\. Use a duration with a unit/); assert.match(words(t.shown()), /start time is not valid/); assert.equal(wz.draftOf(n)!.durationMs, 86_400_000);
  assert.match(words((await click(w, n, 'timem', { fields: { duration: '1h', start: '2020-01-01 00:00' } })).shown()), /must be in the future/);
  assert.match(words((await click(w, n, 'ping', { values: ['g1'] })).shown()), /@everyone cannot be used here/); assert.equal(wz.draftOf(n)!.pingRole, undefined);
  await click(w, n, 'next:2'); const l = await click(w, n, 'minm', { fields: { level: 'abc', age: '-4', server: '', max: '0' } });
  assert.match(words(l.shown()), /Minimum level must be a whole number from 0 to 1000/); assert.match(words(l.shown()), /Maximum entries must be a whole number from 1 to 100000/);
  await click(w, n, 'req', { values: [R(1)] }); await click(w, n, 'exc', { values: [R(1)] }); const rev = (await click(w, n, 'next:3')).shown();
  assert.match(words(rev), /required role and the excluded role are the same/); assert.ok(button(rev, /:go:4$/).disabled);
});

test('wizard: it will not publish where the bot cannot post, and a forged click changes nothing', async () => {
  const w = world(), n = await ready(w); w.post(false);
  const rev = (await click(w, n, 'back:4').then(() => click(w, n, 'next:3'))).shown(); assert.match(words(rev), /I cannot post in that channel/); assert.ok(button(rev, /:go:4$/).disabled && button(rev, /:draft:4$/).disabled);
  const forced = await click(w, n, 'go:4'); assert.match(words(forced.shown()), /I cannot post in that channel/); assert.equal(listG(w.store, 'g1').length, 0); assert.equal(w.sent.length, 0);
  w.post(true); assert.ok(!button((await click(w, n, 'back:4').then(() => click(w, n, 'next:3'))).shown(), /:go:4$/).disabled, 'fixed, so it can publish');
});

test('wizard: warns when the ping role will not notify anyone', async () => {
  const w = world(), n = await ready(w, async (x) => void (await click(w, x, 'ping', { values: [R(2)] })));
  assert.match(words(wz.view(wz.draftOf(n)!, w.guild)), /not mentionable and I lack Mention Everyone/);
});

// ── isolation and safety ─────────────────────────────────────────────────────
test('wizard: builders are per message and per person, and stale or foreign clicks are harmless', async () => {
  const w = world(), a = nonceOf(await opener(w)), b = nonceOf(await opener(w)); assert.notEqual(a, b);
  await click(w, a, 'prizem', { fields: { prize: 'First' } }); await click(w, b, 'prizem', { fields: { prize: 'Second' } }); assert.deepEqual([wz.draftOf(a)!.prize, wz.draftOf(b)!.prize], ['First', 'Second'], 'two windows, two drafts');
  const foreign = await click(w, a, 'prizem', { uid: 'u2', fields: { prize: 'Hijack' } }); assert.match(words(foreign.shown()), /expired/); assert.equal(wz.draftOf(a)!.prize, 'First');
  await click(w, a, 'next:1'); const dbl = await click(w, a, 'next:1'); assert.equal(wz.draftOf(a)!.step, 2, 'a double click on Next does not skip a step'); assert.match(words(dbl.shown()), /Channel and timing/);
  wz.draftOf(a)!.at = Date.now() - 31 * 60_000; assert.match(words((await click(w, a, 'next:2')).shown()), /expired/); assert.equal(wz.draftOf(a), undefined, 'idle builders are dropped');
  const x = await click(w, b, 'x'); assert.match(words(x.shown()), /Builder closed/); assert.equal(wz.draftOf(b), undefined); assert.ok(ids(x.shown()).includes('giveaways:wz:-:open'));
  const fresh = await click(w, '-', 'open'); assert.ok(nonceOf(fresh.shown()) && wz.draftOf(nonceOf(fresh.shown()))!.step === 1, 'Start a new giveaway opens a fresh builder');
});

test('wizard: only staff can use it, from the slash command or the New giveaway button', async () => {
  const w = world(), n = nonceOf(await opener(w));
  const no = await click(w, n, 'prize', { staff: false }); assert.equal(no.calls.length, 1); assert.match(no.shown().content, /Only staff/); assert.ok(!no.calls.some((c) => c.kind === 'modal'));
  const cmd: any = await buildersH['giveaway.builder']({ actor: { id: 'u1', permissions: { has: () => false } }, guild: w.guild, channel: w.ch } as any); assert.match(cmd, /Manage Server/);
  const btn = tap(w, 'giveaways:new'); await btn.run(); assert.deepEqual(btn.calls.map((c) => c.kind), ['reply'], 'opens the builder, not the old modal'); assert.ok(flat(btn.shown()).filter((n) => n.custom_id && !n.disabled).every((n) => n.custom_id.startsWith('giveaways:wz:')), 'every live control belongs to the builder; the preview button is disabled');
  const deny = tap(w, 'giveaways:new', { staff: false }); await deny.run(); assert.match(deny.shown().content, /Only staff/);
});

test('wizard: keeps the old contracts: /giveaway builder is still the same command, and a modal that was already open still works', async () => {
  assert.equal(typeof buildersH['giveaway.builder'], 'function'); assert.equal(typeof giveawayH['giveaway.create'], 'function');
  const w = world(), t = tap(w, 'giveaways:newmodal', { fields: { prize: 'Old flow', duration: '1h', winners: '1', sponsor: '', description: '' } }); await t.run();
  assert.deepEqual(listG(w.store, 'g1').map((g) => g.prize), ['Old flow']);
});
