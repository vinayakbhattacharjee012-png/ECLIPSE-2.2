import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import { jobs, renderTag, validTag } from '../src/modules/servertools/index.ts';

test('tags: names are validated and placeholders filled; uses counted', () => {
  assert.equal(validTag('rules'), true); assert.equal(validTag('Bad Name'), false); assert.equal(validTag('x'.repeat(33)), false);
  const s = new Store(null); s.set('tag', 'g:rules', { content: 'Hi {user}, read the rules of {server}!' });
  const g = { id: 'g', name: 'Robloxy', memberCount: 5 };
  assert.equal(renderTag(s, g, 'rules', { id: 'u1', username: 'spidy' }, 'c'), 'Hi <@u1>, read the rules of Robloxy!');
  assert.equal(s.get<any>('tag', 'g:rules').uses, 1); assert.equal(renderTag(s, g, 'nope', { id: 'u1', username: 'x' }, 'c'), null);
});
test('temprole job removes the role and forgets the record', async () => {
  const s = new Store(null), removed: string[] = []; s.set('temprole', 'g:u:r', { until: 1, jobId: 'j' });
  const d: any = { store: s, client: { guilds: { cache: new Map([['g', { members: { fetch: async () => ({ roles: { remove: async (r: string) => { removed.push(r); } } }) } }]]) } } };
  await jobs!.temprole({ data: { key: 'g:u:r' } } as any, d);
  assert.deepEqual(removed, ['r']); assert.equal(s.get('temprole', 'g:u:r'), undefined);
});
test('announcements post, and a daily one reschedules itself', async () => {
  const s = new Store(null), sent: any[] = []; s.set('announce', 'g:1', { ch: 'c', text: 'Event tonight', repeat: 'daily', at: Date.now() - 1000 });
  const ch = { isSendable: () => true, send: async (p: any) => { sent.push(p); } };
  const d: any = { store: s, client: { guilds: { cache: new Map([['g', { channels: { cache: new Map([['c', ch]]) } }]]) } } };
  await jobs!.announce({ guildId: 'g', data: { n: 1 } } as any, d);
  assert.equal(sent.length, 1); assert.match(JSON.stringify(sent[0].components.map((c: any) => c.toJSON())), /Event tonight/);
  const a = s.get<any>('announce', 'g:1'); assert.ok(a.at > Date.now() + 86_000_000); assert.ok(s.get('jobs', a.jobId), 'next run is queued');
});
