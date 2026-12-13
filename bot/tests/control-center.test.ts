import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComponentType, PermissionFlagsBits as P } from 'discord.js';
import { Store } from '../src/storage/store.ts';
import { catalog } from '../src/registry/defs.ts';
import { MODULE_NAMES } from '../src/core/modules.ts';
import { auditV2, V2 } from '../src/ui/componentsV2.ts';
import { FEATURES, SECTION_IDS } from '../src/modules/panels/features.ts';
import { H, commandsFor, component, feature, form, home, launcher, layout, reconcile, section, toArgs, view, warnings } from '../src/modules/panels/index.ts';

const guild = (over: any = {}): any => ({
  id: 'g1', name: 'Test Server', ownerId: 'owner', memberCount: 1200, createdTimestamp: 1_600_000_000_000, premiumSubscriptionCount: 3, iconURL: () => null,
  channels: { cache: new Map([['c1', { id: 'c1', name: 'general' }]]) }, roles: { cache: new Map([['r1', { id: 'r1', name: 'Member' }]]) },
  members: { me: { permissions: { has: () => true } } }, ...over,
});
const ctx = (store = new Store(null), g = guild()) => ({ d: { client: { ws: { ping: 42 }, users: { fetch: async (id: string) => (id === 'u1' ? { id } : null) } } as any, store }, g, m: { id: 'admin', roles: { cache: new Map() } } as any });
const json = (p: any) => p.components.map((c: any) => (c.toJSON ? c.toJSON() : c));
const ids = (p: any) => { const out: string[] = []; const walk = (n: any) => { if (n?.custom_id) out.push(n.custom_id); for (const k of n?.components ?? []) walk(k); if (n?.accessory) walk(n.accessory); }; json(p).forEach(walk); return out; };
const fits = (p: any, what: string) => {
  const a = auditV2(p.components); assert.deepEqual(a.problems, [], what);
  const all = ids(p); assert.equal(new Set(all).size, all.length, `${what}: custom ids are unique`); for (const id of all) assert.ok(id.length <= 100, `${what}: ${id}`);
  assert.ok(Number(p.flags) & V2, `${what} is a card`);
};

test('feature map: every feature has real commands, panels and modules', () => {
  const seen = new Set<string>();
  for (const f of FEATURES) {
    assert.ok(!seen.has(f.id), `unique id ${f.id}`); seen.add(f.id);
    assert.ok(SECTION_IDS.includes(f.section), f.id);
    for (const m of f.modules) assert.ok(MODULE_NAMES.includes(m), `${f.id}: module ${m} exists`);
    assert.ok(commandsFor(f).length > 0, `${f.id} has at least one command`);
    if (f.panel) { const [r, n] = f.panel.split(' '); assert.ok(catalog.bases.some((b) => b.root === r && b.name === n), `${f.id} panel ${f.panel}`); }
  }
  for (const s of SECTION_IDS) assert.ok(FEATURES.some((f) => f.section === s), `section ${s} has features`);
  for (const id of ['autoreact', 'antinuke', 'antiraid', 'automod', 'tickets', 'giveaways', 'leveling', 'verification', 'welcome', 'onboarding', 'logging', 'events', 'polls', 'economy', 'autoresponder', 'staff', 'backups', 'utility', 'sentinel', 'moderation'])
    assert.ok(FEATURES.some((f) => f.id === id), `requested area ${id} is covered`);
});

test('every Control Center view fits Discord limits with unique ids: home, sections, features, every command form', () => {
  for (const store of [new Store(null), (() => { const s = new Store(null); s.set('cfg:security', 'g1', { on: true, punish: 'ban', trusted: [], incidents: [] }); s.set('cfg:automod', 'g1', { rules: { spam: { on: true, limit: 5, action: 'timeout' } }, words: [], exemptChannels: [], timeoutMin: 5 }); s.set('cfg:cfg', 'g1', { disabled: ['polls'] }); return s; })()]) {
    const c = ctx(store);
    fits(home(c), 'home');
    for (const s of SECTION_IDS) fits(section(c, s), `section ${s}`);
    for (const f of FEATURES) {
      fits(feature(c, f.id), `feature ${f.id}`);
      for (const b of commandsFor(f)) fits(form(c, { fid: f.id, key: `${b.root}.${b.name}`, v: {}, ts: Date.now() }), `form /${b.root} ${b.name}`);
    }
  }
});

test('navigation: every button and menu in every view is something the handler answers, and Back goes up one level', () => {
  const c = ctx(), handled = /^panels:(go|back|re|nav|feat|x|cmd|open|tab|tog|fv|txt|up|run|launch):?/;
  const views = [home(c), ...SECTION_IDS.map((s) => section(c, s)), ...FEATURES.map((f) => feature(c, f.id))];
  for (const p of views) for (const id of ids(p)) assert.match(id, handled, id);
  const titleOf = (p: any) => JSON.stringify(json(p)).match(/## ([^\\"]+)/)?.[1];
  assert.match(titleOf(view(c, 'h'))!, /Control Center/);
  assert.match(titleOf(view(c, 's.security'))!, /Security/);
  assert.match(titleOf(view(c, 'f.antinuke'))!, /Anti-Nuke/);
  assert.match(titleOf(view(c, 'c.welcome.welcome.set'))!, /\/welcome set/);
  assert.match(titleOf(view(c, 'nonsense'))!, /Control Center/, 'unknown views fall back to Home');
  const backOf = (p: any) => ids(p).find((x) => x.startsWith('panels:back:'));
  assert.equal(backOf(section(c, 'security')), 'panels:back:h');
  assert.equal(backOf(feature(c, 'antinuke')), 'panels:back:s.security');
  assert.equal(backOf(view(c, 'c.welcome.welcome.set')), 'panels:back:f.welcome');
  assert.ok(ids(home(c)).includes('panels:x') && ids(feature(c, 'automod')).includes('panels:re:f.automod'), 'Close and Refresh everywhere');
});

test('overview shows real warnings only', () => {
  const s = new Store(null), g = guild({ members: { me: { permissions: { has: (p: bigint) => p !== P.BanMembers && p !== P.Administrator } } } });
  const w = warnings({ client: {} as any, store: s }, g).join('\n');
  assert.match(w, /Anti-Nuke is off/); assert.match(w, /no backups yet/i); assert.match(w, /missing permissions: Ban Members\./); assert.doesNotMatch(w, /Kick Members/);
  s.set('cfg:security', 'g1', { on: true, punish: 'ban', trusted: [], incidents: [] }); s.set('snap', 'g1:1', { ts: Date.now() - 10 * 86_400_000, roles: [], channels: [] });
  const w2 = warnings({ client: {} as any, store: s }, guild()).join('\n');
  assert.doesNotMatch(w2, /Anti-Nuke is off/); assert.match(w2, /newest backup is 10 days old/); assert.doesNotMatch(w2, /missing permissions/);
});

test('forms: pickers for channels/roles/choices, text for the rest, and values are checked before anything runs', async () => {
  const b = catalog.bases.find((x) => x.root === 'welcome' && x.name === 'set')!, l = layout(b);
  assert.deepEqual(l.selects.map((o) => o.n), ['kind', 'channel']); assert.deepEqual(l.text.map((o) => o.n), ['message']);
  const g = guild();
  assert.match((await toArgs(g, null, b, {}) as any).err, /kind\*\* is required/);
  assert.match((await toArgs(g, null, b, { kind: 'welcome', channel: 'missing' }) as any).err, /channel was not found/);
  const ok: any = await toArgs(g, null, b, { kind: 'welcome', channel: 'c1', message: 'hi {user}' });
  assert.equal(ok.a.channel.id, 'c1'); assert.equal(ok.a.kind, 'welcome');
  const lv = catalog.bases.find((x) => x.opts.some((o) => o.t === 'i'))!, io = lv.opts.find((o) => o.t === 'i')!;
  assert.match((await toArgs(g, null, { ...lv, opts: [io] }, { [io.n]: '2.5' }) as any).err, /whole number/);
  const f = form(ctx(), { fid: 'welcome', key: 'welcome.set', v: { kind: 'welcome', channel: 'c1' }, ts: Date.now() }), j = JSON.stringify(json(f));
  assert.match(j, /<#c1>/); assert.ok(json(f)[0].components.some((r: any) => r.type === ComponentType.ActionRow && r.components[0].type === ComponentType.ChannelSelect), 'channel picker');
});

const deps = (store = new Store(null)) => ({ client: { ws: { ping: 1 }, users: { fetch: async () => null }, guilds: { cache: new Map() } }, store, limiter: { cooldown: () => 0, bucket: () => true } }) as any; // the click cooldown itself is covered by guard tests
const click = (customId: string, over: any = {}) => {
  const calls: Record<string, any[]> = {};
  const rec = (k: string) => async (p?: any) => { (calls[k] ??= []).push(p); if (k === 'deferUpdate') i.deferred = true; return { resource: { message: {} } }; };
  const i: any = { customId, guildId: 'g1', guild: guild(), user: { id: 'admin' }, member: { id: 'admin', roles: { cache: new Map() }, permissions: { has: () => true } }, memberPermissions: { has: () => true },
    inGuild: () => true, message: { id: 'm1' }, channel: null, deferred: false, replied: false, values: [], update: rec('update'), reply: rec('reply'), editReply: rec('editReply'), deferUpdate: rec('deferUpdate'), deleteReply: rec('deleteReply'), showModal: rec('showModal'), followUp: rec('followUp'), ...over };
  return { i, calls };
};

test('interactions: members without Manage Server are refused; staff move through sections, forms and drafts', async () => {
  const d = deps();
  const no = click('panels:go:h', { memberPermissions: { has: () => false }, member: { id: 'x', roles: { cache: new Map() } } });
  await component!(no.i, d); assert.ok(no.calls.reply?.[0], 'refused'); assert.equal(no.calls.update, undefined, 'no panel for them');
  const nav = click('panels:nav', { values: ['security'] }); await component!(nav.i, d); assert.match(JSON.stringify(nav.calls.update[0]), /Anti-Nuke/);
  const cmd = click('panels:cmd:welcome', { values: ['welcome.set'] }); await component!(cmd.i, d); assert.match(JSON.stringify(cmd.calls.update[0]), /\/welcome set/);
  const pick = click('panels:fv:channel', { values: ['c1'] }); await component!(pick.i, d); assert.match(JSON.stringify(pick.calls.update[0]), /<#c1>/, 'draft keeps the picked channel');
  const run = click('panels:run'); await component!(run.i, d); assert.match(JSON.stringify(run.calls.update[0]), /kind\*\* is required/, 'nothing runs with a required value missing');
  const stale = click('panels:run', { message: { id: 'other' } }); await component!(stale.i, d); assert.match(JSON.stringify(stale.calls.update[0]), /Control Center/, 'a form from another message is not reused');
  const close = click('panels:x'); await component!(close.i, d); assert.ok(close.calls.deleteReply, 'close removes the private panel');
});

test('saving runs the real command handler with its own checks (prefix set), then shows the result', async () => {
  const store = new Store(null), d = deps(store);
  await component!(click('panels:cmd:prefix', { values: ['prefix.set'] }).i, d);
  const txt = click('panels:m:0', { fields: { getTextInputValue: () => '!' } }); await component!(txt.i, d);
  const { i, calls } = click('panels:run'); i.guild.members.me = { permissions: { has: () => true } }; i.guild.members.fetchMe = async () => i.guild.members.me;
  i.awaitConfirm = true; i.editReply = async (p: any) => { (calls.editReply ??= []).push(p); return { awaitMessageComponent: async () => ({ customId: 'cf:ok', update: async () => {} }) }; };
  await component!(i, d);
  assert.equal(store.get('cfg:prefix', 'g1'), '!', 'the existing handler saved the new prefix');
  assert.match(JSON.stringify(calls.editReply.at(-1)), /Prefix/, 'result shown on the feature page');
});

test('launcher: posted once, refreshed in place, re-posted after deletion, forgotten when gone after a restart', async () => {
  const store = new Store(null), sent: any[] = [], edits: any[] = [];
  const msg = (id: string) => ({ id, channelId: 'c1', url: `https://x/${id}`, flags: { has: () => true }, edit: async (p: any) => edits.push(p), delete: async () => { gone.add(id); } });
  const gone = new Set<string>();
  const ch: any = { id: 'c1', isSendable: () => true, permissionsFor: () => ({ has: () => true }), send: async (p: any) => { sent.push(p); return msg(`m${sent.length}`); },
    messages: { fetch: async (id: string) => { if (gone.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 }); return msg(id); } } };
  const g = guild({ channels: { cache: new Map([['c1', ch]]), fetch: async () => ch } }), c: any = { guild: g, store, a: { channel: ch }, me: {}, channel: ch };
  assert.match(String(await H['panel.post'](c)), /posted/); assert.equal(sent.length, 1); assert.ok(!('content' in sent[0]), 'a card, no plain text');
  assert.match(JSON.stringify(json(sent[0])), /panels:launch/); assert.doesNotMatch(JSON.stringify(json(sent[0])), /members|warning/i, 'no server data on the public launcher');
  assert.match(String(await H['panel.post'](c)), /refreshed/); assert.equal(sent.length, 1, 'no duplicate'); assert.equal(edits.length, 1);
  gone.add('m1'); assert.match(String(await H['panel.post'](c)), /posted/); assert.equal(sent.length, 2, 're-posted after the old one was deleted');
  await reconcile({ client: { guilds: { cache: new Map([['g1', g]]) } } as any, store }); assert.equal(edits.length, 2, 'refreshed after restart');
  gone.add('m2'); await reconcile({ client: { guilds: { cache: new Map([['g1', g]]) } } as any, store }); assert.equal(store.get('ccpost', 'g1'), undefined, 'deleted launcher is forgotten');
  assert.match(String(await H['panel.post']({ ...c, a: { remove: true } })), /no launcher/);
  assert.ok(launcher(g));
});

import { allow, parseEmojis, reactionsFor, H as AR } from '../src/modules/autoreact/index.ts';
test('auto-reactor: emojis are checked, rules match by channel and trigger, and reactions are rate-limited', async () => {
  const g: any = { id: 'g9', emojis: { cache: new Map([['123456789012345678', {}]]) } };
  assert.deepEqual(parseEmojis('🔥 <:pog:123456789012345678>', g), { ok: ['🔥', '123456789012345678'] });
  assert.match((parseEmojis('<:nope:999999999999999999>', g) as any).err, /not an emoji from this server/);
  assert.match((parseEmojis('hello', g) as any).err, /not an emoji/); assert.match((parseEmojis('😀 😁 😂 🤣', g) as any).err, /at most 3/);
  const cfg = { next: 3, items: [{ id: 1, emojis: ['✅'], ch: 'c1', match: 'word' as const, on: true }, { id: 2, emojis: ['👋'], trigger: 'hello', match: 'word' as const, on: true }] };
  assert.deepEqual(reactionsFor(cfg, 'c1', 'hello there'), ['✅', '👋']); assert.deepEqual(reactionsFor(cfg, 'c2', 'othello'), [], 'whole words only');
  assert.deepEqual(reactionsFor({ ...cfg, items: cfg.items.map((x) => ({ ...x, on: false })) }, 'c1', 'hello'), []);
  let ok = 0; for (let k = 0; k < 30; k++) if (allow('gX', 1, 1000)) ok++; assert.equal(ok, 20, '20 reactions per 10s per server'); assert.ok(allow('gX', 1, 12_000), 'window resets');
  const store = new Store(null), c: any = { store, guild: g, a: { emojis: '🔥' } };
  assert.match(String(await AR['autoreact.add'](c)), /channel, a trigger, or both/, 'never reacts to the whole server by accident');
  const r: any = await AR['autoreact.add']({ ...c, a: { emojis: '🔥', trigger: 'gg' } }); assert.match(JSON.stringify(r.components.map((x: any) => x.toJSON())), /when a message has the word/);
  assert.equal((store.get<any>('cfg:autoreact', 'g9')).items.length, 1);
});

import { keepNav, navRowIn } from '../src/ui/nav.ts';
test('a feature panel opened from the Control Center keeps Home/Back/Refresh/Close when it redraws itself', async () => {
  const { panel } = await import('../src/ui/componentsV2.ts'), { navRow } = await import('../src/modules/panels/index.ts');
  const opened = panel({ title: 'Logs', body: ['x'], thumbnail: false, controls: [navRow('f.logging', 'f.logging')] });
  const sent: any[] = [], i: any = { customId: 'logs:mode', message: { components: opened.components.map((c: any) => c.toJSON()) }, update: async (p: any) => sent.push(p), editReply: async (p: any) => sent.push(p) };
  keepNav(i, () => true);
  await i.update(panel({ title: 'Logs', body: ['y'], thumbnail: false }));
  assert.ok(navRowIn(sent[0].components), 'row put back after the redraw');
  await i.update({ content: 'plain text' }); assert.equal(sent[1].content, 'plain text', 'non-card answers are left alone');
  const own: any = { customId: 'panels:go:h', message: i.message, update: async (p: any) => p }; keepNav(own, () => true);
  assert.equal(navRowIn((await own.update(panel({ title: 'h', body: ['z'], thumbnail: false }))).components), null, 'the Control Center draws its own rows');
  const full: any = { customId: 'logs:x', message: i.message, update: async (p: any) => p }; keepNav(full, () => false);
  assert.equal(navRowIn((await full.update(panel({ title: 'h', body: ['z'], thumbnail: false }))).components), null, 'skipped when it would break the limits');
});

test('file options: a form for /backup import offers an upload, and the uploaded file is passed to the real handler', async () => {
  const b = catalog.bases.find((x) => x.root === 'backup' && x.name === 'import')!;
  assert.ok(commandsFor(FEATURES.find((f) => f.id === 'backups')!).includes(b), 'file commands are offered now');
  const p = form(ctx(), { fid: 'backups', key: 'backup.import', v: {}, ts: Date.now() }); assert.ok(ids(p).includes('panels:up:file'));
  assert.match((await toArgs(guild(), null, b, {}) as any).err, /upload a file first/);
  const file = { name: 'eclipse-backup.json', url: 'https://cdn/x.json', size: 10 };
  assert.equal((await toArgs(guild(), null, b, {}, { file }) as any).a.file, file);
  const d = deps(); await component!(click('panels:cmd:backups', { values: ['backup.import'] }).i, d);
  const up = click('panels:up:file'); await component!(up.i, d); assert.equal(up.calls.showModal[0].toJSON().components[0].component.type, ComponentType.FileUpload);
  const fu = click('panels:fu:file', { fields: { getUploadedFiles: () => ({ first: () => file }) } }); await component!(fu.i, d);
  assert.match(JSON.stringify(fu.calls.update[0]), /eclipse-backup\.json/, 'the form shows the uploaded file');
});
