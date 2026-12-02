import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Limiter } from '../src/core/limiter.ts';
import { H, SPECS, card, handle } from '../src/modules/builders/index.ts';
import { catalog } from '../src/registry/defs.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { Store } from '../src/storage/store.ts';

test('every builder is registered, has a handler, and its card fits Components V2 limits', () => {
  for (const s of SPECS) {
    assert.ok(catalog.base(s.root, 'builder'), `/${s.root} builder registered`); assert.equal(typeof H[`${s.root}.builder`], 'function');
    const v: any = s.load({ store: new Store(null) } as any, 'g1');
    for (const f of s.fields) if (f.t === 'roles') v[f.key] = Array.from({ length: f.max }, (_, k) => String(100 + k));
    const p: any = card(s, v, true); assert.deepEqual(auditV2(p.components).problems, [], s.kind);
    const modal = s.fields.filter((f) => f.t === 'text').length; assert.ok(modal <= 5, `${s.kind} modal fits 5 fields`);
  }
});

const harness = () => {
  const store = new Store(null), notes: any[] = []; let shown: any;
  const sugCh = { id: 'c1', type: 0, isSendable: () => true, send: async () => ({ id: 'm' }) };
  const guild: any = { id: 'g1', ownerId: 'owner', name: 'T', roles: { cache: new Map([['adm', { id: 'adm', name: 'Admin', position: 1, managed: false, permissions: { bitfield: 8n } }], ['rev', { id: 'rev', name: 'Rev', position: 1, managed: false, permissions: { bitfield: 0n } }]]) },
    channels: { cache: new Map([['c1', sugCh]]) }, members: { me: { id: 'bot', roles: { highest: { position: 9 } }, permissions: { has: () => true } }, fetchMe: async () => null } };
  const member = { id: 'owner', user: { tag: 'o#1' }, roles: { highest: { position: 9 }, cache: new Map() }, permissions: { has: () => true } };
  const i = (customId: string, extra: any = {}): any => ({ customId, guildId: 'g1', guild, member, user: { id: 'owner' }, channel: sugCh, memberPermissions: { has: () => true },
    update: async (p: any) => { shown = p; }, deferUpdate: async () => {}, editReply: async (p: any) => { shown = p; }, followUp: async (p: any) => void notes.push(p), reply: async (p: any) => void notes.push(p), ...extra });
  const d: any = { store, client: { user: { id: 'bot' }, users: { fetch: async () => null } }, limiter: new Limiter() };
  return { store, notes, d, i, get shown() { return shown; } };
};

test('builder: options and pickers edit a draft only; unsafe roles are skipped', async () => {
  const h = harness(), s = SPECS.find((x) => x.kind === 'suggest')!, at = (k: string) => s.fields.findIndex((f) => f.key === k);
  await handle(h.i(`builders:suggest:f${at('anon')}`), h.d); assert.equal(h.store.get<any>('bdraft', 'g1:suggest').anon, false);
  await handle(h.i(`builders:suggest:f${at('reviewer')}`, { values: ['adm'] }), h.d);
  assert.equal(h.store.get<any>('bdraft', 'g1:suggest').reviewer, ''); assert.match(h.notes.at(-1).content, /Admin has dangerous permissions/);
  await handle(h.i(`builders:suggest:f${at('channel')}`, { values: ['c1'] }), h.d);
  assert.equal(h.store.get('cfg:suggest', 'g1'), undefined, 'nothing live yet');
  assert.match(JSON.stringify(h.shown.components.map((c: any) => c.toJSON())), /Draft · unsaved changes/);
});

test('builder: Save runs the real command, applies the settings and clears the draft', async () => {
  const h = harness(), s = SPECS.find((x) => x.kind === 'suggest')!, at = (k: string) => s.fields.findIndex((f) => f.key === k);
  await handle(h.i(`builders:suggest:f${at('channel')}`, { values: ['c1'] }), h.d);
  await handle(h.i(`builders:suggest:f${at('reviewer')}`, { values: ['rev'] }), h.d);
  await handle(h.i('builders:suggest:a0'), h.d);
  assert.deepEqual(h.store.get('cfg:suggest', 'g1'), { channel: 'c1', anon: true, role: 'rev', next: 0 });
  assert.equal(h.store.get('bdraft', 'g1:suggest'), undefined); assert.match(h.notes.at(-1).content, /Suggestions go to/);
});

test('builder: needs the right permission; failed publish keeps the draft', async () => {
  const h = harness();
  await handle(h.i('builders:ticket:a1', { memberPermissions: { has: () => false } }), h.d); assert.match(h.notes.at(-1).content, /Manage Server/);
  await handle(h.i('builders:giveaway:a0'), h.d); assert.match(h.notes.at(-1).content, /Set the prize first/);
  assert.ok(h.store.get('bdraft', 'g1:giveaway'), 'draft kept after a failed action');
});
