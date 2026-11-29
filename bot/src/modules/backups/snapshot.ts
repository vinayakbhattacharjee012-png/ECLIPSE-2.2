/** Pure snapshot (de)serialisation + diff. Structural "Like" types so tests use plain objects; discord.js Guild satisfies them. */
export interface RoleLike { id: string; name: string; color: number; hoist: boolean; mentionable: boolean; permissions: { bitfield: bigint }; position: number; managed: boolean }
export interface OwLike { id: string; type: number; allow: { bitfield: bigint }; deny: { bitfield: bigint } }
export interface ChLike { id: string; name: string; type: number; parentId: string | null; rawPosition?: number; topic?: string | null; nsfw?: boolean; rateLimitPerUser?: number; bitrate?: number; userLimit?: number; permissionOverwrites?: { cache: Map<string, OwLike> } }
export interface GuildLike { id: string; name: string; verificationLevel: number; defaultMessageNotifications: number; explicitContentFilter: number; afkTimeout: number; preferredLocale: string; premiumProgressBarEnabled: boolean; roles: { cache: Map<string, RoleLike> }; channels: { cache: Map<string, ChLike> } }

export interface RoleSnap { id: string; name: string; color: number; hoist: boolean; mentionable: boolean; perms: string; pos: number }
export interface OwSnap { type: number; id: string; allow: string; deny: string }
export interface ChSnap { id: string; name: string; type: number; parent: string | null; pos: number; topic?: string; nsfw?: boolean; slow?: number; bitrate?: number; limit?: number; ow: OwSnap[] }
export interface Snap { v: 1; ts: number; guild: { name: string; verificationLevel: number; defaultMessageNotifications: number; explicitContentFilter: number; afkTimeout: number; preferredLocale: string; premiumProgressBarEnabled: boolean }; roles: RoleSnap[]; channels: ChSnap[] }

export const CATEGORY = 4, SNAP_TYPES = new Set([0, 2, 4, 5, 13, 15, 16]); // text, voice, category, announcement, stage, forum, media

export function serialize(g: GuildLike, now = Date.now()): Snap {
  const roles = [...g.roles.cache.values()].filter((r) => !r.managed && r.id !== g.id).map((r) => ({ id: r.id, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, perms: String(r.permissions.bitfield), pos: r.position })).sort((a, b) => a.pos - b.pos);
  const channels = [...g.channels.cache.values()].filter((c) => SNAP_TYPES.has(c.type)).map((c): ChSnap => ({
    id: c.id, name: c.name, type: c.type, parent: c.parentId, pos: c.rawPosition ?? 0, ...(c.topic ? { topic: c.topic } : {}), ...(c.nsfw ? { nsfw: true } : {}), ...(c.rateLimitPerUser ? { slow: c.rateLimitPerUser } : {}),
    ...(c.bitrate ? { bitrate: c.bitrate } : {}), ...(c.userLimit ? { limit: c.userLimit } : {}),
    ow: [...(c.permissionOverwrites?.cache.values() ?? [])].map((o) => ({ type: o.type, id: o.id, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) })) })).sort((a, b) => (a.type === CATEGORY ? -1 : 0) - (b.type === CATEGORY ? -1 : 0) || a.pos - b.pos);
  const { name, verificationLevel, defaultMessageNotifications, explicitContentFilter, afkTimeout, preferredLocale, premiumProgressBarEnabled } = g;
  return { v: 1, ts: now, guild: { name, verificationLevel, defaultMessageNotifications, explicitContentFilter, afkTimeout, preferredLocale, premiumProgressBarEnabled }, roles, channels };
}

export interface Diff { missingRoles: RoleSnap[]; missingChannels: ChSnap[]; extraRoles: number; extraChannels: number }
const key = (c: { name: string; type: number }) => `${c.type === CATEGORY ? 'c' : 'x'}:${c.name}`;
/** What exists in the snapshot but not live (matched by name / category-ness), plus how much exists live but not in the snapshot. Restore only ever adds. */
export function diff(s: Snap, g: GuildLike): Diff {
  const liveRoles = new Set([...g.roles.cache.values()].map((r) => r.name)), liveCh = new Set([...g.channels.cache.values()].filter((c) => SNAP_TYPES.has(c.type)).map(key));
  const snapRoles = new Set(s.roles.map((r) => r.name)), snapCh = new Set(s.channels.map(key));
  return { missingRoles: s.roles.filter((r) => !liveRoles.has(r.name)), missingChannels: s.channels.filter((c) => !liveCh.has(key(c))),
    extraRoles: [...g.roles.cache.values()].filter((r) => !r.managed && r.id !== g.id && !snapRoles.has(r.name)).length, extraChannels: [...liveCh].filter((k) => !snapCh.has(k)).length };
}
export const summarize = (d: Diff) => `Missing: **${d.missingRoles.length}** roles, **${d.missingChannels.length}** channels · Not in snapshot: ${d.extraRoles} roles, ${d.extraChannels} channels`;
