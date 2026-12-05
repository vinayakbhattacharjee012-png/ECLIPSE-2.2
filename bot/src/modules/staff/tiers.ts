import type { Store } from '../../storage/store.ts';

export type Tier = 0 | 1 | 2 | 3 | 4;
export const TIER_NAMES = ['Server Owner', 'Extra Owner', 'Trusted Mod', 'Extra Mod', 'None'] as const;
export type Slot = '1' | '2' | '3';
export type StaffCfg = Record<Slot, { u: string[]; r: string[] }>;

export const emptyStaff = (): StaffCfg => ({
  '1': { u: [], r: [] },
  '2': { u: [], r: [] },
  '3': { u: [], r: [] },
});

export const staffCfg = (s: Store, gid: string): StaffCfg => ({ ...emptyStaff(), ...(s.get<StaffCfg>('cfg:staff', gid) ?? {}) });

/** Highest rank wins (0 best). The real guild owner is always tier 0. */
export function tierOf(cfg: StaffCfg, ownerId: string, userId: string, roleIds: string[]): Tier {
  if (userId === ownerId) return 0;
  for (const s of ['1', '2', '3'] as Slot[]) {
    if (cfg[s].u.includes(userId) || cfg[s].r.some((r) => roleIds.includes(r))) return Number(s) as Tier;
  }
  return 4;
}

export const staffTier = (s: Store, g: { id: string; ownerId: string }, m: { id: string; roles: { cache: { keys(): Iterable<string> } } }): Tier =>
  tierOf(staffCfg(s, g.id), g.ownerId, m.id, [...m.roles.cache.keys()]);

/** Feature gate. `tier` = hard rank requirement (Discord perms don't substitute). Otherwise Discord perm OR delegated `grant` rank. */
export function authorize(req: { perms: bigint; grant?: number; tier?: number }, tier: Tier, hasPerm: boolean): boolean {
  if (req.tier !== undefined) return tier <= req.tier;
  return req.perms === 0n || hasPerm || (req.grant !== undefined && tier <= req.grant);
}

/** Who may assign which slot: only the owner makes Extra Owners; owner + Extra Owners manage mods. */
export const canAssign = (actor: Tier, slot: Slot) => (slot === '1' ? actor === 0 : actor <= 1);

/** Moderation target rule: you cannot act on staff of equal/higher rank (owner exempt). */
export const outranked = (actor: Tier, target: Tier) => actor !== 0 && target <= 3 && actor >= target;

export const exemptMultiplier = (tier: Tier, severity: 'low' | 'high') => (tier <= 1 ? Infinity : tier === 2 && severity === 'low' ? 2 : 1);
