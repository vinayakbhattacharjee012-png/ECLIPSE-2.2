// /modcenter: approval queue for sensitive actions and a member risk profile. Rules live in approval.ts and risk.ts so the dashboard shares them.
import { EmbedBuilder } from 'discord.js';
import type { Handler } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import { eph } from '../util.ts';
import { cancel, cfgOf, decide, KINDS, needsApproval, reqs, saveCfg, submit, type Kind, type Req } from './approval.ts';
import { riskOf } from './risk.ts';

const when = (n: number) => `<t:${Math.floor(n / 1000)}:R>`;
const line = (r: Req) => `**#${r.id}** ${r.kind} <@${r.userId}> by <@${r.by}> ${when(r.ts)} · ${r.status}${r.caseN ? ` · case #${r.caseN}` : ''}${r.note ? ` — ${r.note}` : ''}`;
/** Called by /ban /kick /softban /tempban before they act. Returns a reply when the action was queued instead of run, else null. */
export function gate(c: Parameters<Handler>[0], kind: string, reason: string, extra: { hours?: number; days?: number } = {}) {
  if (!needsApproval(c.store, c.guild, c.actor.id, kind)) return null;
  const r = submit(c.store, c.guild.id, { kind: kind as Kind, userId: c.a.user.id, reason, by: c.actor.id, ...extra });
  return eph(r.ok ? `🕓 Approval needed. ${kind} request **#${r.req.id}** for <@${r.req.userId}> is waiting. Another staff member must run \`/modcenter approve id:${r.req.id}\` (or use the dashboard). Nothing has happened to the member yet.` : `⛔ ${r.error}`);
}
const RISK_ICON = { low: '🟢', medium: '🟡', high: '🟠', critical: '🔴' } as const;
export const H: Record<string, Handler> = {
  async 'modcenter.queue'(c) {
    const l = reqs(c.store, c.guild.id), pend = l.filter((r) => r.status === 'pending'), cfg = cfgOf(c.store, c.guild.id);
    return { embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('🕓 Approval queue').setDescription(`${cfg.on ? `On for: ${cfg.actions.join(', ')}` : 'Off. Turn it on with `/modcenter config`.'}\n\n**Waiting (${pend.length})**\n${pend.slice(0, 10).map(line).join('\n') || '—'}\n\n**Recent**\n${l.filter((r) => r.status !== 'pending').slice(0, 5).map(line).join('\n') || '—'}`.slice(0, 4000)).setFooter(brandFooter('Moderation Center'))], flags: 64, allowedMentions: { parse: [] } };
  },
  async 'modcenter.approve'(c) { const r = await decide(c, c.guild, Number(c.a.id), c.actor, true, String(c.a.note ?? '')); return r.ok ? (r.req.status === 'approved' ? `✅ Approved and done. Case #${r.req.caseN} recorded.` : `⚠️ Request #${r.req.id} is ${r.req.status}${r.req.note ? `: ${r.req.note}` : ''}. Nothing was changed.`) : `⛔ ${r.error}`; },
  async 'modcenter.deny'(c) { const r = await decide(c, c.guild, Number(c.a.id), c.actor, false, String(c.a.note ?? '')); return r.ok ? `🚫 Request #${r.req.id} ${r.req.status}. Nothing was changed.` : `⛔ ${r.error}`; },
  async 'modcenter.cancel'(c) { const e = cancel(c.store, c.guild.id, Number(c.a.id), c.actor.id); return e ? `⛔ ${e}` : `✅ Request #${c.a.id} cancelled.`; },
  async 'modcenter.config'(c) {
    const acts = c.a.actions ? String(c.a.actions).split(/[,\s]+/).filter(Boolean) : undefined, e = saveCfg(c.store, c.guild.id, { on: c.a.enabled, actions: acts });
    if (e) return `⛔ ${e}`; const x = cfgOf(c.store, c.guild.id); return x.on ? `✅ Approval is **on** for: ${x.actions.join(', ')}. The server owner can still act directly.` : '✅ Approval is **off**. Actions run immediately again.';
  },
  async 'modcenter.member'(c) {
    const u = c.a.user, m = await c.member(u.id), r = riskOf(c.store, c.guild.id, u.id, { accountAgeDays: (Date.now() - u.createdTimestamp) / 86_400_000, timedOut: !!m?.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > Date.now() });
    return { embeds: [new EmbedBuilder().setColor(r.level === 'low' ? COLOR.success : r.level === 'medium' ? COLOR.warn : COLOR.danger).setTitle(`${RISK_ICON[r.level]} Risk · ${u.tag}`).setDescription(`**${r.level.toUpperCase()}** · score ${r.score}/100\n\n${r.signals.map((s) => `• ${s.label} (+${s.points})`).join('\n') || 'No risk signals recorded.'}`)
      .addFields({ name: 'Record', value: `${r.cases} case${r.cases === 1 ? '' : 's'} (${r.recent30d} in 30d) · ${r.activeWarnPoints} warn pts · ${r.notes} staff note${r.notes === 1 ? '' : 's'} · ${r.openAppeals} open appeal${r.openAppeals === 1 ? '' : 's'}` }).setFooter(brandFooter('Signals are recorded facts, not a verdict'))], flags: 64 };
  },
};
export { KINDS };
