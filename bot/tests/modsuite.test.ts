import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { catalog } from '../src/registry/defs.ts';
import { bindArgs, usageCard } from '../src/modules/prefix/index.ts';
import { doneCard, problemCard } from '../src/ui/theme.ts';
import { checkGiveaway, saveLevelSettings, setLevelRole } from '../src/web/modules.ts';
import { ECLIPSE_EMOJIS as EM } from '../src/ui/emojis.ts';
const EM_NO = EM.system.x;

test('"Needs a fix" card for a ban with no member: usage and example', async () => {
  const b = catalog.base('ban', 'ban')!, r: any = await bindArgs({} as any, b, []);
  const e = usageCard('v.', b, r.opt).toJSON();
  assert.equal(e.title, '🔧 Needs a fix'); assert.equal(e.description, 'Mention a server member or pass their user ID.');
  assert.deepEqual(e.fields!.map((f) => [f.name, f.value]), [['📘 Usage', '`v.ban @user [reason]`'], ['💡 Example', '`v.ban userID [reason]`']]);
  assert.equal(e.footer!.text, `${EM.system.eclipse} Eclipse · Guide`);
});
test('refusals become cards; normal text stays text', () => {
  assert.equal(problemCard('⛔ Target is above my role hierarchy.')!.toJSON().title, `${EM_NO} Not permitted`);
  assert.equal(problemCard('⚠️ Invalid duration.')!.toJSON().description, 'Invalid duration.');
  assert.equal(problemCard('✅ Banned.'), null);
  assert.deepEqual([doneCard('✅ Banned.')!.toJSON().title, doneCard('✅ Banned.')!.toJSON().description, doneCard('🗑️ Deleted tag x.')!.toJSON().title, doneCard('Hello')], [`${EM.system.check} Done`, 'Banned.', '🗑️ Removed', null]);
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
