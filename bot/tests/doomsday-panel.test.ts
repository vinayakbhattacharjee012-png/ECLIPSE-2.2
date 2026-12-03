import assert from 'node:assert/strict';
import { test } from 'node:test';
import { desiredFor, type Flat } from '../src/modules/doomsday/engine.ts';
import { component, stateOf, transition } from '../src/modules/doomsday/index.ts';
import { render } from '../src/modules/security/dashboard.ts';
import { cfgOf as secCfg, saveSec } from '../src/modules/security/engine.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { Store } from '../src/storage/store.ts';

const guild = (id = 'g1') => ({ id, ownerId: 'owner', name: 'Test', channels: { cache: new Map() }, roles: { cache: new Map() }, members: { me: { permissions: { has: () => false }, roles: { highest: { position: 9 } } } } }) as any;
const client: any = { user: { id: 'bot' }, channels: { cache: new Map() } };
const json = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
/** Finds a button anywhere in a Components V2 payload by its custom id. */
const button = (p: any, id: string): any => {
  const walk = (n: any): any => { if (!n || typeof n !== 'object') return null; if (n.custom_id === id) return n; for (const v of Object.values(n)) { const f = Array.isArray(v) ? v.map(walk).find(Boolean) : walk(v); if (f) return f; } return null; };
  return walk(p.components.map((c: any) => c.toJSON()));
};
const member = (id: string) => ({ id, roles: { cache: new Map() } }) as any;
/** A fake button or modal interaction that records what the bot answered. */
const press = (g: any, uid: string, customId: string, fields: Record<string, string> = {}) => {
  const out: any = { replies: [] as any[], updates: [] as any[], modal: null as any };
  out.i = { customId, guild: g, guildId: g.id, member: member(uid), user: { id: uid, username: uid },
    reply: async (p: any) => void out.replies.push(p), update: async (p: any) => void out.updates.push(p), deferUpdate: async () => {}, editReply: async (p: any) => void out.updates.push(p),
    showModal: async (m: any) => { out.modal = m; }, fields: { getTextInputValue: (k: string) => { if (!(k in fields)) throw new Error('no field'); return fields[k]; } } };
  return out;
};

test('ALERT changes no settings: it only raises monitoring', () => {
  const base: Flat = { 'security.on': false, 'security.limits.nuke.limit': 6, 'antiraid.on': false, 'automod.rules.spam.on': false };
  assert.deepEqual(desiredFor(1, base), base);
});

test('the Doomsday tab: level, threat, modules and four controls, inside Discord limits', () => {
  const s = new Store(null), p: any = render('doomsday' as any, { store: s }, guild(), 0), j = json(p);
  assert.deepEqual(auditV2(p.components).problems, []);
  for (const x of ['DOOMSDAY MODE', '🟢 **NORMAL**', 'Protection modules', 'Active restrictions', 'doomsday:ask:1', 'doomsday:ask:2', 'doomsday:ask:3', 'doomsday:ask:0', '"label":"Doomsday"']) assert.ok(j.includes(x), x);
  assert.doesNotMatch(j, /security:panic/, 'no Panic Lockdown button on this tab, so it cannot be confused with DOOMSDAY recovery');
  assert.equal(button(p, 'doomsday:ask:0').disabled, true, 'Recover is disabled when there is nothing to recover');
  assert.equal(button(p, 'doomsday:ask:3').disabled, false, 'DOOMSDAY can be started from NORMAL');
});

test('the tab lists active restrictions in plain words after DEFCON', async () => {
  const s = new Store(null), g = guild();
  await transition({ client, store: s }, g, 2, 'manual', 'raid test', 'owner');
  const p: any = render('doomsday' as any, { store: s }, g, 0), j = json(p);
  assert.ok(j.includes('🟠 **DEFCON**')); assert.ok(j.includes('Anti-Nuke · off → **on**')); assert.ok(j.includes('**Recovery**'));
  assert.equal(button(p, 'doomsday:ask:2').disabled, true, 'DEFCON is disabled while already at DEFCON');
  assert.equal(button(p, 'doomsday:ask:0').disabled, false, 'Recover is available');
});

test('dashboard buttons: a non-operator is refused and the attempt is logged', async () => {
  const s = new Store(null), g = guild(), b = press(g, 'random', 'doomsday:ask:3');
  await component!(b.i, { client, store: s } as any);
  assert.match(b.replies[0].content, /Only the owner or a trusted operator/);
  assert.ok((s.get<any[]>('audit', 'g1') ?? []).some((r) => r.feature === 'doomsday.denied'), 'denial recorded');
  assert.equal(stateOf(s, 'g1').level, 0);
});

test('dashboard buttons: DOOMSDAY needs the typed word; a wrong word changes nothing', async () => {
  const s = new Store(null), g = guild(), d = { client, store: s } as any;
  const ask = press(g, 'owner', 'doomsday:ask:3'); await component!(ask.i, d);
  const p = stateOf(s, 'g1').pending!; assert.equal(p.level, 3); assert.match(json(ask.replies[0]), /doomsday:typed:/);
  const go = press(g, 'owner', `doomsday:go:${p.nonce}`); await component!(go.i, d);
  assert.match(go.replies[0].content, /Type DOOMSDAY/); assert.equal(stateOf(s, 'g1').level, 0);
  const typed = press(g, 'owner', `doomsday:typed:${p.nonce}`); await component!(typed.i, d); assert.ok(typed.modal, 'the confirmation box opens');
  const wrong = press(g, 'owner', `doomsday:typedm:${p.nonce}`, { word: 'doom' }); await component!(wrong.i, d);
  assert.match(wrong.replies[0].content, /did not match/); assert.equal(stateOf(s, 'g1').level, 0);
  const right = press(g, 'owner', `doomsday:typedm:${p.nonce}`, { word: 'doomsday', why: 'confirmed raid' }); await component!(right.i, d);
  const st = stateOf(s, 'g1'); assert.equal(st.level, 3); assert.equal(st.reason, 'confirmed raid'); assert.equal(st.by, 'owner');
});

test('dashboard buttons: only the operator who asked can confirm; trusted operators can ask too', async () => {
  const s = new Store(null), g = guild(), d = { client, store: s } as any;
  saveSec(s, 'g1', { ...secCfg(s, 'g1'), trusted: ['mod'] });
  const ask = press(g, 'mod', 'doomsday:ask:2'); await component!(ask.i, d);
  const p = stateOf(s, 'g1').pending!;
  const other = press(g, 'owner', `doomsday:go:${p.nonce}`); await component!(other.i, d);
  assert.match(other.replies[0].content, /Only the operator who asked/); assert.equal(stateOf(s, 'g1').level, 0);
  const own = press(g, 'mod', `doomsday:go:${p.nonce}`); await component!(own.i, d);
  assert.equal(stateOf(s, 'g1').level, 2); assert.equal(secCfg(s, 'g1').on, true);
});

test('dashboard buttons: NORMAL → ALERT is direct; lowering from DEFCON asks first; recover when normal says so', async () => {
  const s = new Store(null), g = guild(), d = { client, store: s } as any;
  const none = press(g, 'owner', 'doomsday:ask:0'); await component!(none.i, d); assert.match(none.replies[0].content, /Already normal/);
  const alert = press(g, 'owner', 'doomsday:ask:1'); await component!(alert.i, d);
  assert.match(alert.replies[0].content, /ALERT set/); assert.equal(stateOf(s, 'g1').level, 1); assert.equal(secCfg(s, 'g1').on, false, 'ALERT changed no settings');
  await transition(d, g, 2, 'manual', 'test', 'owner');
  const lower = press(g, 'owner', 'doomsday:ask:1'); await component!(lower.i, d);
  assert.equal(stateOf(s, 'g1').level, 2, 'not lowered yet'); assert.equal(stateOf(s, 'g1').pending?.level, 1); assert.match(json(lower.replies[0]), /Lower to ALERT/);
});
