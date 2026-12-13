import { panel, type V2Payload } from './componentsV2.ts';
import { COLOR, KINDS, sig, statusOf, type Kind, type Tone } from './theme.ts';

/** One fact value: plain text goes in a code box, mentions/timestamps/code stay as written (same rule the old stacked embed used). */
const val = (v: string | number) => { const s = String(v); return /^[<`]|\n/.test(s) ? s.slice(0, 900) : `\`${s.slice(0, 600).replaceAll('`', "'") || '—'}\``; };
const line = ([k, v]: [string, string | number]) => { const s = val(v); return s.includes('\n') ? `**${k}**\n${s.split('\n').map((l) => `> ${l}`).join('\n')}` : `• **${k}** · ${s}`; };

export interface FactCard { tone: Tone; title: string; desc?: string; fields?: [string, string | number][]; thumb?: string | null; ephemeral?: boolean; context?: string; footer?: string; controls?: any[] }
/** Facts as card lines: `• **Key** · value`, one per line. */
export const facts = (f: [string, string | number][]) => f.slice(0, 25).map(line).join('\n');

/** Result/notice card for a staff action: title, a short line, then one fact per line. Components V2 (no embeds, no content). */
export function factCard(o: FactCard): V2Payload {
  const body: string[] = [];
  if (o.desc) body.push(o.desc.slice(0, 3000));
  if (o.fields?.length) body.push(facts(o.fields));
  return panel({ title: o.title, accent: COLOR[o.tone], body, footer: o.footer ?? sig(o.context ?? 'Moderation'), ephemeral: o.ephemeral, controls: o.controls, ...(o.thumb ? { thumbUrl: o.thumb } : {}) });
}

/** Compact notice: accent bar, title, one short block. No thumbnail, so it never uploads anything and edits cleanly. */
export function notice(kind: Kind, title: string, body: string, o: { ephemeral?: boolean; controls?: any[] } = {}): V2Payload {
  const k = KINDS[kind];
  return panel({ title, accent: COLOR[k.tone], thumbnail: false, body: [body.slice(0, 3500)], controls: o.controls, ephemeral: o.ephemeral, footer: sig(k.label) });
}
/** Status reply as a card: problems are private where the surface allows it (`canHide`), results are public. Null for normal text. */
export function statusCard(text: string, canHide = true): V2Payload | null {
  const st = statusOf(text); return st && notice(st.kind, st.title, st.body, { ephemeral: canHide && st.problem });
}
