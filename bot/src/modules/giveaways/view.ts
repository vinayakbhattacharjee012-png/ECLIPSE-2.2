// Discord presentation: Components V2 cards and panels. No storage access, no side effects.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder } from 'discord.js';
import { panel, rows, v2, type V2Payload } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { fmtDur } from '../util.ts';
import type { AuditRec, Claim, Entry, Giveaway, Status } from './model.ts';
import { bonusLines, ruleLines, type Facts } from './rules.ts';
import { odds } from './winners.ts';

export const STATUS_LABEL: Record<Status, string> = {
  draft: '📝 DRAFT', scheduled: '🕒 SCHEDULED', starting: '⏳ STARTING', active: '🟢 LIVE', paused: '⏸️ PAUSED', ending: '🏁 ENDING', drawing: '🎲 DRAWING',
  pending_verification: '🛡️ VERIFYING WINNERS', completed: '🏆 COMPLETED', cancelled: '🚫 CANCELLED', failed: '⚠️ FAILED',
};
export const KIND_LABEL: Record<string, string> = { standard: 'Standard', multi: 'Multiple winners', role: 'Role-exclusive', invite: 'Invite-based', activity: 'Activity-based', custom: 'Custom eligibility', scheduled: 'Scheduled', recurring: 'Recurring', milestone: 'Community milestone', sponsored: 'Sponsored' };
export const kindOf = (k: string) => KIND_LABEL[k] ?? k;
const txt = (s: string) => new TextDisplayBuilder().setContent(s.slice(0, 3900));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const sep = (divider = true) => new SeparatorBuilder().setDivider(divider).setSpacing(SeparatorSpacingSize.Small);
export const btn = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
const tag = (g: Giveaway) => `${g.sponsor ? ` · Sponsor **${g.sponsor}**` : ''}`;
const accentOf = (g: Giveaway) => (g.status === 'cancelled' ? COLOR.danger : g.status === 'failed' ? COLOR.warn : g.status === 'paused' ? COLOR.warn : g.status === 'completed' || g.status === 'pending_verification' ? COLOR.neutral : (g.style.accent ?? COLOR.brand));
const ts = (ms: number, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;
export const jump = (g: Giveaway) => (g.msg ? `https://discord.com/channels/${g.gid}/${g.ch}/${g.msg}` : '');

/** The public giveaway message. One premium card that reads the same live, paused or finished. */
export function card(g: Giveaway, o: { preview?: boolean } = {}): V2Payload {
  const c = new ContainerBuilder().setAccentColor(accentOf(g)), open = g.status === 'active', finished = ['completed', 'pending_verification', 'cancelled'].includes(g.status);
  const full = !!(g.maxEntries && g.count >= g.maxEntries);
  const head = `-# ${STATUS_LABEL[g.status]}${full && open ? ' · FULL' : ''} · ${kindOf(g.kind)}\n## ${EM.community.giveaway} ${g.prize}${g.prizeValue ? ` · ${g.prizeValue}` : ''}${g.description ? `\n> ${g.description.slice(0, 300)}` : ''}`;
  const enter = btn(o.preview ? 'giveaways:noop' : 'giveaways:enter', `${g.style.button ?? '🎉 Enter Giveaway'} · ${g.count}`, ButtonStyle.Success).setDisabled(!!o.preview || !open || full);
  if (!finished) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(txt(head)).setButtonAccessory(enter)); else c.addTextDisplayComponents(txt(head));

  const d: string[] = [];
  if (g.status === 'cancelled') d.push(`**Entries** · ${g.count}`, `**Hosted by** · <@${g.host}>`);
  else if (finished) {
    d.push(`**Winner${g.winners === 1 ? '' : 's'}** · ${g.won.length ? g.won.map((w) => `<@${w}>`).join(', ') : 'No valid entries'}`, `**Valid entries** · ${g.count}${g.weight !== g.count ? ` (${g.weight} tickets)` : ''}`, `**Hosted by** · <@${g.host}>${tag(g)}`);
    if (g.draws.filter((x) => x.kind !== 'initial').length) d.push(`**Rerolls** · ${g.draws.filter((x) => x.kind !== 'initial').length}`);
    if (g.claim.hours && g.status === 'pending_verification') d.push(`**Claim** · winners confirm within ${g.claim.hours}h`);
  } else {
    d.push(`**Winners** · ${g.winners}`,
      g.status === 'scheduled' ? `**Starts** · ${g.milestone ? `when the server reaches **${g.milestone.members}** members` : ts(g.startAt)}` : `**${g.status === 'paused' ? 'Time left' : 'Ends'}** · ${g.status === 'paused' ? fmtDur(g.remainingMs ?? 60_000) : `${ts(g.endAt)} (${ts(g.endAt, 'f')})`}`,
      `**Entries** · ${g.count}${g.weight !== g.count ? ` (${g.weight} tickets)` : ''}${g.maxEntries ? ` of ${g.maxEntries}` : ''}`, `**Hosted by** · <@${g.host}>${tag(g)}`);
  }
  c.addSeparatorComponents(sep()).addTextDisplayComponents(txt(d.join('\n')));
  if (!finished) {
    const r = ruleLines(g).slice(0, 8), b = bonusLines(g).slice(0, 5);
    if (r.length) c.addSeparatorComponents(sep(false)).addTextDisplayComponents(txt(clip(`**Requirements**\n${r.join('\n')}`, 1200)));
    if (b.length) c.addTextDisplayComponents(txt(clip(`**Bonus entries**\n${b.join('\n')}`, 700)));
  } else if (g.style.completion && g.status === 'completed') c.addTextDisplayComponents(txt(g.style.completion));
  if (g.imageUrl) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(g.imageUrl).setDescription(g.prize.slice(0, 120))));
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...(open || g.status === 'paused' ? [btn(`giveaways:leave:${g.id}`, 'Leave')] : []),
    btn('giveaways:req', 'Requirements', ButtonStyle.Primary), btn('giveaways:pp:0', `Participants (${g.count})`), btn('giveaways:info', 'Details'));
  // The builder previews the real card; its buttons would point at a giveaway that does not exist yet, so the preview leaves them out.
  if (!o.preview) c.addSeparatorComponents(sep()).addActionRowComponents(row);
  c.addTextDisplayComponents(txt(o.preview ? `-# ${EM.system.eclipse} Preview · this is how members will see it` : `-# ${EM.system.eclipse} ECLIPSE Giveaway Engine · \`${g.id}\`${g.style.footer ? ` · ${g.style.footer}` : ''}`));
  return v2(c);
}

/** The winner announcement posted when a draw finishes (or after a reroll / replacement). */
export function winnersCard(g: Giveaway, kind: 'initial' | 'reroll' | 'replace' = 'initial', fresh: string[] = g.won): V2Payload {
  const c = new ContainerBuilder().setAccentColor(COLOR.brand);
  const head = kind === 'initial' ? '🏆 Winners announced' : kind === 'reroll' ? '🔁 Reroll' : '🔄 Replacement winner';
  const lines = fresh.length ? fresh.map((w) => `> 🏆 <@${w}>`).join('\n') : '> No valid entries.';
  c.addTextDisplayComponents(txt(`## ${head}\n**${g.prize}**\n${lines}`));
  c.addSeparatorComponents(sep(false)).addTextDisplayComponents(txt(rows([['Valid entries', g.count], ['Hosted by', `<@${g.host}>`], ...(g.claim.hours && fresh.length ? [['Claim window', `${g.claim.hours}h`] as [string, string | number]] : [])])));
  if (g.style.completion && kind === 'initial') c.addTextDisplayComponents(txt(g.style.completion));
  if (g.claim.hours && fresh.length) c.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`giveaways:claim:${g.id}`, 'Claim prize', ButtonStyle.Success)));
  c.addTextDisplayComponents(txt(`-# ${EM.system.eclipse} ECLIPSE Giveaway Engine · \`${g.id}\``));
  const p = v2(c); (p as any).allowedMentions = { users: fresh }; return p;
}

/** Ephemeral "am I eligible" view: the rules, ticks against the viewer's own numbers, and how their entries are counted. */
export function requirementsView(g: Giveaway, f: Facts | null, preview?: { ok: boolean; weight: number; lines: string[]; reasons: string[] }, mine?: Entry): V2Payload {
  const body: string[] = [`**Prize** · ${g.prize}\n**Type** · ${kindOf(g.kind)}`];
  const r = ruleLines(g, f ?? undefined);
  body.push(r.length ? clip(`**Requirements**\n${r.join('\n')}`, 1400) : '**Requirements**\n> Open to every member.');
  const b = bonusLines(g);
  if (b.length) body.push(clip(`**How entries are calculated**\n1 base entry\n${b.join('\n')}\n-# Total is capped at 25.`, 900));
  if (mine) body.push(`**Your entry**\n${mine.lines.map((l) => `> ${l}`).join('\n')}\n**${mine.w}** ticket(s) of ${g.weight} · ~${odds(mine.w, g.weight, g.winners)}% to win`);
  else if (preview) body.push(preview.ok ? `**You qualify** ✅\nYou would get **${preview.weight}** ticket(s):\n${preview.lines.map((l) => `> ${l}`).join('\n')}` : `**Not eligible right now** ❌\n${preview.reasons.map((x) => `> ${x}`).join('\n')}`);
  const c = new ContainerBuilder().setAccentColor(mine || preview?.ok ? COLOR.success : COLOR.brand).addTextDisplayComponents(txt(`## 📋 Requirements & entries\n${body.join('\n\n')}`));
  if (mine && g.status === 'active') c.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`giveaways:leave:${g.id}`, 'Leave giveaway', ButtonStyle.Danger)));
  return v2(c, [], true);
}

const PAGE = 10;
export function participantsView(g: Giveaway, list: Entry[], page: number, staff: boolean): V2Payload {
  const sorted = [...list].sort((a, b) => b.w - a.w || a.ts - b.ts), pages = Math.max(1, Math.ceil(sorted.length / PAGE)), p = Math.min(Math.max(0, page), pages - 1);
  const lines = sorted.slice(p * PAGE, p * PAGE + PAGE).map((e, k) => `${p * PAGE + k + 1}. <@${e.uid}>${e.w > 1 ? ` · **×${e.w}**` : ''}${staff ? ` · ${odds(e.w, g.weight, g.winners)}%` : ''}`).join('\n') || '> Nobody yet.';
  const c = new ContainerBuilder().setAccentColor(g.style.accent ?? COLOR.brand).addTextDisplayComponents(txt(`## 👥 Participants (${sorted.length} · ${g.weight} tickets)\n${lines}\n-# Page ${p + 1}/${pages}`));
  if (pages > 1) c.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`giveaways:pg:${g.id}:${p - 1}`, '◀').setDisabled(p === 0), btn(`giveaways:pg:${g.id}:${p + 1}`, '▶').setDisabled(p >= pages - 1)));
  return v2(c, [], true);
}

/** Staff details: summary, claims, recent audit lines and the actions that are valid right now. */
export function detailsView(g: Giveaway, claims: Claim[], recent: AuditRec[], guildName = ''): V2Payload {
  const live = ['active', 'paused'].includes(g.status), act = new ActionRowBuilder<ButtonBuilder>(), act2 = new ActionRowBuilder<ButtonBuilder>();
  if (live) act.addComponents(btn(`giveaways:act:${g.status === 'paused' ? 'resume' : 'pause'}:${g.id}`, g.status === 'paused' ? '▶ Resume' : '⏸ Pause'), btn(`giveaways:act:edit:${g.id}`, '✏️ Edit', ButtonStyle.Primary), btn(`giveaways:act:end:${g.id}`, '🏁 End now', ButtonStyle.Success), btn(`giveaways:act:cancel:${g.id}`, '🚫 Cancel', ButtonStyle.Danger));
  else if (g.status === 'completed' || g.status === 'pending_verification') act.addComponents(btn(`giveaways:act:reroll:${g.id}`, '🔁 Reroll', ButtonStyle.Primary), ...(claims.length ? [btn(`giveaways:act:claims:${g.id}`, '🛡️ Claims')] : []));
  else if (g.status === 'scheduled' || g.status === 'draft') act.addComponents(btn(`giveaways:act:publish:${g.id}`, g.status === 'draft' ? '🚀 Publish' : '🚀 Start now', ButtonStyle.Success), btn(`giveaways:act:cancel:${g.id}`, '🚫 Cancel', ButtonStyle.Danger));
  else if (g.status === 'failed') act.addComponents(btn(`giveaways:act:retry:${g.id}`, '🔁 Retry', ButtonStyle.Primary), btn(`giveaways:act:cancel:${g.id}`, '🚫 Cancel', ButtonStyle.Danger));
  act2.addComponents(btn(`giveaways:act:refresh:${g.id}`, 'Refresh'), btn(`giveaways:hist:all:0`, '◀ All giveaways'));
  const draws = g.draws.map((d) => `> #${d.n} ${d.kind} · ${d.eligible} eligible · ${d.winners.length}/${d.requested} drawn · \`${d.digest}\``).slice(-4).join('\n');
  const body = [
    rows([['Status', STATUS_LABEL[g.status]], ['Type', kindOf(g.kind)], ['Channel', `<#${g.ch}>${g.msg ? ` · [message](${jump(g)})` : ''}`], ['Host', `<@${g.host}>${tag(g)}`],
      ['Winners', g.won.length ? g.won.map((w) => `<@${w}>`).join(', ') : String(g.winners)], ['Entries', `${g.count} (${g.weight} tickets)${g.maxEntries ? ` / cap ${g.maxEntries}` : ''}`],
      ['Timing', g.status === 'scheduled' ? `starts ${ts(g.startAt)}` : g.status === 'paused' ? `${fmtDur(g.remainingMs ?? 60_000)} left` : `${live ? 'ends' : 'ended'} ${ts(g.endedAt ?? g.endAt)}`]]),
    `**Rules**\n${[...ruleLines(g), ...bonusLines(g).map((x) => `• ${x}`)].join('\n') || '> Open to every member.'}`,
    ...(g.error ? [`**Last error**\n> ${g.error.slice(0, 300)}`] : []), ...(draws ? [`**Draws** (digest = entry-list fingerprint, not proof of randomness)\n${draws}`] : []),
    ...(claims.length ? [`**Claims**\n${claims.map((c) => `> <@${c.uid}> · ${c.status}${c.deadline && c.status === 'pending' ? ` · due ${ts(c.deadline)}` : ''}`).slice(0, 10).join('\n')}`] : []),
    ...(recent.length ? [`**Recent activity**\n${recent.slice(-5).map((r) => `> ${ts(r.ts)} · ${r.act}${r.by ? ` · <@${r.by}>` : ''}${r.detail ? ` · ${r.detail.slice(0, 60)}` : ''}`).join('\n')}`] : []),
  ];
  return panel({ title: `Giveaway ${g.id} — ${g.prize.slice(0, 60)}`, badge: STATUS_LABEL[g.status], accent: accentOf(g), ephemeral: true, body, controls: [...(act.components.length ? [act] : []), act2], footer: `${guildName} · ${g.id}` });
}

export type HistFilter = 'all' | 'live' | 'scheduled' | 'done' | 'cancelled';
export const HFILTERS: HistFilter[] = ['all', 'live', 'scheduled', 'done', 'cancelled'];
const HPAGE = 6;
export function historyView(guildName: string, all: Giveaway[], filter: HistFilter, page: number): V2Payload {
  const match = (g: Giveaway) => filter === 'all' ? true : filter === 'live' ? ['active', 'paused', 'starting'].includes(g.status) : filter === 'scheduled' ? ['scheduled', 'draft'].includes(g.status) : filter === 'cancelled' ? g.status === 'cancelled' : ['completed', 'pending_verification', 'ending', 'drawing', 'failed'].includes(g.status);
  const list = all.filter(match).sort((a, b) => b.created - a.created), pages = Math.max(1, Math.ceil(list.length / HPAGE)), p = Math.min(Math.max(0, page), pages - 1), slice = list.slice(p * HPAGE, p * HPAGE + HPAGE);
  const lines = slice.map((g) => `> **${g.prize.slice(0, 50)}** · ${STATUS_LABEL[g.status]} · ${g.count} entries · <#${g.ch}> · \`${g.id}\`${g.status === 'active' ? ` · ends ${ts(g.endAt)}` : g.status === 'scheduled' ? ` · starts ${ts(g.startAt)}` : ''}`).join('\n');
  const tabs = new ActionRowBuilder<ButtonBuilder>().addComponents(...HFILTERS.map((f) => btn(`giveaways:hist:${f}:0`, f[0].toUpperCase() + f.slice(1), f === filter ? ButtonStyle.Primary : ButtonStyle.Secondary)));
  const controls: ActionRowBuilder<any>[] = [tabs, new ActionRowBuilder<ButtonBuilder>().addComponents(btn('giveaways:new', '＋ New giveaway', ButtonStyle.Success))];
  if (slice.length) controls.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaways:inspect`).setPlaceholder('Open a giveaway…').addOptions(slice.map((g) => ({ label: g.prize.slice(0, 90), value: g.id, description: `${STATUS_LABEL[g.status]} · ${g.count} entries · ${g.id}`.slice(0, 100) })))));
  if (pages > 1) controls.push(new ActionRowBuilder<ButtonBuilder>().addComponents(btn(`giveaways:hist:${filter}:${p - 1}`, '◀ Prev').setDisabled(p === 0), btn('giveaways:noop', `Page ${p + 1}/${pages}`).setDisabled(true), btn(`giveaways:hist:${filter}:${p + 1}`, 'Next ▶').setDisabled(p >= pages - 1)));
  const live = all.filter((g) => g.status === 'active' || g.status === 'paused').length, done = all.filter((g) => g.status === 'completed' || g.status === 'pending_verification').length;
  return panel({ title: 'Giveaway history', badge: `${guildName} · ${live} live · ${all.filter((g) => g.status === 'scheduled').length} scheduled · ${done} completed · ${all.length} total`, accent: COLOR.brand, ephemeral: true, body: [lines || '> Nothing here yet. Start one with `/giveaway create`.'], controls, footer: 'Pick a giveaway to manage it' });
}

/** What any member may see under the Details button: the facts of the giveaway, without staff tools. */
export function infoView(g: Giveaway): V2Payload {
  const claim = g.claim.hours ? `Winners must claim within **${g.claim.hours}h**${g.claim.review ? ' and are checked by staff' : ''}.` : 'No claim step: staff contact winners.';
  return panel({
    title: g.prize.slice(0, 80), badge: `${STATUS_LABEL[g.status]} · ${kindOf(g.kind)}`, accent: accentOf(g), ephemeral: true,
    body: [rows([['Host', `<@${g.host}>${tag(g)}`], ['Winners', g.winners], ['Entries', `${g.count}${g.maxEntries ? ` / ${g.maxEntries}` : ''}`], [g.status === 'active' ? 'Ends' : g.status === 'scheduled' ? 'Starts' : 'Ended', ts(g.status === 'scheduled' ? g.startAt : (g.endedAt ?? g.endAt), 'f')]]), claim, ...(g.description ? [g.description] : [])],
    footer: `Giveaway ${g.id}`,
  });
}
