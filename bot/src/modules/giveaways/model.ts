// Giveaway Engine 3.0: data model and lifecycle state machine. Pure, no Discord or storage access.
import { randomInt } from 'node:crypto';

export const STATUSES = ['draft', 'scheduled', 'starting', 'active', 'paused', 'ending', 'drawing', 'pending_verification', 'completed', 'cancelled', 'failed'] as const;
export type Status = (typeof STATUSES)[number];
export const KINDS = ['standard', 'multi', 'role', 'invite', 'activity', 'custom', 'scheduled', 'recurring', 'milestone', 'sponsored'] as const;
export type Kind = (typeof KINDS)[number];

/** Allowed moves. Everything else is refused, which is what stops duplicate completion and resurrecting cancelled giveaways. */
const NEXT: Record<Status, Status[]> = {
  draft: ['scheduled', 'starting', 'cancelled'],
  scheduled: ['starting', 'draft', 'cancelled', 'failed'],
  starting: ['active', 'failed', 'cancelled'],
  active: ['paused', 'ending', 'cancelled'],
  paused: ['active', 'ending', 'cancelled'],
  ending: ['drawing', 'failed'],
  drawing: ['pending_verification', 'completed', 'failed'],
  pending_verification: ['completed', 'drawing', 'cancelled'], // drawing = replacement winner
  completed: ['drawing'], // drawing = reroll
  cancelled: [],
  failed: ['starting', 'ending', 'draft', 'cancelled'],
};
export const canMove = (from: Status, to: Status) => NEXT[from].includes(to);
export const isFinal = (s: Status) => s === 'completed' || s === 'cancelled';
/** Statuses where entries are open or the giveaway is waiting for a clock. */
export const isLive = (s: Status) => s === 'active' || s === 'paused' || s === 'scheduled' || s === 'starting';
/** Statuses where staff can still change the setup. */
export const isEditable = (s: Status) => s === 'draft' || s === 'scheduled' || s === 'active' || s === 'paused';

export type Req =
  | { t: 'role'; role: string }
  | { t: 'role_any'; roles: string[] }
  | { t: 'no_role'; role: string }
  | { t: 'acct_days'; n: number }
  | { t: 'server_days'; n: number }
  | { t: 'level'; n: number }
  | { t: 'coins'; n: number }
  | { t: 'invites'; n: number }
  | { t: 'msgs'; n: number }
  | { t: 'week_msgs'; n: number }
  | { t: 'verified' };

export type Bonus =
  | { t: 'role'; role: string; n: number }
  | { t: 'verified'; n: number }
  | { t: 'invites'; per: number; cap?: number }
  | { t: 'msgs'; per: number; cap?: number }
  | { t: 'week'; per: number; cap?: number }
  | { t: 'event'; n: number; from: number; to: number };

export interface Draw {
  n: number; ts: number; kind: 'initial' | 'reroll' | 'replace'; method: 'secure-weighted' | 'secure-uniform';
  /** Entrants that were still eligible at draw time, their total tickets, and how many were dropped on re-check. */
  eligible: number; weight: number; dropped: number; requested: number; winners: string[]; excluded: number;
  /** SHA-256 prefix of the final entry list. It shows the list did not change afterwards; it is not proof of fair randomness. */
  digest: string; by: string;
}

export interface Giveaway {
  v: 3; id: string; gid: string; kind: Kind; status: Status;
  prize: string; prizeType?: string; prizeValue?: string; description?: string; imageUrl?: string; sponsor?: string;
  host: string; ch: string; announceCh?: string; msg?: string; pingRole?: string;
  winners: number; created: number; updated: number; startAt: number; endAt: number; /** Length of the entry period. endAt = start + durMs when it opens. */ durMs: number; remainingMs?: number; endedAt?: number;
  reqs: Req[]; activity: { mode: 'all' | 'any'; reqs: Req[] }; bypassRoles: string[]; bonuses: Bonus[];
  maxEntries?: number; entryCost?: number; revalidate: boolean; showList: 'all' | 'staff';
  claim: { hours: number; ch?: string; review: boolean };
  style: { accent?: number; footer?: string; button?: string; success?: string; completion?: string };
  dmWinner: boolean;
  repeat?: { everyMs: number; left?: number };
  milestone?: { members: number };
  count: number; weight: number;
  won: string[]; dq: string[]; draws: Draw[];
  /** Which one-time automations already fired, so a restart or a repeat tick never sends them twice. */
  fired: { upcoming?: boolean; soon?: boolean; done?: boolean; spawned?: boolean; log?: boolean; mile?: number[] };
  job?: string; tok?: string; error?: string; legacy?: string; failedFrom?: Status; schema?: number;
}

export interface Entry { uid: string; w: number; ts: number; paid?: number; lines: string[] }
export type ClaimStatus = 'pending' | 'confirmed' | 'approved' | 'rejected' | 'expired';
export interface Claim { uid: string; status: ClaimStatus; ts: number; deadline?: number; by?: string; reminded?: boolean; escalated?: boolean }
export interface AuditRec { ts: number; by: string; act: string; detail: string }
export interface GwSettings {
  announceCh?: string; logCh?: string; claimH: number; upcomingMin: number; soonMin: number;
  claimRemind: boolean; escalate: boolean; autoReplace: boolean; adminDone: boolean; milestones: number[];
}
export const DEFAULT_SETTINGS: GwSettings = { claimH: 0, upcomingMin: 0, soonMin: 60, claimRemind: true, escalate: true, autoReplace: false, adminDone: true, milestones: [] };

export const LIMITS = { maxMs: 90 * 86_400_000, minMs: 10_000, winners: 20, weightCap: 25, activeMax: 25, claimHours: 168, perGuildTotal: 5000, repeatMax: 52 } as const;

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newId = (taken: (id: string) => boolean): string => {
  for (let n = 0; n < 50; n++) { let s = ''; for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)]; if (!taken(s)) return s; }
  throw new Error('could not allocate a giveaway id');
};

/** Move to a new status or throw. The caller saves the record afterwards, in the same tick. */
export function move(g: Giveaway, to: Status, now = Date.now()): Giveaway {
  if (!canMove(g.status, to)) throw new Error(`Invalid giveaway transition: ${g.status} → ${to}`);
  if (to === 'failed') g.failedFrom = g.status;
  g.status = to; g.updated = now; return g;
}

export function blank(p: Partial<Giveaway> & Pick<Giveaway, 'id' | 'gid' | 'prize' | 'host' | 'ch'>, now = Date.now()): Giveaway {
  return {
    v: 3, kind: 'standard', status: 'draft', winners: 1, created: now, updated: now, startAt: now, endAt: now + 3_600_000, durMs: 3_600_000,
    reqs: [], activity: { mode: 'all', reqs: [] }, bypassRoles: [], bonuses: [], revalidate: true, showList: 'all', claim: { hours: 0, review: false }, style: {}, dmWinner: true,
    count: 0, weight: 0, won: [], dq: [], draws: [], fired: {}, ...p,
  };
}
