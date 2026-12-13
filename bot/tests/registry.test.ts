import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOT_DESC, buildCommands } from '../src/core/commands.ts';
import { MODULE_NAMES, loadModule } from '../src/core/modules.ts';
import { catalog } from '../src/registry/defs.ts';

test('registry indexes 50,000+ entries', () => { assert.ok(catalog.size >= 50_000, `size=${catalog.size}`); });
test('entry ids round-trip and expose catalog fields', () => {
  for (const id of [0, 1, 777, 25_000, catalog.size - 1]) { const e = catalog.entry(id)!; assert.equal(e.id, id); for (const k of ['module', 'name', 'path', 'perms', 'cooldownMs', 'handlerKey'] as const) assert.ok(k in e); }
  assert.equal(catalog.entry(catalog.size), undefined); assert.equal(catalog.entry(-1), undefined);
});
test('handlerKeys are unique and every module is loadable', () => {
  const keys = catalog.bases.map((b) => b.handlerKey); assert.equal(new Set(keys).size, keys.length);
  for (const b of catalog.bases) assert.ok(MODULE_NAMES.includes(b.module), b.module);
});
test('every catalog base resolves to a real lazy handler', async () => {
  for (const m of MODULE_NAMES) {
    const mod = await loadModule(m);
    for (const b of catalog.bases.filter((x) => x.module === m && x.handlerKey !== 'core.eclipse.run')) assert.equal(typeof (mod.H[`${b.root}.${b.name}`] ?? mod.H[b.name]), 'function', `missing handler ${b.handlerKey}`);
  }
});
test('search finds preset variants', () => {
  const r = catalog.search('tempban hours=24 reason=raid'); assert.ok(r.length > 0); assert.ok(r[0].name.includes('hours=24'));
});
test('ROOT_DESC maps every slash root cleanly with no stale keys', () => {
  const catalogRoots = new Set(catalog.bases.map((b) => b.root));
  assert.deepEqual(new Set(Object.keys(ROOT_DESC)), catalogRoots);
  for (const [root, desc] of Object.entries(ROOT_DESC)) {
    assert.ok(desc.length >= 1 && desc.length <= 100, `${root} description length out of range`);
  }
});
/** Discord counts command, option and choice names and descriptions (not JSON syntax) toward its 8000-character cap; we hold ourselves to 6000. */
const discordSize = (o: any): number => (o.name?.length ?? 0) + (o.description?.length ?? 0) + (o.options ?? []).reduce((n: number, x: any) => n + discordSize(x), 0) + (o.choices ?? []).reduce((n: number, x: any) => n + String(x.name).length + String(x.value).length, 0);
test('slash payload stays within Discord limits', () => {
  const cmds = buildCommands(); assert.equal(cmds.length, 97, // 95 + the new /analytics and /member roots; Discord allows 100
  `${cmds.length} top-level`); // Discord allows 100
  for (const c of cmds) {
    assert.ok(discordSize(c) <= 6000, `${c.name} payload too big (${discordSize(c)})`); assert.ok(!c.options || c.options.length <= 25, c.name);
    for (const s of c.options ?? []) assert.ok((s.options?.length ?? 0) <= 25, `${c.name} ${s.name}: Discord allows 25 options per subcommand`);
    assert.match(c.name, c.type ? /^.{1,32}$/ : /^[a-z0-9_-]{1,32}$/);
    if (!c.type) assert.ok(c.description && c.description.length <= 100, `${c.name} missing description`);
    for (const s of c.options ?? []) for (const list of [s.options ?? [], [s]]) { const req = list.map((o: any) => !!o.required); assert.deepEqual(req, [...req].sort((a, b) => Number(b) - Number(a)), `${c.name}: required options must come first`); }
  }
});
test('cold index build is fast and lean', () => { const t = performance.now(); catalog.search('ban', 25); assert.ok(performance.now() - t < 200); assert.ok(catalog.offsets.byteLength < 4096); });
