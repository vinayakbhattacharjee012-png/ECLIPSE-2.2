// Run: node --import tsx scripts/site-api.test.ts   (uses an in-memory store; touches nothing real)
import assert from 'node:assert/strict';
import { eclipseRuntime } from '../bot/src/runtime.ts';
import { community, history } from '../site-api.ts';
import { DOCS, DOC_GROUPS, guideCommands } from '../src/site/data.ts';

const store = eclipseRuntime.getStore(), M = 60_000, now = Date.now();
const s = (minAgo: number, bot: 0 | 1) => ({ t: now - minAgo * M, bot, db: 1, guilds: 8, ping: 80 });
// 100 min of 5-minute samples: up, then 4 down samples (15 min outage), then a 40-minute gap (service not running), then up again.
store.set('site', 'health', [s(100, 1), s(95, 1), s(90, 1), s(85, 0), s(80, 0), s(75, 0), s(70, 0), s(65, 1), s(25, 1), s(20, 1)]);
const h = history(1);
assert.equal(h.samples, 10);
assert.deepEqual(h.incidents.map((i) => i.kind).sort(), ['bot', 'service']);
assert.equal(h.uptimePct, 40); // 100 min monitored, 20 min bot down + 40 min service gap
store.set('site', 'health', []); assert.equal(history(1).uptimePct, null); // no data → no invented percentage

// feature requests: validation, duplicate guard, per-day cap, one vote per person, toggle off
store.set('site', 'requests', []);
assert.equal(community.add('u1', 'ab', '').ok, false);
const a = community.add('u1', 'Dark mode for dashboard', 'please');
assert.ok(a.ok); assert.equal(community.add('u2', 'dark MODE for dashboard', '').ok, false);
assert.equal(community.list()[0].votes, 1);
const v = community.vote('u2', (a as { id: string }).id); assert.ok(v.ok && v.votes === 2 && v.voted);
const v2 = community.vote('u2', (a as { id: string }).id); assert.ok(v2.ok && v2.votes === 1 && !v2.voted);
assert.deepEqual(community.mine('u1'), [(a as { id: string }).id]);
community.add('u1', 'Second idea here', ''); community.add('u1', 'Third idea here', '');
assert.equal(community.add('u1', 'Fourth idea here', '').ok, false);
assert.ok(!JSON.stringify(community.list()).includes('u1')); // public list never carries identities
// docs structure: every guide sits in exactly one group, and permission summaries come from real data
const ids = DOC_GROUPS.flatMap((g) => g.ids);
assert.deepEqual([...ids].sort(), DOCS.map((d) => d.id).sort(), 'every guide is in exactly one group');
const gc = guideCommands(['Run /mod ban and /backup restore.'], new Map([['/mod ban', 'Moderators'], ['/backup restore', 'Server owner']]));
assert.equal(gc.cmds.length, 2); assert.equal(gc.summary, '1 moderators · 1 owner only');
console.log('docs structure ok');
console.log('site-api tests passed');
process.exit(0);
