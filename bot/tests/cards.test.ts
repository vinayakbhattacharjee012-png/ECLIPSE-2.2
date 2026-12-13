import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { ordinal, welcomeCard } from '../src/modules/community.ts';

const text = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));

test('welcome card pings the new member and shows their number; goodbye does not ping', () => {
  const m: any = { id: 'u1', user: { username: 'spidy', createdTimestamp: 1_600_000_000_000, displayAvatarURL: () => 'https://a/x.png' }, joinedTimestamp: 1_700_000_000_000,
    guild: { name: 'Robloxy', memberCount: 386, iconURL: () => null, premiumSubscriptionCount: 14, premiumTier: 3 } };
  const w: any = welcomeCard(m, 'welcome', 'Hey {user}, welcome to {server}!'), e = text(w);
  assert.equal(w.content, undefined); assert.deepEqual(w.allowedMentions.users, ['u1']); assert.deepEqual(auditV2(w.components).problems, []);
  assert.match(e, /## 👋 Welcome to Robloxy!/); assert.ok(e.includes('Hey <@u1>, welcome to Robloxy!\\n-# Say hi in chat, grab your roles and enjoy the server.'));
  assert.equal((e.match(/<@u1>/g) ?? []).length, 1, 'pinged once, from the template'); assert.match(e, /You are our\*\* · `386th member`/);
  assert.match(text(welcomeCard(m, 'welcome', 'Welcome!')), /<@u1>\\nWelcome!/, 'a template without {user} still pings');
  const l: any = welcomeCard(m, 'leave', '{username} left'); assert.deepEqual(l.allowedMentions.users, []); assert.match(text(l), /## 👋 Goodbye, spidy/); assert.doesNotMatch(text(l), /<@u1>/);
  assert.deepEqual([ordinal(1), ordinal(2), ordinal(3), ordinal(11), ordinal(22), ordinal(113)], ['1st', '2nd', '3rd', '11th', '22nd', '113th']);
});
