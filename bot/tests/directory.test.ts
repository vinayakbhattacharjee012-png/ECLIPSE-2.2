import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { addCase } from '../src/modules/util.ts';
import * as dir from '../src/web/directory.ts';

const member = (id: string, name: string, bot = false) => ({ id, displayName: name, joinedTimestamp: 1_700_000_000_000, communicationDisabledUntilTimestamp: null, user: { tag: `${name}#0001`, username: name, bot, createdTimestamp: Date.now() - 400 * 86_400_000 }, roles: { cache: new Map() } }) as any;
const mkGuild = (id: string, members: any[], count?: number) => ({ id, ownerId: 'own', memberCount: count ?? members.length, roles: { cache: new Map() }, members: { cache: new Map(members.map((m) => [m.id, m])) } }) as any;

test('lists members with case counts, most cases first, and skips bots', () => {
  const s = new Store(null), d = { store: s, client: null } as any;
  const g = mkGuild('g1', [member('1', 'alice'), member('2', 'bob'), member('3', 'helperbot', true)]);
  addCase(s, 'g1', 'warn', '2', 'own', 'x'); addCase(s, 'g1', 'warn', '2', 'own', 'y');
  const r = dir.list(d, g, { id: 'own', roles: { cache: new Map() } } as any, {}) as any;
  assert.deepEqual(r.data.rows.map((x: any) => [x.name, x.cases]), [['bob', 2], ['alice', 0]]);
  assert.equal(r.data.total, 2);
});

test('search matches name or user ID, and paging is bounded', () => {
  const s = new Store(null), d = { store: s, client: null } as any, owner = { id: 'own', roles: { cache: new Map() } } as any;
  const many = Array.from({ length: 30 }, (_, i) => member(String(1000 + i), `user${i}`));
  const g = mkGuild('g1', many);
  assert.equal((dir.list(d, g, owner, { q: 'USER7' }) as any).data.total, 1, 'case-insensitive substring: only user7 contains user7');
  assert.equal((dir.list(d, g, owner, { q: '1005' }) as any).data.rows[0].id, '1005', 'exact ID');
  const p1 = (dir.list(d, g, owner, { page: 1 }) as any).data, p9 = (dir.list(d, g, owner, { page: 9 }) as any).data;
  assert.equal(p1.rows.length, dir.PAGE); assert.equal(p1.pages, 2); assert.equal(p9.page, 2, 'an out-of-range page is clamped');
});

test('only Trusted Mods and above; a server only sees its own members and cases', () => {
  const s = new Store(null), d = { store: s, client: null } as any;
  const g1 = mkGuild('g1', [member('1', 'alice')]), g2 = mkGuild('g2', [member('9', 'zed')]);
  addCase(s, 'g2', 'ban', '1', 'own', 'elsewhere');
  const outsider = { id: 'u9', roles: { cache: new Map() } } as any, owner = { id: 'own', roles: { cache: new Map() } } as any;
  assert.equal((dir.list(d, g1, outsider, {}) as any).ok, false);
  const r = dir.list(d, g1, owner, {}) as any;
  assert.equal(r.data.rows[0].cases, 0, 'g2’s case does not count in g1');
  assert.equal(r.data.rows.some((x: any) => x.name === 'zed'), false);
});
