// Ticket workflow stage and private staff notes. Kept in their own record so the ticket the opener can see never carries them.
import type { Store } from '../../storage/store.ts';

export const STAGES = ['open', 'assigned', 'in_progress', 'waiting', 'resolved'] as const;
export type Stage = (typeof STAGES)[number];
export interface Flow { stage?: Stage; notes: { ts: number; by: string; t: string }[]; log: { ts: number; by: string; from: string; to: string }[] }
/** Allowed moves. Closing is not a stage: it stays the existing Close button, and a closed ticket always reads as closed. */
export const MOVES: Record<Stage, Stage[]> = { open: ['assigned', 'in_progress', 'waiting', 'resolved'], assigned: ['open', 'in_progress', 'waiting', 'resolved'], in_progress: ['assigned', 'waiting', 'resolved'], waiting: ['open', 'in_progress', 'resolved'], resolved: ['in_progress'] };
export const MAX_NOTES = 50, MAX_LOG = 100;
type Moves = Record<Stage, Stage[]>;
/** The server's own moves if saved, else the defaults. Anything unrecognised in saved data is dropped, never trusted. */
export const movesOf = (s: Store, gid: string): Moves => { const c = s.get<{ moves?: Partial<Record<string, unknown>> }>('cfg:ticketflow', gid)?.moves; if (!c) return MOVES;
  return Object.fromEntries(STAGES.map((a) => [a, Array.isArray(c[a]) ? (c[a] as unknown[]).filter((b): b is Stage => (STAGES as readonly string[]).includes(b as string) && b !== a) : MOVES[a]])) as Moves; };
export function saveMoves(s: Store, gid: string, raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return 'Send the allowed moves for each stage.'; const m = raw as Record<string, unknown>, out: Partial<Moves> = {};
  for (const a of STAGES) { const v = m[a]; if (!Array.isArray(v) || v.some((b) => !(STAGES as readonly string[]).includes(b) || b === a)) return `Moves for ${a} must be a list of other stages.`; out[a] = [...new Set(v)] as Stage[]; }
  if (!out.open!.length) return 'A new ticket must be able to move somewhere.'; s.set('cfg:ticketflow', gid, { moves: out }); return null;
}
const key = (gid: string, n: number) => `${gid}:${n}`;
export const flowOf = (s: Store, gid: string, n: number): Flow => ({ notes: [], log: [], ...(s.get<Flow>('tflow', key(gid, n)) ?? {}) });
/** What the ticket is in right now: closed wins, then an explicit stage, else claimed → assigned, else open. */
export const stageOf = (f: Flow, t: { closed?: unknown; claimed?: string }): Stage | 'closed' => (t.closed ? 'closed' : f.stage ?? (t.claimed ? 'assigned' : 'open'));

export function moveTo(s: Store, gid: string, t: { number: number; closed?: unknown; claimed?: string }, by: string, to: string, now = Date.now()): string | null {
  if (!(STAGES as readonly string[]).includes(to)) return `Stage must be one of: ${STAGES.join(', ')}.`;
  const f = flowOf(s, gid, t.number), from = stageOf(f, t); if (from === 'closed') return 'This ticket is closed. Reopen it first.'; if (from === to) return `Already ${to}.`;
  const ok = movesOf(s, gid)[from]; if (!ok.includes(to as Stage)) return `A ${from} ticket can move to: ${ok.join(', ') || 'nowhere'}.`;
  f.stage = to as Stage; f.log = [...f.log, { ts: now, by, from, to }].slice(-MAX_LOG); s.set('tflow', key(gid, t.number), f); return null;
}
export function addNote(s: Store, gid: string, n: number, by: string, text: string, now = Date.now()): string | null {
  const t = text.trim(); if (!t || t.length > 500) return 'A note must be 1-500 characters.'; const f = flowOf(s, gid, n); if (f.notes.length >= MAX_NOTES) return `A ticket can hold ${MAX_NOTES} notes.`;
  f.notes.push({ ts: now, by, t }); s.set('tflow', key(gid, n), f); return null;
}
