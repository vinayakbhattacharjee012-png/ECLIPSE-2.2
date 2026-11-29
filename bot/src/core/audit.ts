import type { Client } from 'discord.js';
import type { Store } from '../storage/store.ts';

export type LogCategory = 'moderation' | 'messages' | 'members' | 'server' | 'security';
export type LogsMode = 'off' | 'single' | 'segregated';

export interface LogsConfig {
  mode: LogsMode;
  singleChannel?: string;
  channels: Partial<Record<LogCategory, string>>;
  enabled: Record<LogCategory, boolean>;
  ignoredChannels?: string[];
  ignoreBots?: boolean;
}

export interface AuditRec { ts: number; guildId: string; userId: string; feature: string; phase: 'intent' | 'ok' | 'fail' | 'deny'; detail?: string }

export function categoryForAudit(feature: string, phase: AuditRec['phase']): LogCategory {
  if (phase === 'deny' || /^(incident|security|antinuke|antiraid|verification|backups|staff)\./.test(feature)) return 'security';
  if (/^(moderation|warnings|jail|automod|warn|unjail|kick|ban|timeout|purge)\./.test(feature)) return 'moderation';
  if (/^(afk|giveaways|economy|community)\./.test(feature)) return 'members';
  return 'server';
}

export function resolveLogChannelId(store: Store, guildId: string, category: LogCategory): string | undefined {
  const logs = store.get<LogsConfig>('cfg:logs', guildId);
  if (logs) {
    if (logs.mode === 'off') return undefined;
    if (logs.mode === 'single') return logs.singleChannel || store.get<{ logChannel?: string }>('cfg:cfg', guildId)?.logChannel;
    if (logs.enabled?.[category] === false) return undefined;
    return logs.channels?.[category] || logs.singleChannel;
  }
  return store.get<{ logChannel?: string }>('cfg:cfg', guildId)?.logChannel;
}

/** Structured audit trail: stdout JSON line + capped per-guild list + segregated/legacy log channel. */
export function audit(store: Store, client: Client | null, rec: Omit<AuditRec, 'ts'>) {
  const full: AuditRec = { ts: Date.now(), ...rec };
  console.log(JSON.stringify({ audit: full }));
  store.upd<AuditRec[]>('audit', rec.guildId, () => [], (l) => { l.push(full); if (l.length > 500) l.splice(0, l.length - 500); });
  const cat = categoryForAudit(rec.feature, rec.phase);
  const ch = resolveLogChannelId(store, rec.guildId, cat);
  const c = ch && client?.channels.cache.get(ch);
  if (c && c.isSendable() && rec.phase !== 'intent')
    void c.send({ content: `\`[${cat}]\` \`${rec.phase}\` **${rec.feature}** by <@${rec.userId}>${rec.detail ? ` — ${rec.detail.slice(0, 300)}` : ''}`, allowedMentions: { parse: [] } }).catch(() => {});
}
