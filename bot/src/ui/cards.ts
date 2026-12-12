import { panel, type V2Payload } from './componentsV2.ts';
import { COLOR, sig, type Tone } from './theme.ts';

/** One fact value: plain text goes in a code box, mentions/timestamps/code stay as written (same rule the old stacked embed used). */
const val = (v: string | number) => { const s = String(v); return /^[<`]|\n/.test(s) ? s.slice(0, 900) : `\`${s.slice(0, 600).replaceAll('`', "'") || '—'}\``; };
const line = ([k, v]: [string, string | number]) => { const s = val(v); return s.includes('\n') ? `**${k}**\n${s.split('\n').map((l) => `> ${l}`).join('\n')}` : `• **${k}** · ${s}`; };

export interface FactCard { tone: Tone; title: string; desc?: string; fields?: [string, string | number][]; thumb?: string | null; ephemeral?: boolean; context?: string; footer?: string }

/** Result/notice card for a staff action: title, a short line, then one fact per line. Components V2 (no embeds, no content). */
export function factCard(o: FactCard): V2Payload {
  const body: string[] = [];
  if (o.desc) body.push(o.desc.slice(0, 3000));
  if (o.fields?.length) body.push(o.fields.slice(0, 25).map(line).join('\n'));
  return panel({ title: o.title, accent: COLOR[o.tone], body, footer: o.footer ?? sig(o.context ?? 'Moderation'), ephemeral: o.ephemeral, ...(o.thumb ? { thumbUrl: o.thumb } : {}) });
}
