import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ECLIPSE_EMOJIS as EM } from '../src/ui/emojis.ts';

test('every emoji is either a Discord custom emoji reference or a unicode fallback', () => {
  for (const group of Object.values(EM)) for (const v of Object.values(group)) {
    assert.ok(/^<:ec_[a-z0-9_]+:\d{15,22}>$/.test(v) || /^\p{Extended_Pictographic}/u.test(v), `bad emoji: ${v}`);
  }
});

test('moderation titles and status cards use the Eclipse icons', async () => {
  const { statusCard } = await import('../src/ui/cards.ts');
  const t = (p: any) => JSON.stringify(p.components.map((c: any) => c.toJSON()));
  assert.ok(t(statusCard('⛔ Nope')).includes(`## ${EM.system.x}`));
  assert.ok(t(statusCard('✅ Saved')).includes(`## ${EM.system.check}`));
});
