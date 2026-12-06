import test from 'node:test';
import assert from 'node:assert/strict';
import { badSla, DEFAULT_SLA, slaOf, slaState } from '../src/modules/tickets/config.ts';
import { saveTicketSla, ticketOps } from '../src/web/control.ts';
import { Store } from '../src/storage/store.ts';

const M = 60_000, on = { ...structuredClone(DEFAULT_SLA), on: true };
test('SLA states: off by default, first reply then resolution', () => {
  const t = { created: 0, priority: 'urgent' as const };
  assert.equal(slaState(t, DEFAULT_SLA, 999 * M).state, 'off');
  assert.equal(slaState(t, on, 10 * M).state, 'ok');
  assert.equal(slaState(t, on, 16 * M).state, 'first_due');
  assert.equal(slaState({ ...t, firstReply: 5 * M }, on, 16 * M).state, 'ok');
  assert.equal(slaState({ ...t, firstReply: 5 * M }, on, 241 * M).state, 'resolve_due');
  assert.equal(slaState({ ...t, closed: { by: 'x', ts: 1, reason: '' } }, on, 999 * M).state, 'off');
});
test('SLA validation and save', () => {
  assert.ok(badSla({ ...on, first: { ...on.first, low: 0 } }));
  assert.ok(badSla({ ...on, first: { ...on.first, urgent: 500 } }));
  assert.equal(badSla(on), null);
  const store = new Store(null), g: any = { id: '1', members: { cache: new Map() } };
  assert.equal((saveTicketSla({ store }, g, 'a', { on: true, first: on.first, resolve: { ...on.resolve, high: 'x' } }) as any).ok, false);
  assert.equal((saveTicketSla({ store }, g, 'a', on) as any).ok, true); assert.equal(slaOf(store, '1').on, true);
});
test('ticketOps: queue sorted by priority, staff stats from closed tickets, not ranked', () => {
  const store = new Store(null), g: any = { id: '1', members: { cache: new Map() } }, now = 10_000 * M;
  store.set('ticket', 'c1', { gid: '1', owner: 'u1', type: 's', number: 1, reason: '', details: '', priority: 'low', created: now - M });
  store.set('ticket', 'c2', { gid: '1', owner: 'u2', type: 's', number: 2, reason: '', details: '', priority: 'urgent', created: now - 20 * M, claimed: 'zed' });
  store.set('ticketdone', '1:9', { claimed: 'amy', opened: 0, closed: 120 * M, first: 10 * M });
  store.set('cfg:ticketsla', '1', on);
  const r = ticketOps({ store }, g, now);
  assert.deepEqual(r.queue.map((q) => q.n), [2, 1]); assert.equal(r.queue[0].sla, 'first_due'); assert.equal(r.totals.overdue, 1); assert.equal(r.totals.unclaimed, 1);
  assert.deepEqual(r.staff.map((s) => s.id), ['amy', 'zed']); assert.equal(r.staff[0].avgFirstMin, 10); assert.equal(r.staff[0].avgResolveHours, 2); assert.equal(r.staff[1].open, 1);
});
