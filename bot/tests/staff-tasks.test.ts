import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/storage/store.ts';
import * as T from '../src/modules/staff/tasks.ts';
import { H } from '../src/modules/staff/index.ts';

test('add trims and caps the title, refuses an empty one, and keeps ids per server', () => {
  const s = new Store(null);
  assert.equal(T.add(s, 'g1', 'u1', '   ', null), 'A task needs a title.');
  const t = T.add(s, 'g1', 'u1', '  Check   the raid log  ', 'u2') as T.Task;
  assert.equal(t.title, 'Check the raid log'); assert.equal(t.id, 1); assert.equal(t.assignee, 'u2');
  assert.equal((T.add(s, 'g2', 'u1', 'other') as T.Task).id, 1, 'ids are per server');
  assert.equal((T.add(s, 'g1', 'u1', 'x'.repeat(500)) as T.Task).title.length, T.MAX_TITLE);
});

test('complete is idempotent: a second finish does not change who finished it', () => {
  const s = new Store(null); T.add(s, 'g1', 'u1', 'task');
  const first = T.complete(s, 'g1', 1, 'u2') as any; assert.equal(first.changed, true); assert.equal(first.task.doneBy, 'u2');
  const again = T.complete(s, 'g1', 1, 'u3') as any; assert.equal(again.changed, false); assert.equal(again.task.doneBy, 'u2');
  assert.match(T.complete(s, 'g1', 99, 'u2') as string, /No task #99/);
});

test('tasks never leak across servers, and lists filter correctly', () => {
  const s = new Store(null); T.add(s, 'g1', 'u1', 'a', 'u2'); T.add(s, 'g1', 'u1', 'b'); T.add(s, 'g2', 'u1', 'c');
  assert.deepEqual(T.tasksOf(s, 'g1').map((t) => t.title), ['b', 'a']);
  assert.deepEqual(T.tasksOf(s, 'g1', { assignee: 'u2' }).map((t) => t.title), ['a']);
  T.complete(s, 'g1', 1, 'u2');
  assert.deepEqual(T.tasksOf(s, 'g1', { status: 'open' }).map((t) => t.title), ['b']);
  assert.equal(T.remove(s, 'g2', 1), true); assert.equal(T.taskOf(s, 'g1', 1)!.title, 'a', 'removing in g2 leaves g1 alone');
});

test('discord handlers add, list, finish and remove tasks and reply honestly', async () => {
  const s = new Store(null);
  const client = null as any, guild = { id: 'g1' } as any, actor = { id: 'u1' } as any;
  const ctx = (a: any) => ({ store: s, client, guild, actor, a }) as any;
  assert.match(await H['staff.task-add'](ctx({ title: 'Review appeals', user: { id: 'u2' } })) as string, /Task \*\*#1\*\* added for <@u2>/);
  assert.match(await H['staff.task-add'](ctx({ title: '' })) as string, /needs a title/);
  assert.match(await H['staff.task-done'](ctx({ id: 1 })) as string, /marked done/);
  assert.match(await H['staff.task-done'](ctx({ id: 1 })) as string, /already done/);
  assert.match(await H['staff.task-done'](ctx({ id: 7 })) as string, /No task #7/);
  assert.match(await H['staff.task-remove'](ctx({ id: 1 })) as string, /removed/);
  assert.match(await H['staff.task-remove'](ctx({ id: 1 })) as string, /No task #1/);
});
