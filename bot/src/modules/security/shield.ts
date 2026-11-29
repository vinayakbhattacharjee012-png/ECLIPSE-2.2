import type { Guild, GuildMember } from 'discord.js';
import type { Lite } from '../../core/types.ts';
import type { Store } from '../../storage/store.ts';
import { staffTier } from '../staff/tiers.ts';
import { cfgOf, isWhitelisted } from './engine.ts';
import { quarantine } from './index.ts';

/** Shared by honeypot, anti-scam and the webhook/bot firewall. */
export type Action = 'ban' | 'kick' | 'quarantine';
export const ACTIONS: Action[] = ['ban', 'kick', 'quarantine'];
export const isAction = (a: unknown): a is Action => ACTIONS.includes(a as Action);

/** Never punished: the server owner, this bot, anti-nuke-whitelisted members, and staff up to `maxTier` (default Extra Mod). */
export function isExempt(store: Store, g: Guild, m: GuildMember, maxTier = 3): boolean {
  if (m.id === g.ownerId || m.id === g.client.user?.id) return true;
  return isWhitelisted(cfgOf(store, g.id), m.id, [...m.roles.cache.keys()]) || staffTier(store, g, m) <= maxTier;
}

/** Punish without ever acting above the bot's own role. Returns a short outcome for the alert text. */
export async function applyAction(d: Lite, g: Guild, m: GuildMember, action: Action, why: string): Promise<string> {
  if (action === 'ban') { if (!m.bannable) return 'not banned (above my role or missing Ban Members)'; await m.ban({ reason: why, deleteMessageSeconds: 3600 }).catch(() => {}); return 'banned (last hour of messages removed)'; }
  if (action === 'kick') { if (!m.kickable) return 'not kicked (above my role or missing Kick Members)'; await m.kick(why).catch(() => {}); return 'kicked'; }
  const e = await quarantine(d, g, m, why);
  return e ? `quarantine failed (${e})` : 'quarantined';
}
