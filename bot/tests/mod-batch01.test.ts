// Batch 01 safe fixes: lock/unlock are recorded as cases and are idempotent, unban says "not banned" plainly, timeout notes what it replaced and reports Discord failures.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { H } from '../src/modules/moderation.ts';
import { Store } from '../src/storage/store.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';

const text = (p: any) => { assert.equal(p.embeds, undefined); assert.equal(p.content, undefined); assert.deepEqual(auditV2(p.components).problems, []); return JSON.stringify(p.components.map((x: any) => x.toJSON())); };
const cases = (s: Store) => s.entries<any>('cases', 'g1:').map(([, v]) => v);
const member = (over: any = {}) => ({ id: 't1', user: { id: 't1', tag: 'target#1', displayAvatarURL: () => 'https://cdn.example/a.png' }, roles: { highest: { position: 2 }, cache: new Map<string, unknown>() }, moderatable: true, permissions: { has: () => false }, timeout: async () => {}, ...over });
function ctx(store: Store, over: any = {}) {
  const everyone = { id: 'g1' };
  const guild: any = { id: 'g1', name: 'Test', ownerId: 'owner', roles: { everyone }, members: { me: { permissions: { has: () => true }, roles: { highest: { position: 99 } } }, fetch: async () => null, unban: async () => {} }, ...over.guild };
  return { store, guild, me: guild.members.me, client: null, member: async () => over.member ?? null, actor: { id: 'mod1', user: { tag: 'mod#1' }, roles: { highest: { position: 99 }, cache: new Map<string, unknown>() }, permissions: { has: () => true } }, a: over.a ?? {}, channel: over.channel ?? null, confirm: async () => true };
}

test('lock and unlock leave a case, say when nothing changed, and never mention the channel as a user', async () => {
  const s = new Store(null); let denied = false, edits = 0;
  const ch: any = { id: 'c1', name: 'general', type: ChannelType.GuildText, toString: () => '<#c1>',
    permissionOverwrites: { cache: { get: () => (denied ? { deny: { has: (x: bigint) => x === P.SendMessages } } : undefined) },
      edit: async (_r: any, v: any) => { edits++; denied = v.SendMessages === false; } } };
  const c = { ...ctx(s, { channel: ch }), a: { channel: ch, reason: 'raid' } } as any;
  assert.match(text(await H.lock(c)), /Channel Locked|locked/i); assert.equal(cases(s).at(-1).type, 'lock'); assert.equal(cases(s).at(-1).userId, '-');
  assert.match(text(await H.lock(c)), /already locked/i); assert.equal(edits, 1); assert.equal(cases(s).length, 1, 'no second case for a repeat');
  assert.match(text(await H.unlock(c)), /unlocked/i); assert.equal(cases(s).at(-1).type, 'unlock');
  assert.match(text(await H.unlock(c)), /already unlocked/i); assert.equal(cases(s).length, 2);
});

test('lock reports a Discord refusal without logging a case', async () => {
  const s = new Store(null);
  const ch: any = { id: 'c1', type: ChannelType.GuildText, toString: () => '<#c1>', permissionOverwrites: { cache: { get: () => undefined }, edit: async () => { throw new Error('Missing Permissions'); } } };
  const r = await H.lock({ ...ctx(s, { channel: ch }), a: { channel: ch } } as any);
  assert.match(text(r), /Action Blocked/); assert.match(text(r), /Nothing was logged/); assert.equal(cases(s).length, 0);
});

test('unban of someone who is not banned says so plainly and logs nothing', async () => {
  const s = new Store(null);
  const notBanned = ctx(s, { guild: { members: { me: { permissions: { has: () => true } }, unban: async () => { throw Object.assign(new Error('Unknown Ban'), { code: 10026 }); } } }, a: { userid: '123456789012345678' } });
  const r = await H.unban(notBanned as any);
  assert.match(text(r), /not banned/i); assert.equal(cases(s).length, 0);
  const ok = ctx(s, { a: { userid: '123456789012345678' } });
  assert.match(text(await H.unban(ok as any)), /Member Unbanned/); assert.equal(cases(s).at(-1).type, 'unban');
});

test('timeout notes a timeout it replaces; a Discord refusal is shown and logs nothing', async () => {
  const s = new Store(null); let applied = 0;
  const m = member({ communicationDisabledUntilTimestamp: Date.now() + 3_600_000, timeout: async () => { applied++; } });
  const r = await H.timeout({ ...ctx(s, { member: m }), a: { user: m.user, minutes: 10, reason: 'spam' } } as any);
  assert.match(text(r), /Replaced timeout/); assert.equal(applied, 1); assert.equal(cases(s).at(-1).type, 'timeout');
  const refused = member({ timeout: async () => { throw new Error('Missing Permissions'); } });
  const f = await H.timeout({ ...ctx(new Store(null), { member: refused }), a: { user: refused.user, minutes: 10, reason: 'spam' } } as any);
  assert.match(text(f), /Action Blocked/); assert.match(text(f), /did not apply/i); assert.equal(cases(new Store(null)).length, 0);
});
