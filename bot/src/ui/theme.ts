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
export const BADGE = { armed: 'ARMED', off: 'OFF', quarantined: 'QUARANTINED', lockdown: 'LOCKDOWN', protected: 'PROTECTED', alert: 'ALERT' } as const;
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

const make = (tone: Tone, title?: string, description?: string) => {
  const e = new EmbedBuilder().setColor(COLOR[tone]).setFooter({ text: footerText() }).setTimestamp();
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

/** Stacked card in the Server Snapshot style: thumbnail, one field per line, values in code boxes (mentions/timestamps/code stay as-is). */
export function stackedEmbed(tone: Tone, title: string, description: string, fields: [string, string | number][] = [], thumb?: string | null): EmbedBuilder {
  const e = new EmbedBuilder().setColor(COLOR[tone]).setTitle(title.slice(0, 256)).setDescription(description.slice(0, 2000)).setFooter({ text: sig('Card') }).setTimestamp();
  if (thumb) e.setThumbnail(thumb);
  const fmt = (v: string | number) => { const s = String(v); return /^[<`]|\n/.test(s) ? s.slice(0, 1000) : `\`${s.slice(0, 900) || '—'}\``; };
  if (fields && fields.length > 0) {
    e.addFields(fields.slice(0, 25).map(([name, v]) => ({ name, value: fmt(v) })));
  }
  return e;
}

/** A refusal or problem message (starting ⛔, ⚠️ or ⏳) as the same "here to help" card everywhere; null for normal text. */
export function problemCard(text: string): EmbedBuilder | null {
  const m = /^(⛔|⚠️|⏳)\s*/u.exec(text); if (!m) return null;
  const [tone, title]: [Tone, string] = m[1] === '⛔' ? ['danger', `${EM.system.x} Not permitted`] : m[1] === '⏳' ? ['warn', `${EM.system.timeout} Cooling down`] : ['warn', `${EM.system.warning} Needs a fix`];
  return stackedEmbed(tone, title, text.slice(m[0].length) || title, []).setFooter({ text: sig('Guide') });
}

/** Inline fields laid out in rows of 3 (padded so a short last row stays aligned on phones). */
export function inlineFields(e: EmbedBuilder, pairs: [string, string | number][]): EmbedBuilder {
  const f = pairs.map(([name, value]) => ({ name: name.slice(0, 256), value: String(value || '—').slice(0, 1024), inline: true }));
  while (f.length > 3 && f.length % 3 === 2) f.push({ name: '​', value: '​', inline: true });
  return e.addFields(f);
}

export const sig = (context: string) => `${EM.system.eclipse} Eclipse · ${context}`;
export const doneCard = (text: string): EmbedBuilder | null => {
  const m = /^(✅|🗑️)\s*/u.exec(text); if (!m) return null;
  const title = m[1] === '🗑️' ? '🗑️ Removed' : `${EM.system.check} Done`;
  return stackedEmbed('success', title, text.slice(m[0].length) || title, []).setFooter({ text: sig('Success') });
};

