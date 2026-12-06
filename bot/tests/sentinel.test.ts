import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { appFrame, incidentId, record, redact, shouldAlert } from '../src/core/incidents.ts';
import { Breaker, retry } from '../src/core/resilience.ts';
import { reportError } from '../src/core/sentinel.ts';
import { H as S, DIAG_TTL_MS } from '../src/modules/sentinel/index.ts';

const err = (msg: string, stack = 'Error: x\n    at f (/srv/bot/src/modules/economy.ts:42:7)\n    at node:internal/x:1:1') => Object.assign(new Error(msg), { stack });

test('secrets are removed before anything is stored or sent', () => {
  const out = redact('auth failed: Bearer abc.def-ghi_123456789012345 key sk-abcdefghijkl1234 mail me@example.com password=hunter2 Nxxxxxxxxxxxxxxxxxxxxxx.Yyyyyy.Zzzzzzzzzzzzzzzzzzzzzzzzzzz');
  for (const secret of ['hunter2', 'me@example.com', 'sk-abcdefghijkl1234', 'Nxxxxxxxxxxxxxxxxxxxxxx.Yyyyyy']) assert.ok(!out.includes(secret), secret);
  assert.equal(redact('plain text stays'), 'plain text stays');
});

test('the reported location is ECLIPSE code, never node internals or node_modules', () => {
  assert.equal(appFrame('Error\n    at x (node:internal/a:1:1)\n    at y (/srv/node_modules/lib/z.js:3:3)\n    at f (/srv/bot/src/modules/economy.ts:42:7)'), 'bot/src/modules/economy.ts:42');
  assert.equal(appFrame('Error'), 'unknown');
});

test('the same error at the same place is one incident, even when ids in the message differ', () => {
  const s = new Store(null);
  const a = record(s, err('Unknown user 123456'), 'economy', 1000), b = record(s, err('Unknown user 999'), 'economy', 2000);
  assert.equal(a.incident.id, b.incident.id); assert.equal(b.incident.count, 2); assert.equal(b.incident.first, 1000); assert.equal(b.incident.last, 2000);
  const other = record(s, err('Unknown user 1', 'Error: x\n    at f (/srv/bot/src/modules/tickets/index.ts:9:1)'), 'tickets', 3000);
  assert.notEqual(other.incident.id, a.incident.id, 'a different place is a different incident');
});

test('alerts: once when new, then again only after 30 minutes and once the count has doubled', () => {
  const s = new Store(null); const { incident } = record(s, err('boom'), 'x', 0);
  assert.equal(shouldAlert(incident, 0), true);
  incident.alerted = 0; incident.alertCount = 1; incident.count = 1;
  assert.equal(shouldAlert(incident, 31 * 60_000), false, 'count has not doubled since the last alert');
  incident.count = 2; assert.equal(shouldAlert(incident, 10 * 60_000), false, 'too soon');
  assert.equal(shouldAlert(incident, 31 * 60_000), true, 'after 30 minutes and doubled');
});

test('retry backs off and stops after the last try; non-retryable errors are not retried', async () => {
  const waits: number[] = []; let calls = 0;
  const out = await retry(async () => { if (++calls < 3) throw new Error('temp'); return 'ok'; }, { tries: 4, baseMs: 100, maxMs: 1000, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(out, 'ok'); assert.deepEqual(waits, [100, 200]);
  calls = 0; await assert.rejects(retry(async () => { calls++; throw new Error('always'); }, { tries: 3, sleep: async () => {} })); assert.equal(calls, 3);
  calls = 0; await assert.rejects(retry(async () => { calls++; throw new Error('fatal'); }, { retryable: () => false, sleep: async () => {} })); assert.equal(calls, 1);
});

test('the breaker opens after repeated failures, lets a trial through after the cooldown, and closes on success', () => {
  let now = 0; const b = new Breaker(2, 1000, () => now);
  b.fail(); assert.equal(b.state, 'closed'); b.fail(); assert.equal(b.state, 'open'); assert.equal(b.allow(), false);
  now = 1500; assert.equal(b.state, 'half-open'); assert.equal(b.allow(), true);
  b.ok(); assert.equal(b.state, 'closed');
});

test('reporting never throws, even with no Discord client, and records the incident', async () => {
  const s = new Store(null);
  await assert.doesNotReject(reportError({ store: s, client: null }, err('boom'), 'x'));
  assert.equal(s.entries('incident', '').length, 1);
});

test('only operators in SENTINEL_ADMIN_IDS can read incidents', async () => {
  process.env.SENTINEL_ADMIN_IDS = 'op1';
  const s = new Store(null); record(s, err('boom'), 'x');
  const ctx = (uid: string) => ({ store: s, guild: { id: 'g1' }, actor: { id: uid }, a: { action: 'incidents' } }) as any;
  assert.match(JSON.stringify(await S.sentinel(ctx('someone'))), /SENTINEL_ADMIN_IDS/);
  assert.match(JSON.stringify(await S.sentinel(ctx('op1'))), /Error\*\* in x/, 'lists the error name and place, not the message');
  delete process.env.SENTINEL_ADMIN_IDS;
});

test('a cached diagnosis is returned without calling the AI again', async () => {
  process.env.SENTINEL_ADMIN_IDS = 'op1';
  const s = new Store(null); const { incident } = record(s, err('boom'), 'x');
  incident.diag = { text: 'CONFIRMED: cached', at: Date.now(), source: 'ai' }; s.set('incident', incident.id, incident);
  const r: any = await S.sentinel({ store: s, guild: { id: 'g1' }, actor: { id: 'op1' }, a: { action: 'diagnose', id: incident.id } } as any);
  assert.match(JSON.stringify(r), /cached/); assert.ok(DIAG_TTL_MS > 0);
  delete process.env.SENTINEL_ADMIN_IDS;
});
