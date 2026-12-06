// Moderation reports built only from recorded cases: summary embed, CSV export and a scheduled post to a staff channel.
import { AttachmentBuilder, EmbedBuilder, MessageFlags, type Guild } from 'discord.js';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import type { Case } from '../util.ts';

export const PERIODS = { daily: 1, weekly: 7, monthly: 30 } as const;
export interface ModReportCfg { ch: string; period: keyof typeof PERIODS; token: string }
const DAY = 86_400_000;

export interface Summary { total: number; prev: number; byType: [string, number][]; byMod: [string, number][]; repeat: [string, number][]; from: number; to: number }
/** Counts the cases in [from,to) and the same-length window before it. Pure, exported for tests. */
export function summarize(cases: Case[], from: number, to: number): Summary {
  const span = to - from, inWin = cases.filter((c) => c.ts >= from && c.ts < to), prev = cases.filter((c) => c.ts >= from - span && c.ts < from).length;
  const tally = (k: (c: Case) => string) => { const m = new Map<string, number>(); for (const c of inWin) m.set(k(c), (m.get(k(c)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
  return { total: inWin.length, prev, byType: tally((c) => c.type), byMod: tally((c) => c.modId).slice(0, 10), repeat: tally((c) => c.userId).filter(([, n]) => n >= 3).slice(0, 10), from, to };
}
export const trend = (now: number, prev: number) => (!prev ? (now ? 'new activity (no cases in the previous period)' : 'no cases in either period') : `${now >= prev ? '▲' : '▼'} ${Math.abs(Math.round(((now - prev) / prev) * 100))}% vs previous period (${prev})`);
export const caseCsv = (cases: Case[], from: number, to: number) => ['case,type,user_id,moderator_id,date,reason', ...cases.filter((c) => c.ts >= from && c.ts < to).sort((a, b) => a.n - b.n)
  .map((c) => [c.n, c.type, c.userId, c.modId, new Date(c.ts).toISOString(), `"${String(c.reason ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&").slice(0, 300)}"`].join(','))].join('\n');

const allCases = (s: Deps['store'], gid: string) => s.entries<Case>('cases', `${gid}:`).map(([, v]) => v);
const windowOf = (a: Record<string, any>, now = Date.now()) => {
  const days = a.days ? Math.min(365, Math.max(1, Number(a.days))) : PERIODS[a.period as keyof typeof PERIODS] ?? 7;
  return { days, from: now - days * DAY, to: now };
};

export function reportEmbed(g: Pick<Guild, 'name'>, s: Summary, days: number, pendingAi: number) {
  const list = (a: [string, number][], f: (k: string) => string) => (a.length ? a.map(([k, n]) => `${f(k)} · **${n}**`).join('\n') : '—').slice(0, 1000);
  return new EmbedBuilder().setColor(COLOR.brand).setTitle(`🛡️ Moderation report · last ${days} day${days === 1 ? '' : 's'}`)
    .setDescription(`<t:${Math.floor(s.from / 1000)}:d> → <t:${Math.floor(s.to / 1000)}:d>\n**${s.total}** recorded action${s.total === 1 ? '' : 's'} · ${trend(s.total, s.prev)}`)
    .addFields({ name: 'By type', value: list(s.byType, (k) => `\`${k}\``) }, { name: 'By moderator', value: list(s.byMod, (k) => `<@${k}>`) },
      { name: 'Repeat offenders (3+ cases)', value: list(s.repeat, (k) => `<@${k}>`) }, { name: 'AI review queue', value: `${pendingAi} item${pendingAi === 1 ? '' : 's'} waiting for staff`, inline: true })
    .setFooter(brandFooter(`Reports · ${g.name}`.slice(0, 80)));
}
const pendingAi = (s: Deps['store'], gid: string) => s.entries<any>('aiq', `${gid}:`).filter(([, v]) => v.status === 'pending').length;

function plan(d: Pick<Deps, 'store'>, gid: string, cfg: ModReportCfg) {
  cfg.token = Math.random().toString(36).slice(2); d.store.set('cfg:modreport', gid, cfg);
  schedule(d as Deps, { at: Date.now() + PERIODS[cfg.period] * DAY, kind: 'send', module: 'modreport', guildId: gid, data: { token: cfg.token } });
}

export const H: Record<string, Handler> = {
  async 'modreport.view'(c) {
    const w = windowOf(c.a), s = summarize(allCases(c.store, c.guild.id), w.from, w.to);
    return { embeds: [reportEmbed(c.guild, s, w.days, pendingAi(c.store, c.guild.id))], flags: MessageFlags.Ephemeral };
  },
  async 'modreport.export'(c) {
    const w = windowOf(c.a), rows = caseCsv(allCases(c.store, c.guild.id), w.from, w.to);
    return { content: `Cases from the last ${w.days} day(s). ${rows.split('\n').length - 1} row(s).`, files: [new AttachmentBuilder(Buffer.from(rows), { name: `moderation-${w.days}d.csv` })], flags: MessageFlags.Ephemeral };
  },
  async 'modreport.schedule'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.() || !ch.permissionsFor(c.me)?.has('SendMessages')) return '⛔ Pick a channel I can send messages in.';
    plan(c, c.guild.id, { ch: ch.id, period: c.a.period in PERIODS ? c.a.period : 'weekly', token: '' });
    const p = c.store.get<ModReportCfg>('cfg:modreport', c.guild.id)!;
    return `✅ A ${p.period} moderation report will be posted in <#${ch.id}>. The first one arrives in ${PERIODS[p.period]} day(s).`;
  },
  async 'modreport.off'(c) { c.store.del('cfg:modreport', c.guild.id); return '✅ Scheduled reports are off.'; },
};

export const jobs: Module['jobs'] = {
  async send(job, d) {
    const cfg = d.store.get<ModReportCfg>('cfg:modreport', job.guildId); if (!cfg || cfg.token !== job.data.token) return; // turned off or replaced
    const g = d.client.guilds.cache.get(job.guildId), ch: any = g?.channels.cache.get(cfg.ch);
    plan(d, job.guildId, cfg); // reschedule first so a failed post never stops the series
    if (!g || !ch?.isSendable?.()) return;
    const days = PERIODS[cfg.period], now = Date.now(), s = summarize(allCases(d.store, g.id), now - days * DAY, now);
    await ch.send({ embeds: [reportEmbed(g, s, days, pendingAi(d.store, g.id))], allowedMentions: { parse: [] } }).catch(() => {});
  },
};
