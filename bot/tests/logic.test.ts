import { COLOR } from '../src/ui/theme.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { callAI } from '../src/modules/ai.ts';
import { AI_SETUP_NOTICE } from '../src/core/env.ts';
import { checkRole, checkTarget } from '../src/core/hierarchy.ts';
import { Limiter } from '../src/core/limiter.ts';
import { DEFAULTS, evaluate, tier } from '../src/modules/automod.ts';
import { slide } from '../src/modules/security/engine.ts';
import { SLOT_PAY, SYMS, slotPayout } from '../src/modules/economy.ts';
import {
  checkEntryEligibility,
  drawWinners,
  editGiveaway,
  entryOdds,
  H as giveawayH,
  parseAccentColor,
  progressBar,
  setGiveawayPaused,
  validateImageUrl,
  type Gw,
} from '../src/modules/giveaways/index.ts';
import { ANS, CHARS, think, type AkiState } from '../src/modules/akinator.ts';
import { categoryForAudit, resolveLogChannelId } from '../src/core/audit.ts';
import { H as logsH, LOG_CATEGORIES, logsCfg, saveLogsCfg } from '../src/modules/logs/index.ts';
import { activePoints, activeWarnings, issueWarning, pickThreshold, warnCfg } from '../src/modules/warnings.ts';
import { H as jailH, activeJails, allowedChannelIds, jailCfg, jailMember, saveJailCfg, setupJailSystem, unjailMember } from '../src/modules/jail/index.ts';
import { parseDurationMs, saveWallet, wallet } from '../src/modules/util.ts';
import { audioStatus } from '../src/modules/music.ts';
import { rpsResult } from '../src/modules/games.ts';
import { Store } from '../src/storage/store.ts';

const m = (id: string, pos: number) => ({ id, roles: { highest: { position: pos } } });
const g = (bot: number) => ({ ownerId: 'owner', id: 'gid', members: { me: m('bot', bot) } });

test('hierarchy: never above actor or bot, never owner/self', () => {
  assert.equal(checkTarget(g(10), m('a', 5), m('t', 3)), null);
  assert.match(checkTarget(g(10), m('a', 5), m('t', 5))!, /equal to or above yours/);
  assert.match(checkTarget(g(4), m('a', 9), m('t', 5))!, /above mine/);
  assert.match(checkTarget(g(10), m('a', 5), m('owner', 1))!, /owner/);
  assert.match(checkTarget(g(10), m('a', 5), m('a', 1))!, /yourself/);
  assert.match(checkRole(g(10), m('a', 5), { id: 'r', position: 7, managed: false })!, /above/);
  assert.match(checkRole(g(10), m('a', 5), { id: 'r', position: 1, managed: true })!, /managed/);
});
test('limiter: cooldown and sliding bucket', () => {
  let t = 0; const l = new Limiter(() => t);
  assert.equal(l.cooldown('k', 1000), 0); assert.equal(l.cooldown('k', 1000), 1000); t = 1001; assert.equal(l.cooldown('k', 1000), 0);
  assert.ok(l.bucket('b', 2, 100) && l.bucket('b', 2, 100) && !l.bucket('b', 2, 100)); t += 200; assert.ok(l.bucket('b', 2, 100));
});
test('automod rules + escalation', () => {
  const cfg = structuredClone(DEFAULTS); for (const r of Object.values(cfg.rules)) r.on = true; cfg.words = ['badword'];
  assert.equal(evaluate('hi', 0, [], cfg, 1000), null);
  assert.equal(evaluate('join discord.gg/abc', 0, [], cfg), 'invites'); assert.equal(evaluate('free nitro here', 0, [], cfg), 'invites');
  assert.equal(evaluate('hello', 6, [], cfg), 'mentions'); assert.equal(evaluate('THIS IS ALL CAPS MESSAGE', 0, [], cfg), 'caps');
  assert.equal(evaluate('a BadWord b', 0, [], cfg), 'profanity'); assert.equal(evaluate('x', 0, Array(5).fill({ t: 999, c: 'y' }), cfg, 1000), 'spam');
  assert.equal(evaluate('same', 0, [{ t: 0, c: 'same' }, { t: 0, c: 'same' }], cfg, 99999), 'duplicates');
  assert.equal(evaluate('😀'.repeat(10), 0, [], cfg), 'emoji'); assert.equal(evaluate('z̀́̂̃̄̅', 0, [], cfg), 'zalgo');
  assert.deepEqual([1, 3, 6, 10].map((n) => tier(n, cfg.esc)), ['none', 'timeout', 'kick', 'ban']);
});
test('anti-nuke sliding window', () => { const a: number[] = []; assert.deepEqual([0, 1000, 2000, 20000].map((t) => slide(a, t, 5000)), [1, 2, 3, 1]); });
test('slots: house edge for every mode (exact EV < 1)', () => {
  const n = SYMS.length; let rtp: Record<string, number> = {};
  for (const mode of Object.keys(SLOT_PAY)) { let sum = 0; for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) sum += slotPayout(1000, [SYMS[a], SYMS[b], SYMS[c]], mode); rtp[mode] = sum / (n ** 3 * 1000); assert.ok(rtp[mode] < 1, `${mode} rtp ${rtp[mode]}`); }
});
test('giveaway draw is unique, bounded, supports reroll exclusion & odds calculation', () => {
  const w = drawWinners(['a', 'b', 'c', 'a'], 5);
  assert.equal(new Set(w).size, w.length);
  assert.equal(w.length, 3);
  assert.deepEqual(drawWinners([], 2), []);

  // Reroll excludes prior winners when enough other entrants exist
  const rerolled = drawWinners({ a: 100, b: 1, c: 1 }, 1, () => 0, ['a']);
  assert.notEqual(rerolled[0], 'a');

  const odds = entryOdds({ gid: 'g', ch: 'c', prize: 'p', host: 'h', end: Date.now() + 60_000, winners: 1, minLevel: 0, bonusN: 1, claimH: 0, entries: { u1: 3, u2: 1 }, ended: false, won: [] }, 'u1');
  assert.equal(odds.weight, 3);
  assert.equal(odds.totalWeight, 4);
  assert.equal(odds.pct, 75);

  assert.equal(parseDurationMs('30s'), 30_000);
  assert.equal(parseDurationMs('2h'), 7_200_000);
  assert.equal(parseDurationMs('1d'), 86_400_000);
  assert.equal(parseAccentColor('#ff6b6b'), 0xff6b6b);
  assert.equal(parseAccentColor('purple'), 0x9b59b6);
  assert.equal(parseAccentColor('not-a-color'), undefined);
  assert.equal(validateImageUrl('https://cdn.example.com/banner.png'), 'https://cdn.example.com/banner.png');
  assert.equal(validateImageUrl('http://insecure.example.com/a.png'), undefined);
  assert.match(progressBar(5, 10, 10), /^█████░░░░░ 5\/10$/);
});

test('giveaway eligibility, bypass role, maxEntries, pause/resume, edit & coin refunds', async () => {
  const s = new Store(null);
  const now = Date.now();
  const baseGw: Gw = {
    gid: 'g1',
    ch: 'c1',
    prize: 'VIP Pass',
    host: 'h1',
    end: now + 300_000,
    winners: 2,
    role: 'r-vip',
    excludedRole: 'r-ban',
    bypassRole: 'r-booster',
    minLevel: 5,
    minServerDays: 7,
    minCoins: 100,
    entryCost: 50,
    bonusRole: 'r-booster',
    bonusN: 3,
    maxEntries: 2,
    claimH: 24,
    entries: { u0: 1 },
    ended: false,
    won: [],
  };

  // Fails without role/level/server days
  const fail = checkEntryEligibility(baseGw, {
    store: s,
    userId: 'u1',
    createdTimestamp: now - 10 * 86_400_000,
    joinedTimestamp: now - 86_400_000,
    roleIds: new Set(),
    now,
  });
  assert.equal(fail.ok, false);

  // Bypass role skips role/level/tenure/minCoins, but still checks entryCost
  const needCost = checkEntryEligibility(baseGw, {
    store: s,
    userId: 'u1',
    createdTimestamp: now,
    joinedTimestamp: now,
    roleIds: new Set(['r-booster']),
    now,
  });
  assert.equal(needCost.ok, false);
  if (!needCost.ok) assert.match(needCost.reason, /50 coins/);

  saveWallet(s, 'g1', 'u1', { coins: 60, lastDaily: 0, lastWork: 0, xp: 0, msgTs: 0, items: {} });
  const pass = checkEntryEligibility(baseGw, {
    store: s,
    userId: 'u1',
    createdTimestamp: now,
    joinedTimestamp: now,
    roleIds: new Set(['r-booster']),
    now,
  });
  assert.deepEqual(pass, { ok: true, weight: 4, bypassed: true, bonus: [] });

  // Excluded role always blocked even with bypass
  const excluded = checkEntryEligibility(baseGw, {
    store: s,
    userId: 'u2',
    createdTimestamp: now,
    joinedTimestamp: now,
    roleIds: new Set(['r-booster', 'r-ban']),
    now,
  });
  assert.equal(excluded.ok, false);

  // Save giveaway to store, test pause/resume, edit, and cancel refund
  s.set('giveaway', 'gw1', { ...baseGw, entries: { u1: 4 } });
  const edits: any[] = [];
  const fakeMsg = { id: 'gw1', edit: async (p: any) => { edits.push(p); return {}; } };
  const fakeCh = { id: 'c1', isSendable: () => true, send: async () => ({}), messages: { fetch: async () => fakeMsg } };
  const client: any = { channels: { cache: new Map([['c1', fakeCh]]) }, guilds: { cache: new Map() }, users: { fetch: async () => null } };

  const pausedRes = await setGiveawayPaused({ client, store: s }, 'gw1', 'g1', true);
  assert.equal(pausedRes.ok, true);
  assert.equal(s.get<Gw>('giveaway', 'gw1')!.paused, true);

  const blockedWhenPaused = checkEntryEligibility(s.get<Gw>('giveaway', 'gw1')!, {
    store: s,
    userId: 'u3',
    createdTimestamp: now,
    joinedTimestamp: now - 30 * 86_400_000,
    roleIds: new Set(['r-booster']),
    now,
  });
  assert.equal(blockedWhenPaused.ok, false);

  const resumedRes = await setGiveawayPaused({ client, store: s }, 'gw1', 'g1', false);
  assert.equal(resumedRes.ok, true);
  assert.equal(s.get<Gw>('giveaway', 'gw1')!.paused, false);

  const editedRes = await editGiveaway({ client, store: s }, 'gw1', 'g1', {
    prize: 'Super VIP Pass',
    winners: 3,
    accentColor: 'emerald',
  });
  assert.equal(editedRes.ok, true);
  assert.equal(s.get<Gw>('giveaway', 'gw1')!.prize, 'Super VIP Pass');
  assert.equal(s.get<Gw>('giveaway', 'gw1')!.accentColor, COLOR.success); // 'emerald' is the palette's success green

  // Cancel refunds entryCost (50 coins) back to u1
  await giveawayH['giveaway.cancel']({
    client,
    guild: { id: 'g1', name: 'G' },
    actor: { id: 'mod1', user: { tag: 'Mod#1' } },
    store: s,
    a: { message_id: 'gw1' },
  } as any);
  assert.equal(wallet(s, 'g1', 'u1').coins, 110);
  assert.ok(edits.length >= 3);
});
test('akinator identifies a character from honest answers', () => {
  for (const [name, traits] of [CHARS[0], CHARS[10], CHARS[21], CHARS[36]]) {
    const s: AkiState = { deck: 'all', hist: [], rejected: [] };
    for (let i = 0; i < 20; i++) { const v = think(s); if (v.guess) break; s.hist.push([v.next!, traits.split(' ').includes(v.next!) ? ANS[0] : ANS[4]]); }
    const v = think(s); assert.ok(v.guess, 'no guess'); assert.ok(v.posterior.slice(0, 2).some(([n]) => n === name) || traits === CHARS.find((c) => c[0] === v.guess![0])![1], `${name} vs ${v.guess![0]}`);
  }
  const s: AkiState = { deck: 'all', hist: [['video', 1], ['hero', 1]], rejected: [] }; const before = think(s).confidence; s.hist.pop(); assert.notEqual(think(s).confidence, before); // undo changes state
});
test('logs mode: segregates 5 categories cleanly', () => {
  assert.equal(LOG_CATEGORIES.length, 5);
  assert.equal(categoryForAudit('moderation.ban', 'ok'), 'moderation');
  assert.equal(categoryForAudit('incident.kick', 'ok'), 'security');
  assert.equal(categoryForAudit('admin.logchannel', 'ok'), 'server');
  assert.equal(categoryForAudit('afk.set', 'ok'), 'members');
  assert.equal(categoryForAudit('moderation.ban', 'deny'), 'security');

  const s = new Store(null);
  const cfg = logsCfg(s, 'g1');
  cfg.mode = 'segregated';
  cfg.channels = { moderation: 'c-mod', messages: 'c-msg', members: 'c-mem', server: 'c-srv', security: 'c-sec' };
  cfg.enabled.messages = false;
  saveLogsCfg(s, 'g1', cfg);
  assert.equal(resolveLogChannelId(s, 'g1', 'moderation'), 'c-mod');
  assert.equal(resolveLogChannelId(s, 'g1', 'messages'), undefined);
  assert.equal(resolveLogChannelId(s, 'g1', 'security'), 'c-sec');
});

test('warnings: points, threshold escalation, and auto-jail integration', async () => {
  const s = new Store(null);
  assert.equal(pickThreshold(warnCfg(s, 'g1'), 2, 3)?.action, 'timeout');
  assert.equal(pickThreshold(warnCfg(s, 'g1'), 4, 5)?.action, 'jail');

  let timedOut = 0;
  const rolesCache = new Collection<string, any>([['r1', { id: 'r1', managed: false, position: 1, permissions: { bitfield: 0n } }], ['jrole', { id: 'jrole', managed: false, position: 2, permissions: { bitfield: 0n } }]]);
  const memberRoles = new Collection<string, any>([['r1', rolesCache.get('r1')]]);
  const member: any = {
    id: 'u2',
    user: { id: 'u2', tag: 'Target#1', bot: false },
    roles: { highest: { position: 2 }, cache: memberRoles, remove: async () => {}, add: async () => {} },
    timeout: async () => { timedOut++; },
    send: async () => {},
  };
  const me: any = { id: 'bot', roles: { highest: { position: 10 } }, permissions: { has: () => true } };
  const guild: any = {
    id: 'g1', name: 'Test', ownerId: 'owner',
    roles: { cache: rolesCache },
    channels: { cache: new Map() },
    members: { me, fetchMe: async () => me, ban: async () => {} },
  };
  const ctx: any = {
    client: { channels: { cache: new Map() }, user: { id: 'bot' } },
    guild, me, store: s,
    actor: { id: 'mod1', user: { tag: 'Mod#1' }, roles: { highest: { position: 8 }, cache: new Map() } },
    member: async () => member,
  };
  saveJailCfg(s, 'g1', { roleId: 'jrole', channelId: 'jch', dmUser: false });

  await issueWarning(ctx, member.user, 'spamming', 3);
  assert.equal(activePoints(s, 'g1', 'u2'), 3);
  assert.equal(timedOut, 1);

  await issueWarning(ctx, member.user, 'escalation', 2);
  assert.equal(activeWarnings(s, 'g1', 'u2').length, 2);
  assert.equal(activeJails(s, 'g1').length, 1);

  const rel = await unjailMember(ctx, guild, 'mod1', member, 'served');
  assert.equal(rel.ok, true);
  assert.equal(activeJails(s, 'g1').length, 0);

  const j = await jailMember(ctx, guild, 'mod1', member, 'manual jail', 10, 'Mod#1');
  assert.equal(j.ok, true);
  assert.ok(j.ok && j.record.releaseAt && j.record.jobId);
});

test('jail system creates "jail" role, restricts to allowed channels, and logs reason + staff actor', async () => {
  const s = new Store(null);
  const overwrites: Record<string, Record<string, boolean>> = {};
  const jailLogSent: any[] = [];
  const modLogSent: any[] = [];
  const makeCh = (id: string, name: string, type = 0, sink?: any[]) => ({
    id,
    name,
    type,
    isSendable: () => true,
    send: async (p: any) => { sink?.push(p); return { id: 'm1' }; },
    permissionOverwrites: {
      edit: async (rid: string, perms: Record<string, boolean>) => {
        overwrites[`${id}:${rid}`] = perms;
      },
    },
  });

  const chGeneral = makeCh('ch-gen', 'general');
  const chAppeals = makeCh('ch-app', 'appeals');
  const chJailLog = makeCh('ch-jlog', 'jail-logs', 0, jailLogSent);
  const chModLog = makeCh('ch-mlog', 'mod-logs', 0, modLogSent);
  let createdRole: any = null;
  let createdJailCh: any = null;

  const channelsMap = new Collection<string, any>([
    [chGeneral.id, chGeneral],
    [chAppeals.id, chAppeals],
    [chJailLog.id, chJailLog],
    [chModLog.id, chModLog],
  ]);
  const rolesMap = new Collection<string, any>();
  const me: any = { id: 'bot', roles: { highest: { position: 10 } }, permissions: { has: () => true } };
  const guild: any = {
    id: 'g1',
    name: 'Jail Guild',
    ownerId: 'owner',
    roles: {
      everyone: { id: 'g1' },
      cache: rolesMap,
      create: async (opts: any) => {
        createdRole = { id: 'r-jail', name: opts.name, managed: false, position: 1, permissions: { bitfield: 0n } };
        rolesMap.set(createdRole.id, createdRole);
        return createdRole;
      },
    },
    channels: {
      cache: channelsMap,
      create: async (opts: any) => {
        createdJailCh = makeCh('ch-jail', opts.name);
        channelsMap.set(createdJailCh.id, createdJailCh);
        return createdJailCh;
      },
    },
    members: { me, fetchMe: async () => me },
  };

  const setup = await setupJailSystem(guild, s, { logChannel: chJailLog });
  assert.equal(setup.ok, true);
  assert.equal(createdRole.name, 'jail');
  assert.equal(overwrites['ch-jail:r-jail']?.ViewChannel, true);
  assert.equal(overwrites['ch-gen:r-jail']?.ViewChannel, false);

  saveLogsCfg(s, 'g1', { mode: 'segregated', channels: { moderation: chModLog.id }, enabled: { moderation: true, messages: true, members: true, server: true, security: true } });

  const memberRoles = new Collection<string, any>();
  const member: any = {
    id: 'u9',
    user: { id: 'u9', tag: 'Target#9999', bot: false },
    roles: { highest: { position: 2 }, cache: memberRoles, remove: async () => {}, add: async () => {} },
    send: async () => {},
  };
  const actor: any = { id: 'staff42', user: { id: 'staff42', tag: 'StaffMod#0042' }, roles: { highest: { position: 8 }, cache: new Map() } };
  const ctx: any = { client: { channels: { cache: channelsMap }, user: { id: 'bot', tag: 'Eclipse#0001' } }, guild, me, store: s, actor, a: { channel: chAppeals, allow: true }, member: async () => member };

  await jailH['jail.allow'](ctx);
  assert.ok(allowedChannelIds(jailCfg(s, 'g1')).includes(chAppeals.id));
  assert.equal(overwrites['ch-app:r-jail']?.ViewChannel, true);
  assert.equal(overwrites['ch-gen:r-jail']?.ViewChannel, false);

  const jailed = await jailMember(ctx, guild, actor.id, member, 'Repeated raids', 30, actor.user.tag);
  assert.equal(jailed.ok, true);
  assert.equal(jailLogSent.length, 1);
  assert.equal(modLogSent.length, 1);
  const jailPayloadStr = JSON.stringify(jailLogSent[0].components.map((c: any) => c.toJSON()));
  assert.match(jailPayloadStr, /StaffMod#0042/);
  assert.match(jailPayloadStr, /Repeated raids/);

  const unjailed = await unjailMember(ctx, guild, actor.id, member, 'Appeal accepted', actor.user.tag);
  assert.equal(unjailed.ok, true);
  assert.equal(jailLogSent.length, 2);
  const unjailPayloadStr = JSON.stringify(jailLogSent[1].components.map((c: any) => c.toJSON()));
  assert.match(unjailPayloadStr, /StaffMod#0042/);
  assert.match(unjailPayloadStr, /Appeal accepted/);
});

test('logs: ignored channels, ignoreBots toggle, and test log delivery', async () => {
  const s = new Store(null);
  const delivered: any[] = [];
  const chSec = { id: 'c-sec', isSendable: () => true, send: async (p: any) => { delivered.push(p); return {}; } };
  const guild: any = { id: 'g1', name: 'Log Guild', channels: { cache: new Collection([['c-sec', chSec]]) } };
  saveLogsCfg(s, 'g1', { mode: 'segregated', channels: { security: 'c-sec' }, enabled: { moderation: true, messages: true, members: true, server: true, security: true } });

  const c: any = {
    store: s,
    guild,
    client: { channels: { cache: guild.channels.cache } },
    actor: { id: 'mod1', user: { tag: 'Mod#1' } },
    a: { channel: { id: 'c-botspam' }, category: 'security' },
  };
  await logsH['logs.ignore'](c);
  assert.deepEqual(logsCfg(s, 'g1').ignoredChannels, ['c-botspam']);
  const testRes = await logsH['logs.test'](c);
  assert.match(String(testRes), /Delivered test log/);
  assert.equal(delivered.length, 1);
});
test('AI: unset env returns explicit setup notice and never calls the network', async () => {
  for (const k of ['AI_API_URL', 'AI_API_KEY', 'AI_MODEL']) delete process.env[k];
  const r = await callAI('s', 'u', (() => { throw new Error('network must not be touched'); }) as any); assert.deepEqual(r, { ok: false, notice: AI_SETUP_NOTICE });
});
test('AI: configured path calls the endpoint with bearer key from env', async () => {
  Object.assign(process.env, { AI_API_URL: 'http://x/y', AI_API_KEY: 'k123', AI_MODEL: 'm' }); let seen: any;
  const r = await callAI('s', 'u', (async (u: any, o: any) => { seen = { u, o }; return { ok: true, json: async () => ({ choices: [{ message: { content: 'hi' } }] }) }; }) as any);
  assert.deepEqual(r, { ok: true, text: 'hi' }); assert.equal(seen.o.headers.authorization, 'Bearer k123');
  for (const k of ['AI_API_URL', 'AI_API_KEY', 'AI_MODEL']) delete process.env[k];
});
test('music: status is honest when audio backend is absent', async () => { delete process.env.AUDIO_STREAM_URL; const s = await audioStatus(); assert.equal(s.ready, false); assert.equal(s.prov, false); });
test('games + store', () => { assert.equal(rpsResult('rock', 'scissors'), 'win'); assert.equal(rpsResult('rock', 'paper'), 'lose'); assert.equal(rpsResult('rock', 'rock'), 'tie'); const s = new Store(null); s.upd('c', 'k', () => ({ n: 0 }), (v) => { v.n++; }); assert.equal(s.get<any>('c', 'k').n, 1); });
