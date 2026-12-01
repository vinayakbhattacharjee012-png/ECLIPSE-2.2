import { ChannelType, PermissionFlagsBits as P, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import type { Lite } from '../../core/types.ts';
import { cfgOf, saveSec } from './engine.ts';

/** Lock every text channel for @everyone (remembering prior state) and pause invites. Idempotent. */
export async function lockdown(d: Lite, g: Guild, by: string, reason: string) {
  const c = cfgOf(d.store, g.id); if (c.lock) return { ok: false as const, why: 'Already in lockdown.' };
  if (!g.members.me?.permissions.has(P.ManageChannels)) return { ok: false as const, why: 'I need Manage Channels.' };
  const chans = [...g.channels.cache.filter((x) => x.type === ChannelType.GuildText).values()].slice(0, 150), ev = g.roles.everyone; c.lock = {};
  for (const ch of chans as any[]) { const o = ch.permissionOverwrites.cache.get(ev.id); c.lock[ch.id] = o?.deny.has(P.SendMessages) ? false : o?.allow.has(P.SendMessages) ? true : null; await ch.permissionOverwrites.edit(ev, { SendMessages: false }, { reason: `lockdown: ${reason}`.slice(0, 200) }).catch(() => {}); }
  await g.disableInvites(true).catch(() => {}); saveSec(d.store, g.id, c);
  // Jet Mode: delete every invite that exists, so links already posted stop working too.
  const invites = await g.invites.fetch().catch(() => null); let revoked = 0;
  for (const inv of invites?.values() ?? []) if (await inv.delete(`[JET MODE] ${reason}`).then(() => true).catch(() => false)) revoked++;
  audit(d.store, d.client, { guildId: g.id, userId: by, feature: 'lockdown', phase: 'ok', detail: `${chans.length} channels, ${revoked} invites revoked; ${reason}`.slice(0, 200) });
  return { ok: true as const, n: chans.length, revoked };
}
export async function recover(d: Lite, g: Guild, by: string) {
  const c = cfgOf(d.store, g.id); if (!c.lock) return { ok: false as const, why: 'No active lockdown.' };
  for (const [id, prev] of Object.entries(c.lock)) await (g.channels.cache.get(id) as any)?.permissionOverwrites.edit(g.roles.everyone, { SendMessages: prev }, { reason: 'lockdown recovery' }).catch(() => {});
  await g.disableInvites(false).catch(() => {}); delete c.lock; saveSec(d.store, g.id, c);
  audit(d.store, d.client, { guildId: g.id, userId: by, feature: 'recover', phase: 'ok' });
  return { ok: true as const };
}
