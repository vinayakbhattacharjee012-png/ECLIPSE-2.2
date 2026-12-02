import { statusify } from '../ui/emojis.ts';
import { MessageFlags } from 'discord.js';
import { audit } from './audit.ts';
import { authorize, staffTier } from '../modules/staff/tiers.ts';
import type { Deps } from './types.ts';

export interface GateOpts { feature: string; module: string; tier?: number; grant?: number; perms?: bigint; ms?: number; risk?: boolean }
/** Same checks as slash dispatch, for buttons/selects/modals: module toggle → rank/perm → cooldown → rate limit → audit. Returns a refusal or null. */
export function gate(d: Deps, i: any, o: GateOpts): string | null {
  const deny = (why: string, detail?: string) => { audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: o.feature, phase: 'deny', detail: detail ?? why }); return why; };
  if (!i.inGuild?.() && !i.guildId) return 'Use this in a server.';
  if (d.store.get<any>('cfg:cfg', i.guildId)?.disabled?.includes(o.module)) return `⛔ Module \`${o.module}\` is disabled on this server.`;
  const tier = staffTier(d.store, i.guild, i.member);
  if (!authorize({ perms: o.perms ?? 0n, grant: o.grant, tier: o.tier }, tier, !!o.perms && i.memberPermissions?.has(o.perms))) return deny('⛔ Your staff rank does not allow this action.', `tier ${tier}`);
  const wait = d.limiter.cooldown(`c:${i.guildId}:${i.user.id}:${o.feature}`, o.ms ?? 800);
  if (wait) return `⏳ Slow down (${(wait / 1000).toFixed(1)}s).`;
  if (o.risk) { if (!d.limiter.bucket(`g:${i.guildId}`, 20, 10_000)) return deny('⏳ Too many consequential actions on this server right now.'); audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: o.feature, phase: 'intent' }); }
  return null;
}
export const refuse = (i: any, msg: string) => (i.deferred || i.replied ? i.followUp({ content: statusify(msg), flags: MessageFlags.Ephemeral }) : i.reply({ content: statusify(msg), flags: MessageFlags.Ephemeral }));
export const done = (d: Deps, i: any, feature: string, ok = true, detail?: string) => audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature, phase: ok ? 'ok' : 'fail', detail });
