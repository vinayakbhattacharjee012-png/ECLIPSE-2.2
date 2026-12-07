// Builds the setup plan from a snapshot of the real server. Pure: no Discord calls, no writes.
// A plan item says exactly what would happen: create it, reuse what exists, bind a setting, keep an existing setting, or why it is blocked.
import { BASE, CATEGORIES, MODULES, presetOf, type Spec } from './presets.ts';

export const LIMITS = { channels: 500, roles: 250 } as const;
export interface SnapChannel { id: string; name: string; type: 'text' | 'voice' | 'category' | 'other'; parent?: string }
export interface SnapRole { id: string; name: string; managed: boolean; position: number }
export interface Snap {
  guildId: string; name: string; memberCount: number; ownerId?: string; icon?: string | null; boosts?: number;
  channels: SnapChannel[]; roles: SnapRole[];
  bot: { admin: boolean; manageChannels: boolean; manageRoles: boolean; viewChannel: boolean; sendMessages: boolean; topRole: number };
  /** Which configurable modules already have settings. Existing settings are never overwritten. */
  has: Record<string, boolean>;
}
export type ItemStatus = 'create' | 'exists' | 'blocked' | 'set' | 'kept';
export interface Item { id: string; module: string; kind: Spec['kind'] | 'config'; name: string; status: ItemStatus; reason?: string; warn?: string; parent?: string; private?: boolean; existingId?: string }
export interface Check { id: string; label: string; ok: boolean; detail: string }
export interface Plan { preset: string; modules: string[]; items: Item[]; checks: Check[]; summary: Record<ItemStatus, number>; canRun: boolean; blockers: string[] }

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const KIND_OF: Record<Spec['kind'], SnapChannel['type']> = { text: 'text', voice: 'voice', category: 'category', role: 'other' };

export function buildPlan(snap: Snap, presetId: string, wanted?: string[]): Plan {
  const preset = presetOf(presetId); if (!preset) throw new Error('Unknown preset.');
  const known = new Set(MODULES.map((m) => m.id)), modules = [...new Set(wanted ?? preset.modules)].filter((m) => known.has(m));
  const specs = [...BASE, ...preset.extra].filter((s) => modules.includes(s.module));
  const bot = snap.bot, items: Item[] = [], byId = new Map<string, Item>();
  const missing = (s: Spec): string | null => s.kind === 'role' ? (bot.manageRoles || bot.admin ? null : 'ECLIPSE needs the Manage Roles permission.')
    : !(bot.manageChannels || bot.admin) ? 'ECLIPSE needs the Manage Channels permission.' : s.private && !(bot.viewChannel || bot.admin) ? 'ECLIPSE needs View Channels to make a private channel.' : null;
  let newChannels = 0, newRoles = 0;
  const resolve = (s: Spec): Item => {
    const base: Item = { id: s.id, module: s.module, kind: s.kind, name: s.name, status: 'create', parent: s.parent, private: s.private };
    const n = norm(s.name);
    if (s.kind === 'role') {
      const hit = snap.roles.find((r) => norm(r.name) === n && !r.managed);
      if (hit) return { ...base, status: 'exists', existingId: hit.id, reason: 'A role with this name already exists. It is reused as is.', ...(hit.position >= bot.topRole && !bot.admin ? { warn: 'This role is above ECLIPSE\'s highest role, so ECLIPSE cannot assign it. Move ECLIPSE\'s role higher.' } : {}) };
    } else {
      const want = KIND_OF[s.kind], same = snap.channels.find((c) => norm(c.name) === n && c.type === want), clash = snap.channels.find((c) => norm(c.name) === n && c.type !== want);
      if (same) return { ...base, status: 'exists', existingId: same.id, reason: 'A channel with this name already exists. It is reused as is.' };
      if (clash) return { ...base, status: 'blocked', reason: `A ${clash.type === 'other' ? 'different kind of' : clash.type} channel named "${clash.name}" already exists. Rename it or pick another preset.` };
    }
    const why = missing(s); if (why) return { ...base, status: 'blocked', reason: why };
    s.kind === 'role' ? newRoles++ : newChannels++;
    return base;
  };
  for (const s of specs) { const it = resolve(s); items.push(it); byId.set(s.id, it); }
  // A category appears only when something inside it is created.
  for (const cat of CATEGORIES) {
    const kids = items.filter((i) => i.parent === cat.id && i.status !== 'blocked'); if (!kids.length) continue;
    const it = resolve(cat); if (it.status === 'create' && !kids.some((k) => k.status === 'create')) { newChannels--; continue; }
    items.unshift(it); byId.set(cat.id, it);
  }
  for (const it of items) { const p = it.parent && byId.get(it.parent); if (p && p.status === 'blocked' && it.status === 'create') { it.status = 'blocked'; it.reason = `The "${p.name}" category cannot be created: ${p.reason}`; newChannels--; } }
  // Channel/role capacity
  const room = (have: number, add: number, max: number) => have + add <= max;
  const chOk = room(snap.channels.length, newChannels, LIMITS.channels), roOk = room(snap.roles.length, newRoles, LIMITS.roles);
  if (!chOk) for (const it of items) if (it.status === 'create' && it.kind !== 'role') { it.status = 'blocked'; it.reason = `This server is near Discord's ${LIMITS.channels}-channel limit.`; }
  if (!roOk) for (const it of items) if (it.status === 'create' && it.kind === 'role') { it.status = 'blocked'; it.reason = `This server is near Discord's ${LIMITS.roles}-role limit.`; }
  // Configuration binds: only when nothing is configured yet.
  for (const m of MODULES) {
    if (!m.binds || !modules.includes(m.id)) continue;
    const needsChannel = !['automod', 'antiraid', 'antinuke'].includes(m.id), dep = needsChannel ? items.find((i) => i.module === m.id && i.kind === 'text' && i.id.endsWith(m.id === 'tickets' ? '.log' : '.channel')) : null;
    const base: Item = { id: `bind.${m.id}`, module: m.id, kind: 'config', name: m.binds, status: 'set' };
    if (snap.has[m.id]) items.push({ ...base, status: 'kept', reason: 'This is already configured. It will not be changed.' });
    else if (dep && dep.status === 'blocked') items.push({ ...base, status: 'blocked', reason: 'The channel it needs cannot be created.' });
    else items.push(base);
  }
  const checks: Check[] = [
    { id: 'channels', label: 'Create channels', ok: bot.manageChannels || bot.admin, detail: bot.manageChannels || bot.admin ? 'ECLIPSE can create channels.' : 'Grant Manage Channels to create channels.' },
    { id: 'roles', label: 'Create roles', ok: bot.manageRoles || bot.admin, detail: bot.manageRoles || bot.admin ? 'ECLIPSE can create roles.' : 'Grant Manage Roles to create roles.' },
    { id: 'private', label: 'Private channels', ok: bot.viewChannel || bot.admin, detail: bot.viewChannel || bot.admin ? 'ECLIPSE can see the channels it makes private.' : 'Grant View Channels to make staff-only channels.' },
    { id: 'send', label: 'Send messages', ok: bot.sendMessages || bot.admin, detail: bot.sendMessages || bot.admin ? 'ECLIPSE can post in new channels.' : 'Grant Send Messages so ECLIPSE can post logs and cards.' },
    { id: 'hierarchy', label: 'Role hierarchy', ok: !items.some((i) => i.warn), detail: items.some((i) => i.warn) ? 'Some existing roles sit above ECLIPSE. They are reused but cannot be assigned.' : 'No role position problems found.' },
    { id: 'names', label: 'Name conflicts', ok: !items.some((i) => i.status === 'blocked' && /already exists/.test(i.reason ?? '')), detail: items.some((i) => i.status === 'blocked' && /already exists/.test(i.reason ?? '')) ? 'Some names clash with a different kind of channel.' : 'No naming conflicts.' },
    { id: 'limits', label: 'Server limits', ok: chOk && roOk, detail: chOk && roOk ? `${snap.channels.length}/${LIMITS.channels} channels and ${snap.roles.length}/${LIMITS.roles} roles in use.` : 'The server is too close to a Discord limit.' },
  ];
  const summary: Record<ItemStatus, number> = { create: 0, exists: 0, blocked: 0, set: 0, kept: 0 }; for (const i of items) summary[i.status]++;
  const blockers = checks.filter((c) => !c.ok && c.id !== 'hierarchy' && c.id !== 'names').map((c) => c.detail);
  return { preset: presetId, modules, items, checks, summary, canRun: summary.create + summary.set > 0, blockers };
}
