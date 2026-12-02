import { randomUUID } from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
} from 'discord.js';
import { audit } from '../../core/audit.ts';
import { done, gate, refuse } from '../../core/guard.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import type { Store } from '../../storage/store.ts';
import { edit, panel, rows, v2 } from '../../ui/componentsV2.ts';
import { emitLog } from '../logs/index.ts';
import { authorize, staffTier } from '../staff/tiers.ts';
import { ACCENT_PRESETS, bar } from '../../ui/theme.ts';
import { fmtDur, levelOf, parseDurationStrict, saveWallet, wallet } from '../util.ts';
import { COLOR } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

export const MAX_GIVEAWAY_MS = 30 * 86_400_000, MIN_GIVEAWAY_MS = 10_000;
import { bonusFrom, messageCounts, recordMessage, validInvites } from './activity.ts';
import { getGuildPrefix } from '../prefix/index.ts';
/** Optional whole number in [lo, hi]: undefined if not given, { error } if out of range, otherwise null. */
const optNum = (v: unknown, lo: number, hi: number, name: string): { error: string } | null | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? null : { error: `${name} must be a whole number from ${lo} to ${hi}.` };
};
const DURATION_HELP = 'Use a duration with a unit, e.g. `30m`, `2h`, `1d 12h` or `1w` (10 seconds to 30 days).';

export interface Gw {
  gid: string;
  ch: string;
  prize: string;
  host: string;
  end: number;
  startedAt?: number;
  winners: number;
  role?: string;
  excludedRole?: string;
  bypassRole?: string;
  minLevel: number;
  /** Activity requirements. 'all' = every one must be met, 'any' = at least one. */
  reqMode?: 'all' | 'any';
  minInvites?: number;
  minMsgs?: number;
  minWeekMsgs?: number;
  /** One bonus entry per this many valid invites / lifetime messages (capped). */
  bonusInv?: number;
  bonusMsg?: number;
  /** One bonus entry per this many messages in the last 7 days. */
  bonusWeek?: number;
  buttonText?: string;
  minAgeDays?: number;
  minServerDays?: number;
  minCoins?: number;
  entryCost?: number;
  bonusRole?: string;
  bonusN: number;
  maxEntries?: number;
  claimH: number;
  claimCh?: string;
  sponsor?: string;
  description?: string;
  accentColor?: number;
  imageUrl?: string;
  pingRole?: string;
  dmWinner?: boolean;
  paused?: boolean;
  remainingMs?: number;
  endJobId?: string;
  endToken?: string;
  entries: Record<string, number>;
  ended: boolean;
  cancelled?: boolean;
  won: string[];
}

export type PanelFilter = 'all' | 'active' | 'ended' | 'cancelled';


const PAGE = 10;
const PANEL_PAGE = 6;
const txt = (s: string) => new TextDisplayBuilder().setContent(s);
const sep = (divider = true) => new SeparatorBuilder().setDivider(divider).setSpacing(SeparatorSpacingSize.Small);
const btn = (id: string, l: string, s = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(l).setStyle(s);

export function parseAccentColor(raw: unknown): number | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (s in ACCENT_PRESETS) return ACCENT_PRESETS[s];
  const hex = s.replace(/^#|^0x/, '');
  if (/^[0-9a-f]{6}$/.test(hex)) return parseInt(hex, 16);
  return undefined;
}

export function validateImageUrl(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 300 || /[\s<>]/.test(s)) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export function progressBar(current: number, max: number, width = 10): string {
  if (max <= 0) return '';
  const ratio = Math.max(0, Math.min(1, current / max));
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${current}/${max}`;
}

/** Weighted draw without replacement. Excludes prior winners when enough other entrants exist. */
export function drawWinners(
  entries: string[] | Record<string, number>,
  n: number,
  r: () => number = Math.random,
  exclude: string[] = [],
): string[] {
  const base = Array.isArray(entries) ? Object.fromEntries([...new Set(entries)].map((e) => [e, 1])) : { ...entries };
  const exclSet = new Set(exclude);
  const nonExcluded = Object.keys(base).filter((k) => !exclSet.has(k));
  const pool: Record<string, number> =
    exclSet.size && nonExcluded.length >= n
      ? Object.fromEntries(nonExcluded.map((k) => [k, base[k]]))
      : base;

  const out: string[] = [];
  while (out.length < n && Object.keys(pool).length) {
    const ids = Object.keys(pool);
    const total = ids.reduce((s, k) => s + pool[k], 0);
    let x = r() * total;
    let pick = ids[ids.length - 1];
    for (const k of ids) {
      if ((x -= pool[k]) < 0) {
        pick = k;
        break;
      }
    }
    out.push(pick);
    delete pool[pick];
  }
  return out;
}

const count = (g: Gw) => Object.keys(g.entries).length;
const totalWeight = (g: Gw) => Object.values(g.entries).reduce((s, w) => s + w, 0);

export function entryOdds(g: Gw, userId: string): { weight: number; totalWeight: number; pct: number } {
  const weight = g.entries[userId] ?? 0;
  const total = totalWeight(g);
  if (!weight || !total) return { weight, totalWeight: total, pct: 0 };
  const pct = Math.min(100, (1 - Math.pow(Math.max(0, 1 - weight / total), Math.max(1, g.winners))) * 100);
  return { weight, totalWeight: total, pct: Number(pct.toFixed(1)) };
}

export function checkEntryEligibility(
  g: Gw,
  opts: {
    store: Store;
    userId: string;
    createdTimestamp: number;
    joinedTimestamp?: number | null;
    roleIds: Set<string>;
    now?: number;
  },
): { ok: true; weight: number; bypassed: boolean; bonus: string[] } | { ok: false; reason: string; alreadyEntered?: boolean } {
  const now = opts.now ?? Date.now();
  if (g.ended || g.cancelled) return { ok: false, reason: 'This giveaway has ended.' };
  if (g.paused) return { ok: false, reason: 'This giveaway is currently paused by staff.' };
  if (now > g.end) return { ok: false, reason: 'This giveaway has ended.' };
  if (g.entries[opts.userId]) return { ok: false, reason: 'Already entered.', alreadyEntered: true };
  if (g.maxEntries && count(g) >= g.maxEntries) {
    return { ok: false, reason: `This giveaway has reached its cap of **${g.maxEntries}** participants.` };
  }
  if (g.excludedRole && opts.roleIds.has(g.excludedRole)) {
    return { ok: false, reason: `Members with <@&${g.excludedRole}> cannot enter this giveaway.` };
  }

  const bypassed = !!(g.bypassRole && opts.roleIds.has(g.bypassRole));
  const w = wallet(opts.store, g.gid, opts.userId);
  if (!bypassed) {
    if (g.role && !opts.roleIds.has(g.role)) return { ok: false, reason: `You need <@&${g.role}> to enter.` };
    if (g.minAgeDays) {
      const ageDays = (now - opts.createdTimestamp) / 86_400_000;
      if (ageDays < g.minAgeDays) return { ok: false, reason: `Your Discord account must be at least **${g.minAgeDays} day(s)** old.` };
    }
    if (g.minServerDays) {
      const srvDays = opts.joinedTimestamp ? (now - opts.joinedTimestamp) / 86_400_000 : 0;
      if (srvDays < g.minServerDays) return { ok: false, reason: `You must be in this server for at least **${g.minServerDays} day(s)**.` };
    }
    if (g.minLevel && levelOf(w.xp) < g.minLevel) {
      return { ok: false, reason: `You need **Level ${g.minLevel}+** (you are Level ${levelOf(w.xp)}).` };
    }
    if (g.minCoins && w.coins < g.minCoins) {
      return { ok: false, reason: `You need at least **${g.minCoins.toLocaleString()} coins** in your wallet to enter.` };
    }
  }
  if (g.entryCost && w.coins < g.entryCost) {
    return { ok: false, reason: `Entry costs **${g.entryCost.toLocaleString()} coins** (you have ${w.coins.toLocaleString()}).` };
  }

  const reqs: { ok: boolean; line: string }[] = [];
  const inv = validInvites(opts.store.get<any>('invstats', g.gid)?.[opts.userId]), act = messageCounts(opts.store, g.gid, opts.userId, now);
  if (g.minInvites) reqs.push({ ok: inv >= g.minInvites, line: `${g.minInvites} valid invites (you have ${inv})` });
  if (g.minMsgs) reqs.push({ ok: act.total >= g.minMsgs, line: `${g.minMsgs} total messages (you have ${act.total})` });
  if (g.minWeekMsgs) reqs.push({ ok: act.week >= g.minWeekMsgs, line: `${g.minWeekMsgs} messages in the last 7 days (you have ${act.week})` });
  if (reqs.length && !bypassed) {
    const met = reqs.filter((r) => r.ok).length, pass = g.reqMode === 'any' ? met > 0 : met === reqs.length;
    if (!pass) {
      const head = g.reqMode === 'any' ? 'Meet at least one of these:' : 'You still need:';
      return { ok: false, reason: `**Requirements not met.** ${head}\n${reqs.map((r) => `> ${r.ok ? '✅' : '❌'} ${r.line}`).join('\n')}` };
    }
  }

  const roleBonus = g.bonusRole && opts.roleIds.has(g.bonusRole) ? g.bonusN : 0;
  const extra = bonusFrom(inv, act.total, act.week, { invites: g.bonusInv, messages: g.bonusMsg, week: g.bonusWeek });
  const weight = 1 + roleBonus + extra.n;
  return { ok: true, weight, bypassed, bonus: extra.lines };
}

function requirementLines(g: Gw): string[] {
  const lines: string[] = [];
  if (g.role) lines.push(`> **Required Role:** <@&${g.role}>`);
  if (g.bypassRole) lines.push(`> **Bypass Role:** <@&${g.bypassRole}>`);
  if (g.excludedRole) lines.push(`> **Excluded Role:** <@&${g.excludedRole}>`);
  const thresholds = [
    g.minLevel ? `Level **${g.minLevel}+**` : '',
    g.minAgeDays ? `Account **${g.minAgeDays}d+**` : '',
    g.minServerDays ? `Server **${g.minServerDays}d+**` : '',
    g.minCoins ? `Min **${g.minCoins.toLocaleString()} coins**` : '',
  ].filter(Boolean);
  if (thresholds.length) lines.push(`> **Eligibility:** ${thresholds.join(' · ')}`);
  if (g.minInvites) lines.push(`> **Invites:** ${g.minInvites}+ valid`);
  if (g.minMsgs) lines.push(`> **Messages:** ${g.minMsgs}+ total`);
  if (g.minWeekMsgs) lines.push(`> **Weekly:** ${g.minWeekMsgs}+ in the last 7 days`);
  if (g.minInvites || g.minMsgs || g.minWeekMsgs) lines.push(`> **Mode:** ${g.reqMode === 'any' ? 'any one' : 'all'} of the above`);
  if (g.entryCost) lines.push(`> **Ticket Price:** 🪙 **${g.entryCost.toLocaleString()} coins** (refunded if cancelled/left)`);
  if (g.bonusRole) lines.push(`> **Bonus Weight:** <@&${g.bonusRole}> receives **+${g.bonusN}** extra tickets`);
  if (g.maxEntries) lines.push(`> **Entry Cap:** \`${progressBar(count(g), g.maxEntries)}\``);
  if (g.claimH) lines.push(`> **Claim Window:** Within **${g.claimH}h**${g.claimCh ? ` in <#${g.claimCh}>` : ''}`);
  return lines;
}

/** Live Components V2 giveaway card with status header, structured requirements, optional banner, and interactive controls. */
/** Compact giveaway card: header, details, requirements, buttons, footer with the ID. Colours are Eclipse violet and obsidian black. */
export function card(g: Gw, id?: string) {
  const accent = g.cancelled ? COLOR.danger : g.ended ? COLOR.neutral : g.paused ? COLOR.warn : (g.accentColor ?? COLOR.brand);
  const c = new ContainerBuilder().setAccentColor(accent);
  const full = !!(g.maxEntries && count(g) >= g.maxEntries);
  const status = g.cancelled ? '-# 🚫 **CANCELLED**'
    : g.ended ? '-# 🏁 **ENDED**'
    : g.paused ? `-# ⏸️ **PAUSED** · ${fmtDur(g.remainingMs ?? Math.max(1000, g.end - Date.now()))} left`
    : full ? `-# 🔒 **FULL** · ${count(g)}/${g.maxEntries}`
    : `-# 🟢 **LIVE**${g.maxEntries ? ` · ${count(g)}/${g.maxEntries} spots` : ''}`;
  const head = `${status}\n## ${EM.community.giveaway} ECLIPSE GIVEAWAY${g.description ? `\n> ${g.description.slice(0, 300)}` : ''}`;
  const endSec = Math.floor(g.end / 1000);
  const enterBtn = g.ended || g.cancelled ? null
    : g.paused ? btn('giveaways:enter', `⏸️ Paused · ${count(g)}`, ButtonStyle.Secondary).setDisabled(true)
    : full ? btn('giveaways:enter', `🔒 Full · ${count(g)}`, ButtonStyle.Secondary).setDisabled(true)
    : btn('giveaways:enter', `${g.buttonText || '🎉 Enter Giveaway'} · ${count(g)}`, ButtonStyle.Success);
  if (enterBtn) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(txt(head)).setButtonAccessory(enterBtn));
  else c.addTextDisplayComponents(txt(head));

  const entries = `${count(g)}${totalWeight(g) !== count(g) ? ` (${totalWeight(g)} tickets)` : ''}${g.maxEntries ? ` of ${g.maxEntries}` : ''}`;
  const details: string[] = [`**Prize** · ${g.prize}`];
  if (g.cancelled) details.push(`**Entries** · ${entries}`, `**Hosted by** · <@${g.host}>`);
  else if (g.ended) {
    details.push(`**Winner${g.winners === 1 ? '' : 's'}** · ${g.won.map((w) => `<@${w}>`).join(', ') || 'No valid entries'}`, `**Entries** · ${entries}`, `**Hosted by** · <@${g.host}>`);
    if (g.claimH && g.won.length) details.push(`**Claim** · within ${g.claimH}h${g.claimCh ? ` in <#${g.claimCh}>` : ' by messaging the host'}`);
  } else {
    details.push(`**Winners** · ${g.winners}`, `**${g.paused ? 'Time left' : 'Ends'}** · ${g.paused ? fmtDur(g.remainingMs ?? 60_000) : `<t:${endSec}:R>`}`,
      `**Entries** · ${entries}`, `**Hosted by** · <@${g.host}>${g.sponsor ? ` · **Sponsor** ${g.sponsor.slice(0, 60)}` : ''}`);
  }
  c.addSeparatorComponents(sep()).addTextDisplayComponents(txt(details.join('\n')));

  if (!g.ended && !g.cancelled) {
    const reqBlock = requirementLines(g);
    if (reqBlock.length) c.addSeparatorComponents(sep(false)).addTextDisplayComponents(txt(`**Requirements**\n${reqBlock.join('\n')}`));
  }
  if (g.imageUrl) {
    c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(g.imageUrl).setDescription(g.prize.slice(0, 120))));
  }
  const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
    btn('giveaways:pp:0', `👥 Participants (${count(g)})`),
    ...(g.ended || g.cancelled
      ? [btn('giveaways:rules', '📋 Summary & Rules')]
      : [btn('giveaways:odds', '🎲 My Odds & Entry', ButtonStyle.Primary), btn('giveaways:rules', '📋 Rules & Info')]),
  );
  c.addSeparatorComponents(sep()).addActionRowComponents(controls);
  c.addTextDisplayComponents(txt(`-# ${EM.system.eclipse} Powered by ECLIPSE${id ? ` · Giveaway ID: \`${id}\`` : ''}`));
  return v2(c);
}

const participants = (mid: string, g: Gw, page: number) => {
  const ids = Object.keys(g.entries).sort((a, b) => (g.entries[b] ?? 0) - (g.entries[a] ?? 0));
  const pages = Math.max(1, Math.ceil(ids.length / PAGE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const c = new ContainerBuilder()
    .setAccentColor(g.accentColor ?? COLOR.brand)
    .addTextDisplayComponents(
      txt(
        `## 👥 Participants (${ids.length} · ${totalWeight(g)} tickets)\n${
          ids
            .slice(p * PAGE, p * PAGE + PAGE)
            .map((u, k) => {
              const odds = entryOdds(g, u);
              return `${p * PAGE + k + 1}. <@${u}>${g.entries[u] > 1 ? ` · **×${g.entries[u]}**` : ''} (${odds.pct}%)`;
            })
            .join('\n') || '> Nobody yet.'
        }\n-# Page ${p + 1}/${pages}`,
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        btn(`giveaways:pg:${p - 1}:${mid}`, '◀').setDisabled(p === 0),
        btn(`giveaways:pg:${p + 1}:${mid}`, '▶').setDisabled(p >= pages - 1),
      ),
    );
  return v2(c, [], true);
};

/** A giveaway from its message ID or link; with nothing given, the newest one that fits (`active`, or `ended` for rerolls). */
export function resolveGwId(store: Store, gid: string, raw: unknown, want: 'active' | 'ended' | 'any' = 'active'): string | null {
  const ids = String(raw ?? '').match(/\d{15,22}/g); if (ids) return ids[ids.length - 1]; // a link ends with the message ID
  const fit = guildGiveaways(store, gid).filter(({ gw }) => (want === 'active' ? !gw.ended && !gw.cancelled : want === 'ended' ? gw.ended && !gw.cancelled : true));
  return fit.sort((a, b) => (b.gw.startedAt ?? b.gw.end) - (a.gw.startedAt ?? a.gw.end))[0]?.id ?? null;
}
export function guildGiveaways(store: Store, gid: string): { id: string; gw: Gw }[] {
  return store
    .entries<Gw>('giveaway')
    .filter(([, g]) => g.gid === gid)
    .map(([id, gw]) => ({ id, gw }))
    .sort((a, b) => Number(a.gw.ended) - Number(b.gw.ended) || Number(!!a.gw.paused) - Number(!!b.gw.paused) || b.gw.end - a.gw.end);
}

export function renderGiveawayPanel(
  store: Store,
  guild: Guild,
  ephemeral = true,
  filter: PanelFilter = 'all',
  page = 0,
) {
  const all = guildGiveaways(store, guild.id);
  const active = all.filter((x) => !x.gw.ended && !x.gw.cancelled && !x.gw.paused);
  const paused = all.filter((x) => !x.gw.ended && !x.gw.cancelled && !!x.gw.paused);
  const ended = all.filter((x) => x.gw.ended && !x.gw.cancelled);
  const cancelled = all.filter((x) => !!x.gw.cancelled);

  const filtered =
    filter === 'active'
      ? all.filter((x) => !x.gw.ended && !x.gw.cancelled)
      : filter === 'ended'
        ? ended
        : filter === 'cancelled'
          ? cancelled
          : all;

  const pages = Math.max(1, Math.ceil(filtered.length / PANEL_PAGE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = filtered.slice(p * PANEL_PAGE, p * PANEL_PAGE + PANEL_PAGE);

  const lines = slice
    .map(({ id, gw }) => {
      const tag = gw.cancelled
        ? '🚫 Cancelled'
        : gw.ended
          ? `🏆 ${gw.won.length} winner(s)`
          : gw.paused
            ? `⏸️ Paused (${fmtDur(gw.remainingMs ?? 60_000)})`
            : `✨ <t:${Math.floor(gw.end / 1000)}:R>`;
      const cap = gw.maxEntries ? `/${gw.maxEntries}` : '';
      return `> **${gw.prize.slice(0, 50)}** · ${tag} · ${count(gw)}${cap} entries · <#${gw.ch}> · \`${id}\``;
    })
    .join('\n');

  const activeEntries = active.reduce((s, x) => s + count(x.gw), 0) + paused.reduce((s, x) => s + count(x.gw), 0);

  const filterRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    btn(`giveaways:pf:all:0`, `All (${all.length})`, filter === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    btn(`giveaways:pf:active:0`, `Live (${active.length + paused.length})`, filter === 'active' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    btn(`giveaways:pf:ended:0`, `Ended (${ended.length})`, filter === 'ended' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    btn('giveaways:openmodal', '+ Quick Create', ButtonStyle.Success),
    btn(`giveaways:pf:${filter}:${p}`, 'Refresh', ButtonStyle.Secondary),
  );

  const controls: ActionRowBuilder<any>[] = [filterRow];

  if (slice.length) {
    controls.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`giveaways:inspect:${filter}:${p}`)
          .setPlaceholder('Inspect or manage a giveaway…')
          .addOptions(
            slice.map(({ id, gw }) => ({
              label: gw.prize.slice(0, 90),
              value: id,
              description: `${gw.cancelled ? 'Cancelled' : gw.ended ? 'Ended' : gw.paused ? 'Paused' : 'Live'} · ${count(gw)} entries · ID ${id}`.slice(0, 100),
            })),
          ),
      ),
    );
  }

  if (pages > 1) {
    controls.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        btn(`giveaways:pf:${filter}:${p - 1}`, '◀ Prev').setDisabled(p === 0),
        btn(`giveaways:noop`, `Page ${p + 1}/${pages}`).setDisabled(true),
        btn(`giveaways:pf:${filter}:${p + 1}`, 'Next ▶').setDisabled(p >= pages - 1),
      ),
    );
  }

  return panel({
    title: 'Giveaways Control Panel',
    badge: `${guild.name} · ${active.length} Live · ${paused.length} Paused · ${all.length} Total`,
    accent: active.length ? 0xf59e0b : COLOR.brand,
    icon: 'shield',
    ephemeral,
    body: [
      rows([
        ['Live / Paused', `${active.length} live · ${paused.length} paused`],
        ['Active Entrants', activeEntries],
        ['Ended / Cancelled', `${ended.length} ended · ${cancelled.length} cancelled`],
      ]),
      `**${filter === 'all' ? 'All Giveaways' : filter === 'active' ? 'Live & Paused Giveaways' : 'Ended Giveaways'} (Page ${p + 1}/${pages})**\n${
        lines || '> No giveaways match this filter. Click **+ Quick Create** or run `/giveaway start`.'
      }`,
    ],
    controls,
    footer: 'Select a giveaway above to pause, edit, end, reroll or cancel · Prefix: e.giveaway start "<prize>" <duration>',
  });
}

export function renderGiveawayInfo(
  guild: Guild,
  id: string,
  g: Gw,
  ephemeral = true,
  backFilter: PanelFilter = 'all',
) {
  const status = g.cancelled ? '🚫 Cancelled' : g.ended ? '🏆 Ended' : g.paused ? '⏸️ Paused' : '✨ Live';
  const topEntrants = Object.entries(g.entries)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([uid, w], idx) => `${idx + 1}. <@${uid}> (×${w} · ${entryOdds(g, uid).pct}%)`)
    .join('\n');

  const reqs = requirementLines(g).join('\n') || '> Open to all server members';
  const timing = g.paused
    ? `${fmtDur(g.remainingMs ?? 60_000)} left (Paused)`
    : g.ended
      ? `Ended <t:${Math.floor(g.end / 1000)}:R>`
      : `<t:${Math.floor(g.end / 1000)}:R> (<t:${Math.floor(g.end / 1000)}:F>)`;

  const actionRow = new ActionRowBuilder<ButtonBuilder>();
  if (!g.ended && !g.cancelled) {
    actionRow.addComponents(
      btn(`giveaways:act:pause:${id}`, g.paused ? '▶ Resume' : '⏸ Pause', ButtonStyle.Secondary),
      btn(`giveaways:act:edit:${id}`, '✏️ Edit', ButtonStyle.Primary),
      btn(`giveaways:act:end:${id}`, '🏁 End Now', ButtonStyle.Success),
      btn(`giveaways:act:cancel:${id}`, '🚫 Cancel', ButtonStyle.Danger),
    );
  } else if (g.ended && !g.cancelled) {
    actionRow.addComponents(
      btn(`giveaways:act:reroll:${id}`, '🔁 Reroll Winner', ButtonStyle.Primary),
    );
  }
  actionRow.addComponents(btn(`giveaways:act:refresh:${id}`, 'Refresh', ButtonStyle.Secondary));

  const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    btn(`giveaways:pf:${backFilter}:0`, '◀ Back to Panel', ButtonStyle.Secondary),
  );

  return panel({
    title: `Giveaway Inspector — ${g.prize.slice(0, 60)}`,
    badge: `${status} · Message ID \`${id}\``,
    accent: g.cancelled ? 0xef4444 : g.paused ? 0xf59e0b : g.ended ? COLOR.neutral : (g.accentColor ?? 0xf59e0b),
    icon: 'shield',
    ephemeral,
    body: [
      rows([
        ['Status', status],
        ['Channel', `<#${g.ch}> · [Jump to Message](https://discord.com/channels/${guild.id}/${g.ch}/${id})`],
        ['Host / Sponsor', `<@${g.host}>${g.sponsor ? ` · ${g.sponsor}` : ''}`],
        ['Winners', g.ended ? `${g.won.map((w) => `<@${w}>`).join(', ') || 'None'} (${g.won.length}/${g.winners})` : g.winners],
        ['Timing', timing],
        ['Entries', `${count(g)}${g.maxEntries ? `/${g.maxEntries}` : ''} (${totalWeight(g)} tickets)`],
      ]),
      `**Requirements & Perks**\n${reqs}`,
      `**Top Weighted Entrants**\n${topEntrants || '> No entrants yet.'}`,
    ],
    controls: [actionRow, navRow],
    footer: `Guild ${guild.name} · Giveaway ${id}`,
  });
}

function scheduleEnd(d: Pick<Deps, 'store'>, id: string, g: Gw) {
  if (g.endJobId) d.store.del('jobs', g.endJobId);
  const token = randomUUID();
  g.endToken = token;
  g.endJobId = schedule(d as Deps, {
    at: g.end,
    kind: 'gwend',
    module: 'giveaways',
    guildId: g.gid,
    data: { id, token },
  });
}

function cancelEndJob(d: Pick<Deps, 'store'>, g: Gw) {
  if (g.endJobId) {
    d.store.del('jobs', g.endJobId);
    g.endJobId = undefined;
  }
  g.endToken = randomUUID();
}

function refundAllEntries(store: Store, g: Gw) {
  if (!g.entryCost || g.entryCost <= 0) return;
  for (const uid of Object.keys(g.entries)) {
    const w = wallet(store, g.gid, uid);
    w.coins += g.entryCost;
    saveWallet(store, g.gid, uid, w);
  }
}

export async function createAndLaunchGiveaway(
  d: Pick<Deps, 'client' | 'store'>,
  guild: Guild,
  targetCh: any,
  g: Gw,
): Promise<{ id: string }> {
  const msg = await targetCh.send(card(g));
  await msg.edit(edit(card(g, msg.id))).catch(() => {});
  if (g.pingRole) {
    await targetCh
      .send({
        content: `📣 <@&${g.pingRole}> New giveaway started: **${g.prize}**!`,
        allowedMentions: { roles: [g.pingRole] },
      })
      .catch(() => {});
  }
  scheduleEnd(d, msg.id, g);
  d.store.set('giveaway', msg.id, g);
  void emitLog(
    d,
    guild,
    'members',
    `${EM.community.giveaway} Giveaway Started`,
    [
      ['Prize', g.prize],
      ['Host', `<@${g.host}>`],
      ['Channel', `<#${targetCh.id}>`],
      ['Duration', fmtDur(Math.max(10_000, g.end - Date.now()))],
      ['Winners', g.winners],
    ],
    g.accentColor ?? 0x10b981,
  );
  return { id: msg.id };
}

/** Re-checks every entrant when a giveaway ends. People who left, or who no longer meet a requirement, are dropped before the draw. */
export async function revalidateEntries(d: Pick<Deps, 'client' | 'store'>, g: Gw): Promise<{ kept: Record<string, number>; dropped: string[] }> {
  const guild = d.client.guilds.cache.get(g.gid), kept: Record<string, number> = {}, dropped: string[] = [];
  // a probe with no entries, no end time and no entry cost, so only the requirements are tested
  const probe = { ...g, entries: {}, end: Number.POSITIVE_INFINITY, ended: false, paused: false, cancelled: false, entryCost: undefined } as Gw;
  for (const [uid, weight] of Object.entries(g.entries)) {
    const m = await guild?.members.fetch(uid).catch(() => null); // shortcut: one fetch per entrant at draw time; batch if giveaways get very large
    if (!m) { dropped.push(uid); continue; }
    const r = checkEntryEligibility(probe, { store: d.store, userId: uid, createdTimestamp: m.user.createdTimestamp, joinedTimestamp: m.joinedTimestamp, roleIds: new Set(m.roles.cache.keys()) });
    (r.ok ? (kept[uid] = weight) : dropped.push(uid));
  }
  return { kept, dropped };
}

export async function finish(d: Pick<Deps, 'client' | 'store'>, id: string, gid?: string, reroll = false, n?: number) {
  const g = d.store.get<Gw>('giveaway', id);
  if (!g || (gid && g.gid !== gid) || (!reroll && g.ended) || g.cancelled) return null;
  if (reroll && !g.ended) return null;
  cancelEndJob(d, g);
  const prevWinners = reroll ? g.won : [];
  g.ended = true;
  g.paused = false;
  g.remainingMs = undefined;
  const { kept, dropped } = await revalidateEntries(d, g);
  g.won = drawWinners(kept, n ?? g.winners, Math.random, prevWinners);
  if (dropped.length) audit(d.store, d.client, { guildId: g.gid, userId: d.client.user?.id ?? 'bot', feature: 'giveaway.revalidate', phase: 'ok', detail: `${id}: ${dropped.length} entrant(s) dropped (left or no longer eligible)` });
  d.store.set('giveaway', id, g);
  const ch: any = d.client.channels.cache.get(g.ch);
  const msg = await ch?.messages.fetch(id).catch(() => null);
  await msg?.edit(edit(card(g, id))).catch(() => {});
  const jumpUrl = `https://discord.com/channels/${g.gid}/${g.ch}/${id}`;
  const claim =
    g.claimH && g.won.length
      ? `\n🎫 Claim your prize within **${g.claimH}h**${g.claimCh ? ` in <#${g.claimCh}>` : ' by contacting the host'}.`
      : '';
  await ch
    ?.send({
      content: g.won.length
        ? `${reroll ? '🔁 Reroll: ' : '🏆 '}${g.won.map((w) => `<@${w}>`).join(', ')} won **${g.prize}**!${claim}`
        : `No valid entries for **${g.prize}**.`,
      allowedMentions: { users: g.won },
    })
    .catch(() => {});

  const guild = d.client.guilds.cache.get(g.gid);
  if (g.dmWinner !== false && g.won.length) {
    for (const wid of g.won) {
      const user = await d.client.users.fetch(wid).catch(() => null);
      if (user) {
        await user
          .send(
            `🏆 Congratulations! You won **${g.prize}** in **${guild?.name ?? 'the server'}**!\n${
              g.claimH ? `🎫 Claim within **${g.claimH}h**${g.claimCh ? ` in <#${g.claimCh}>` : ' by messaging the host'}.\n` : ''
            }🔗 Giveaway: ${jumpUrl}`,
          )
          .catch(() => {});
      }
    }
  }

  if (g.claimH && g.won.length) {
    schedule(d as Deps, { at: Date.now() + g.claimH * 3600_000, kind: 'gwclaim', module: 'giveaways', guildId: g.gid, data: { id } });
  }
  if (guild) {
    void emitLog(
      d,
      guild,
      'members',
      reroll ? '🔁 Giveaway Rerolled' : '🏆 Giveaway Ended',
      [
        ['Prize', g.prize],
        ['Channel', `<#${g.ch}>`],
        ['Entries', count(g)],
        ['Winners', g.won.map((w) => `<@${w}>`).join(', ') || 'None'],
      ],
      0xf59e0b,
    );
  }
  return g;
}

export async function setGiveawayPaused(
  d: Pick<Deps, 'client' | 'store'>,
  id: string,
  gid: string,
  paused?: boolean,
): Promise<{ ok: true; g: Gw } | { ok: false; err: string }> {
  const g = d.store.get<Gw>('giveaway', id);
  if (!g || g.gid !== gid) return { ok: false, err: 'Giveaway not found.' };
  if (g.ended || g.cancelled) return { ok: false, err: 'That giveaway has already ended or been cancelled.' };

  const target = paused ?? !g.paused;
  if (target === !!g.paused) return { ok: false, err: target ? 'Giveaway is already paused.' : 'Giveaway is already running.' };

  if (target) {
    g.remainingMs = Math.max(10_000, g.end - Date.now());
    g.paused = true;
    cancelEndJob(d, g);
  } else {
    const rem = Math.max(10_000, g.remainingMs ?? 60_000);
    g.paused = false;
    g.remainingMs = undefined;
    g.end = Date.now() + rem;
    scheduleEnd(d, id, g);
  }

  d.store.set('giveaway', id, g);
  const ch: any = d.client.channels.cache.get(g.ch);
  const msg = await ch?.messages.fetch(id).catch(() => null);
  await msg?.edit(edit(card(g, id))).catch(() => {});
  return { ok: true, g };
}

export async function editGiveaway(
  d: Pick<Deps, 'client' | 'store'>,
  id: string,
  gid: string,
  patch: {
    prize?: string;
    addTime?: string;
    duration?: string;
    winners?: number;
    description?: string;
    sponsor?: string;
    maxEntries?: number;
    claimHours?: number;
    accentColor?: string;
  },
): Promise<{ ok: true; g: Gw } | { ok: false; err: string }> {
  const g = d.store.get<Gw>('giveaway', id);
  if (!g || g.gid !== gid) return { ok: false, err: 'Giveaway not found.' };
  if (g.ended || g.cancelled) return { ok: false, err: 'Cannot edit an ended or cancelled giveaway.' };

  if (patch.prize !== undefined) g.prize = String(patch.prize).slice(0, 200);
  if (patch.winners !== undefined) g.winners = Math.min(20, Math.max(1, Number(patch.winners)));
  if (patch.description !== undefined) g.description = String(patch.description).slice(0, 300) || undefined;
  if (patch.sponsor !== undefined) g.sponsor = String(patch.sponsor).slice(0, 80) || undefined;
  if (patch.maxEntries !== undefined) g.maxEntries = patch.maxEntries > 0 ? Math.min(100_000, Number(patch.maxEntries)) : undefined;
  if (patch.claimHours !== undefined) g.claimH = Math.min(168, Math.max(0, Number(patch.claimHours)));
  if (patch.accentColor !== undefined) {
    const parsed = parseAccentColor(patch.accentColor);
    if (!parsed) return { ok: false, err: 'Invalid color. Use hex `#ff6b6b` or a preset (`gold`, `purple`, `emerald`, `crimson`, `cyan`, `indigo`, `rose`, `amber`).' };
    g.accentColor = parsed;
  }

  if (patch.duration) {
    const durMs = parseDurationStrict(patch.duration);
    if (!durMs || durMs < MIN_GIVEAWAY_MS) return { ok: false, err: `Invalid duration. ${DURATION_HELP}` };
    const capped = Math.min(MAX_GIVEAWAY_MS, durMs);
    if (g.paused) g.remainingMs = capped;
    else {
      g.end = Date.now() + capped;
      scheduleEnd(d, id, g);
    }
  } else if (patch.addTime) {
    const addMs = parseDurationStrict(patch.addTime);
    if (!addMs) return { ok: false, err: `Invalid extra time. ${DURATION_HELP}` };
    const extraMs = Math.min(MAX_GIVEAWAY_MS, addMs);
    if (g.paused) g.remainingMs = Math.min(30 * 86_400_000, (g.remainingMs ?? 60_000) + extraMs);
    else {
      g.end = Math.min(Date.now() + 30 * 86_400_000, g.end + extraMs);
      scheduleEnd(d, id, g);
    }
  }

  d.store.set('giveaway', id, g);
  const ch: any = d.client.channels.cache.get(g.ch);
  const msg = await ch?.messages.fetch(id).catch(() => null);
  await msg?.edit(edit(card(g, id))).catch(() => {});
  return { ok: true, g };
}

function isGiveawayStaff(d: Deps, i: any): boolean {
  const guild = i.guild as Guild | null;
  if (!guild || !i.member) return false;
  return authorize(
    { perms: PermissionFlagsBits.ManageGuild, grant: 2 },
    staffTier(d.store, guild, i.member),
    Boolean(i.member.permissions?.has?.(PermissionFlagsBits.ManageGuild)),
  );
}

const NO_GW = '⚠️ No matching giveaway found. Paste its message link or ID, or start one with `/giveaway start`.';
export const H: Record<string, Handler> = {
  async 'giveaway.start'(c) {
    const req = optNum(c.a.min_invites, 1, 1000, 'min_invites') ?? optNum(c.a.min_messages, 1, 10_000_000, 'min_messages') ?? optNum(c.a.min_weekly_messages, 1, 1_000_000, 'min_weekly_messages');
    const bonus = optNum(c.a.bonus_invites, 1, 1000, 'bonus_invites') ?? optNum(c.a.bonus_messages, 1, 10_000_000, 'bonus_messages') ?? optNum(c.a.bonus_weekly_messages, 1, 1_000_000, 'bonus_weekly_messages');
    if (req && 'error' in req) return `⚠️ ${req.error}`;
    if (bonus && 'error' in bonus) return `⚠️ ${bonus.error}`;
    if (c.a.require && !['all', 'any'].includes(String(c.a.require))) return '⚠️ require must be `all` or `any`.';
    if (c.a.button_text && String(c.a.button_text).length > 40) return '⚠️ button_text must be 40 characters or fewer.';
    const durMs = parseDurationStrict(c.a.duration);
    if (!durMs || durMs < MIN_GIVEAWAY_MS) return `⚠️ Invalid duration. ${DURATION_HELP}`;
    const cappedMs = Math.min(MAX_GIVEAWAY_MS, durMs);
    const targetCh: any = c.a.channel ?? c.channel;
    if (!targetCh?.isSendable?.()) return '⚠️ Cannot send messages in that giveaway channel.';

    const parsedColor = c.a.accent_color ? parseAccentColor(c.a.accent_color) : undefined;
    if (c.a.accent_color && !parsedColor) {
      return '⚠️ Invalid `accent_color`. Use hex (`#ff6b6b`) or preset (`gold`, `purple`, `emerald`, `crimson`, `cyan`, `indigo`, `rose`, `amber`).';
    }
    const imageUrl = c.a.image_url ? validateImageUrl(c.a.image_url) : undefined;
    if (c.a.image_url && !imageUrl) {
      return '⚠️ Invalid `image_url`. Provide a direct `https://` image URL.';
    }

    const g: Gw = {
      gid: c.guild.id,
      ch: targetCh.id,
      prize: String(c.a.prize).slice(0, 200),
      host: c.a.host?.id ?? c.actor.id,
      startedAt: Date.now(),
      end: Date.now() + cappedMs,
      winners: Math.min(20, Math.max(1, Number(c.a.winners ?? 1))),
      role: c.a.role?.id,
      excludedRole: c.a.excluded_role?.id,
      bypassRole: c.a.bypass_role?.id,
      minLevel: Math.max(0, Number(c.a.min_level ?? 0)),
      reqMode: c.a.require === 'any' ? 'any' : 'all',
      minInvites: c.a.min_invites ? Number(c.a.min_invites) : undefined,
      minMsgs: c.a.min_messages ? Number(c.a.min_messages) : undefined,
      minWeekMsgs: c.a.min_weekly_messages ? Number(c.a.min_weekly_messages) : undefined,
      bonusInv: c.a.bonus_invites ? Number(c.a.bonus_invites) : undefined,
      bonusMsg: c.a.bonus_messages ? Number(c.a.bonus_messages) : undefined,
      bonusWeek: c.a.bonus_weekly_messages ? Number(c.a.bonus_weekly_messages) : undefined,
      buttonText: c.a.button_text ? String(c.a.button_text).trim().slice(0, 40) : undefined,
      minAgeDays: c.a.min_age_days ? Math.max(0, Number(c.a.min_age_days)) : undefined,
      minServerDays: c.a.min_server_days ? Math.max(0, Number(c.a.min_server_days)) : undefined,
      bonusRole: c.a.bonus_role?.id,
      bonusN: Math.min(10, Math.max(1, Number(c.a.bonus_entries ?? 1))),
      maxEntries: c.a.max_entries ? Math.min(100_000, Math.max(1, Number(c.a.max_entries))) : undefined,
      claimH: Math.min(168, Math.max(0, Number(c.a.claim_hours ?? 0))),
      claimCh: c.a.claim_channel?.id,
      sponsor: c.a.sponsor ? String(c.a.sponsor).slice(0, 80) : undefined,
      description: c.a.description ? String(c.a.description).slice(0, 300) : undefined,
      accentColor: parsedColor,
      imageUrl,
      pingRole: c.a.ping_role?.id,
      dmWinner: c.a.dm_winner === undefined ? true : Boolean(c.a.dm_winner),
      entries: {},
      ended: false,
      won: [],
    };

    const { id } = await createAndLaunchGiveaway(c, c.guild, targetCh, g);
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'giveaway.start', phase: 'ok', detail: `${g.prize} (${fmtDur(cappedMs)}) in #${targetCh.id}` });
    return { content: `🎉 Giveaway started in ${targetCh} (\`${id}\`).`, flags: MessageFlags.Ephemeral };
  },

  async 'giveaway.edit'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'active'); if (!id) return NO_GW;
    const res = await editGiveaway(c, id, c.guild.id, {
      prize: c.a.prize,
      addTime: c.a.add_time,
      duration: c.a.duration,
      winners: c.a.winners,
      description: c.a.description,
      sponsor: c.a.sponsor,
      maxEntries: c.a.max_entries,
      claimHours: c.a.claim_hours,
      accentColor: c.a.accent_color,
    });
    if (!res.ok) return `⚠️ ${res.err}`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'giveaway.edit', phase: 'ok', detail: `${id}: ${res.g.prize}` });
    return `✏️ Updated giveaway **${res.g.prize}** (\`${id}\`).`;
  },

  async 'giveaway.pause'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'active'); if (!id) return NO_GW;
    const res = await setGiveawayPaused(c, id, c.guild.id, c.a.paused);
    if (!res.ok) return `⚠️ ${res.err}`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'giveaway.pause', phase: 'ok', detail: `${id}: paused=${res.g.paused}` });
    return res.g.paused
      ? `⏸️ Paused **${res.g.prize}** with **${fmtDur(res.g.remainingMs ?? 60_000)}** remaining.`
      : `▶ Resumed **${res.g.prize}** — ends <t:${Math.floor(res.g.end / 1000)}:R>.`;
  },

  async 'giveaway.end'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'active'), g = id ? await finish(c, id, c.guild.id) : null;
    return g ? `✅ Ended **${g.prize}**: ${g.won.length ? g.won.map((w) => `<@${w}>`).join(', ') : 'no valid entries'}.` : NO_GW;
  },

  async 'giveaway.reroll'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'ended'), g = id ? await finish(c, id, c.guild.id, true, Number(c.a.winners ?? 1)) : null;
    return g ? `🔁 Rerolled **${g.prize}**: ${g.won.map((w) => `<@${w}>`).join(', ') || 'no valid entries'}.` : '⚠️ No ended giveaway found to reroll. Paste its message link or ID.';
  },

  async 'giveaway.cancel'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'active'); if (!id) return NO_GW;
    const g = c.store.get<Gw>('giveaway', id);
    if (!g || g.gid !== c.guild.id) return 'Giveaway not found.';
    if (g.ended || g.cancelled) return 'That giveaway has already ended or been cancelled.';
    cancelEndJob(c, g);
    refundAllEntries(c.store, g);
    g.ended = true;
    g.cancelled = true;
    g.paused = false;
    c.store.set('giveaway', id, g);
    const ch: any = c.client.channels.cache.get(g.ch);
    const msg = await ch?.messages.fetch(id).catch(() => null);
    await msg?.edit(edit(card(g, id))).catch(() => {});
    await ch?.send({ content: `🚫 Giveaway for **${g.prize}** was cancelled by <@${c.actor.id}>.`, allowedMentions: { parse: [] } }).catch(() => {});
    void emitLog(c, c.guild, 'members', '🚫 Giveaway Cancelled', [
      ['Prize', g.prize],
      ['Staff Actor', `${c.actor.user.tag} (<@${c.actor.id}>)`],
      ['Channel', `<#${g.ch}>`],
    ], 0xef4444);
    return `🚫 Cancelled giveaway **${g.prize}**${g.entryCost ? ` (refunded 🪙 ${g.entryCost.toLocaleString()} coins per entrant)` : ''}.`;
  },

  async 'giveaway.info'(c) {
    const id = resolveGwId(c.store, c.guild.id, c.a.message_id, 'any'); if (!id) return NO_GW;
    const g = c.store.get<Gw>('giveaway', id);
    if (!g || g.gid !== c.guild.id) return 'Giveaway not found.';
    return renderGiveawayInfo(c.guild, id, g, true);
  },

  async 'giveaway.list'(c) {
    return renderGiveawayPanel(c.store, c.guild, true);
  },

  async 'giveaway.panel'(c) {
    return renderGiveawayPanel(c.store, c.guild, true);
  },
};

/** Count human messages (no bots, commands or prefixed text) for giveaway message requirements. */
export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', (m) => {
    if (!m.inGuild() || m.author.bot || m.webhookId || m.content.startsWith('/') || m.content.startsWith(getGuildPrefix(d.store, m.guildId))) return;
    recordMessage(d.store, m.guildId, m.author.id);
  });
};

export const jobs: Module['jobs'] = {
  async gwend(j, d) {
    const g = d.store.get<Gw>('giveaway', j.data.id);
    if (!g || g.paused || (j.data.token && g.endToken && j.data.token !== g.endToken)) return;
    await finish(d, j.data.id);
  },
  async gwclaim(j, d) {
    const g = d.store.get<Gw>('giveaway', j.data.id);
    if (g?.won.length) {
      await (d.client.channels.cache.get(g.ch) as any)
        ?.send({ content: `⌛ The claim window for **${g.prize}** has closed. Unclaimed? The host can run \`/giveaway reroll\`.`, allowedMentions: { parse: [] } })
        .catch(() => {});
    }
  },
};

export const component: Module['component'] = async (i, d) => {
  const parts = i.customId.split(':');
  const [, kind, a, b] = parts;
  const why = gate(d, i, { feature: `giveaway.${kind}`, module: 'giveaways', ms: 600 });
  if (why) return void refuse(i, why);

  if (kind === 'openmodal') {
    if (!isGiveawayStaff(d, i)) return void refuse(i, '⛔ Only staff can create giveaways.');
    const modal = new ModalBuilder()
      .setCustomId('giveaways:createmodal')
      .setTitle('Start a New Giveaway')
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('prize').setLabel('Prize').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(150).setPlaceholder('e.g. Discord Nitro Monthly'),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('duration').setLabel('Duration (e.g. 30m, 2h, 1d 12h)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20).setValue('1h'),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('winners').setLabel('Number of Winners (1-20)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(4).setValue('1'),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('sponsor').setLabel('Sponsor (optional)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(80),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('description').setLabel('Description / Rules (optional)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300),
        ),
      );
    return void (await i.showModal(modal));
  }

  if (kind === 'createmodal' && i.isModalSubmit()) {
    if (!isGiveawayStaff(d, i)) return void refuse(i, '⛔ Only staff can create giveaways.');
    const prize = i.fields.getTextInputValue('prize').trim().slice(0, 200);
    const durRaw = i.fields.getTextInputValue('duration').trim();
    const durMs = parseDurationStrict(durRaw);
    if (!durMs || durMs < MIN_GIVEAWAY_MS) return void refuse(i, `⚠️ Invalid duration. ${DURATION_HELP}`);
    const cappedMs = Math.min(MAX_GIVEAWAY_MS, durMs);
    const winners = Math.min(20, Math.max(1, Number(i.fields.getTextInputValue('winners').trim() || 1) || 1));
    const sponsor = i.fields.getTextInputValue('sponsor').trim().slice(0, 80) || undefined;
    const description = i.fields.getTextInputValue('description').trim().slice(0, 300) || undefined;
    const targetCh: any = i.channel;
    if (!targetCh?.isSendable?.()) return void refuse(i, '⚠️ Cannot send messages in this channel.');

    const g: Gw = {
      gid: i.guildId!,
      ch: targetCh.id,
      prize,
      host: i.user.id,
      startedAt: Date.now(),
      end: Date.now() + cappedMs,
      winners,
      minLevel: 0,
      bonusN: 1,
      claimH: 0,
      sponsor,
      description,
      dmWinner: true,
      entries: {},
      ended: false,
      won: [],
    };
    const { id } = await createAndLaunchGiveaway(d, i.guild as Guild, targetCh, g);
    done(d, i, 'giveaway.create');
    return void i.reply({ content: `🎉 Started giveaway **${prize}** in ${targetCh} (\`${id}\`).`, flags: MessageFlags.Ephemeral });
  }

  if (kind === 'editmodal' && i.isModalSubmit()) {
    if (!isGiveawayStaff(d, i)) return void refuse(i, '⛔ Only staff can edit giveaways.');
    const id = a;
    const prize = i.fields.getTextInputValue('prize').trim() || undefined;
    const addTime = i.fields.getTextInputValue('add_time').trim() || undefined;
    const winnersRaw = i.fields.getTextInputValue('winners').trim();
    const winners = winnersRaw ? Number(winnersRaw) : undefined;
    const sponsor = i.fields.getTextInputValue('sponsor').trim();
    const description = i.fields.getTextInputValue('description').trim();

    const res = await editGiveaway(d, id, i.guildId!, {
      prize,
      addTime,
      winners: winners && Number.isFinite(winners) ? winners : undefined,
      sponsor,
      description,
    });
    if (!res.ok) return void refuse(i, `⚠️ ${res.err}`);
    done(d, i, 'giveaway.edit');
    return void i.reply(renderGiveawayInfo(i.guild as Guild, id, res.g, true));
  }

  if (kind === 'panelrefresh') {
    return void i.update(edit(renderGiveawayPanel(d.store, i.guild as Guild, true)));
  }
  if (kind === 'pf') {
    const filter = (['all', 'active', 'ended', 'cancelled'].includes(a) ? a : 'all') as PanelFilter;
    return void i.update(edit(renderGiveawayPanel(d.store, i.guild as Guild, true, filter, Number(b ?? 0))));
  }
  if (kind === 'inspect' && i.isStringSelectMenu?.()) {
    const targetId = i.values[0];
    const g = d.store.get<Gw>('giveaway', targetId);
    if (!g || g.gid !== i.guildId) return void refuse(i, 'This giveaway no longer exists.');
    const filter = (['all', 'active', 'ended', 'cancelled'].includes(a) ? a : 'all') as PanelFilter;
    return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, g, true, filter)));
  }

  if (kind === 'act') {
    if (!isGiveawayStaff(d, i)) return void refuse(i, '⛔ Only staff can manage giveaways.');
    const action = a;
    const targetId = b;
    const g = d.store.get<Gw>('giveaway', targetId);
    if (!g || g.gid !== i.guildId) return void refuse(i, 'This giveaway no longer exists.');

    if (action === 'refresh') {
      return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, g, true)));
    }
    if (action === 'pause') {
      const res = await setGiveawayPaused(d, targetId, i.guildId!);
      if (!res.ok) return void refuse(i, `⚠️ ${res.err}`);
      done(d, i, 'giveaway.pause');
      return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, res.g, true)));
    }
    if (action === 'edit') {
      if (g.ended || g.cancelled) return void refuse(i, 'Cannot edit an ended or cancelled giveaway.');
      const modal = new ModalBuilder()
        .setCustomId(`giveaways:editmodal:${targetId}`)
        .setTitle('Edit Giveaway')
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('prize').setLabel('Prize').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(150).setValue(g.prize.slice(0, 150)),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('add_time').setLabel('Extend by (optional, e.g. 30m, 2h)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(20).setPlaceholder('e.g. 2h'),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('winners').setLabel('Winner Count (1-20)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(4).setValue(String(g.winners)),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('sponsor').setLabel('Sponsor (leave blank to clear)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(80).setValue(g.sponsor ?? ''),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('description').setLabel('Description / Rules (leave blank to clear)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300).setValue(g.description ?? ''),
          ),
        );
      return void (await i.showModal(modal));
    }
    if (action === 'end') {
      const doneGw = await finish(d, targetId, i.guildId!);
      if (!doneGw) return void refuse(i, 'This giveaway has already ended or been cancelled.');
      done(d, i, 'giveaway.end');
      return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, doneGw, true)));
    }
    if (action === 'reroll') {
      const rerolled = await finish(d, targetId, i.guildId!, true, g.winners);
      if (!rerolled) return void refuse(i, 'Cannot reroll this giveaway.');
      done(d, i, 'giveaway.reroll');
      return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, rerolled, true)));
    }
    if (action === 'cancel') {
      if (g.ended || g.cancelled) return void refuse(i, 'This giveaway has already ended or been cancelled.');
      cancelEndJob(d, g);
      refundAllEntries(d.store, g);
      g.ended = true;
      g.cancelled = true;
      g.paused = false;
      d.store.set('giveaway', targetId, g);
      const ch: any = d.client.channels.cache.get(g.ch);
      const msg = await ch?.messages.fetch(targetId).catch(() => null);
      await msg?.edit(edit(card(g))).catch(() => {});
      await ch?.send({ content: `🚫 Giveaway for **${g.prize}** was cancelled by <@${i.user.id}>.`, allowedMentions: { parse: [] } }).catch(() => {});
      done(d, i, 'giveaway.cancel');
      return void i.update(edit(renderGiveawayInfo(i.guild as Guild, targetId, g, true)));
    }
  }

  const mid = kind === 'pg' || kind === 'leave' ? (kind === 'pg' ? b : a) : i.message.id;
  const g = d.store.get<Gw>('giveaway', mid);
  if (!g) return void refuse(i, 'This giveaway no longer exists.');
  if (kind === 'pp') return void i.reply(participants(mid, g, Number(a)));
  if (kind === 'pg') return void i.update(edit(participants(mid, g, Number(a))));

  if (kind === 'rules') {
    const reqs = requirementLines(g).join('\n') || '> No special requirements — open to all members.';
    const c = new ContainerBuilder()
      .setAccentColor(g.accentColor ?? COLOR.brand)
      .addTextDisplayComponents(
        txt(
          `## 📋 Giveaway Rules & Summary\n> **Prize:** ${g.prize}\n> **Host:** <@${g.host}>${g.sponsor ? ` · **Sponsor:** ${g.sponsor}` : ''}\n> **Giveaway ID:** \`${mid}\`\n> **Auto-DM Winners:** ${g.dmWinner === false ? 'Off' : 'On'}\n\n**Eligibility & Perks**\n${reqs}`,
        ),
      );
    return void i.reply(v2(c, [], true));
  }

  if (kind === 'odds') {
    if (g.entries[i.user.id]) {
      const odds = entryOdds(g, i.user.id);
      const c = new ContainerBuilder()
        .setAccentColor(0x10b981)
        .addTextDisplayComponents(
          txt(
            `## 🎲 Your Entry & Live Odds\n> **Prize:** ${g.prize}\n> **Status:** ✅ Entered\n> **Your Tickets:** ×${odds.weight} (out of ${odds.totalWeight} total)\n> **Estimated Win Chance:** ~${odds.pct}%`,
          ),
        )
        .addActionRowComponents(
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            btn(`giveaways:leave:${mid}`, 'Leave Giveaway', ButtonStyle.Danger),
          ),
        );
      return void i.reply(v2(c, [], true));
    }

    const roleIds = new Set<string>(i.member.roles.cache.keys());
    const check = checkEntryEligibility(g, {
      store: d.store,
      userId: i.user.id,
      createdTimestamp: i.user.createdTimestamp,
      joinedTimestamp: i.member.joinedTimestamp,
      roleIds,
    });
    const text = check.ok
      ? `## 🎲 Eligibility Check\n> **Prize:** ${g.prize}\n> **Status:** 🟢 Eligible to enter!\n> **Expected Weight:** ×${check.weight} ticket(s)${check.bypassed ? ' (Bypass Role active)' : ''}\n\nClick **Enter Giveaway** on the giveaway card to join!`
      : `## 🎲 Eligibility Check\n> **Prize:** ${g.prize}\n> **Status:** 🔴 Not currently eligible\n> **Reason:** ${check.reason}`;
    return void i.reply(v2(new ContainerBuilder().setAccentColor(check.ok ? 0x10b981 : 0xef4444).addTextDisplayComponents(txt(text)), [], true));
  }

  if (kind === 'leave') {
    if (g.ended || g.cancelled || Date.now() > g.end) return void refuse(i, 'This giveaway has already ended.');
    if (!g.entries[i.user.id]) return void refuse(i, 'You are not entered in this giveaway.');
    delete g.entries[i.user.id];
    if (g.entryCost && g.entryCost > 0) {
      const w = wallet(d.store, g.gid, i.user.id);
      w.coins += g.entryCost;
      saveWallet(d.store, g.gid, i.user.id, w);
    }
    d.store.set('giveaway', mid, g);
    const ch: any = d.client.channels.cache.get(g.ch);
    const orig = await ch?.messages.fetch(mid).catch(() => null);
    await orig?.edit(edit(card(g, mid))).catch(() => {});
    done(d, i, 'giveaway.leave');
    return void i.update({
      content: `👋 You left the giveaway for **${g.prize}**${g.entryCost ? ` and received a **🪙 ${g.entryCost.toLocaleString()} coin** refund` : ''}.`,
      components: [],
    });
  }

  const roleIds = new Set<string>(i.member.roles.cache.keys());
  const elig = checkEntryEligibility(g, {
    store: d.store,
    userId: i.user.id,
    createdTimestamp: i.user.createdTimestamp,
    joinedTimestamp: i.member.joinedTimestamp,
    roleIds,
  });

  if (!elig.ok) {
    if (elig.alreadyEntered) {
      const odds = entryOdds(g, i.user.id);
      const c = new ContainerBuilder()
        .setAccentColor(COLOR.brand)
        .addTextDisplayComponents(
          txt(
            `## 🎟️ You are already entered!\n> **Prize:** ${g.prize}\n> **Your Tickets:** ×${odds.weight} (out of ${odds.totalWeight} total)\n> **Estimated Win Chance:** ~${odds.pct}%`,
          ),
        )
        .addActionRowComponents(
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            btn(`giveaways:leave:${mid}`, 'Leave Giveaway', ButtonStyle.Danger),
          ),
        );
      return void i.reply(v2(c, [], true));
    }
    return void refuse(i, elig.reason);
  }

  if (g.entryCost && g.entryCost > 0) {
    const w = wallet(d.store, g.gid, i.user.id);
    w.coins -= g.entryCost;
    saveWallet(d.store, g.gid, i.user.id, w);
  }

  g.entries[i.user.id] = elig.weight;
  d.store.set('giveaway', mid, g);
  done(d, i, 'giveaway.enter');
  await i.update(edit(card(g, mid)));
};
