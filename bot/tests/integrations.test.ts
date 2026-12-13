import { test } from 'node:test';
import assert from 'node:assert/strict';
import { integrationsView, type IntegrationFacts } from '../src/web/integrations.ts';

const base: IntegrationFacts = { botState: 'ready', lastError: null, startedAt: 1000, guilds: 3, clientId: true, clientSecret: true, storage: 'supabase', supabaseEnv: true, ai: true, aiModel: 'm1' };
const by = (f: IntegrationFacts) => Object.fromEntries(integrationsView(f).map((i) => [i.id, i]));

test('everything configured reports connected, with the real start time and model', () => {
  const v = by(base);
  assert.deepEqual(Object.values(v).map((i) => i.status), ['connected', 'connected', 'connected', 'connected']);
  assert.equal(v['discord-bot'].since, 1000);
  assert.match(v['discord-bot'].detail, /3 servers/);
  assert.match(v.ai.detail, /m1/);
});

test('missing pieces are named by variable and never invented', () => {
  const v = by({ ...base, botState: 'awaiting_token', clientSecret: false, storage: 'sqlite', supabaseEnv: false, ai: false });
  assert.equal(v['discord-bot'].status, 'not_configured');
  assert.equal(v['discord-bot'].since, null);
  assert.equal(v['discord-oauth'].status, 'not_configured');
  assert.match(v['discord-oauth'].detail, /DISCORD_CLIENT_SECRET/);
  assert.doesNotMatch(v['discord-oauth'].detail, /CLIENT_ID,/);
  assert.equal(v.supabase.status, 'not_configured');
  assert.equal(v.ai.status, 'not_configured');
});

test('Supabase set but unreachable is an error, and a long bot error is cut short', () => {
  const v = by({ ...base, storage: 'sqlite', botState: 'error', lastError: 'x'.repeat(500) });
  assert.equal(v.supabase.status, 'error');
  assert.equal(v['discord-bot'].status, 'error');
  assert.equal(v['discord-bot'].error?.length, 200);
});
