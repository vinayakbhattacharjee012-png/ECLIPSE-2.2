import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoModerationActionType as AT, AutoModerationRuleKeywordPresetType as KP, AutoModerationRuleTriggerType as TT } from 'discord.js';
import { DEFAULTS, NATIVE_PREFIX, nativePlan } from '../src/modules/automod.ts';
import { Store } from '../src/storage/store.ts';
import { saveShield, shieldView, whitelistEdit } from '../src/web/modules.ts';

const cfg = (x: any = {}) => ({ ...structuredClone(DEFAULTS), ...x });
test('native AutoMod plan: presets, words + invite regex, mention spam with timeout, alerts to the log channel', () => {
  const c = cfg({ words: ['badword', 'slur*'], native: { profanity: true, slurs: true, sexual: false, invites: true }, timeoutMin: 15 }); c.rules.mentions.on = true; c.rules.mentions.limit = 6;
  const p = nativePlan(c, 'log1');
  assert.deepEqual(p.map((r) => r.name), [`${NATIVE_PREFIX}Language presets`, `${NATIVE_PREFIX}Banned words & links`, `${NATIVE_PREFIX}Mention spam`]);
  assert.deepEqual(p[0].triggerMetadata.presets, [KP.Profanity, KP.Slurs]); assert.equal(p[0].triggerType, TT.KeywordPreset);
  assert.deepEqual(p[1].triggerMetadata.keywordFilter, ['badword', 'slur*']); assert.equal(p[1].triggerMetadata.regexPatterns[0], '(discord\\.gg|discord(app)?\\.com/invite)/[a-zA-Z0-9-]+');
  assert.ok(new RegExp(p[1].triggerMetadata.regexPatterns[0]).test('join discord.gg/abc123'));
  assert.deepEqual(p[2].triggerMetadata.mentionTotalLimit, 6); assert.deepEqual(p[2].actions.find((x: any) => x.type === AT.Timeout).metadata, { durationSeconds: 900 });
  assert.ok(p.every((r) => r.actions.some((x: any) => x.type === AT.SendAlertMessage && x.metadata.channel === 'log1')));
});
test('native plan is empty when the master switch is off or nothing is chosen', () => {
  assert.deepEqual(nativePlan(cfg({ off: true, words: ['x'], native: { profanity: true, slurs: true, sexual: true, invites: true } })), []);
  assert.deepEqual(nativePlan(cfg()), []);
});
const g: any = { id: 'g', ownerId: 'own', name: 'G', client: { users: { cache: new Map() } }, members: { cache: new Map() }, roles: { cache: new Map() } };
const mem = (id: string) => ({ id, roles: { cache: new Map() }, permissions: { has: () => true } }) as any;
test('Shield permissions match the slash commands and bad values are rejected', () => {
  const s = new Store(null), d: any = { store: s, client: null };
  assert.match((saveShield(d, g, mem('mod'), { master: { antinuke: true } }) as any).error, /Owner and Extra Owners/);
  assert.equal(saveShield(d, g, mem('mod'), { master: { automod: false }, automod: { words: 'a, b ,a', floodOn: true, flood: 6, timeoutMin: 15 } }).ok, true, 'Manage Server may change AutoMod');
  assert.match((saveShield(d, g, mem('mod'), { thresholds: { channelDelete: { limit: 2, windowSec: 10 } } }) as any).error, /server owner/);
  assert.equal(saveShield(d, g, mem('own'), { thresholds: { channelDelete: { limit: 2, windowSec: 10 }, webhook: { limit: 2, windowSec: 10 } }, punish: 'ban' }).ok, true);
  for (const bad of [{ thresholds: { nope: { limit: 1, windowSec: 1 } } }, { thresholds: { ban: { limit: 99, windowSec: 10 } } }, { punish: 'explode' }, { automod: { timeoutMin: 7 } }, { automod: { words: 'x'.repeat(61) } }, { raid: { joins: 1, windowSec: 10 } }])
    assert.equal(saveShield(d, g, mem('own'), bad).ok, false, JSON.stringify(bad));
  const v = shieldView(d, g, mem('own'));
  assert.deepEqual([v.master.automod, v.automod.words, v.automod.flood, v.punish, v.thresholds.find((t) => t.key === 'channelDelete')!.limit], [false, 'a, b', 6, 'ban', 2]);
});
test('whitelist: owners/extra owners only, IDs validated, add and remove', () => {
  const s = new Store(null), d: any = { store: s, client: null };
  assert.match((whitelistEdit(d, g, mem('mod'), { id: '123456789012345678' }) as any).error, /Owner and Extra Owners/);
  assert.equal(whitelistEdit(d, g, mem('own'), { id: 'abc' }).ok, false);
  assert.equal(whitelistEdit(d, g, mem('own'), { id: '123456789012345678' }).ok, true); assert.deepEqual(shieldView(d, g, mem('own')).whitelist.map((w) => w.id), ['123456789012345678']);
  assert.equal(whitelistEdit(d, g, mem('own'), { id: '123456789012345678', remove: true }).ok, true); assert.deepEqual(shieldView(d, g, mem('own')).whitelist, []);
});

import { DEFAULTS as AM, evaluate } from '../src/modules/automod.ts';
test('banned words can\'t be dodged with leetspeak or stretched letters', () => {
  const c = structuredClone(AM); c.rules.profanity.on = true; c.words = ['free', 'fuck'];
  assert.equal(evaluate('get fr3e n1tr0 now', 0, [], c), 'profanity');
  assert.equal(evaluate('fuuuuck this', 0, [], c), 'profanity');
  assert.equal(evaluate('a nice day', 0, [], c), null);
});
