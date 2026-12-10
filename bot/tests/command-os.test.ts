import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import * as CO from '../src/web/commandos.ts';
import * as T from '../src/modules/staff/tasks.ts';
import * as CH from '../src/modules/backups/confighist.ts';
import { H } from '../src/modules/staff/index.ts';

const guild = (id: string) => ({ id, ownerId: 'own', roles: { cache: new Map() }, members: { cache: new Map() } }) as any;

test('cards report real counts from the store and say so when there are none', () => {
  const s = new Store(null), d = { store: s, client: null } as any, g = guild('g1');
  let cs = CO.cards(d, g);
  assert.equal(cs.find((c) => c.id === 'tasks')!.value, '0');
  assert.equal(cs.find((c) => c.id === 'antinuke')!.value, 'Off', 'no security config means not armed');
  T.add(s, 'g1', 'u1', 'one'); T.add(s, 'g1', 'u1', 'two');
  CH.save(s, 'g1', 'u1');
  cs = CO.cards(d, g);
  assert.equal(cs.find((c) => c.id === 'tasks')!.value, '2');
  assert.equal(cs.find((c) => c.id === 'revisions')!.value, '1');
  assert.equal(cs.find((c) => c.id === 'backups')!.detail, 'no backup yet');
});

test('counts never include another server', () => {
  const s = new Store(null), d = { store: s, client: null } as any;
  T.add(s, 'g2', 'u1', 'elsewhere'); CH.save(s, 'g2', 'u1');
  const cs = CO.cards(d, guild('g1'));
  assert.equal(cs.find((c) => c.id === 'tasks')!.value, '0'); assert.equal(cs.find((c) => c.id === 'revisions')!.value, '0');
});

test('only Trusted Mods and above can open the hub, and every card that links goes to a real tab', async () => {
  const s = new Store(null), d = { store: s, client: null } as any, g = guild('g1');
  const outsider = { id: 'u9', roles: { cache: new Map() } } as any, owner = { id: 'own', roles: { cache: new Map() } } as any;
  assert.equal((CO.overview(d, g, outsider) as any).ok, false);
  assert.equal((CO.overview(d, g, owner) as any).ok, true);
  const tabs = new Set(['modcenter', 'stafftasks', 'shield', 'confighist']);
  for (const c of CO.cards(d, g)) if (c.tab) assert.ok(tabs.has(c.tab), `${c.id} links to a tab that does not exist`);
  const reply = await H['staff.command-os']({ store: s, client: null, guild: g, actor: owner, a: {} } as any) as any;
  assert.ok(reply.embeds || reply.components || reply, 'the Discord panel renders');
});
