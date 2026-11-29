import type { Store } from '../../storage/store.ts';

export interface Group { key: string; label: string; emoji: string; keys: string[]; ownerOnly?: boolean }
/** Command access groups: which registry entries each group unlocks. `root.*` = every sub-command of that root. */
export const GROUPS: Group[] = [
  { key: 'timeout', label: 'Timeout', emoji: '🕒', keys: ['mod.timeout'] }, { key: 'untimeout', label: 'Untimeout', emoji: '✅', keys: ['mod.unmute'] },
  { key: 'purge', label: 'Purge', emoji: '🧹', keys: ['mod.purge', 'clear.*'] }, { key: 'warn', label: 'Warn', emoji: '⚠️', keys: ['mod.warn', 'warn.warn'] },
  { key: 'role', label: 'Role Toggle', emoji: '🏷️', keys: ['role.*', 'mod.role'] }, { key: 'kick', label: 'Kick', emoji: '🔨', keys: ['mod.kick'] },
  { key: 'ban', label: 'Ban', emoji: '🔨', keys: ['mod.ban', 'mod.tempban', 'mod.softban', 'mod.massban'] }, { key: 'unban', label: 'Unban', emoji: '✅', keys: ['mod.unban'] },
  { key: 'automod', label: 'AutoMod', emoji: '🤖', keys: ['automod.*'] }, { key: 'jail', label: 'Jail', emoji: '⛓️', keys: ['jail.*', 'unjail.*'] },
  { key: 'lock', label: 'Lock & Slowmode', emoji: '🔒', keys: ['mod.lock', 'mod.unlock', 'mod.slowmode', 'mod.nuke'] },
  { key: 'antinuke', label: 'Anti-Nuke', emoji: '🛡️', keys: [], ownerOnly: true },
];
export interface Access { roles: string[]; users: string[] }
export const accessCfg = (s: Store, gid: string): Record<string, Access> => s.get<Record<string, Access>>('cfg:access', gid) ?? {};
const matches = (g: Group, root: string, name: string) => g.keys.some((k) => (k.endsWith('.*') ? root === k.slice(0, -2) : `${root}.${name}` === k));

/** True when a configured access group lets this member run the command. Never applies to hard-tier (owner/extra-owner) commands. */
export function accessGranted(s: Store, gid: string, member: { id: string; roles: { cache: { has(id: string): boolean } } }, base: { root: string; name: string; tier?: number }): boolean {
  if (base.tier !== undefined) return false;
  const cfg = accessCfg(s, gid);
  return GROUPS.some((g) => { const a = cfg[g.key]; return !g.ownerOnly && a && matches(g, base.root, base.name) && (a.users.includes(member.id) || a.roles.some((r) => member.roles.cache.has(r))); });
}
