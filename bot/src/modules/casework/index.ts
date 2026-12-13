// Case workflow on top of the existing moderation cases: status, assignment, private notes, evidence links and a change log.
// It never edits the original case record; everything lives in a separate `casex` record per case.
import { PermissionFlagsBits as P } from 'discord.js';
import { audit } from '../../core/audit.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { panel } from '../../ui/componentsV2.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { eph, type Case } from '../util.ts';

export const STATUSES = ['open', 'review', 'escalated', 'resolved'] as const;
export type CStatus = (typeof STATUSES)[number];
export interface Extra { status: CStatus; assignee?: string; notes: { ts: number; by: string; t: string }[]; evidence: { ts: number; by: string; url: string; desc: string }[]; log: { ts: number; by: string; what: string; from?: string; to?: string }[]; resolved?: number }
type S = Pick<Deps['store'], 'get' | 'set'>;
export const MAX_NOTES = 50, MAX_EVIDENCE = 20, MAX_LOG = 100;
const k = (gid: string, n: number) => `${gid}:${n}`;
export const extraOf = (s: S, gid: string, n: number): Extra => ({ status: 'open', notes: [], evidence: [], log: [], ...(s.get<Extra>('casex', k(gid, n)) ?? {}) });
const exists = (s: S, gid: string, n: number) => !!s.get<Case>('cases', k(gid, n));
const commit = (s: S, gid: string, n: number, x: Extra, by: string, what: string, from?: string, to?: string, now = Date.now()) => { x.log = [...x.log, { ts: now, by, what, from, to }].slice(-MAX_LOG); s.set('casex', k(gid, n), x); };

/** Each helper returns an error string or null. Pure over the store so the Discord commands and the dashboard share one rule set. */
export function setStatus(s: S, gid: string, n: number, by: string, status: string, now = Date.now()): string | null {
  if (!exists(s, gid, n)) return `No case #${n} here.`; if (!(STATUSES as readonly string[]).includes(status)) return `Status must be one of: ${STATUSES.join(', ')}.`;
  const x = extraOf(s, gid, n); if (x.status === status) return `Case #${n} is already ${status}.`;
  const from = x.status; x.status = status as CStatus; if (status === 'resolved') x.resolved = now; else delete x.resolved; commit(s, gid, n, x, by, 'status', from, status, now); return null;
}
export function assign(s: S, gid: string, n: number, by: string, to: string | null, now = Date.now()): string | null {
  if (!exists(s, gid, n)) return `No case #${n} here.`; const x = extraOf(s, gid, n); if ((x.assignee ?? null) === to) return to ? 'That person is already assigned.' : 'Nobody is assigned.';
  const from = x.assignee; if (to) x.assignee = to; else delete x.assignee; commit(s, gid, n, x, by, to ? 'assigned' : 'unassigned', from, to ?? undefined, now); return null;
}
export function addNote(s: S, gid: string, n: number, by: string, text: string, now = Date.now()): string | null {
  const t = text.trim(); if (!exists(s, gid, n)) return `No case #${n} here.`; if (!t || t.length > 500) return 'A note must be 1-500 characters.';
  const x = extraOf(s, gid, n); if (x.notes.length >= MAX_NOTES) return `A case can hold ${MAX_NOTES} notes.`; x.notes.push({ ts: now, by, t }); commit(s, gid, n, x, by, 'note', undefined, undefined, now); return null;
}
export function addEvidence(s: S, gid: string, n: number, by: string, url: string, desc: string, now = Date.now()): string | null {
  const u = url.trim(), d = desc.trim(); if (!exists(s, gid, n)) return `No case #${n} here.`; if (!/^https:\/\/[^\s<>]{4,480}$/.test(u)) return 'Evidence must be an https:// link (message link, image or screenshot URL).';
  if (d.length > 200) return 'The description is at most 200 characters.'; const x = extraOf(s, gid, n); if (x.evidence.length >= MAX_EVIDENCE) return `A case can hold ${MAX_EVIDENCE} evidence links.`;
  x.evidence.push({ ts: now, by, url: u, desc: d }); commit(s, gid, n, x, by, 'evidence', undefined, undefined, now); return null;
}

const DOT: Record<CStatus, string> = { open: '🟡 Open', review: '🔵 Under review', escalated: '🔴 Escalated', resolved: '🟢 Resolved' };
/** Case view as a Components V2 card. Staff notes are shown only because the view is always ephemeral to staff. */
export function caseCard(c: Case, x: Extra, history: number) {
  const t = (n: number) => `<t:${Math.floor(n / 1000)}:R>`;
  const block = (title: string, lines: string[]) => `**${title}**\n${lines.join('\n').slice(0, 900) || '-# Nothing yet.'}`;
  return panel({
    title: `🗂️ Case #${c.n} · ${c.type.toUpperCase()}`, badge: DOT[x.status],
    accent: x.status === 'resolved' ? COLOR.success : x.status === 'escalated' ? COLOR.danger : COLOR.brand,
    body: [
      `• **Member** · <@${c.userId}> · ${history} earlier case${history === 1 ? '' : 's'}\n• **Moderator** · <@${c.modId}> · ${t(c.ts)}\n• **Assigned** · ${x.assignee ? `<@${x.assignee}>` : 'nobody'}`,
      `**Reason**\n> ${(c.reason || 'No reason recorded.').slice(0, 900).replaceAll('\n', '\n> ')}`,
      block(`🔒 Staff notes (${x.notes.length})`, x.notes.slice(-3).map((n) => `<@${n.by}> ${t(n.ts)}: ${n.t.slice(0, 150)}`)),
      block(`📎 Evidence (${x.evidence.length})`, x.evidence.slice(-5).map((e) => `[${(e.desc || 'link').replace(/[[\]]/g, '')}](${e.url})`)),
      block('Recent activity', x.log.slice(-5).map((l) => `${t(l.ts)} <@${l.by}> ${l.what}${l.from || l.to ? ` (${l.from ?? '—'} → ${l.to ?? '—'})` : ''}`)),
    ],
    footer: sig('Case workflow · notes are staff-only'), ephemeral: true, dividers: true,
  });
}

const num = (c: any) => Number(c.a.id);
const done = (c: any, n: number, what: string) => audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: `casework.${what}`, phase: 'ok', detail: `#${n}` });
export const H: Record<string, Handler> = {
  async 'casework.view'(c) {
    const n = num(c), cs = c.store.get<Case>('cases', k(c.guild.id, n)); if (!cs) return eph(`No case #${n} here.`);
    const history = c.store.entries<Case>('cases', `${c.guild.id}:`).filter(([, v]) => v.userId === cs.userId && v.n < cs.n).length;
    return caseCard(cs, extraOf(c.store, c.guild.id, n), history);
  },
  async 'casework.status'(c) { const n = num(c), e = setStatus(c.store, c.guild.id, n, c.actor.id, String(c.a.status)); if (e) return `⛔ ${e}`; done(c, n, 'status'); return `✅ Case #${n} is now **${c.a.status}**.`; },
  async 'casework.assign'(c) {
    const n = num(c); let uid: string | null = null;
    if (!c.a.unassign) { const m = c.a.staff ? await c.member(c.a.staff.id) : c.actor; if (!m?.permissions.has(P.ModerateMembers)) return '⛔ Only members who can moderate can be assigned.'; uid = m.id; }
    const e = assign(c.store, c.guild.id, n, c.actor.id, uid); if (e) return `⛔ ${e}`; done(c, n, 'assign'); return uid ? `✅ Case #${n} assigned to <@${uid}>.` : `✅ Case #${n} unassigned.`;
  },
  async 'casework.note'(c) { const n = num(c), e = addNote(c.store, c.guild.id, n, c.actor.id, String(c.a.text)); if (e) return `⛔ ${e}`; done(c, n, 'note'); return `✅ Private note added to case #${n}.`; },
  async 'casework.evidence'(c) { const n = num(c), e = addEvidence(c.store, c.guild.id, n, c.actor.id, String(c.a.url), String(c.a.description ?? '')); if (e) return `⛔ ${e}`; done(c, n, 'evidence'); return `✅ Evidence added to case #${n}.`; },
};
