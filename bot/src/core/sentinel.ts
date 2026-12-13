// Sentinel reporting: record an error as an incident, and post a deduplicated alert to each configured channel.
import type { Client } from 'discord.js';
import type { Store } from '../storage/store.ts';
import { facts, notice } from '../ui/cards.ts';
import { LIKELY_TEMPORARY, record, redact, shouldAlert } from './incidents.ts';

/** Never throws: the error reporter must not cause the error it reports. */
export async function reportError(d: { store: Store; client: Client | null }, err: unknown, module: string) {
  try {
    const { incident } = record(d.store, err, module);
    if (!shouldAlert(incident)) return;
    incident.alerted = Date.now(); incident.alertCount = incident.count; d.store.set('incident', incident.id, incident);
    if (!d.client) return;
    const temporary = LIKELY_TEMPORARY.test(incident.message);
    const body = `\`\`\`\n${incident.message.slice(0, 300)}\n\`\`\`\n` + facts([['Where', `\`${incident.frame}\``], ['Seen', `\`${incident.count}×\` · first <t:${Math.floor(incident.first / 1000)}:R>`],
      ['Likely', temporary ? '🌤️ Temporary (often fixes itself)' : '🐛 Possible code bug, check it'], ['Incident', `\`${incident.id}\``]]);
    for (const [, cfg] of d.store.entries<{ channel?: string }>('cfg:sentinel')) {
      const ch: any = cfg.channel ? d.client.channels.cache.get(cfg.channel) : undefined;
      if (ch?.isSendable?.()) await ch.send(notice('error', `🚨 ${incident.name} · ${incident.module}`.slice(0, 200), body)).catch(() => {});
    }
  } catch (e) { console.warn(`[sentinel] could not report: ${redact(String((e as Error).message))}`); }
}
