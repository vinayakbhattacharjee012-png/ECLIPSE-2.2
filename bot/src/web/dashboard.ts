import { PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { audit } from '../core/audit.ts';
import type { Store } from '../storage/store.ts';
import { cfgOf as amCfg } from '../modules/automod.ts';
import { arm, cfgOf as backupCfg, listSnaps } from '../modules/backups/index.ts';
import { cfgOf as secCfg, saveSec, type Punish } from '../modules/security/engine.ts';
import { raidCfg, saveRaid } from '../modules/security/raid.ts';
import { staffTier } from '../modules/staff/tiers.ts';
import { setGcfg } from '../modules/util.ts';

export const PUNISH: Punish[] = ['ban', 'kick', 'strip', 'quarantine'], BACKUP_HOURS = [0, 6, 12, 24, 48, 168];
/** Who may open a server in the web dashboard: its owner or anyone with Manage Server, as the bot sees them right now. */
export const canManage = (g: Pick<Guild, 'ownerId'>, m: Pick<GuildMember, 'id' | 'permissions'>) => m.id === g.ownerId || m.permissions.has(P.ManageGuild);

/** Everything the dashboard shows for one server. `rank` tells the page which controls this person may change. */
export function readSettings(s: Store, g: Guild, m: GuildMember) {
  const sec = secCfg(s, g.id), raid = raidCfg(s, g.id), am = amCfg(s, g.id), b = backupCfg(s, g.id), snaps = listSnaps(s, g.id), tier = staffTier(s, g, m);
  return {
    guild: { id: g.id, name: g.name, icon: g.iconURL({ size: 128 }), members: g.memberCount },
    rank: { tier, owner: tier === 0, security: tier <= 1 },
    prefix: s.get<string>('cfg:prefix', g.id) ?? 'e.',
    antinuke: { on: sec.on, beast: !!sec.beast, recovery: !!sec.recovery, autoLock: !!sec.autoLock, autoRestore: sec.autoRestore, punish: sec.punish, whitelisted: sec.trusted.length },
    antiraid: { on: raid.on, active: !!raid.active },
    automod: Object.fromEntries(Object.entries(am.rules).map(([k, r]) => [k, r.on])),
    backups: { hours: b.hours, snapshots: snaps.length, latest: snaps[0]?.snap.ts ?? null, dmMe: !!b.dm?.includes(m.id) },
    incidents: sec.incidents.slice(-10).reverse().map((x) => ({ ts: x.ts, guard: x.guard, by: x.by, note: x.note.slice(0, 160) })),
    counts: { autoresponders: s.get<any>('cfg:autoresponder', g.id)?.items?.length ?? 0, tags: s.entries('tag', `${g.id}:`).length },
  };
}

type Patch = Record<string, any>;
/** Apply one dashboard change after checking it field by field. Security needs Owner/Extra Owner; Beast Mode and punishment need the Owner, exactly like the slash commands. */
export function applyPatch(s: Store, client: any, g: Guild, m: GuildMember, p: Patch): { ok: true } | { ok: false; error: string } {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: 'Bad request.' };
  const tier = staffTier(s, g, m), bool = (v: unknown) => typeof v === 'boolean', changed: string[] = [];
  if ('prefix' in p) {
    const v = String(p.prefix ?? '').trim(); if (!v || v.length > 8 || /\s/.test(v)) return { ok: false, error: 'Prefix must be 1-8 characters with no spaces.' };
    s.set('cfg:prefix', g.id, v); changed.push(`prefix=${v}`);
  }
  if (p.antinuke) {
    if (tier > 1) return { ok: false, error: 'Only the Owner and Extra Owners can change security settings.' };
    const a = p.antinuke, sec = secCfg(s, g.id);
    for (const k of ['on', 'recovery', 'autoLock', 'autoRestore'] as const) if (k in a) { if (!bool(a[k])) return { ok: false, error: `${k} must be true or false.` }; (sec as any)[k] = a[k]; changed.push(`antinuke.${k}=${a[k]}`); }
    if ('beast' in a || 'punish' in a) {
      if (tier !== 0) return { ok: false, error: 'Only the server owner can change Beast Mode or the punishment.' };
      if ('beast' in a) { if (!bool(a.beast)) return { ok: false, error: 'beast must be true or false.' }; sec.beast = a.beast; changed.push(`beast=${a.beast}`); }
      if ('punish' in a) { if (!PUNISH.includes(a.punish)) return { ok: false, error: `Punishment must be one of ${PUNISH.join(', ')}.` }; sec.punish = a.punish; changed.push(`punish=${a.punish}`); }
    }
    saveSec(s, g.id, sec);
  }
  if (p.antiraid && 'on' in p.antiraid) {
    if (tier > 1) return { ok: false, error: 'Only the Owner and Extra Owners can change security settings.' };
    if (!bool(p.antiraid.on)) return { ok: false, error: 'on must be true or false.' };
    const r = raidCfg(s, g.id); r.on = p.antiraid.on; saveRaid(s, g.id, r); changed.push(`antiraid=${r.on}`);
  }
  if (p.automod) {
    const am = amCfg(s, g.id);
    for (const [k, v] of Object.entries(p.automod)) { if (!am.rules[k] || !bool(v)) return { ok: false, error: `Unknown AutoMod rule or value: ${k}.` }; am.rules[k].on = v as boolean; changed.push(`automod.${k}=${v}`); }
    setGcfg(s, g.id, 'automod', am);
  }
  if (p.backups) {
    if (tier > 1) return { ok: false, error: 'Only the Owner and Extra Owners can change backups.' };
    const b = backupCfg(s, g.id);
    if ('hours' in p.backups) { if (!BACKUP_HOURS.includes(p.backups.hours)) return { ok: false, error: 'Unsupported backup interval.' }; b.hours = p.backups.hours; changed.push(`backup.hours=${b.hours}`); }
    if ('dmMe' in p.backups) { if (!bool(p.backups.dmMe)) return { ok: false, error: 'dmMe must be true or false.' }; b.dm = p.backups.dmMe ? [...new Set([...(b.dm ?? []), m.id])].slice(0, 5) : (b.dm ?? []).filter((x) => x !== m.id); changed.push(`backup.dm=${p.backups.dmMe}`); }
    s.set('cfg:backup', g.id, b); if ('hours' in p.backups) arm({ store: s }, g.id);
  }
  if (!changed.length) return { ok: false, error: 'Nothing to change.' };
  audit(s, client, { guildId: g.id, userId: m.id, feature: 'web.dashboard', phase: 'ok', detail: changed.join(', ').slice(0, 300) });
  return { ok: true };
}
