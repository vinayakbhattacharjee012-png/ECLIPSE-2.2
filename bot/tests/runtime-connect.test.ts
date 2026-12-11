import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { eclipseRuntime } from '../src/runtime.ts';
import { Store } from '../src/storage/store.ts';

// A runtime with a fake gateway client: login takes a moment, like the real handshake.
function runtimeWithFakeClients() {
  const rt: any = new (eclipseRuntime as any).constructor();
  rt.storeInstance = new Store(null);
  const clients: any[] = [];
  rt.createClient = () => {
    const c: any = new EventEmitter();
    c.online = false; c.destroyed = false;
    c.login = async () => { await new Promise((r) => setTimeout(r, 20)); if (c.destroyed) throw new Error('client destroyed'); c.online = true; return 'ok'; };
    c.destroy = async () => { c.destroyed = true; c.online = false; };
    c.isReady = () => c.online;
    c.ws = { status: 0, ping: 0 };
    c.guilds = { cache: new Map() };
    clients.push(c);
    return c;
  };
  const online = () => clients.filter((c) => c.online);
  return { rt, clients, online };
}

test('overlapping reconnects leave exactly one Discord client online', async () => {
  const { rt, clients, online } = runtimeWithFakeClients();
  await rt.startBot({ token: 'test-token' });
  assert.equal(online().length, 1);
  rt.state = 'stopped'; // gateway dropped; reconnect timer, watchdog and a health ping all react at once
  await Promise.all([rt.connectNow(), rt.connectNow(), rt.connectNow()]);
  assert.equal(online().length, 1, 'one client answers events');
  assert.equal(clients.length, 2, 'the overlapping attempts shared one new connection');
  // Even attempts that bypass that (any future caller) cannot leave a second client online.
  await Promise.all([rt.connectFresh(), rt.connectFresh()]);
  assert.equal(online().length, 1);
  assert.notEqual(rt.state, 'error', 'being replaced is not a failed login');
  assert.ok(!rt.reconnectTimer, 'and schedules no reconnect that would tear down the live client');
  await rt.stopBot(false, 'test over');
  assert.equal(online().length, 0);
});

test('a replaced client is shut down when it becomes ready and ignores interactions', async () => {
  const { rt, clients } = runtimeWithFakeClients();
  await rt.startBot({ token: 'test-token' });
  rt.state = 'stopped';
  await rt.connectNow();
  const [old, current] = clients;
  assert.equal(rt.client, current);
  old.destroyed = false; old.online = true; // pretend the old one somehow stayed connected
  const touched: string[] = [];
  const probe = new Proxy({}, { get: (_t, k) => { touched.push(String(k)); return () => false; } });
  old.emit('interactionCreate', probe);
  assert.deepEqual(touched, [], 'a replaced client must not handle the click');
  old.emit('clientReady');
  await new Promise((r) => setImmediate(r));
  assert.equal(old.destroyed, true, 'it is shut down instead of attaching every hook a second time');
  await rt.stopBot(false, 'test over');
});
