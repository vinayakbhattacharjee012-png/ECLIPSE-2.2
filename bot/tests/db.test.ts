import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  flushPendingWrites,
  getBotState,
  getCommandSettings,
  getGuildConfig,
  getPendingWriteCount,
  initDb,
  isDbConnected,
  listActions,
  recordAction,
  resetDbForTests,
  upsertBotState,
  upsertCommandSetting,
  upsertGuildConfig,
} from '../../src/lib/db.js';

function createFakeSupabase() {
  const tables = {
    guild_configs: new Map<string, any>(),
    command_settings: new Map<string, any>(),
    bot_state: new Map<string, any>(),
    action_logs: [] as any[],
  };
  const calls: Array<{ op: string; table: string; payload?: any; opts?: any }> = [];

  const client: any = {
    from(table: keyof typeof tables) {
      return {
        upsert: async (rows: any[], opts: any) => {
          calls.push({ op: 'upsert', table, payload: rows, opts });
          for (const row of rows) {
            if (table === 'guild_configs') tables.guild_configs.set(`${row.guild_id}:${row.section}`, row);
            if (table === 'command_settings') tables.command_settings.set(`${row.guild_id}:${row.command_name}`, row);
            if (table === 'bot_state') tables.bot_state.set(row.state_key, row);
          }
          return { error: null };
        },
        insert: async (rows: any[]) => {
          calls.push({ op: 'insert', table, payload: rows });
          if (table === 'action_logs') {
            for (const row of rows) {
              tables.action_logs.push({ id: tables.action_logs.length + 1, ...row });
            }
          }
          return { error: null };
        },
        select: () => {
          const filters: Array<[string, string, any]> = [];
          let limitN = 200;
          let asc = true;
          const chain: any = {
            eq(col: string, val: any) {
              filters.push(['eq', col, val]);
              return chain;
            },
            lt(col: string, val: any) {
              filters.push(['lt', col, val]);
              return chain;
            },
            order(_col: string, o?: { ascending?: boolean }) {
              asc = o?.ascending !== false;
              return chain;
            },
            limit(n: number) {
              limitN = n;
              return chain;
            },
            maybeSingle: async () => {
              calls.push({ op: 'select', table, opts: { filters } });
              const list = table === 'action_logs' ? [...tables.action_logs] : [...tables[table].values()];
              const match = list.find((r) => filters.every(([op, col, val]) => (op === 'eq' ? r[col] === val : r[col] < val)));
              return { data: match ?? null, error: null };
            },
            then: (resolve: any) => {
              calls.push({ op: 'select', table, opts: { filters, limitN, asc } });
              let list = table === 'action_logs' ? [...tables.action_logs] : [...tables[table].values()];
              list = list.filter((r) => filters.every(([op, col, val]) => (op === 'eq' ? r[col] === val : r[col] < val)));
              if (!asc) list.reverse();
              return resolve({ data: list.slice(0, limitN), error: null });
            },
          };
          return chain;
        },
      };
    },
  };

  return { client, tables, calls };
}

const origUrl = process.env.SUPABASE_URL;
const origRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const origSecretKey = process.env.SUPABASE_SECRET_KEY;

afterEach(() => {
  resetDbForTests();
  if (origUrl !== undefined) process.env.SUPABASE_URL = origUrl;
  else delete process.env.SUPABASE_URL;
  if (origRoleKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = origRoleKey;
  else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (origSecretKey !== undefined) process.env.SUPABASE_SECRET_KEY = origSecretKey;
  else delete process.env.SUPABASE_SECRET_KEY;
});

test('missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY warns once and falls back cleanly', async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;

  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: any[]) => warnings.push(args.join(' '));
  try {
    assert.equal(initDb(), null);
    assert.equal(initDb(), null);
    assert.equal(isDbConnected(), false);
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/);

  await upsertGuildConfig('g1', 'warnings', { expireDays: 14 });
  assert.deepEqual(await getGuildConfig('g1', 'warnings'), { expireDays: 14 });
  recordAction({ guildId: 'g1', actorId: 'u1', feature: 'mod.ban', detail: 'spam' });
  const recent = await listActions({ guildId: 'g1' });
  assert.equal(recent.length, 1);
  assert.equal(recent[0].feature, 'mod.ban');
});

test('debounces guild_configs, command_settings, bot_state, and action_logs then flushes cleanly on shutdown', async () => {
  const fake = createFakeSupabase();
  initDb(fake.client);
  assert.equal(isDbConnected(), true);

  await upsertGuildConfig('g1', 'warnings', { expireDays: 30 });
  await upsertCommandSetting('g1', 'ban', { enabled: true, cooldownMs: 2500, allowedRoles: ['r1'] });
  await upsertBotState('auto_recover', { enabled: true });
  recordAction({ guildId: 'g1', actorId: 'u1', targetId: 'u2', feature: 'moderation.ban', actionType: 'command', detail: 'raid' });
  recordAction({ guildId: 'g1', actorId: 'u1', feature: 'ping', actionType: 'command', detail: 'pong' });

  // Debounced: nothing written to Supabase until flushPendingWrites() runs
  assert.equal(fake.calls.length, 0);
  assert.equal(getPendingWriteCount(), 5);

  const res = await flushPendingWrites();
  assert.equal(res.connected, true);
  assert.equal(res.flushed, 5);
  assert.equal(getPendingWriteCount(), 0);

  // Verify upsert onConflict keys
  const upserts = fake.calls.filter((c) => c.op === 'upsert');
  assert.deepEqual(
    upserts.map((u) => [u.table, u.opts.onConflict]),
    [
      ['guild_configs', 'guild_id,section'],
      ['command_settings', 'guild_id,command_name'],
      ['bot_state', 'state_key'],
    ],
  );

  // Verify direct select queries return persisted records
  assert.deepEqual(await getGuildConfig('g1', 'warnings'), { expireDays: 30 });
  const cmd = await getCommandSettings('g1', 'ban');
  assert.equal(cmd?.cooldown_ms, 2500);
  assert.deepEqual(await getBotState('auto_recover'), { enabled: true });

  const actions = await listActions({ guildId: 'g1', limit: 10 });
  assert.equal(actions.length, 2);
  assert.equal(actions[0].feature, 'ping');
  assert.equal(actions[1].feature, 'moderation.ban');
});
