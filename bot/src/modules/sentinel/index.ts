// /sentinel: operator view of incidents, alert channel, and AI diagnosis (a hypothesis to verify, never applied automatically).
import { callAI } from '../ai.ts';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import { isSentinelAdmin, type Incident } from '../../core/incidents.ts';
import { Breaker } from '../../core/resilience.ts';
import { card } from '../util.ts';
const out = (title: string, desc: string) => ({ embeds: [card(title, desc)], allowedMentions: { parse: [] as never[] } });

export const DIAG_PER_HOUR = 6, DIAG_TTL_MS = 24 * 3_600_000;
const ai = new Breaker(3, 5 * 60_000);
const DENIED = '⛔ Sentinel is for operators listed in `SENTINEL_ADMIN_IDS`.';

const SYSTEM = `You analyse one error group from a Discord bot. Reply in under 180 words, in three labelled parts:
CONFIRMED: only facts that are in the data given.
HYPOTHESIS: likely causes, each marked as a guess, with how confident you are (low/medium/high).
FIX: a suggested repair for a human to review. Say it is not verified. Never suggest deleting data or running commands.
Say whether it looks temporary (network, Discord rate limit, timeout) or a code bug.`;

/** AI diagnosis for one incident. Cached for a day, capped per hour, and stopped after repeated AI failures. */
export async function diagnose(d: Pick<Deps, 'store'>, i: Incident, now = Date.now()): Promise<string> {
  if (i.diag && now - i.diag.at < DIAG_TTL_MS) return i.diag.text;
  const slot = d.store.get<{ hour: string; n: number }>('sentinel', 'ai'), hour = new Date(now).toISOString().slice(0, 13);
  const used = slot?.hour === hour ? slot.n : 0;
  if (used >= DIAG_PER_HOUR) return `Diagnosis limit reached (${DIAG_PER_HOUR} per hour). Try again next hour.`;
  if (!ai.allow()) return 'The AI service failed repeatedly, so diagnosis is paused for a few minutes.';
  d.store.set('sentinel', 'ai', { hour, n: used + 1 });
  const facts = JSON.stringify({ name: i.name, message: i.message, module: i.module, frame: i.frame, count: i.count, first: new Date(i.first).toISOString(), last: new Date(i.last).toISOString(), release: i.release, likelyTemporaryByPattern: /ECONNRESET|ETIMEDOUT|timed? ?out|rate ?limit|429|503/i.test(i.message) });
  const r = await callAI(SYSTEM, facts);
  if (!r.ok) { ai.fail(); return r.notice; }
  ai.ok();
  i.diag = { text: r.text, at: now, source: 'ai' }; d.store.set('incident', i.id, i);
  return r.text;
}

export const H: Record<string, Handler> = {
  async sentinel(c: HCtx) {
    if (!isSentinelAdmin(c.actor.id)) return DENIED;
    const action = String(c.a.action ?? 'status');
    const all = c.store.entries<Incident>('incident', '').map(([, v]) => v).sort((a, b) => b.last - a.last);
    if (action === 'channel') {
      const ch: any = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
      c.store.set('cfg:sentinel', c.guild.id, { channel: ch.id });
      return `✅ Sentinel alerts for this server go to <#${ch.id}>. Only redacted summaries are posted.`;
    }
    if (action === 'diagnose') {
      const i = all.find((x) => x.id === String(c.a.id ?? ''));
      if (!i) return 'No incident with that id. Run `sentinel action:incidents`.';
      return out(`🧠 Diagnosis · ${i.name}`, `${await diagnose(c, i)}\n\n-# AI output is a hypothesis. Check the code before acting on it.`);
    }
    if (action === 'incidents') {
      const day = Date.now() - 86_400_000;
      return out('🧾 Incidents', all.slice(0, 10).map((x) => `\`${x.id}\` **${x.name}** in ${x.module} · ${x.count}× · ${x.last >= day ? 'today' : 'older'}\n-# ${x.frame}`).join('\n') || 'No incidents recorded.');
    }
    const today = all.filter((x) => x.last >= Date.now() - 86_400_000);
    return out('🛰️ ECLIPSE Sentinel', `**Incidents recorded:** ${all.length}\n**Seen today:** ${today.reduce((n, x) => n + x.count, 0)} errors in ${today.length} groups\n**AI diagnosis:** ${ai.state === 'open' ? 'paused after failures' : 'ready'}, ${DIAG_PER_HOUR}/hour\n**Alerts:** ${c.store.entries('cfg:sentinel', '').length} channel(s)\n\nUse \`action:incidents\`, \`action:diagnose id:<id>\` or \`action:channel\`.`);
  },
};

export const hook: Module['hook'] = () => {};
