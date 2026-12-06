// Repeat-offender notice: when a new moderation case involves someone with earlier records, show staff that history. Informational only, never punishes.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import { eph, type Case } from '../util.ts';

export interface RepeatCfg { ch: string; min: number; days: number; cursor: number }
const DAY = 86_400_000, BATCH = 20, SKIP = /unban|unmute|note/i, REVERSED = /cleared|pardon|dismiss|revok|revers/i;
const cases = (s: Deps['store'], gid: string) => s.entries<Case>('cases', `${gid}:`).map(([, v]) => v);

/** Earlier records for the same member, newest first, inside the retention window (days 0 = keep all). Pure, exported for tests. */
export function priorRecords(all: Case[], c: Case, days: number, now = Date.now()) {
  return all.filter((x) => x.userId === c.userId && x.n < c.n && (!days || now - x.ts <= days * DAY)).sort((a, b) => b.n - a.n);
}
export const line = (x: Case) => `${REVERSED.test(x.type) ? '↩️ ~~' : '•'} **${x.type}**${REVERSED.test(x.type) ? '~~ (reversed)' : ''} — ${String(x.reason || 'no reason given').slice(0, 80)} · <t:${Math.floor(x.ts / 1000)}:d>`;

export function alertCard(c: Case, prior: Case[]) {
  const active = prior.filter((x) => !REVERSED.test(x.type)).length;
  const em = new EmbedBuilder().setColor(COLOR.warn).setTitle('RELEVANT MODERATION HISTORY')
    .setDescription(`Member: <@${c.userId}>\nNew case: **#${c.n}** (${c.type})\nPrevious records: **${prior.length}**${prior.length !== active ? ` (${prior.length - active} reversed or dismissed)` : ''}`)
    .addFields({ name: 'Recent history', value: prior.slice(0, 3).map(line).join('\n').slice(0, 1000) || '—' })
    .setFooter(brandFooter('Informational only · prior records do not decide a case'));
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`repeat:h:${c.userId}`).setLabel('View history').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`repeat:c:${c.n}`).setLabel('Review case').setStyle(ButtonStyle.Primary));
  return { embeds: [em], components: [row], allowedMentions: { parse: [] as never[] } };
}

/** Looks at cases created since the last scan. The cursor moves even if a post fails, so one bad channel cannot loop. */
export async function scan(d: Pick<Deps, 'client' | 'store'>, gid: string, now = Date.now()) {
  const cfg = d.store.get<RepeatCfg>('cfg:repeat', gid); if (!cfg) return 0;
  const top = d.store.get<{ n: number }>('caseCtr', gid)?.n ?? 0; if (top <= cfg.cursor) return 0;
  const end = Math.min(top, cfg.cursor + BATCH), all = cases(d.store, gid), ch: any = d.client.guilds.cache.get(gid)?.channels.cache.get(cfg.ch); let sent = 0;
  for (let n = cfg.cursor + 1; n <= end; n++) {
    const c = all.find((x) => x.n === n); if (!c || SKIP.test(c.type) || REVERSED.test(c.type) || !ch?.isSendable?.()) continue;
    const prior = priorRecords(all, c, cfg.days, now); if (prior.length < cfg.min) continue;
    if (await ch.send(alertCard(c, prior)).then(() => true, () => false)) sent++;
  }
  d.store.set('cfg:repeat', gid, { ...cfg, cursor: end }); return sent;
}

export const H: Record<string, Handler> = {
  async 'repeat.setup'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.() || !ch.permissionsFor(c.me)?.has('SendMessages')) return '⛔ Pick a private staff channel I can post in.';
    const min = Math.min(20, Math.max(1, Number(c.a.min ?? 2))), days = Math.min(3650, Math.max(0, Number(c.a.days ?? 0)));
    c.store.set('cfg:repeat', c.guild.id, { ch: ch.id, min, days, cursor: c.store.get<{ n: number }>('caseCtr', c.guild.id)?.n ?? 0 } satisfies RepeatCfg);
    return `✅ Staff will see a history notice in <#${ch.id}> when a new case involves a member with ${min}+ earlier records${days ? ` from the last ${days} days` : ''}. Make that channel staff-only.`;
  },
  async 'repeat.off'(c) { c.store.del('cfg:repeat', c.guild.id); return '✅ Repeat-offender notices are off.'; },
};

export const component: Module['component'] = async (i, d) => {
  if (!i.memberPermissions?.has(P.ModerateMembers)) return void i.reply(eph('⛔ Only moderators can view moderation records.'));
  const [, kind, id] = i.customId.split(':'), gid: string = i.guildId, cfg = d.store.get<RepeatCfg>('cfg:repeat', gid);
  if (kind === 'h') {
    const l = cases(d.store, gid).filter((x) => x.userId === id && (!cfg?.days || Date.now() - x.ts <= cfg.days * DAY)).sort((a, b) => b.n - a.n).slice(0, 15);
    return void i.reply({ content: l.length ? `Records for <@${id}> (newest first):\n${l.map((x) => `#${x.n} ${line(x)}`).join('\n')}`.slice(0, 1900) : 'No records in the retention window.', allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
  }
  const k = d.store.get<Case>('cases', `${gid}:${id}`); if (!k) return void i.reply(eph('That case no longer exists.'));
  return void i.reply({ content: `Case **#${k.n}** · \`${k.type}\` · <@${k.userId}> · by <@${k.modId}> · <t:${Math.floor(k.ts / 1000)}:f>\nReason: ${k.reason || 'none given'}`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
};

export const hook: Module['hook'] = (d) => {
  setInterval(() => { for (const [gid] of d.store.entries<RepeatCfg>('cfg:repeat')) void scan(d, gid).catch(() => {}); }, 20_000).unref();
};
