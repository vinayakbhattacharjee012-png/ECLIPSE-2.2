import { ActionRowBuilder, AttachmentBuilder, ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder } from 'discord.js';
import { readFileSync } from 'node:fs';
import { BADGE, COLOR, footerText } from './theme.ts';

/** Discord Components V2 hard limits (enforced here so a bad payload fails in tests, not in production). */
export const LIMITS = { total: 40, top: 10, text: 4000 } as const;
export const V2 = MessageFlags.IsComponentsV2;
export type IconName = 'shield' | 'radar';
const icons = Object.fromEntries((['shield', 'radar'] as IconName[]).map((n) => [n, readFileSync(new URL(`../../assets/${n}.png`, import.meta.url))])) as Record<IconName, Buffer>;
/** Fresh AttachmentBuilders each call (a builder is consumed on send). */
export const iconFiles = () => (Object.keys(icons) as IconName[]).map((n) => new AttachmentBuilder(icons[n], { name: `${n}.png` }));

export const STATUS = { on: BADGE.armed, off: BADGE.off, lock: BADGE.lockdown, warn: BADGE.alert } as const;
/** Short names for the shared palette (values live in ui/theme.ts). */
export const THEME = { brand: COLOR.brand, ok: COLOR.success, warn: COLOR.warn, danger: COLOR.danger, muted: COLOR.neutral } as const;
/** `> **Key:** value` status rows. */
const EMOJI: [RegExp, string][] = [
  [/^servers?$|server owner/i, '🏰'], [/members?/i, '👥'], [/modules?/i, '🧩'], [/uptime|since|duration|expire|timeout|when|joined|created|filed/i, '🕒'], [/latency|ping/i, '📡'], [/^ram$/i, '🧠'], [/heap|cached/i, '🗂️'], [/storage/i, '💽'], [/runtime/i, '⚙️'],
  [/fail|denied|forbidden/i, '❌'], [/approved|verified|^yes$/i, '✅'], [/waiting|queue|pending/i, '⏳'], [/lockdown|incident|alert|warning/i, '⚠️'],
  [/kick|ban|punish|action|failure/i, '🔨'], [/whitelist|allowed|exempt|trusted|owner/i, '🔒'], [/role/i, '🏷️'], [/channel|category/i, '💬'],
  [/backup|snapshot|restore/i, '💾'], [/prize|winner|giveaway|entr/i, '🎉'], [/status|state/i, '🛡️'],
];
/** Compact one-line rows: `🛡️ **Title** · value`. */
export const rows = (r: [string, string | number][]) => r.map(([k, v]) => `${EMOJI.find(([re]) => re.test(k))?.[1] ?? '›'} **${k}** · ${v}`).join('\n');
/** A titled bullet list section (“What We Watch For”). */
export const bullets = (emoji: string, title: string, items: string[]) => `${emoji} **${title}** · ${items.join(' · ')}`;

export interface V2Payload { flags: number; components: ContainerBuilder[]; files?: AttachmentBuilder[]; allowedMentions: { parse: never[] } }
export interface PanelOpts {
  title: string; badge?: string; accent?: number; icon?: IconName; body?: string[]; controls?: ActionRowBuilder<any>[]; footer?: string; ephemeral?: boolean; thumbnail?: boolean; dividers?: boolean;
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s);
const text = (s: string) => new TextDisplayBuilder().setContent(s);
const sep = (divider = true) => new SeparatorBuilder().setDivider(divider).setSpacing(SeparatorSpacingSize.Small);

/** Standard card: Container{ Section(title+badge | thumbnail), Separator, body blocks, Separator, control rows, footer }. */
export function panel(o: PanelOpts): V2Payload {
  let budget = LIMITS.text - 20; const take = (s: string) => { const t = clip(s, Math.max(0, budget)); budget -= t.length; return t; };
  const head = take(`## ${o.title}${o.badge ? `\n${o.badge}` : ''}`);
  const c = new ContainerBuilder();
  c.setAccentColor(o.accent ?? COLOR.brand);
  const section = new SectionBuilder().addTextDisplayComponents(text(head));
  if (o.thumbnail === false) c.addTextDisplayComponents(text(head));
  else c.addSectionComponents(section.setThumbnailAccessory(new ThumbnailBuilder().setURL(`attachment://${o.icon ?? 'shield'}.png`)));
  c.addSeparatorComponents(sep());
  (o.body ?? []).forEach((b, i) => { if (i) c.addSeparatorComponents(sep(!!o.dividers)); c.addTextDisplayComponents(text(take(b))); });
  if (o.controls?.length) { c.addSeparatorComponents(sep()); c.addActionRowComponents(...o.controls); }
  c.addTextDisplayComponents(text(take(`-# ${o.footer ?? footerText()}`)));
  return v2(c, o.thumbnail === false ? [] : iconFiles(), o.ephemeral);
}

/** Wrap containers as a V2 message. NEVER carries `content`/`embeds` (Discord rejects mixing). */
export function v2(c: ContainerBuilder | ContainerBuilder[], files: AttachmentBuilder[] = [], ephemeral = false): V2Payload {
  const components = Array.isArray(c) ? c : [c], p: V2Payload = { flags: V2 | (ephemeral ? MessageFlags.Ephemeral : 0), components, allowedMentions: { parse: [] } };
  if (files.length) p.files = files;
  const a = auditV2(components); if (a.problems.length) throw new Error(`Components V2 limits: ${a.problems.join('; ')}`);
  return p;
}
/** Payload for editing/updating an existing V2 message: attachments already exist, so don't re-upload (avoids the 10-file cap). */
export const edit = (p: V2Payload) => ({ flags: V2, components: p.components, allowedMentions: p.allowedMentions });

const T = { row: 1, section: 9, text: 10, thumb: 11, sep: 14, container: 17 } as const;
/** Count every component (nested + accessories), top-level components and TextDisplay characters. */
export function auditV2(top: unknown[]) {
  let total = 0, chars = 0;
  const walk = (n: any) => {
    const j = n?.toJSON ? n.toJSON() : n; if (!j) return; total++;
    if (j.type === T.text) chars += String(j.content ?? '').length;
    for (const k of j.components ?? []) walk(k); if (j.accessory) walk(j.accessory);
  };
  top.forEach(walk);
  const problems: string[] = [];
  if (total > LIMITS.total) problems.push(`${total} components > ${LIMITS.total}`);
  if (top.length > LIMITS.top) problems.push(`${top.length} top-level > ${LIMITS.top}`);
  if (chars > LIMITS.text) problems.push(`${chars} text chars > ${LIMITS.text}`);
  return { total, top: top.length, chars, problems };
}
/** True if a payload mixes V2 with legacy fields. */
export const mixesLegacy = (p: any) => !!(p.flags & V2) && ['content', 'embeds', 'poll', 'stickers'].some((k) => p[k] !== undefined && p[k] !== null && (Array.isArray(p[k]) ? p[k].length : true));
