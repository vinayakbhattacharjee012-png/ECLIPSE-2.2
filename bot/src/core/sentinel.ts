// Sentinel reporting: record an error as an incident, and post a deduplicated alert to each configured channel.
import { EmbedBuilder, type Client } from 'discord.js';
import type { Store } from '../storage/store.ts';
import { COLOR, brandFooter } from '../ui/theme.ts';
import { LIKELY_TEMPORARY, record, redact, shouldAlert } from './incidents.ts';

/** Never throws: the error reporter must not cause the error it reports. */
export async function reportError(d: { store: Store; client: Client | null }, err: unknown, module: string) {
  try {
    const { incident } = record(d.store, err, module);
    if (!shouldAlert(incident)) return;
    incident.alerted = Date.now(); incident.alertCount = incident.count; d.store.set('incident', incident.id, incident);
    if (!d.client) return;
    const temporary = LIKELY_TEMPORARY.test(incident.message);
    const embed = new EmbedBuilder().setColor(COLOR.danger).setTitle(`🚨 ${incident.name} · ${incident.module}`.slice(0, 256))
      .setDescription(`\`\`\`\n${incident.message.slice(0, 300)}\n\`\`\``)
      .addFields({ name: 'Where', value: `\`${incident.frame}\``, inline: true }, { name: 'Seen', value: `${incident.count}× · first <t:${Math.floor(incident.first / 1000)}:R>`, inline: true },
        { name: 'Likely', value: temporary ? '🌤️ Temporary (often fixes itself)' : '🐛 Possible code bug, check it', inline: true }, { name: 'Incident', value: `\`${incident.id}\``, inline: true })
      .setFooter(brandFooter('Sentinel')).setTimestamp();
    for (const [, cfg] of d.store.entries<{ channel?: string }>('cfg:sentinel')) {
      const ch: any = cfg.channel ? d.client.channels.cache.get(cfg.channel) : undefined;
      if (ch?.isSendable?.()) await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    }
  } catch (e) { console.warn(`[sentinel] could not report: ${redact(String((e as Error).message))}`); }
}
