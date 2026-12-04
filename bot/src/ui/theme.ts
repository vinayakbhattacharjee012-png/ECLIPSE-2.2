import { EmbedBuilder } from 'discord.js';
import { ECLIPSE_EMOJIS as EM } from './emojis.ts';

/** "Obsidian Eclipse": the single place colours, status badges, footers, progress bars and embed builders are defined.
 * Every module takes its colours from here (a test fails if a stray colour value appears elsewhere). */
export const COLOR = { brand: 0x7c3aed, success: 0x10b981, warn: 0xf59e0b, danger: 0xef4444, neutral: 0x0b0d12 } as const; // Eclipse violet and obsidian black, matching the icons and the website
/** Discord's boost pink, for the boost card. */
export const BOOST_PINK = 0xf47fff;
/** Soft violet accent of the help explorer embed. */
export const HELP_ACCENT = 0xa78bfa;
export type Tone = keyof typeof COLOR;
/** Status badges: 🟢 active, 🟡 warning, 🔴 critical, ⚪ disabled. */
export const BADGE = { armed: '🟢 ARMED', off: '⚪ OFF', quarantined: '🟡 QUARANTINED', lockdown: '🔴 LOCKDOWN', protected: '🟢 PROTECTED', alert: '🟡 ALERT' } as const;
export const BRAND = 'Eclipse Security', VERSION = 'v2.0';
export const footerText = () => `${BRAND} • ${VERSION}`;

/** Colour names members can pick (e.g. for giveaways). Brand-aligned names reuse the palette. */
export const ACCENT_PRESETS: Record<string, number> = {
  gold: 0xfee75c, purple: 0x9b59b6, violet: 0x7c3aed, cyan: 0x1abc9c, aqua: 0x1abc9c, rose: 0xeb459e, pink: 0xeb459e,
  emerald: COLOR.success, green: COLOR.success, crimson: COLOR.danger, red: COLOR.danger, indigo: COLOR.brand, blurple: COLOR.brand, obsidian: COLOR.neutral, amber: COLOR.warn, orange: COLOR.warn,
};

/** Text progress bar: `■■■□□ 3/5`. Any non-zero value shows at least one block; values above max fill the bar. */
export function bar(value: number, max: number, width = 5, label?: string): string {
  const w = Math.max(1, Math.floor(width)), m = max > 0 ? max : 1, v = Math.min(Math.max(value, 0), m);
  const filled = v > 0 ? Math.max(1, Math.round((v / m) * w)) : 0;
  return `${'■'.repeat(filled)}${'□'.repeat(w - filled)} ${label ?? `${Math.round(value)}/${Math.round(max)}`}`;
}
/** Tone for a number against warning/critical limits (e.g. RAM 70% / 90%). */
export const toneFor = (ratio: number, warnAt = 0.7, dangerAt = 0.9): Tone => (ratio >= dangerAt ? 'danger' : ratio >= warnAt ? 'warn' : 'success');

/** Classic embed footers are plain text: Discord never renders custom emoji there, so the Eclipse mark is the footer icon instead. */
const markId = /<a?:\w+:(\d+)>/.exec(EM.system.eclipse)?.[1];
export const BRAND_ICON = markId ? `https://cdn.discordapp.com/emojis/${markId}.png` : undefined;
/** Footer for classic embeds: "Eclipse · <context>" with the Eclipse mark as the icon. V2 cards use sig() instead. */
export const brandFooter = (context: string) => ({ text: `Eclipse · ${context}`.slice(0, 2048), ...(BRAND_ICON ? { iconURL: BRAND_ICON } : {}) });

const make = (tone: Tone, title?: string, description?: string) => {
  const e = new EmbedBuilder().setColor(COLOR[tone]).setFooter({ text: footerText(), ...(BRAND_ICON ? { iconURL: BRAND_ICON } : {}) }).setTimestamp();
  if (title) e.setTitle(title.slice(0, 256));
  if (description) e.setDescription(description.slice(0, 4000));
  return e;
};
export const brandEmbed = (title?: string, description?: string) => make('brand', title, description);
export const successEmbed = (title?: string, description?: string) => make('success', title, description);
export const warnEmbed = (title?: string, description?: string) => make('warn', title, description);
export const dangerEmbed = (title?: string, description?: string) => make('danger', title, description);
export const logEmbed = (title?: string, description?: string) => make('neutral', title, description);
export const embedFor = (tone: Tone, title?: string, description?: string) => make(tone, title, description);

/** The ten standard embed types: one colour, one icon and one footer label each, so every response looks the same. */
export const KINDS = {
  success: { tone: 'success', icon: EM.system.check, label: 'Success' },
  error: { tone: 'danger', icon: EM.system.x, label: 'Error' },
  warning: { tone: 'warn', icon: EM.system.warning, label: 'Warning' },
  info: { tone: 'brand', icon: EM.information.info, label: 'Info' },
  moderation: { tone: 'danger', icon: EM.moderation.gavel, label: 'Moderation' },
  security: { tone: 'danger', icon: EM.security.shield, label: 'Security' },
  logging: { tone: 'neutral', icon: EM.information.logs, label: 'Logs' },
  config: { tone: 'brand', icon: EM.information.settings, label: 'Settings' },
  help: { tone: 'brand', icon: EM.information.spellbook, label: 'Help' },
  stats: { tone: 'brand', icon: EM.information.compass, label: 'Statistics' },
} as const satisfies Record<string, { tone: Tone; icon: string; label: string }>;
export type Kind = keyof typeof KINDS;
export function eclipseEmbed(kind: Kind, title: string, description?: string): EmbedBuilder {
  const k = KINDS[kind], e = new EmbedBuilder().setColor(COLOR[k.tone]).setTitle(`${k.icon} ${title}`.slice(0, 256)).setFooter(brandFooter(k.label)).setTimestamp();
  if (description) e.setDescription(description.slice(0, 4000));
  return e;
}

/** Stacked card in the Server Snapshot style: thumbnail, one field per line, values in code boxes (mentions/timestamps/code stay as-is). */
export function stackedEmbed(tone: Tone, title: string, description: string, fields: [string, string | number][] = [], thumb?: string | null): EmbedBuilder {
  const e = new EmbedBuilder().setColor(COLOR[tone]).setTitle(title.slice(0, 256)).setDescription(description.slice(0, 2000)).setFooter(brandFooter('Card')).setTimestamp();
  if (thumb) e.setThumbnail(thumb);
  const fmt = (v: string | number) => { const s = String(v); return /^[<`]|\n/.test(s) ? s.slice(0, 1000) : `\`${s.slice(0, 900) || '—'}\``; };
  if (fields && fields.length > 0) {
    e.addFields(fields.slice(0, 25).map(([name, v]) => ({ name, value: fmt(v) })));
  }
  return e;
}

/** A refusal or problem message (starting ⛔, ⚠️, ⏳ or ⌛) as the same "here to help" card everywhere; null for normal text. */
export function problemCard(text: string): EmbedBuilder | null {
  const m = /^(⛔|⚠️|⏳|⌛)\s*/u.exec(text); if (!m) return null;
  const body = text.slice(m[0].length);
  if (m[1] === '⛔') return eclipseEmbed('error', 'Not permitted', body || 'You can\'t do that here.');
  if (m[1] === '⏳') return eclipseEmbed('warning', 'Cooling down', body || 'Try again in a moment.').setTitle(`${EM.system.timeout} Cooling down`);
  if (m[1] === '⌛') return eclipseEmbed('warning', 'Expired', body || 'This control is no longer active.').setTitle(`${EM.system.timeout} Expired`);
  return eclipseEmbed('warning', 'Needs a fix', body || 'Check the command and try again.');
}

/** Inline fields laid out in rows of 3 (padded so a short last row stays aligned on phones). */
export function inlineFields(e: EmbedBuilder, pairs: [string, string | number][]): EmbedBuilder {
  const f = pairs.map(([name, value]) => ({ name: name.slice(0, 256), value: String(value || '—').slice(0, 1024), inline: true }));
  while (f.length > 3 && f.length % 3 === 2) f.push({ name: '​', value: '​', inline: true });
  return e.addFields(f);
}

/** Brand line for Components V2 text, where custom emoji render. Classic embed footers use brandFooter(). */
export const sig = (context: string) => `${EM.system.eclipse} Eclipse · ${context}`;
export const doneCard = (text: string): EmbedBuilder | null => {
  const m = /^(✅|🗑️)\s*/u.exec(text); if (!m) return null;
  const e = eclipseEmbed('success', m[1] === '🗑️' ? 'Removed' : 'Done', text.slice(m[0].length) || (m[1] === '🗑️' ? 'Removed.' : 'Done.'));
  return m[1] === '🗑️' ? e.setTitle('🗑️ Removed') : e;
};

