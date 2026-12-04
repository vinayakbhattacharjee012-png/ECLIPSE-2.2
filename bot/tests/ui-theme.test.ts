import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ButtonStyle } from 'discord.js';
import { Store } from '../src/storage/store.ts';
import { catalog } from '../src/registry/defs.ts';
import { CATS, catById, catPages, categoryOf, helpView, inviteUrl, rootsIn, supportUrl } from '../src/modules/help/index.ts';
import { TOGGLES, applyToggle, armedBar, armedCount, toggleRows, toggleStates } from '../src/modules/security/controlcenter.ts';
import { render } from '../src/modules/security/dashboard.ts';
import { auditV2, mixesLegacy, STATUS } from '../src/ui/componentsV2.ts';
import { BADGE, COLOR, bar, brandEmbed, dangerEmbed, footerText, inlineFields, logEmbed, successEmbed, toneFor, warnEmbed } from '../src/ui/theme.ts';

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

test('Obsidian Eclipse palette, badges and footer are exact', () => {
  assert.deepEqual(COLOR, { brand: 0x7c3aed, success: 0x10b981, warn: 0xf59e0b, danger: 0xef4444, neutral: 0x0b0d12 });
  assert.deepEqual(Object.values(BADGE), ['🟢 ARMED', '⚪ OFF', '🟡 QUARANTINED', '🔴 LOCKDOWN', '🟢 PROTECTED', '🟡 ALERT'], 'green active, yellow warning, red critical, grey/white disabled');
  assert.equal(footerText(), 'Eclipse Security • v2.0'); assert.equal(STATUS.on, BADGE.armed); assert.equal(STATUS.lock, BADGE.lockdown);
});
test('no module defines its own colour: every colour literal in the bot is a palette value', () => {
  const allowed = new Set(Object.values(COLOR).map((n) => `0x${n.toString(16).padStart(6, '0')}`)), bad: string[] = [];
  for (const f of walk(new URL('../src', import.meta.url).pathname)) { if (f.endsWith('ui/theme.ts')) continue; for (const m of readFileSync(f, 'utf8').matchAll(/0x[0-9a-fA-F]{6}\b/g)) if (!allowed.has(m[0].toLowerCase())) bad.push(`${f.split('/src/')[1]}: ${m[0]}`); }
  assert.deepEqual(bad, []);
});
test('progress bars: ■■■□□ 3/5, clamped, non-zero always visible', () => {
  assert.equal(bar(3, 5), '■■■□□ 3/5'); assert.equal(bar(0, 5), '□□□□□ 0/5'); assert.equal(bar(5, 5), '■■■■■ 5/5'); assert.equal(bar(9, 5), '■■■■■ 9/5');
  assert.equal(bar(1, 1000, 8), '■□□□□□□□ 1/1000'); assert.equal(bar(118, 356, 8, '118 / 356 MB'), '■■■□□□□□ 118 / 356 MB'); assert.equal(bar(-2, 5), '□□□□□ -2/5'); assert.equal(bar(1, 0, 4), '■■■■ 1/0');
  assert.deepEqual([0.1, 0.7, 0.95].map((r) => toneFor(r)), ['success', 'warn', 'danger']);
});
test('embed builders: tone colour, uniform footer + timestamp, safe lengths, rows of three', () => {
  for (const [mk, c] of [[brandEmbed, COLOR.brand], [successEmbed, COLOR.success], [warnEmbed, COLOR.warn], [dangerEmbed, COLOR.danger], [logEmbed, COLOR.neutral]] as const) {
    const j = mk('T'.repeat(300), 'D'.repeat(5000)).toJSON(); assert.equal(j.color, c); assert.equal(j.footer?.text, 'Eclipse Security • v2.0'); assert.ok(j.timestamp); assert.equal(j.title!.length, 256); assert.equal(j.description!.length, 4000);
  }
  const f = inlineFields(brandEmbed('x'), [['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', '']]).toJSON().fields!;
  assert.equal(f.length, 6); assert.ok(f.every((x) => x.inline)); assert.equal(f[4].value, '—'); assert.equal(f[5].name, '​');
});

test('help explorer: every command group sits in exactly one module', () => {
  const roots = [...new Set(catalog.bases.map((b) => b.root))], seen = CATS.flatMap(rootsIn);
  assert.deepEqual([...seen].sort(), [...roots].sort()); assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(CATS.map((c) => c.label), ['Jail', 'Moderation', 'Security', 'AutoMod', 'Verification', 'Tickets', 'Giveaways', 'Feedback', 'Automation', 'Logging', 'Settings', 'Utilities']);
  assert.equal(categoryOf('antinuke').id, 'sec'); assert.equal(categoryOf('verify').id, 'ver'); assert.equal(categoryOf('does-not-exist').id, 'util'); assert.equal(categoryOf('autoresponder').id, 'automation');
});
test('help explorer: Command Directory card, module picker and links stay inside Discord limits', () => {
  const links = { invite: 'https://discord.com/x', support: 'https://discord.gg/y' };
  for (const id of ['home', ...CATS.map((c) => c.id)]) for (let p = 0; p < (id === 'home' ? 1 : catPages(catById(id)).length); p++) {
    const v: any = helpView('Spidy', id, p, 'e.', links);
    assert.deepEqual(auditV2(v.components).problems, [], `${id} p${p}`); assert.ok(!mixesLegacy(v), `${id} is pure Components V2`);
  }
  const home: any = helpView('Spidy', 'home', 0, 'v.', {}), j = JSON.stringify(home.components.map((c: any) => c.toJSON()));
  for (const s of ['Command Directory', 'Server prefix: `v.`', 'Protection & moderation', 'Community', 'Server tools', 'Anti-nuke · `/antinuke`', 'Powered by Eclipse', '"custom_id":"help:pick"', '"placeholder":"Choose a module"']) assert.ok(j.includes(s), s);
  assert.match(j, /Security · \d+/); assert.doesNotMatch(j, /"label":"Invite"/, 'no invite link without a client id');
  assert.match(JSON.stringify(helpView('S', 'mod', 0, 'e.', links).components.map((c: any) => c.toJSON())), /"label":"Invite".*"label":"Support"|"label":"Support".*"label":"Invite"/);
  const mod: any = helpView('Spidy', 'mod', 0, 'e.', {}); assert.match(JSON.stringify(mod.components.map((c: any) => c.toJSON())), /\*\*\/mod\*\*/);
});
test('invite link is derived from the public client id, never invented', () => {
  assert.match(inviteUrl({ clientId: '123456789012345678' }, undefined)!, /^https:\/\/discord\.com\/oauth2\/authorize\?client_id=123456789012345678&permissions=\d+&scope=bot%20applications\.commands$/);
  assert.equal(inviteUrl({ clientId: '' }, undefined), undefined); assert.equal(inviteUrl({ clientId: 'abc' }, undefined), undefined);
  assert.equal(inviteUrl({ clientId: '1' }, 'https://example.com/invite'), 'https://example.com/invite'); assert.equal(inviteUrl({}, 'javascript:alert(1)'), undefined);
  assert.equal(supportUrl('https://discord.gg/x'), 'https://discord.gg/x'); assert.equal(supportUrl('discord.gg/x'), undefined); assert.equal(supportUrl(undefined), undefined);
});

const guild = (perms: Record<string, boolean> = {}) => ({ id: 'g1', ownerId: 'o', members: { me: { permissions: { has: (p: bigint) => perms.all ?? perms[String(p)] ?? false } } } }) as any;
test('control center: six toggles, green when ON and grey when OFF, each guarded by what it needs', () => {
  const s = new Store(null), d = { client: {} as any, store: s }, g = guild({ all: true });
  assert.deepEqual(TOGGLES.map((t) => t.label), ['Anti-Nuke', 'Join Gate', 'Anti-Scam', 'Honeypot', 'Webhook Guard', 'AutoMod']); assert.equal(armedCount(toggleStates(s, 'g1')), 0);
  assert.equal(armedBar(toggleStates(s, 'g1')), '□□□□□□ 0/6 armed');
  for (const k of ['nuke', 'raid', 'scam', 'webhook', 'automod'] as const) assert.equal(applyToggle(d, g, k), null, k);
  assert.match(applyToggle(d, g, 'honeypot')!, /\/honeypot setup/); s.set('cfg:honeypot', 'g1', { on: false, channel: 'c1', action: 'ban' }); assert.equal(applyToggle(d, g, 'honeypot'), null);
  const on = toggleStates(s, 'g1'); assert.deepEqual(Object.values(on), [true, true, true, true, true, true]); assert.equal(armedBar(on), '■■■■■■ 6/6 armed');
  assert.deepEqual(Object.entries(s.get<any>('cfg:automod', 'g1').rules).filter(([, r]: any) => r.on).map(([k]) => k).sort(), ['invites', 'mentions', 'spam'], 'AutoMod ON = the relaxed bundle');
  const rows = toggleRows(on, 'overview').map((r: any) => r.toJSON().components), flat = rows.flat(); assert.equal(rows.length, 2); assert.equal(flat.length, 6); assert.ok(flat.every((b: any) => b.style === ButtonStyle.Success && /· ON$/.test(b.label)));
  for (const k of ['nuke', 'raid', 'scam', 'webhook', 'automod', 'honeypot'] as const) assert.equal(applyToggle(d, g, k), null); // everything off again
  const off = toggleRows(toggleStates(s, 'g1'), 'overview').flatMap((r: any) => r.toJSON().components); assert.ok(off.every((b: any) => b.style === ButtonStyle.Secondary && /· OFF$/.test(b.label))); assert.equal(off[0].custom_id, 'security:tg:nuke:overview');
  assert.equal(s.get<any>('cfg:automod', 'g1').rules.spam.on, false);
  const bare = guild({}); assert.match(applyToggle(d, bare, 'scam')!, /Manage Messages/); assert.match(applyToggle(d, bare, 'webhook')!, /Manage Webhooks/);
});
test('the overview tab is the Control Center and stays inside Components V2 limits', () => {
  const s = new Store(null), p: any = render('overview', { store: s }, { id: 'g1', ownerId: 'o' } as any, 0), j = JSON.stringify(p.components.map((c: any) => c.toJSON()));
  assert.match(j, /Control Center/); assert.equal((j.match(/security:tg:(nuke|raid|scam|honeypot|webhook|automod):overview/g) ?? []).length, 6); assert.match(j, /0\/6 armed|□□□□□□/); assert.deepEqual(auditV2(p.components).problems, []);
});

import { DEFAULTS, evaluate } from '../src/modules/automod.ts';
import { GUARDS as G2 } from '../src/modules/security/engine.ts';
test('new anti-nuke guards exist', () => { for (const k of ['emojiDelete', 'stickerDelete', 'overwrite', 'guildEdit']) assert.ok(G2[k], k); });
test('automod links/lines/stretch', () => {
  const c = structuredClone(DEFAULTS); for (const r of ['links', 'lines', 'stretch']) c.rules[r].on = true; c.allow = ['youtube.com'];
  assert.equal(evaluate('see https://evil.xyz/a', 0, [], c), 'links');
  assert.equal(evaluate('see https://www.youtube.com/x', 0, [], c), null);
  assert.equal(evaluate('a\n'.repeat(15), 0, [], c), 'lines');
  assert.equal(evaluate('nooooooooooooooo', 0, [], c), 'stretch');
});

import { blocked } from '../src/modules/appeals/index.ts';
test('appeal cooldown rules', () => {
  const a = { n: 1, userId: 'u', type: 'ban', reason: '', extra: '', status: 'denied', ts: 1000 } as any;
  assert.ok(blocked([{ ...a, status: 'open' }], 2000)?.includes('open'));
  assert.ok(blocked([a], 2000)?.includes('again'));
  assert.equal(blocked([a], 1000 + 25 * 3600_000), null);
});

test('every dashboard tab fits Discord limits', async () => {
  const { render, TABS } = await import('../src/modules/security/dashboard.ts');
  const store = { get: () => undefined, entries: () => [], set() {}, del() {} } as any;
  for (const t of Object.keys(TABS)) { const p: any = render(t as any, { store }, { id: '1', ownerId: '2' } as any, 0 as any); assert.ok(JSON.stringify(p).length < 12000, t); }
});

import { parseBackup } from '../src/modules/backups/index.ts';
test('backup file validation', () => {
  const ok = { v: 1, ts: 1, guild: {}, roles: [{ name: 'a', perms: '8' }], channels: [{ name: 'x', type: 0, ow: [{ allow: '1', deny: '0' }] }] };
  assert.equal(typeof parseBackup(JSON.stringify(ok)), 'object');
  assert.equal(parseBackup('nope'), 'That file is not valid JSON.');
  assert.match(String(parseBackup(JSON.stringify({ ...ok, roles: [{ name: 'a', perms: 'x1' }] }))), /invalid role/);
  assert.match(String(parseBackup(JSON.stringify({ v: 2 }))), /Eclipse backup/);
});

import { stackedEmbed } from '../src/ui/theme.ts';
test('stacked card wraps plain values in code, keeps mentions', () => {
  const e = stackedEmbed('danger', 'T', 'd', [['A', 'plain'], ['B', '<@1>'], ['C', 5]]).toJSON();
  assert.deepEqual(e.fields!.map((f) => f.value), ['`plain`', '<@1>', '`5`']);
  assert.equal(e.footer!.text, 'Eclipse · Card', 'footers are plain text: custom emoji never render there');
  assert.match(String(e.footer!.icon_url), /^https:\/\/cdn\.discordapp\.com\/emojis\/\d+\.png$/, 'the Eclipse mark is the footer icon');
});

import { accessGranted } from '../src/modules/access/grants.ts';
test('access groups grant without Discord perms, never for hard-tier commands', () => {
  const store = { get: () => ({ purge: { roles: ['R1'], users: [] }, ban: { roles: [], users: ['U9'] } }) } as any;
  const m = (id: string, roles: string[]) => ({ id, roles: { cache: { has: (r: string) => roles.includes(r) } } });
  assert.equal(accessGranted(store, 'g', m('u', ['R1']), { root: 'clear', name: 'bots' }), true);
  assert.equal(accessGranted(store, 'g', m('u', ['R1']), { root: 'mod', name: 'ban' }), false);
  assert.equal(accessGranted(store, 'g', m('U9', []), { root: 'mod', name: 'massban' }), true);
  assert.equal(accessGranted(store, 'g', m('U9', []), { root: 'mod', name: 'ban', tier: 1 }), false);
});

import { matches, fill } from '../src/modules/autoresponder/index.ts';
import { allPages } from '../src/modules/help/index.ts';
import { ECLIPSE_EMOJIS as EM } from '../src/ui/emojis.ts';
test('autoresponder matching and placeholders', () => {
  assert.equal(matches({ trigger: 'hi', match: 'word' }, 'this is fine'), false);
  assert.equal(matches({ trigger: 'hi', match: 'word' }, 'oh, HI there!'), true);
  assert.equal(matches({ trigger: 'ip', match: 'exact' }, ' IP '), true);
  assert.equal(matches({ trigger: 'help', match: 'starts' }, 'help me'), true);
  assert.equal(matches({ trigger: 'a.b', match: 'contains' }, 'axb'), false);
  assert.equal(fill('Hi {user} in {server}', { user: '<@1>', username: 'u', server: 'S', channel: '#c', members: 5 }), 'Hi <@1> in S');
});
test('all-commands pages fit and cover every group', () => {
  const pages = allPages(); assert.ok(pages.length >= 1 && pages.every((p) => p.length <= 3700));
  assert.ok(pages.join('\n').includes('/autoresponder') && pages.join('\n').includes('/role'));
});
