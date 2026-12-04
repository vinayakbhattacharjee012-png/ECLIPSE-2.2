import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emitLog, severityOf } from '../src/modules/logs/index.ts';
import { render } from '../src/modules/security/dashboard.ts';
import { cfgOf as secCfg, saveSec } from '../src/modules/security/engine.ts';
import { auditV2 } from '../src/ui/componentsV2.ts';
import { COLOR } from '../src/ui/theme.ts';
import { Store } from '../src/storage/store.ts';

const text = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));

test('log severity comes from the event colour; no colour is a routine event', () => {
  assert.deepEqual(severityOf(COLOR.danger), { dot: '🔴', name: 'Critical' });
  assert.deepEqual(severityOf(COLOR.warn), { dot: '🟡', name: 'Warning' });
  assert.deepEqual(severityOf(COLOR.success), { dot: '🟢', name: 'Resolved' });
  assert.deepEqual(severityOf(undefined), { dot: '🔵', name: 'Info' });
});

test('every log: category icon, severity, exact and relative time, Eclipse footer, no pings', async () => {
  const s = new Store(null), sent: any[] = [];
  s.set('cfg:logs', 'g1', { mode: 'single', singleChannel: 'c1', channels: {}, enabled: { moderation: true, messages: true, members: true, server: true, security: true } });
  const ch = { isSendable: () => true, send: async (p: any) => void sent.push(p) };
  const guild: any = { id: 'g1', channels: { cache: new Map([['c1', ch]]) } };
  assert.equal(await emitLog({ store: s, client: { channels: { cache: new Map() } } as any }, guild, 'moderation', 'Member Banned', [['User', '<@1>'], ['Moderator', '<@2>']], COLOR.danger), true);
  const t = text(sent[0]);
  assert.match(t, /Moderation Logs · 🔴 Critical/); assert.match(t, /When\*\* · <t:\d+:f> · <t:\d+:R>/); assert.match(t, /Eclipse · Moderation Logs/);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] }, 'logs never ping anyone');
  assert.deepEqual(auditV2(sent[0].components).problems, []);
});

test('Control Center shows where alerts go, trusted operators, recent security events and the DOOMSDAY level', () => {
  const s = new Store(null), sec = secCfg(s, 'g1');
  sec.trusted = ['u1', 'r1']; sec.incidents = [{ ts: Date.now() - 1000, guard: 'channelDelete', by: '42', note: 'deleted 5 channels' }]; saveSec(s, 'g1', sec);
  const t = text(render('overview', { store: s }, { id: 'g1', ownerId: 'o' } as any, 0));
  assert.match(t, /Alerts\*\* · not set/); assert.match(t, /Trusted operators\*\* · 2 user/);
  assert.match(t, /Recent security events/); assert.match(t, /<@42> · deleted 5 channels/); assert.match(t, /DOOMSDAY\*\* · NORMAL/);
});

test('all-in-one control centre: Tickets, Logging and Statistics tabs show real data', () => {
  const s = new Store(null), now = Date.now();
  s.set('cfg:tickets', 'g1', { types: { support: { id: 'support', label: 'Support', description: '', roles: ['staff'], reasons: [], priority: 'normal' } }, maxOpen: 2, closeReason: false, dmTranscript: true, namePattern: '{type}-{number}', transcriptFormat: 'text', remindHours: 24 });
  s.set('ticket', 'ch1', { gid: 'g1', owner: 'u', type: 'support', number: 1, reason: 'r', details: 'd', priority: 'normal', created: now });
  s.set('ticketRate', 'g1:1', { score: 4, owner: 'u', claimed: 's', ts: now });
  s.set('audit', 'g1', [{ ts: now, guildId: 'g1', userId: 'm', feature: 'moderation.ban', phase: 'ok' }, { ts: now, guildId: 'g1', userId: 'x', feature: 'ban.ban', phase: 'deny' }]);
  const g: any = { id: 'g1', ownerId: 'o', memberCount: 1234, channels: { cache: new Map([['a', {}]]) }, roles: { cache: new Map([['r', {}]]) }, premiumSubscriptionCount: 3, premiumTier: 1 };
  const tk = text(render('tickets' as any, { store: s }, g, 0));
  assert.match(tk, /Open now\*\* · 1/); assert.match(tk, /Ratings\*\* · 4\/5 from 1/); assert.match(tk, /Inactivity reminder\*\* · after 24h/); assert.match(tk, /\*\*Support\*\* · <@&staff>/);
  const lg = text(render('logging' as any, { store: s }, g, 0)); assert.match(lg, /Mode\*\* · ⚪ off/); assert.match(lg, /not set/);
  const st = text(render('stats' as any, { store: s }, g, 0));
  assert.match(st, /Members\*\* · 1,234/); assert.match(st, /2 logged action/); assert.match(st, /Refused \(no permission\)\*\* · 1/);
  for (const tab of ['tickets', 'logging', 'stats']) assert.deepEqual(auditV2((render(tab as any, { store: s }, g, 0) as any).components).problems, [], tab);
});
