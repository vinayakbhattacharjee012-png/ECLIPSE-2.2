import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { catalog } from '../src/registry/defs.ts';
import { bindArgs, usageCard } from '../src/modules/prefix/index.ts';
import { statusCard } from '../src/ui/cards.ts';
const T = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));

import { checkGiveaway, saveLevelSettings, setLevelRole } from '../src/web/modules.ts';
import { ECLIPSE_EMOJIS as EM } from '../src/ui/emojis.ts';
const EM_NO = EM.system.x;

test('"Needs a fix" card for a ban with no member: usage and example', async () => {
  const b = catalog.base('ban', 'ban')!, r: any = await bindArgs({} as any, b, []);
  const e = T(usageCard('v.', b, r.opt));
  assert.match(e, /## 🔧 Needs a fix/); assert.match(e, /Mention a server member or pass their user ID\./);
  assert.match(e, /📘 Usage\*\* · `v\.ban @user \[reason\]`/); assert.match(e, /💡 Example\*\* · `v\.ban userID \[reason\]`/);
  assert.match(e, /Eclipse · Guide/);
});
test('refusals become cards; normal text stays text', () => {
  assert.ok(T(statusCard('⛔ Target is above my role hierarchy.')).includes(`## ${EM_NO} Not permitted`));
  assert.match(T(statusCard('⚠️ Invalid duration.')), /"content":"Invalid duration\."/);
  assert.ok(T(statusCard('✅ Banned.')).includes(`## ${EM.system.check} Done`)); assert.match(T(statusCard('✅ Banned.')), /"content":"Banned\."/);
  assert.match(T(statusCard('🗑️ Deleted tag x.')), /## 🗑️ Removed/); assert.equal(statusCard('Hello'), null);
});
test('giveaway form: days/hours rules', () => {
  assert.deepEqual(checkGiveaway({ reward: 'Nitro', days: 1, hours: 2 }), { ms: 26 * 3_600_000 });
  for (const bad of [{ reward: '', days: 1, hours: 0 }, { reward: 'x', days: 0, hours: 0 }, { reward: 'x', days: 100, hours: 0 }, { reward: 'x', days: 0, hours: 24 }, { reward: 'x', days: 31, hours: 0 }, { reward: 'x', days: 1, hours: 0, imageUrl: 'ftp://a' }, { reward: 'x', days: 1.5 as any, hours: 0 }])
    assert.ok('error' in checkGiveaway(bad), JSON.stringify(bad));
});
test('level settings validate and level roles respect permissions', () => {
  const s = new Store(null), d: any = { store: s, client: null }, g: any = { id: 'g', ownerId: 'o', roles: { cache: new Map() } }, m: any = { id: 'm', permissions: { has: () => false } };
  assert.equal(saveLevelSettings(d, g, m, { min: 30, max: 10, voice: 1, cooldownSec: 60, msg: 'hi' }).ok, false);
  assert.equal(saveLevelSettings(d, g, m, { min: 10, max: 30, voice: 2, cooldownSec: 30, msg: 'GG {user}, level {level}!' }).ok, true);
  assert.deepEqual(s.get('cfg:levels', 'g'), { min: 10, max: 30, voice: 2, cooldownSec: 30, msg: 'GG {user}, level {level}!' });
  assert.match((setLevelRole(d, g, m, { level: 5, roleId: 'r' }) as any).error, /Manage Roles/);
});
