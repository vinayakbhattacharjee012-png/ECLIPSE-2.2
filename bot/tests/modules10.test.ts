import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { domainToASCII } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Limiter } from '../src/core/limiter.ts';
import { attachmentFlag, hostsOf, lookalike, normalizeDomain, scamReason } from '../src/modules/antiscam/scan.ts';
import { DAY, runCleanup, total } from '../src/modules/cleanup/index.ts';
import { BOT_MODES, H as firewallH } from '../src/modules/firewall/index.ts';
import { hook as honeypotHook } from '../src/modules/honeypot/index.ts';
import { PSEUDO, active, boundedSet, bump, diffInvites } from '../src/modules/invites/track.ts';
import { H as joingateH } from '../src/modules/joingate/index.ts';
import { MAX_BUTTONS, canAdd, roleIdsIn } from '../src/modules/reactionrole/index.ts';
import { raidCfg } from '../src/modules/security/raid.ts';
import { shouldReset, slowLevel } from '../src/modules/sticky/index.ts';
import { formatTranscriptHtml } from '../src/modules/tickets/config.ts';
import { catalog } from '../src/registry/defs.ts';
import { Store } from '../src/storage/store.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const base = (root: string, name: string) => catalog.base(root, name)!;

test('anti-scam: dangerous attachments, including disguised ones', () => {
  for (const n of ['setup.exe', 'RUN.SCR', 'a.bat', 'x.vbs', 'inst.msi', 'go.ps1']) assert.match(attachmentFlag(n)!, /dangerous file type/, n);
  assert.equal(attachmentFlag('invoice.pdf.exe'), 'disguised executable (.pdf.exe)');
  for (const n of ['photo.png', 'notes.txt', 'archive.zip', 'README', 'a.pdf']) assert.equal(attachmentFlag(n), null, n);
});
test('anti-scam: phishing and lookalike domains are caught, real sites are not', () => {
  for (const h of ['dlscord.com', 'discorcl.gift', 'steamcommunnity.com', 'discord-nitro.xyz', 'discord.com.evil.ru', domainToASCII('dіscord.com'), 'dіscord.com', 'discord.gift.ru']) assert.ok(lookalike(h), h); // "dіscord" uses a Cyrillic і
  for (const h of ['discord.com', 'cdn.discordapp.com', 'support.discord.com', 'discord.gg', 'github.com', 'discord.js.org', 'team.com', 'example.com', 'steamcommunity.com']) assert.equal(lookalike(h), null, h);
  assert.equal(lookalike('dlscord.com', ['dlscord.com']), null, 'server whitelist wins');
});
test('anti-scam: message scanning', () => {
  assert.deepEqual(hostsOf('see https://dlscord.com/gift and www.evil.ru.'), ['dlscord.com', 'evil.ru']);
  assert.match(scamReason('hey https://dlscord.com/free')!, /lookalike of discord/);
  assert.equal(scamReason('free nitro here https://example.com/claim'), 'free-Nitro style scam message');
  assert.match(scamReason('https://discord.com@evil.ru/login')!, /user@host/);
  assert.equal(scamReason('docs: https://discord.js.org/docs and https://github.com/discordjs/discord.js'), null);
  assert.equal(scamReason('free nitro is a scam, do not click anything'), null, 'the phrase alone (no link) is not blocked');
  assert.equal(normalizeDomain('https://Example.COM/path'), 'example.com'); assert.equal(normalizeDomain('1.2.3.4'), null); assert.equal(normalizeDomain('nodot'), null);
});

test('invites: attribution, vanity fallbacks and bounded memory', () => {
  const before = new Map([['abc', { uses: 3, inviter: 'u1' }], ['def', { uses: 0, inviter: 'u2' }]]);
  assert.deepEqual(diffInvites(before, [{ code: 'abc', uses: 4, inviter: 'u1' }, { code: 'def', uses: 0, inviter: 'u2' }]), { code: 'abc', inviter: 'u1' });
  assert.deepEqual(diffInvites(before, [{ code: 'abc', uses: 3, inviter: 'u1' }]), { code: 'def', inviter: 'u2' }, 'a single-use invite that disappeared was the one used');
  assert.deepEqual(diffInvites(new Map(), [{ code: 'new', uses: 1, inviter: 'u3' }]), { code: 'new', inviter: 'u3' });
  assert.equal(diffInvites(before, [{ code: 'abc', uses: 3, inviter: 'u1' }, { code: 'def', uses: 0, inviter: 'u2' }]), null);
  const rec: Record<string, string> = {}; for (let i = 0; i < 1010; i++) boundedSet(rec, `1${String(i).padStart(18, '0')}`, 'x', 1000);
  assert.equal(Object.keys(rec).length, 1000); assert.ok(!('1000000000000000000' in rec));
  const st: Record<string, { j: number; l: number; f: number; r: number }> = {}; bump(st, 'a', 'j'); bump(st, 'a', 'j'); bump(st, 'a', 'l'); assert.equal(active(st.a), 1);
  for (let i = 0; i < 520; i++) bump(st, `u${i}`, 'j', 500); assert.ok(Object.keys(st).length <= 500); assert.equal(PSEUDO.vanity, '~v');
});
test('auto-slowmode levels and calm-down rule', () => {
  assert.deepEqual([10, 15, 16, 31, 46, 200].map((n) => slowLevel(n, 15)), [0, 0, 5, 15, 30, 30]);
  assert.equal(shouldReset({ t: [], applied: 5, lastHigh: 0 }, 59_999), false); assert.equal(shouldReset({ t: [], applied: 5, lastHigh: 0 }, 60_000), true); assert.equal(shouldReset({ t: [], applied: 0, lastHigh: 0 }, 1e9), false, 'never resets a slowmode a human set');
});
test('role buttons: max 5 per message, no duplicates', () => {
  assert.equal(canAdd(['1', '2'], '3'), null); assert.match(canAdd(['1'], '1')!, /already/); assert.match(canAdd(['1', '2', '3', '4', '5'], '6')!, /at most 5/); assert.equal(MAX_BUTTONS, 5);
  assert.deepEqual(roleIdsIn('<@&111> hi <@&222> <@&111>'), ['111', '222']);
});
test('HTML transcript escapes everything and only links http(s)', () => {
  const h = formatTranscriptHtml(['T <1>'], [{ ts: 't', author: '<b>x</b>#1', content: '<script>alert(1)</script>', attachments: ['https://cdn/x.png', 'javascript:alert(1)'] }]);
  assert.ok(!h.includes('<script>') && !h.includes('<b>x</b>')); assert.match(h, /&lt;script&gt;/); assert.match(h, /<a href="https:\/\/cdn\/x\.png"/); assert.ok(!h.includes('href="javascript'));
});

test('cleanup prunes only what is stale; dry run changes nothing; guilds that left are purged after 14 days', () => {
  const s = new Store(null), now = 100 * DAY, client: any = { guilds: { cache: new Map([['g1', { channels: { cache: new Map([['ch1', {}]]) } }]]) } };
  s.set('giveaway', 'old', { gid: 'g1', ended: true, end: now - 15 * DAY, migrated: 'abc123' }); s.set('giveaway', 'unmigrated', { gid: 'g1', ended: true, end: now - 15 * DAY }); s.set('giveaway', 'recent', { gid: 'g1', ended: true, end: now - 2 * DAY }); s.set('giveaway', 'live', { gid: 'g1', ended: false, end: now + DAY });
  s.set('ticket', 'ch1', { gid: 'g1' }); s.set('ticket', 'ghost', { gid: 'g1' }); s.set('ticket', 'other', { gid: 'notcached' });
  s.set('vchal', 'a', { exp: now - 1 }); s.set('vchal', 'b', { exp: now + 1000 });
  s.set('guildGone', 'g9', now - 15 * DAY); s.set('guildGone', 'g8', now - 2 * DAY); s.set('guildGone', 'g1', now - 20 * DAY);
  s.set('cfg:cfg', 'g9', { x: 1 }); s.set('warns', 'g9:u1', []); s.set('jobs', 'j1', { guildId: 'g9' }); s.set('giveaway', 'g9gw', { gid: 'g9', ended: false }); s.set('cfg:cfg', 'g8', { keep: 1 }); s.set('cfg:cfg', 'g1', { keep: 1 });
  const dry = runCleanup({ client, store: s }, now, true);
  assert.deepEqual(dry, { giveaways: 1, tickets: 1, expired: 1, goneGuilds: 1, goneRecords: 4 }); assert.equal(s.entries('giveaway').length, 5, 'dry run deleted nothing');
  const real = runCleanup({ client, store: s }, now); assert.deepEqual(real, dry); assert.equal(total(real), 7);
  assert.deepEqual(s.entries('giveaway').map(([k]) => k).sort(), ['live', 'recent', 'unmigrated']); assert.deepEqual(s.entries('ticket').map(([k]) => k).sort(), ['ch1', 'other']);
  assert.deepEqual(s.entries('vchal').map(([k]) => k), ['b']); assert.equal(s.get('cfg:cfg', 'g9'), undefined); assert.ok(s.get('cfg:cfg', 'g8') && s.get('cfg:cfg', 'g1'));
  assert.deepEqual(s.entries('guildGone').map(([k]) => k), ['g8'], 'g9 purged, g1 came back, g8 still inside the 14-day window');
  assert.equal(total(runCleanup({ client, store: s }, now)), 0, 'idempotent');
});
test('cleanup: drops expired dashboard sessions and audit entries older than 30 days', () => {
  const s = new Store(null), now = Date.now(), client: any = { guilds: { cache: new Map() } };
  s.set('dashSession', 'old', { exp: now - 1 }); s.set('dashSession', 'live', { exp: now + DAY });
  s.set('audit', 'g1', [{ ts: now - 31 * DAY }, { ts: now - 29 * DAY }, { ts: now }]);
  assert.equal(runCleanup({ client, store: s }, now).expired, 2);
  assert.deepEqual(s.entries('dashSession').map(([k]) => k), ['live']); assert.equal(s.get<any[]>('audit', 'g1')!.length, 2);
});
test('store reports its backend and size for /botstats', () => {
  const m = new Store(null); assert.equal(m.backend, 'memory'); m.set('a', 'b', { x: 1 }); assert.deepEqual(m.names(), ['a']); assert.equal(m.approxBytes(), Buffer.byteLength('{"a":{"b":{"x":1}}}'));
  assert.equal(new Store(join(mkdtempSync(join(tmpdir(), 'ec-')), 'e.json')).backend, 'sqlite');
});

const guildFor = (client: any, store: Store) => ({ id: 'g1', ownerId: 'owner', client, members: { me: { permissions: { has: () => true }, roles: { highest: { position: 9 } } }, fetch: async () => null }, channels: { cache: new Map() } });
const memberFor = (over: any = {}) => { const calls: string[] = []; return { calls, m: { id: 'u2', roles: { cache: new Map(), highest: { position: 1 } }, user: { bot: false, tag: 'x#1' }, permissions: { has: () => false }, bannable: true, kickable: true, moderatable: true, ban: async (o: any) => void calls.push(`ban:${o.deleteMessageSeconds}`), kick: async () => void calls.push('kick'), timeout: async (ms: number) => void calls.push(`timeout:${ms}`), ...over } }; };
test('honeypot: deletes and punishes non-staff, ignores staff and other channels', async () => {
  const client: any = Object.assign(new EventEmitter(), { user: { id: 'bot' } }), store = new Store(null); store.set('cfg:honeypot', 'g1', { on: true, channel: 'trap', action: 'ban' });
  honeypotHook!({ client, store, limiter: new Limiter() } as any);
  const g: any = guildFor(client, store), run = async (member: any, channelId = 'trap') => { const deleted: string[] = []; client.emit('messageCreate', { inGuild: () => true, author: { id: member.id, bot: false }, guildId: 'g1', channelId, member, guild: g, delete: async () => void deleted.push('x') }); await sleep(30); return deleted.length; };
  const a = memberFor(); assert.equal(await run(a.m), 1); assert.deepEqual(a.calls, ['ban:3600']);
  const dup = await run(a.m); assert.equal(dup, 1); assert.deepEqual(a.calls, ['ban:3600'], 'a spray is punished once but every message is deleted');
  const other = memberFor({ id: 'u3' }); assert.equal(await run(other.m, 'general'), 0); assert.deepEqual(other.calls, []);
  store.set('cfg:staff', 'g1', { '1': { u: [], r: [] }, '2': { u: [], r: [] }, '3': { u: ['u4'], r: [] } }); const staff = memberFor({ id: 'u4' }); assert.equal(await run(staff.m), 0); assert.deepEqual(staff.calls, []);
  store.set('cfg:honeypot', 'g1', { on: true, channel: 'trap', action: 'kick' }); const k = memberFor({ id: 'u5' }); await run(k.m); assert.deepEqual(k.calls, ['kick']);
  const hi = memberFor({ id: 'u6', bannable: false }); store.set('cfg:honeypot', 'g1', { on: true, channel: 'trap', action: 'ban' }); await run(hi.m); assert.deepEqual(hi.calls, [], 'never acts above the bot role');
});
test('join gate: friendly commands drive the existing anti-raid config', async () => {
  const store = new Store(null), c = (a: any): any => ({ store, guild: { id: 'g1' }, actor: { id: 'u' }, a, client: {}, me: {}, confirm: async () => true });
  await joingateH['joingate.enable'](c({})); assert.deepEqual([raidCfg(store, 'g1').on, raidCfg(store, 'g1').ageGate], [true, true]);
  await joingateH['joingate.min-age'](c({ days: 3 })); assert.equal(raidCfg(store, 'g1').minAgeDays, 3); assert.match(String(await joingateH['joingate.min-age'](c({ days: 999 }))), /0-365/);
  await joingateH['joingate.raid-threshold'](c({ joins: 12, seconds: 20 })); assert.deepEqual([raidCfg(store, 'g1').joins, raidCfg(store, 'g1').windowSec], [12, 20]); assert.match(String(await joingateH['joingate.raid-threshold'](c({ joins: 1, seconds: 5 }))), /2-100/);
  store.set('cfg:antiraid', 'g1', { ...raidCfg(store, 'g1'), active: true }); assert.match(String(await joingateH['joingate.unlock'](c({}))), /Raid mode off|Unlocked/); assert.equal(raidCfg(store, 'g1').active, false);
  await joingateH['joingate.enable'](c({ enabled: false })); assert.equal(raidCfg(store, 'g1').ageGate, false);
});
test('bot guard validates its mode and prerequisites', async () => {
  const store = new Store(null), c = (a: any, perms = true): any => ({ store, guild: { id: 'g1' }, a, me: { permissions: { has: () => perms } } });
  assert.deepEqual(BOT_MODES, ['allow', 'quarantine', 'ban']); assert.match(String(await firewallH['botguard.botguard'](c({ mode: 'nuke' }))), /mode:/);
  assert.match(String(await firewallH['botguard.botguard'](c({ mode: 'quarantine' }))), /quarantine role/); assert.match(String(await firewallH['botguard.botguard'](c({ mode: 'ban' }, false))), /View Audit Log/);
  await firewallH['botguard.botguard'](c({ mode: 'ban' })); assert.equal(store.get<any>('cfg:firewall', 'g1').bot, 'ban');
});

test('all new commands are registered with the right permission model', () => {
  const t1 = [['honeypot', 'setup'], ['honeypot', 'action'], ['honeypot', 'disable'], ['joingate', 'enable'], ['joingate', 'min-age'], ['joingate', 'raid-threshold'], ['joingate', 'unlock'], ['antiscam', 'enable'], ['antiscam', 'toggle-executables'], ['antiscam', 'whitelist-domain'], ['webhookguard', 'enable'], ['botguard', 'botguard'], ['cleanup-stale', 'cleanup-stale'], ['unquarantine', 'unquarantine']];
  for (const [r, n] of t1) assert.equal(base(r, n).tier, 1, `${r} ${n} needs Extra Owner or above`);
  assert.equal(base('antinuke', 'restore-snapshot').tier, 0); assert.equal(base('quarantine', 'quarantine').grant, 2);
  for (const [r, n] of [['sticky', 'set'], ['autoslowmode', 'enable'], ['embed', 'create'], ['invites', 'invites'], ['invite-leaderboard', 'invite-leaderboard'], ['invitelog', 'invitelog'], ['reactionrole', 'add'], ['reactionrole', 'panel'], ['botstats', 'botstats']]) assert.ok(base(r, n), `${r} ${n}`);
  assert.equal(base('embed', 'save')?.module, 'economy', 'existing embed commands are untouched'); assert.equal(base('embed', 'create').module, 'reactionrole');
  assert.ok(base('ticket', 'setup').opts.some((o) => o.n === 'transcript_format'));
});
