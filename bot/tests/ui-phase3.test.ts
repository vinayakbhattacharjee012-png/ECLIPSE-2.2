import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PermissionFlagsBits as P } from 'discord.js';
import { Limiter } from '../src/core/limiter.ts';
import { welcomeCard, welcomeLinks } from '../src/modules/community.ts';
import { exampleOf, needsOf } from '../src/modules/help/index.ts';
import { component as tickets, ticketCard } from '../src/modules/tickets/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { Store } from '../src/storage/store.ts';

const json = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const ticket = { gid: 'g1', owner: 'opener', type: 'support', number: 7, reason: 'help', details: 'details', priority: 'normal' as const, created: Date.now() };
const type = { id: 'support', label: 'Support', description: '', roles: [], reasons: [], priority: 'normal' as const };

test('ticket card: claim, transcript, close, and member pickers, inside Discord limits', () => {
  const p: any = ticketCard(ticket as any, type as any), j = json(p);
  for (const id of ['tickets:claim', 'tickets:tr', 'tickets:close', 'tickets:add', 'tickets:rm']) assert.ok(j.includes(`"custom_id":"${id}"`), id);
  assert.deepEqual(auditV2(p.components).problems, []);
});

const press = (customId: string, userId: string, staff: boolean, values: string[] = []) => {
  const out: any = { replies: [], overwrites: [] };
  const member = (id: string, isStaff: boolean) => ({ id, user: { bot: false }, roles: { cache: new Map() }, permissions: { has: (p: bigint) => isStaff && p === P.ManageMessages } });
  out.i = { customId, guildId: 'g1', channelId: 'tc', inGuild: () => true, values, user: { id: userId }, member: member(userId, staff),
    guild: { id: 'g1', ownerId: 'owner', members: { fetch: async (id: string) => member(id, id === 'otherstaff') } },
    channel: { id: 'tc', permissionOverwrites: { edit: async (id: string) => void out.overwrites.push(['add', id]), delete: async (id: string) => void out.overwrites.push(['remove', id]) } },
    reply: async (p: any) => void out.replies.push(p), deferReply: async () => {}, editReply: async (p: any) => void out.replies.push(p) };
  return out;
};
const deps = () => { const store = new Store(null); store.set('ticket', 'tc', ticket); store.set('cfg:tickets', 'g1', { types: { support: type }, maxOpen: 1, closeReason: false, dmTranscript: true, namePattern: '{type}-{number}', transcriptFormat: 'text' }); return { store, client: null, limiter: new Limiter() } as any; };

test('ticket member pickers: staff only; the opener and other staff cannot be removed', async () => {
  // a fresh limiter per press: the per-user button cooldown would otherwise (correctly) slow the second press down
  const a = press('tickets:add', 'member', false, ['friend']); await tickets!(a.i, deps());
  assert.match(a.replies[0].content, /Only ticket staff/); assert.deepEqual(a.overwrites, []);
  const b = press('tickets:add', 'staffer', true, ['friend']); await tickets!(b.i, deps());
  assert.deepEqual(b.overwrites, [['add', 'friend']]); assert.match(b.replies[0].content, /<@friend> was added/);
  const c = press('tickets:rm', 'staffer', true, ['opener']); await tickets!(c.i, deps()); assert.match(c.replies[0].content, /opened the ticket stays/);
  const e = press('tickets:rm', 'staffer', true, ['otherstaff']); await tickets!(e.i, deps()); assert.match(e.replies[0].content, /is staff for this ticket/);
  const f = press('tickets:rm', 'staffer', true, ['friend']); await tickets!(f.i, deps()); assert.deepEqual(f.overwrites, [['remove', 'friend']]);
});

test('ticket transcript: refused for people who are neither staff nor the opener', async () => {
  const d = deps(), x = press('tickets:tr', 'stranger', false); await tickets!(x.i, d);
  assert.match(x.replies[0].content, /Only staff or the opener/);
});

const member: any = { id: 'u1', user: { username: 'spidy', createdTimestamp: 1_600_000_000_000, displayAvatarURL: () => 'https://a/x.png' }, joinedTimestamp: 1_700_000_000_000,
  guild: { id: 'g1', name: 'Robloxy', memberCount: 386, iconURL: () => null, premiumSubscriptionCount: 14, premiumTier: 3 } };
test('welcome card: rules and roles buttons only when those places exist; goodbye has none', () => {
  const s = new Store(null);
  assert.deepEqual(welcomeLinks(s, { id: 'g1' }), { rules: undefined, roles: undefined });
  assert.equal((welcomeCard(member, 'welcome', 'Hi {user}', {}) as any).components, undefined, 'no buttons pointing nowhere');
  s.set('cfg:onboard', 'g1', { channel: 'rules1' }); s.set('rboard', 'g1:main', { ch: 'roles1' });
  const w: any = welcomeCard(member, 'welcome', 'Hi {user}', welcomeLinks(s, { id: 'g1' })), j = JSON.stringify(w.components.map((r: any) => r.toJSON()));
  assert.match(j, /discord\.com\/channels\/g1\/rules1/); assert.match(j, /discord\.com\/channels\/g1\/roles1/);
  assert.equal((welcomeCard(member, 'leave', 'Bye', welcomeLinks(s, { id: 'g1' })) as any).components, undefined);
  assert.deepEqual(welcomeLinks(new Store(null), { id: 'g1', rulesChannelId: 'community-rules' }).rules, 'community-rules', "falls back to Discord's own rules channel");
});

test('help: who can run a command and a filled-in example, both from the registry', () => {
  assert.equal(needsOf({ perms: P.BanMembers, grant: 2 }), 'Ban Members (or staff rank Trusted Mod+)');
  assert.equal(needsOf({ perms: 0n, tier: 0 }), 'staff rank Server Owner');
  assert.equal(needsOf({ perms: 0n }), 'everyone');
  const start = catalog.base('giveaway', 'create')!; assert.ok(start);
  assert.match(exampleOf(start, 'e.'), /^e\.giveaway create Discord Nitro 1d$/);
});
