import { ActionRowBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { gate, refuse } from '../../core/guard.ts';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { canAssign, staffCfg, staffTier, TIER_NAMES, type Slot, type StaffCfg, type Tier } from './tiers.ts';
import { COLOR } from '../../ui/theme.ts';
import * as T from './tasks.ts';
import { cards as osCards } from '../../web/commandos.ts';

const SLOTS: Slot[] = ['1', '2', '3'];
const list = (c: StaffCfg, s: Slot) => [...c[s].u.map((u) => `<@${u}>`), ...c[s].r.map((r) => `<@&${r}>`)].join(' ') || '—';

/** Pure membership edit. Returns an error string or the new config. Owner/bots/@everyone are never stored. */
export function assign(cfg: StaffCfg, actor: Tier, slot: Slot, users: string[], roles: string[], o: { ownerId: string; everyoneId: string; botIds?: string[] }): StaffCfg | string {
  if (!canAssign(actor, slot)) return slot === '1' ? 'Only the Server Owner can manage Extra Owners.' : 'Only the Server Owner and Extra Owners can manage this tier.';
  if (users.some((u) => u === o.ownerId)) return 'The Server Owner already holds the top tier.';
  if (users.some((u) => o.botIds?.includes(u))) return 'Bots cannot hold staff tiers.';
  if (roles.includes(o.everyoneId)) return '@everyone cannot hold a staff tier.';
  const next = structuredClone(cfg), others = SLOTS.filter((s) => s !== slot);
  next[slot] = { u: [...new Set(users)].slice(0, 25), r: [...new Set(roles)].slice(0, 25) };
  for (const s of others) { next[s].u = next[s].u.filter((u) => !users.includes(u)); next[s].r = next[s].r.filter((r) => !roles.includes(r)); } // one tier per principal
  return next;
}

const sel = (d: Deps, mid: string, gid: string): Slot => (d.store.get<Slot>('staffui', `${gid}:${mid}`) ?? '2');

function render(g: Guild, cfg: StaffCfg, slot: Slot, tier: Tier) {
  const tierSel = new StringSelectMenuBuilder().setCustomId('staff:tier').setPlaceholder('Tier to edit').addOptions(SLOTS.map((s) => ({ label: TIER_NAMES[Number(s)], value: s, default: s === slot })));
  const users = new UserSelectMenuBuilder().setCustomId('staff:users').setPlaceholder(`Members in ${TIER_NAMES[Number(slot)]}`).setMinValues(0).setMaxValues(25).setDefaultUsers(cfg[slot].u);
  const roleSel = new RoleSelectMenuBuilder().setCustomId('staff:roles').setPlaceholder(`Roles in ${TIER_NAMES[Number(slot)]}`).setMinValues(0).setMaxValues(25).setDefaultRoles(cfg[slot].r.filter((r) => g.roles.cache.has(r)));
  return panel({ title: 'Staff & Trust', badge: `Your rank: **${TIER_NAMES[tier]}**`, accent: COLOR.brand, icon: 'shield', ephemeral: true,
    body: [rows([['Server Owner', `<@${g.ownerId}>`], ['Extra Owners', list(cfg, '1')], ['Trusted Mods', list(cfg, '2')], ['Extra Mods', list(cfg, '3')]]),
      `Editing **${TIER_NAMES[Number(slot)]}**. Pick members/roles below; the selection becomes the full list for this tier.\n> Extra Owners: Server Owner only · Mods: Owner + Extra Owners`],
    controls: [tierSel, users, roleSel].map((c) => new ActionRowBuilder<any>().addComponents(c)), footer: 'Changes are audit-logged' });
}

export const H: Record<string, Handler> = {
  async 'staff.command-os'(c) {
    const cs = osCards({ store: c.store, client: c.client } as any, c.guild);
    return panel({ title: 'Command OS', accent: COLOR.brand, icon: 'shield', ephemeral: true, body: [rows(cs.map((x) => [x.title, `**${x.value}** · ${x.detail}`]))] });
  },
  async 'staff.task-add'(c) {
    const r = T.add(c.store, c.guild.id, c.actor.id, String(c.a.title ?? ''), c.a.user?.id ?? null);
    if (typeof r === 'string') return `⚠️ ${r}`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'staff.task.add', phase: 'ok', detail: `#${r.id} ${r.title}`.slice(0, 200) });
    return `✅ Task **#${r.id}** added${r.assignee ? ` for <@${r.assignee}>` : ''}: ${r.title}`;
  },
  async 'staff.task-list'(c) {
    const f = String(c.a.filter ?? 'open'), tasks = T.tasksOf(c.store, c.guild.id, f === 'done' ? { status: 'done' } : f === 'mine' ? { status: 'open', assignee: c.actor.id } : { status: 'open' });
    const lines = tasks.map((t) => `**#${t.id}** ${t.title}${t.assignee ? ` · <@${t.assignee}>` : ''}${t.status === 'done' ? ` · done by <@${t.doneBy}>` : ''}`);
    return panel({ title: `Staff tasks · ${f}`, accent: COLOR.brand, icon: 'shield', ephemeral: true, body: [lines.join('\n') || 'No tasks here.'] });
  },
  async 'staff.task-done'(c) {
    const r = T.complete(c.store, c.guild.id, Number(c.a.id), c.actor.id); if (typeof r === 'string') return `⚠️ ${r}`;
    if (!r.changed) return `✅ Task **#${r.task.id}** was already done by <@${r.task.doneBy}>.`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'staff.task.done', phase: 'ok', detail: `#${r.task.id}` });
    return `✅ Task **#${r.task.id}** marked done.`;
  },
  async 'staff.task-remove'(c) {
    if (!T.remove(c.store, c.guild.id, Number(c.a.id))) return `⚠️ No task #${c.a.id}.`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'staff.task.remove', phase: 'ok', detail: `#${c.a.id}` });
    return `🗑️ Task #${c.a.id} removed.`;
  },
  async 'staff.panel'(c) { const t = staffTier(c.store, c.guild, c.actor); return render(c.guild, staffCfg(c.store, c.guild.id), '2', t); },
  async 'trust.trust'(c) {
    const slot = ({ extra_owner: '1', trusted_mod: '2', extra_mod: '3' } as Record<string, Slot>)[String(c.a.tier)]; if (!slot) return 'tier: extra_owner | trusted_mod | extra_mod';
    const id = c.a.user?.id ?? c.a.role?.id; if (!id) return 'Provide a user or a role.';
    const cfg = staffCfg(c.store, c.guild.id), key = c.a.user ? 'u' : 'r', cur = cfg[slot][key], list = c.a.remove ? cur.filter((x) => x !== id) : [...new Set([...cur, id])];
    return apply(c, slot, key === 'u' ? list : cfg[slot].u, key === 'r' ? list : cfg[slot].r, c.a.user ? [c.a.user] : []);
  },
};

function apply(c: HCtx, slot: Slot, users: string[], roles: string[], objs: any[]) {
  const r = assign(staffCfg(c.store, c.guild.id), staffTier(c.store, c.guild, c.actor), slot, users, roles, { ownerId: c.guild.ownerId, everyoneId: c.guild.id, botIds: objs.filter((u) => u.bot).map((u) => u.id) });
  if (typeof r === 'string') return `⛔ ${r}`;
  c.store.set('cfg:staff', c.guild.id, r); return `✅ ${TIER_NAMES[Number(slot)]}: ${list(r, slot)}`;
}

export const component: Module['component'] = async (i, d) => {
  const why = gate(d, i, { feature: 'staff.panel', module: 'staff', tier: 1 }); if (why) return void refuse(i, why);
  const gid = i.guildId, key = `${gid}:${i.message.id}`, tier = staffTier(d.store, i.guild, i.member), cfg = staffCfg(d.store, gid);
  let slot = sel(d, i.message.id, gid);
  if (i.customId === 'staff:tier') { slot = i.values[0] as Slot; d.store.set('staffui', key, slot); return void i.update(edit(render(i.guild, cfg, slot, tier))); }
  const users = i.customId === 'staff:users' ? [...i.values] : cfg[slot].u, roles = i.customId === 'staff:roles' ? [...i.values] : cfg[slot].r;
  const bots = i.customId === 'staff:users' ? [...i.users.values()].filter((u: any) => u.bot).map((u: any) => u.id) : [];
  const r = assign(cfg, tier, slot, users, roles, { ownerId: i.guild.ownerId, everyoneId: gid, botIds: bots });
  if (typeof r === 'string') return void refuse(i, `⛔ ${r}`);
  d.store.set('cfg:staff', gid, r); d.store.set('staffui', key, slot);
  audit(d.store, d.client, { guildId: gid, userId: i.user.id, feature: 'staff.set', phase: 'ok', detail: `${TIER_NAMES[Number(slot)]}: ${list(r, slot)}`.slice(0, 300) });
  await i.update(edit(render(i.guild, r, slot, tier)));
};
