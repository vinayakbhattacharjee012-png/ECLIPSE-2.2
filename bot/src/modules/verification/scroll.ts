import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { panel } from '../../ui/componentsV2.ts';
import { bar, COLOR, sig } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

/** Interactive Scroll Verification: a private, paged rules reader whose final step only unlocks after every page was opened. */
export type Flow = 'scroll' | 'emoji' | 'quiz' | 'fast';
export const FLOWS: Record<Flow, { label: string; emoji: string; blurb: string }> = {
  scroll: { label: 'Scroll Rules & Unlock', emoji: '📜', blurb: 'Read every rules page, then the Verify button unlocks' },
  emoji: { label: 'Scroll + Emoji Challenge', emoji: '🔑', blurb: 'Read the rules, then press the emoji named on the last page' },
  quiz: { label: 'Scroll + Mini Quiz', emoji: '🧠', blurb: 'Read the rules, then answer one question about them' },
  fast: { label: 'Fast Gate', emoji: '⚡', blurb: 'One page of terms and an instant Verify button' },
};
export const isFlow = (x: unknown): x is Flow => typeof x === 'string' && x in FLOWS;
export const DEFAULT_PAGES = [
  '**1. Be respectful**\nNo harassment, hate speech, slurs or personal attacks. Treat everyone the way you want to be treated.',
  '**2. No spam or advertising**\nNo message floods, mass pings, or unsolicited invites and links. Self-promotion only where staff allow it.',
  '**3. Keep it safe**\nNo NSFW, gore, scams or malicious links. Never share anyone\'s personal information.',
  '**4. Listen to staff**\nFollow staff instructions and open a ticket for problems. Breaking the rules can lead to a warning, mute or ban.',
];
export const EMOJIS = ['🍎', '🚀', '🌙', '🎧', '🔥', '🍀', '💎', '🎈', '⚽', `${EM.community.games}`];
export const STATE_TTL = 15 * 60_000, MAX_PAGES = 10;
export const pagesOf = (flow: Flow, pages?: string[]) => { const p = pages?.length ? pages : DEFAULT_PAGES; return flow === 'fast' ? [p.join('\n\n').slice(0, 3800)] : p.slice(0, MAX_PAGES); };

export interface ScrollState { seen: number; choices: string[]; target: number; exp: number }
export function newState(r: () => number = Math.random, now = Date.now()): ScrollState {
  const pool = [...EMOJIS], choices: string[] = [];
  while (choices.length < 5) choices.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return { seen: 0, choices, target: Math.floor(r() * choices.length), exp: now + STATE_TTL };
}

const b = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
/** One page of the reader. Navigation on every page; the final step only on the last one. */
export function scrollPage(flow: Flow, pages: string[], page: number, st: ScrollState, guildName: string, question?: string) {
  const n = pages.length, p = Math.min(Math.max(0, page), n - 1), last = p === n - 1;
  const body = [pages[p].slice(0, 3500), `**${EM.information.spellbook} Progress** · ${bar(p + 1, n, 10)}${last ? ' · ✅ every page read' : ''}`];
  if (last && flow === 'emoji') body.push(`**🔑 Final step** · Press the **${st.choices[st.target]}** button below to finish.`);
  if (last && flow === 'quiz') body.push(`**🧠 Final step** · Answer one question: **${(question ?? '').slice(0, 200)}**`);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  if (n > 1) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    b(`verification:pg:${p - 1}`, '◀ Back').setDisabled(p === 0), b('verification:noop', `Page ${p + 1}/${n}`).setDisabled(true), b(`verification:pg:${p + 1}`, 'Next ▶', ButtonStyle.Primary).setDisabled(last)));
  if (last) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...(flow === 'emoji' ? st.choices.map((x, k) => new ButtonBuilder().setCustomId(`verification:emo:${k}`).setStyle(ButtonStyle.Secondary).setEmoji(x))
      : flow === 'quiz' ? [b('verification:quiz', 'Answer the question', ButtonStyle.Primary).setEmoji('📝')]
      : [b('verification:ok', 'I agree, verify me', ButtonStyle.Success).setEmoji('✅')])));
  return panel({ title: flow === 'fast' ? `📜 ${guildName.slice(0, 200)} · Terms` : `📜 Server Rules · Page ${p + 1}/${n}`, accent: COLOR.brand, thumbnail: false, body, controls: rows, ephemeral: true,
    footer: sig(last ? 'Verification · final step below' : 'Verification · read every page to unlock') });
}
/** Short private result card for the verification flow (no thumbnail, so updates never touch attachments). */
export function verifyNote(tone: 'success' | 'warn', title: string, desc: string) {
  return panel({ title, accent: COLOR[tone], thumbnail: false, body: [desc], ephemeral: true, footer: sig('Verification') });
}
/** Quiz answers are compared loosely; staff can list several accepted answers separated by `|`. */
export const quizOK = (given: string, answer: string) => { const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(); const g = norm(given); return !!g && answer.split('|').map(norm).filter(Boolean).includes(g); };
