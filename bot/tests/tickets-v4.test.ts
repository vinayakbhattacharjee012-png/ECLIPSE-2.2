import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { H, jobs, ticketCard } from '../src/modules/tickets/index.ts';
import { openCount, type Ticket } from '../src/modules/tickets/config.ts';

const tk = (o: Partial<Ticket> = {}): Ticket => ({ gid: 'g1', owner: 'own', type: 'support', number: 7, reason: 'r', details: 'd', priority: 'normal', created: 1000, ...o });
const ctx = (s: Store, actorId: string, staff: boolean, confirm = true) => {
  const calls: string[] = [], ch: any = { id: 'ch1', permissionOverwrites: { edit: async (id: string, p: any) => void calls.push(`edit ${id} ${JSON.stringify(p)}`) }, send: async () => ({}), delete: async () => void calls.push('delete'), messages: { fetch: async () => null } };
  return { calls, ch, c: { store: s, client: { channels: { cache: new Map([['ch1', ch]]) } }, guild: { id: 'g1', channels: { cache: new Map() } }, channel: ch, a: {}, confirm: async () => confirm,
    actor: { id: actorId, roles: { cache: new Map() }, permissions: { has: () => staff } } } as any };
};

test('kept-closed tickets do not count against the open limit', () => {
  const s = new Store(null); s.set('ticket', 'a', tk({ closed: { by: 'x', ts: 1, reason: '' } })); s.set('ticket', 'b', tk({ number: 8 }));
  assert.equal(openCount(s, 'g1', 'own'), 1);
});

test('the card shows reopen/delete when closed and the full controls when open', () => {
  const open = JSON.stringify(ticketCard(tk(), undefined, [{ id: 'support', label: 'S', description: '', roles: [], reasons: [], priority: 'normal' }, { id: 'bug', label: 'B', description: '', roles: [], reasons: [], priority: 'normal' }]));
  for (const id of ['tickets:claim', 'tickets:close', 'tickets:rn', 'tickets:nf', 'tickets:mv', 'tickets:add']) assert.ok(open.includes(id), id);
  const closed = JSON.stringify(ticketCard(tk({ closed: { by: 'x', ts: 1, reason: '' } }), undefined));
  assert.ok(closed.includes('tickets:reopen') && closed.includes('tickets:del')); assert.ok(!closed.includes('tickets:claim') && !closed.includes('tickets:close'));
});

test('reopen: staff or the opener only, restores the opener and clears tracking', async () => {
  const s = new Store(null); s.set('ticket', 'ch1', tk({ closed: { by: 'x', ts: 1, reason: '' } })); s.set('ticketdone', 'g1:7', { closed: 5 });
  const stranger = ctx(s, 'rando', false); assert.match(String(await H['ticket.reopen'](stranger.c)), /Only staff or the opener/); assert.ok(s.get<Ticket>('ticket', 'ch1')!.closed);
  const owner = ctx(s, 'own', false); await H['ticket.reopen'](owner.c);
  assert.equal(s.get<Ticket>('ticket', 'ch1')!.closed, undefined); assert.equal(s.get('ticketdone', 'g1:7'), undefined);
  assert.ok(owner.calls.some((x) => x.startsWith('edit own') && x.includes('"SendMessages":true')));
  assert.equal(await H['ticket.reopen'](owner.c), 'This ticket is not closed.');
});

test('delete needs staff and a confirmation; declining deletes nothing', async () => {
  const s = new Store(null); s.set('ticket', 'ch1', tk());
  assert.match(String(await H['ticket.delete'](ctx(s, 'own', false).c)), /Only ticket staff/);
  const no = ctx(s, 'st', true, false); await H['ticket.delete'](no.c); assert.deepEqual(no.calls, []); assert.ok(s.get('ticket', 'ch1'));
  const yes = ctx(s, 'st', true); await H['ticket.delete'](yes.c); assert.ok(yes.calls.includes('delete')); assert.equal(s.get('ticket', 'ch1'), undefined);
});

test('commands that change a closed ticket are refused until it is reopened', async () => {
  const s = new Store(null); s.set('ticket', 'ch1', tk({ closed: { by: 'x', ts: 1, reason: '' } }));
  assert.match(String(await H['ticket.claim'](ctx(s, 'st', true).c)), /closed/);
});

test('retention deletes only a ticket that is still in the same closed state', async () => {
  const s = new Store(null), gone: string[] = [], ch = { delete: async () => void gone.push('ch1') };
  const d: any = { store: s, client: { channels: { cache: new Map([['ch1', ch]]) } } };
  s.set('ticket', 'ch1', tk({ closed: { by: 'x', ts: 5, reason: '' } }));
  await jobs!.tdel({ data: { ch: 'ch1', ts: 4 } }, d); assert.deepEqual(gone, [], 'closed again since: old timer ignored');
  s.set('ticket', 'ch1', tk()); await jobs!.tdel({ data: { ch: 'ch1', ts: 5 } }, d); assert.deepEqual(gone, [], 'reopened: nothing deleted');
  s.set('ticket', 'ch1', tk({ closed: { by: 'x', ts: 5, reason: '' } })); await jobs!.tdel({ data: { ch: 'ch1', ts: 5 } }, d);
  assert.deepEqual(gone, ['ch1']); assert.equal(s.get('ticket', 'ch1'), undefined);
});
