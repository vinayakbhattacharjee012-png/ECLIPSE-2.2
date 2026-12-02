import { PermissionFlagsBits as P, type Guild } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { PSEUDO, active, boundedSet, bump, diffInvites, type InvSnap, type Stat } from './track.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { COLOR } from '../../ui/theme.ts';

export interface InviteCfg { on: boolean; log?: string }
const cfgOf = (s: any, gid: string): InviteCfg => ({ on: false, ...(s.get('cfg:invites', gid) ?? {}) });
const stats = (s: any, gid: string): Record<string, Stat> => s.get('invstats', gid) ?? {};
const who = (id: string) => (id === PSEUDO.vanity ? 'the vanity URL' : id === PSEUDO.unknown ? 'an unknown invite' : `<@${id}>`);

// In-memory working state: never written to the database. Only compact counters are saved.
const snaps = new Map<string, Map<string, InvSnap>>(), vanity = new Map<string, number>();
async function snapshot(g: Guild): Promise<boolean> {
  if (!g.members.me?.permissions.has(P.ManageGuild)) return false;
  const inv = await g.invites.fetch().catch(() => null); if (!inv) return false;
  snaps.set(g.id, new Map([...inv.values()].slice(0, 500).map((i) => [i.code, { uses: i.uses ?? 0, inviter: i.inviterId ?? null }])));
  if (g.vanityURLCode) { const v = await g.fetchVanityData().catch(() => null); if (v) vanity.set(g.id, v.uses); }
  return true;
}

export const H: Record<string, Handler> = {
  async 'invitelog.invitelog'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.() || !ch.guild) return '⛔ Pick a text channel I can send in.';
    const cfg = cfgOf(c.store, c.guild.id); cfg.on = c.a.enabled === undefined ? true : !!c.a.enabled; cfg.log = ch.id; c.store.set('cfg:invites', c.guild.id, cfg);
    const ok = cfg.on ? await snapshot(c.guild) : true;
    return panel({ title: 'Invite tracker', badge: cfg.on ? STATUS.on : STATUS.off, accent: cfg.on ? 0x10b981 : COLOR.neutral, ephemeral: true,
      body: [rows([['Log channel', `<#${ch.id}>`], ['Tracking', cfg.on ? 'joins and leaves, with who invited each member' : 'off']]), ok ? '> Invite codes are tracked from now on; older joins are unknown.' : `> ${EM.system.warning} I need **Manage Server** to read invites. Tracking will not work until I have it.`] });
  },
  async 'invites.invites'(c) {
    const u = c.a.user ?? c.actor.user, s = stats(c.store, c.guild.id)[u.id] ?? { j: 0, l: 0, f: 0, r: 0 }, by = (c.store.get('invmap', c.guild.id) ?? {})[u.id] as string | undefined;
    return panel({ title: `Invites · ${u.username}`, accent: COLOR.brand, body: [rows([['Joined through them', s.j], ['Still in the server', active(s)], ['Left', s.l], ['Left within 10 min (fake)', s.f], ['Rejoins', s.r]]), by ? `> Invited by ${who(by)}` : '> Who invited this member is unknown.'] });
  },
  async 'invite-leaderboard.invite-leaderboard'(c) {
    const st = stats(c.store, c.guild.id), top = Object.entries(st).filter(([id]) => !id.startsWith('~')).sort((a, b) => active(b[1]) - active(a[1]) || b[1].j - a[1].j).slice(0, 10);
    const v = st[PSEUDO.vanity], un = st[PSEUDO.unknown];
    return panel({ title: 'Invite leaderboard', accent: COLOR.brand, body: [top.map(([id, s], i) => `> **${i + 1}.** <@${id}> · ${active(s)} active · ${s.j} joined · ${s.l} left`).join('\n') || '> No tracked invites yet. Turn it on with `/invitelog`.', `-# Vanity URL: ${v?.j ?? 0} joins · Unknown invites: ${un?.j ?? 0} joins`] });
  },
};

export const hook: Module['hook'] = (d) => {
  void (async () => { for (const g of d.client.guilds.cache.values()) if (cfgOf(d.store, g.id).on) { await snapshot(g); await new Promise((r) => setTimeout(r, 400)); } })(); // staggered baseline

  d.client.on('inviteCreate', (inv) => { const id = inv.guild?.id; if (id) snaps.get(id)?.set(inv.code, { uses: inv.uses ?? 0, inviter: inv.inviterId ?? null }); });

  d.client.on('guildMemberAdd', async (m) => {
    const g = m.guild, cfg = cfgOf(d.store, g.id); if (!cfg.on || m.user.bot) return;
    let by: string | null = null, code: string | undefined;
    const inv = g.members.me?.permissions.has(P.ManageGuild) ? await g.invites.fetch().catch(() => null) : null;
    if (inv) {
      const after = [...inv.values()].slice(0, 500).map((i) => ({ code: i.code, uses: i.uses, inviter: i.inviterId ?? null }));
      const hit = diffInvites(snaps.get(g.id) ?? new Map(), after);
      snaps.set(g.id, new Map(after.map((i) => [i.code, { uses: i.uses ?? 0, inviter: i.inviter }])));
      if (hit) { by = hit.inviter ?? PSEUDO.unknown; code = hit.code; }
      else if (g.vanityURLCode) { const v = await g.fetchVanityData().catch(() => null); if (v && v.uses > (vanity.get(g.id) ?? v.uses)) by = PSEUDO.vanity; if (v) vanity.set(g.id, v.uses); }
    }
    by ??= PSEUDO.unknown;
    if (by === m.id) by = PSEUDO.unknown; // self-invites never count
    const map: Record<string, string> = d.store.get('invmap', g.id) ?? {}, rejoin = m.id in map, st = stats(d.store, g.id);
    bump(st, by, rejoin ? 'r' : 'j'); boundedSet(map, m.id, by, 1000);
    d.store.set('invstats', g.id, st); d.store.set('invmap', g.id, map);
    const ageDays = (Date.now() - m.user.createdTimestamp) / 86_400_000, flags = [rejoin && 'rejoin', ageDays < 3 && 'new account (possible alt)'].filter(Boolean).join(' · ');
    const ch: any = cfg.log && g.channels.cache.get(cfg.log);
    if (ch?.isSendable()) await ch.send(panel({ title: '📥 Member joined', accent: 0x10b981, thumbnail: false, body: [rows([['Member', `<@${m.id}> (${m.user.tag})`], ['Invited by', who(by)], ...(code ? [['Code', `\`${code}\``] as [string, string]] : []), ['Account created', `<t:${Math.floor(m.user.createdTimestamp / 1000)}:R>`]]) + (flags ? `\n> ⚠️ ${flags}` : '')] })).catch(() => {});
  });

  d.client.on('guildMemberRemove', async (m) => {
    const g = m.guild, cfg = cfgOf(d.store, g.id); if (!cfg.on || m.user.bot) return;
    const by = (d.store.get('invmap', g.id) ?? {})[m.id] as string | undefined; if (!by) return;
    const st = stats(d.store, g.id); bump(st, by, 'l'); if (m.joinedTimestamp && Date.now() - m.joinedTimestamp < 600_000) bump(st, by, 'f'); d.store.set('invstats', g.id, st);
    const ch: any = cfg.log && g.channels.cache.get(cfg.log);
    if (ch?.isSendable()) await ch.send(panel({ title: '📤 Member left', accent: 0xef4444, thumbnail: false, body: [rows([['Member', `<@${m.id}> (${m.user.tag})`], ['Was invited by', who(by)]])] })).catch(() => {});
  });
};
