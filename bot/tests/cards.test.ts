import { test } from 'node:test';
import assert from 'node:assert/strict';
import { card } from '../src/modules/giveaways/index.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { ordinal, welcomeCard } from '../src/modules/community.ts';

const text = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
const gw = (x: any = {}) => ({ gid: 'g', ch: 'c', prize: 'Nitro Classic', host: 'h', startedAt: Date.now() - 3_600_000, end: Date.now() + 3_600_000, winners: 2, minLevel: 0, bonusN: 1, claimH: 0, dmWinner: true, entries: { a: 1, b: 2 }, ended: false, won: [], ...x }) as any;

test('live giveaway card: stacked details, time bar, footer, within V2 limits', () => {
  const p: any = card(gw()), t = text(p);
  for (const s of ['ECLIPSE GIVEAWAY', '**Prize** · Nitro Classic', '**Winners** · 2', '**Ends** · <t:', '**Entries** · 2 (3 tickets)', 'Hosted by** · <@h>', 'Powered by']) assert.ok(t.includes(s), s);
  assert.deepEqual(auditV2(p.components).problems, []);
});
test('giveaway card shows its ID in the footer when given one', () => {
  assert.ok(text(card(gw(), '123456789')).includes('Giveaway ID: `123456789`'));
});
test('ended giveaway card puts the winners first', () => {
  const t = text(card(gw({ ended: true, won: ['a', 'b'] })));
  assert.ok(t.includes('ENDED') && t.includes('**Winners** · <@a>, <@b>') && t.indexOf('**Winners**') < t.indexOf('**Entries**'), 'winners listed first, status ended');
});
test('welcome card pings the new member and shows their number; goodbye does not ping', () => {
  const m: any = { id: 'u1', user: { username: 'spidy', createdTimestamp: 1_600_000_000_000, displayAvatarURL: () => 'https://a/x.png' }, joinedTimestamp: 1_700_000_000_000,
    guild: { name: 'Robloxy', memberCount: 386, iconURL: () => null, premiumSubscriptionCount: 14, premiumTier: 3 } };
  const w = welcomeCard(m, 'welcome', 'Hey {user}, welcome to {server}!'), e = w.embeds[0].toJSON();
  assert.equal(w.content, '<@u1>'); assert.deepEqual(w.allowedMentions.users, ['u1']);
  assert.equal(e.title, '👋 Welcome to Robloxy!'); assert.equal(e.description, 'Hey <@u1>, welcome to Robloxy!\n-# Say hi in chat, grab your roles and enjoy the server.'); assert.equal(e.fields![1].value, '`386th` member');
  const l = welcomeCard(m, 'leave', '{username} left'); assert.equal(l.content, undefined); assert.equal(l.embeds[0].toJSON().title, '👋 Goodbye, spidy');
  assert.deepEqual([ordinal(1), ordinal(2), ordinal(3), ordinal(11), ordinal(22), ordinal(113)], ['1st', '2nd', '3rd', '11th', '22nd', '113th']);
});
