// /modcenter: approval queue for sensitive actions and a member risk profile. Rules live in approval.ts and risk.ts so the dashboard shares them.
import type { Handler } from '../../core/types.ts';
import { factCard } from '../../ui/cards.ts';
import { eph } from '../util.ts';
import { cancel, cfgOf, decide, KINDS, needsApproval, reqs, saveCfg, submit, type Kind, type Req } from './approval.ts';
import { getModConfig2, getModerationOverview2, getStaffActivityStats2, listCases2 } from '../moderation2.ts';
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
    return factCard({ tone: 'brand', title: '🕓 Approval queue', context: 'Moderation Center', ephemeral: true,
      desc: `${cfg.on ? `On for: ${cfg.actions.join(', ')}` : 'Off. Turn it on with `/modcenter config`.'}\n\n**Waiting (${pend.length})**\n${pend.slice(0, 10).map(line).join('\n') || '—'}\n\n**Recent**\n${l.filter((r) => r.status !== 'pending').slice(0, 5).map(line).join('\n') || '—'}` });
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
    return factCard({ tone: r.level === 'low' ? 'success' : r.level === 'medium' ? 'warn' : 'danger', title: `${RISK_ICON[r.level]} Risk · ${u.tag}`, context: 'Signals are recorded facts, not a verdict', ephemeral: true,
      desc: `**${r.level.toUpperCase()}** · score ${r.score}/100\n\n${r.signals.map((s) => `• ${s.label} (+${s.points})`).join('\n') || 'No risk signals recorded.'}`,
      fields: [['Record', `${r.cases} case${r.cases === 1 ? '' : 's'} (${r.recent30d} in 30d) · ${r.activeWarnPoints} warn pts · ${r.notes} staff note${r.notes === 1 ? '' : 's'} · ${r.openAppeals} open appeal${r.openAppeals === 1 ? '' : 's'}`]] });
  },
  async 'modcenter.stats'(c) {
    const ov = getModerationOverview2(c.store, c.guild.id);
    const staff = getStaffActivityStats2(c.store, c.guild.id, 30).slice(0, 8);
    const staffLines = staff.map((s) => `<@${s.modId}> — **${s.total}** actions (${s.bans} ban, ${s.kicks} kick, ${s.timeouts} timeout, ${s.warns} warn)`).join('\n') || 'No recorded moderation actions in the last 30 days.';
    return factCard({ tone: 'brand', title: 'Moderation 2.0 — Activity Analytics', context: 'NEBULA Moderation 2.0', ephemeral: true,
      desc: `Total Cases: **${ov.totalCases}** · Last 24h: **${ov.cases24h}** · Last 7d: **${ov.cases7d}**\nActive Warnings: **${ov.activeWarnings}** · Scheduled Actions: **${ov.activeScheduled}**\n\n**Staff Activity (30d)**\n${staffLines}` });
  },
  async 'modcenter.settings'(c) {
    const cfg = getModConfig2(c.store, c.guild.id);
    const enabledCount = Object.values(cfg.commands).filter((x) => x.enabled).length;
    const totalCount = Object.keys(cfg.commands).length;
    return factCard({ tone: 'brand', title: 'Moderation 2.0 — Policy Summary', context: 'Configure all policies in the NEBULA Dashboard', ephemeral: true,
      desc: `Commands Enabled: **${enabledCount}/${totalCount}**\nLog Channel: ${cfg.logChannelId ? `<#${cfg.logChannelId}>` : 'Not set'}\nPurge Limit: **${cfg.purgeMaxLimit}** (Confirm at **${cfg.purgeConfirmThreshold}+**)\nExempt Roles: **${cfg.exemptRoles.length}** · Exempt Channels: **${cfg.exemptChannels.length}**\nAppeal URL: ${cfg.appealUrl ?? 'Not set'}` });
  },
  async 'modcenter.logs'(c) {
    const mod = c.a.moderator?.id;
    const res = listCases2(c.store, c.guild.id, { mod, page: 1, pageSize: 12 });
    const lines = res.items.map((k) => `**#${k.n}** \`${k.kind.toUpperCase()}\` <@${k.target}> by <@${k.mod}> <t:${Math.floor(k.at / 1000)}:R> — ${k.reason.slice(0, 80)}`);
    return factCard({ tone: 'brand', title: `Moderation Logs (${res.total} total)`, context: 'NEBULA Moderation 2.0', ephemeral: true, desc: lines.join('\n') || 'No recorded cases.' });
  },
};
export { KINDS };
