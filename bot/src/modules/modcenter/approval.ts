// Four-eyes approval for sensitive removals. A request does nothing until a different staff member with the right permission approves it,
// and an approval is only recorded as done after Discord accepts the action.
import { PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { isFlagOn } from '../../core/flags.ts';
import { checkTarget } from '../../core/hierarchy.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps } from '../../core/types.ts';
import { outranked, staffTier } from '../staff/tiers.ts';
import { addCase } from '../util.ts';

type D = Pick<Deps, 'store' | 'client'>;
export const KINDS = ['ban', 'tempban', 'softban', 'kick'] as const;
export type Kind = (typeof KINDS)[number];
export interface ApprovalCfg { on: boolean; actions: Kind[] }
export interface Req { id: number; kind: Kind; userId: string; reason: string; hours?: number; days?: number; by: string; ts: number; status: 'pending' | 'approved' | 'denied' | 'expired' | 'failed' | 'cancelled'; decidedBy?: string; decidedAt?: number; note?: string; caseN?: number }
export const TTL = 48 * 3600_000, MAX_PENDING = 25;
export const cfgOf = (s: D['store'], gid: string): ApprovalCfg => { const c = s.get<Partial<ApprovalCfg>>('cfg:modapproval', gid); return { on: !!c?.on, actions: (c?.actions ?? [...KINDS]).filter((k): k is Kind => (KINDS as readonly string[]).includes(k)) }; };
export function saveCfg(s: D['store'], gid: string, x: { on?: unknown; actions?: unknown }): string | null {
  const cur = cfgOf(s, gid); if (x.actions !== undefined) { if (!Array.isArray(x.actions) || x.actions.some((a) => !(KINDS as readonly string[]).includes(a))) return `Actions must be from: ${KINDS.join(', ')}.`; cur.actions = [...new Set(x.actions)] as Kind[]; }
  if (x.on !== undefined) { if (typeof x.on !== 'boolean') return 'on must be true or false.'; cur.on = x.on; } if (cur.on && !cur.actions.length) return 'Pick at least one action that needs approval.';
  s.set('cfg:modapproval', gid, cur); return null;
}
const key = (gid: string, id: number) => `${gid}:${id}`;
export const reqs = (s: D['store'], gid: string): Req[] => (s.entries<Req>('modreq', `${gid}:`) as [string, Req][]).map(([, v]) => v).sort((a, b) => b.id - a.id);
const permFor = (k: Kind) => (k === 'kick' ? P.KickMembers : P.BanMembers);

/** Whether this action must wait for approval. The server owner is the only bypass. */
export const needsApproval = (s: D['store'], g: { id: string; ownerId: string }, actorId: string, kind: string): boolean => { if (!isFlagOn(s, g.id, 'modcenter')) return false; const c = cfgOf(s, g.id); return c.on && actorId !== g.ownerId && c.actions.includes(kind as Kind); };

export function submit(s: D['store'], gid: string, r: { kind: Kind; userId: string; reason: string; hours?: number; days?: number; by: string }, now = Date.now()): { ok: true; req: Req } | { ok: false; error: string } {
  const open = reqs(s, gid).filter((x) => x.status === 'pending' && now - x.ts < TTL);
  if (open.some((x) => x.by === r.by && x.userId === r.userId && x.kind === r.kind)) return { ok: false, error: 'You already have this request waiting for approval.' };
  if (open.length >= MAX_PENDING) return { ok: false, error: `The approval queue is full (${MAX_PENDING}). Ask staff to clear it first.` };
  const id = s.upd<{ n: number }>('modreqCtr', gid, () => ({ n: 0 }), (v) => { v.n++; }).n; const req: Req = { id, status: 'pending', ts: now, ...r, reason: r.reason.slice(0, 400) };
  s.set('modreq', key(gid, id), req); return { ok: true, req };
}

/** Approve or deny. Returns an error string, or the finished request. Never records success unless Discord accepted the action. */
export async function decide(d: D, g: Guild, id: number, approver: GuildMember, approve: boolean, note = '', now = Date.now()): Promise<{ ok: false; error: string } | { ok: true; req: Req }> {
  const req = d.store.get<Req>('modreq', key(g.id, id)); if (!req) return { ok: false, error: `No request #${id}.` };
  if (req.status !== 'pending') return { ok: false, error: `Request #${id} is already ${req.status}.` };
  const fin = (patch: Partial<Req>) => { const r = d.store.set<Req>('modreq', key(g.id, id), { ...req, decidedBy: approver.id, decidedAt: now, ...patch }); audit(d.store, d.client, { guildId: g.id, userId: approver.id, feature: 'modcenter.decide', phase: r.status === 'approved' || r.status === 'denied' ? 'ok' : 'fail', detail: `#${id} ${req.kind} ${req.userId} → ${r.status}` }); return { ok: true as const, req: r }; };
  if (now - req.ts > TTL) return fin({ status: 'expired' });
  if (approver.id === req.by) return { ok: false, error: 'You cannot approve your own request. Another staff member must.' };
  if (!approver.permissions.has(permFor(req.kind)) && approver.id !== g.ownerId) return { ok: false, error: `You need the ${req.kind === 'kick' ? 'Kick' : 'Ban'} Members permission to decide this.` };
  if (!approve) return fin({ status: 'denied', note: note.slice(0, 200) });
  const me = g.members.me; if (!me?.permissions.has(permFor(req.kind))) return fin({ status: 'failed', note: `ECLIPSE is missing the ${req.kind === 'kick' ? 'Kick' : 'Ban'} Members permission.` });
  const member = await g.members.fetch(req.userId).catch(() => null);
  if (member) { const why = checkTarget(g, approver, member) ?? (outranked(staffTier(d.store, g, approver), staffTier(d.store, g, member)) ? 'The target holds an equal or higher staff rank.' : null); if (why) return fin({ status: 'failed', note: why }); }
  else if (req.kind === 'kick') return fin({ status: 'failed', note: 'That user is not in the server any more.' });
  const reason = `${req.reason} | requested by ${req.by}, approved by ${approver.user.tag}`.slice(0, 512);
  try {
    if (req.kind === 'kick') await member!.kick(reason);
    else { const secs = Math.min(7, Math.max(0, req.days ?? 0)) * 86400; await g.members.ban(req.userId, { deleteMessageSeconds: req.kind === 'softban' ? Math.max(86400, secs) : secs, reason }); if (req.kind === 'softban') await g.members.unban(req.userId, reason);
      if (req.kind === 'tempban') { const h = Math.min(720, Math.max(1, req.hours ?? 24)); schedule(d as Deps, { at: Date.now() + h * 3600_000, kind: 'unban', module: 'moderation', guildId: g.id, data: { userId: req.userId } }); } }
  } catch (e) { return fin({ status: 'failed', note: `Discord refused: ${(e as Error).message}`.slice(0, 200) }); }
  const c = addCase(d.store, g.id, req.kind, req.userId, req.by, `${req.reason}${req.kind === 'tempban' ? ` (tempban ${req.hours ?? 24}h)` : ''} (approved by ${approver.user.tag})`);
  return fin({ status: 'approved', caseN: c.n, note: note.slice(0, 200) });
}
export function cancel(s: D['store'], gid: string, id: number, by: string): string | null { const r = s.get<Req>('modreq', key(gid, id)); if (!r) return `No request #${id}.`; if (r.status !== 'pending') return `Request #${id} is already ${r.status}.`; if (r.by !== by) return 'Only the person who made the request can cancel it.'; s.set('modreq', key(gid, id), { ...r, status: 'cancelled', decidedBy: by, decidedAt: Date.now() }); return null; }
