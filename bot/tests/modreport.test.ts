import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { summarize, trend, caseCsv, jobs } from '../src/modules/modreport/index.ts';
import { priorRecords, alertCard, scan } from '../src/modules/repeat/index.ts';
import { transcriptForAi } from '../src/modules/tickets/config.ts';

const DAY = 86_400_000, NOW = 100 * DAY;
const k = (n: number, type: string, userId: string, modId = 'm1', ts = NOW - DAY, reason = 'r') => ({ n, type, userId, modId, reason, ts });

test('report counts only recorded cases in the window and compares with the previous window', () => {
  const s = summarize([k(1, 'warn', 'a'), k(2, 'warn', 'a'), k(3, 'ban', 'a', 'm2'), k(4, 'warn', 'b', 'm1', NOW - 10 * DAY), k(5, 'warn', 'c', 'm1', NOW - 20 * DAY)], NOW - 7 * DAY, NOW);
  assert.equal(s.total, 3); assert.equal(s.prev, 1);
  assert.deepEqual(s.byType, [['warn', 2], ['ban', 1]]); assert.deepEqual(s.repeat, [['a', 3]]);
  assert.match(trend(3, 1), /▲ 200%/); assert.match(trend(0, 0), /no cases/);
});

test('csv export escapes quotes and blocks spreadsheet formulas', () => {
  const out = caseCsv([k(1, 'warn', 'a', 'm1', NOW - DAY, '=HYPERLINK("x")')], NOW - 7 * DAY, NOW).split('\n')[1];
  assert.ok(out.endsWith(`"'=HYPERLINK(""x"")"`), out);
});

test('a scheduled report posts once, schedules the next, and ignores a replaced or removed schedule', async () => {
  const s = new Store(null), posts: any[] = [];
  s.set('cfg:modreport', 'g1', { ch: 'c1', period: 'daily', token: 't1' }); s.set('cases', 'g1:1', k(1, 'warn', 'a', 'm1', Date.now() - 1000));
  const g = { id: 'g1', name: 'G', channels: { cache: new Map([['c1', { isSendable: () => true, send: async (m: any) => void posts.push(m) }]]) } };
  const d: any = { store: s, client: { guilds: { cache: new Map([['g1', g]]) } } };
  await jobs!.send({ guildId: 'g1', data: { token: 'stale' } }, d); assert.equal(posts.length, 0);
  await jobs!.send({ guildId: 'g1', data: { token: 't1' } }, d); assert.equal(posts.length, 1);
  assert.equal(s.entries('jobs').length, 1, 'next report scheduled');
  s.del('cfg:modreport', 'g1'); await jobs!.send({ guildId: 'g1', data: { token: 't1' } }, d); assert.equal(posts.length, 1);
});

test('repeat notice counts earlier records only, honours retention, and marks reversed ones', () => {
  const all = [k(1, 'warn', 'a', 'm', NOW - 200 * DAY), k(2, 'timeout', 'a', 'm', NOW - 5 * DAY), k(3, 'automod-cleared', 'a', 'm', NOW - 4 * DAY), k(4, 'warn', 'b'), k(5, 'warn', 'a', 'm', NOW)];
  assert.deepEqual(priorRecords(all, all[4], 0, NOW).map((x) => x.n), [3, 2, 1]);
  assert.deepEqual(priorRecords(all, all[4], 30, NOW).map((x) => x.n), [3, 2], 'old record is outside retention');
  const p = alertCard(all[4], priorRecords(all, all[4], 30, NOW)), j = JSON.stringify(p.components.map((c) => c.toJSON()));
  assert.match(j, /\*\*Previous records\*\* 2 \(1 reversed or dismissed\)/); assert.match(j, /repeat:h:/); assert.ok(!('embeds' in p));
});

test('scan alerts once per new case at or over the threshold and never re-alerts', async () => {
  const s = new Store(null), sent: any[] = [];
  s.set('cfg:repeat', 'g1', { ch: 'c1', min: 2, days: 0, cursor: 0 }); s.set('caseCtr', 'g1', { n: 4 });
  [k(1, 'warn', 'a'), k(2, 'warn', 'a'), k(3, 'warn', 'b'), k(4, 'warn', 'a')].forEach((c) => s.set('cases', `g1:${c.n}`, c));
  const d: any = { store: s, client: { guilds: { cache: new Map([['g1', { channels: { cache: new Map([['c1', { isSendable: () => true, send: async (m: any) => void sent.push(m) }]]) } }]]) } } };
  assert.equal(await scan(d, 'g1'), 1, 'only case 4 has 2+ earlier records'); assert.equal(await scan(d, 'g1'), 0);
  assert.equal(s.get<any>('cfg:repeat', 'g1').cursor, 4);
});

test('ticket text for the AI skips bots and empty messages and is size-capped', () => {
  const t = transcriptForAi([{ author: 'u', opener: true, bot: false, text: 'help  me' }, { author: 'bot', opener: false, bot: true, text: 'hi' }, { author: 's', opener: false, bot: false, text: '   ' }]);
  assert.equal(t, 'OPENER (u): help me');
  assert.ok(transcriptForAi([{ author: 'u', opener: true, bot: false, text: 'x'.repeat(5000) }, { author: 'u', opener: true, bot: false, text: 'y'.repeat(5000) }, { author: 'u', opener: true, bot: false, text: 'z'.repeat(5000) }]).length <= 12000);
});
