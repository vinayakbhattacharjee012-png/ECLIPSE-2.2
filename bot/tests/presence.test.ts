import test from 'node:test';
import assert from 'node:assert';
import { computeStats, updatePresence } from '../src/core/presence.ts';
import { ActivityType } from 'discord.js';

test('presence stats calculation aggregates member counts and server counts', () => {
  const fakeClient: any = {
    guilds: {
      cache: new Map([
        ['g1', { memberCount: 1000, members: { cache: new Map([['u1', { id: 'u1' }], ['u2', { id: 'u2' }]]) } }],
        ['g2', { memberCount: 600, members: { cache: new Map([['u2', { id: 'u2' }], ['u3', { id: 'u3' }]]) } }],
      ]),
    },
  };

  const stats = computeStats(fakeClient);
  assert.equal(stats.serverCount, 2);
  assert.equal(stats.totalMembers, 1600);
  assert.equal(stats.uniqueUsers, 3);
});

test('updatePresence sets Discord status and playing activity safely', () => {
  let setPresenceCalled = false;
  const fakeClient: any = {
    isReady: () => true,
    user: {
      setPresence: (data: any) => {
        setPresenceCalled = true;
        assert.equal(data.status, 'online');
        assert.equal(data.activities.length, 1);
        assert.equal(data.activities[0].type, ActivityType.Playing);
        assert.match(data.activities[0].name, /Protecting with 1\.6k\+ members • 2 servers/);
      },
    },
    guilds: {
      cache: new Map([
        ['g1', { memberCount: 1000, members: { cache: new Map() } }],
        ['g2', { memberCount: 600, members: { cache: new Map() } }],
      ]),
    },
  };

  updatePresence(fakeClient, true);
  assert.ok(setPresenceCalled);
});

// the live bot's status line (presenceLine), using real member counts only
import { presenceLine } from '../src/core/presence.ts';
test('the live status shows the real member total and server count', () => {
  const c = (gs: { memberCount: number }[]): any => ({ guilds: { cache: new Map(gs.map((g, i) => [String(i), g])) } });
  assert.equal(presenceLine(c([{ memberCount: 400 }, { memberCount: 1500 }])), 'Protecting with 1.9k+ members • 2 servers');
  assert.equal(presenceLine(c([{ memberCount: 12 }])), 'Protecting with 12 members • 1 server');
});
test('when member counts are not loaded, nothing is made up', () => {
  const c = (gs: { memberCount: number }[]): any => ({ guilds: { cache: new Map(gs.map((g, i) => [String(i), g])) } });
  assert.equal(presenceLine(c([{ memberCount: 0 }, { memberCount: 0 }])), 'Protecting with 2 servers');
});
