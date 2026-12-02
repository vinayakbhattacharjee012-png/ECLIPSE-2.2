import { PermissionFlagsBits as P } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { incident } from '../security/index.ts';
import { isExempt } from '../security/shield.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { attachmentFlag, normalizeDomain, scamReason } from './scan.ts';
import { COLOR } from '../../ui/theme.ts';

export interface ScamCfg { on: boolean; executables: boolean; whitelist: string[]; timeoutMin: number }
export const cfgOf = (s: any, gid: string): ScamCfg => ({ on: false, executables: true, whitelist: [], timeoutMin: 10, ...(s.get('cfg:antiscam', gid) ?? {}) });
const save = (s: any, gid: string, c: ScamCfg) => s.set('cfg:antiscam', gid, c);
const card = (c: ScamCfg) => panel({ title: 'Anti-scam filter', badge: c.on ? STATUS.on : STATUS.off, accent: c.on ? 0x10b981 : COLOR.neutral, ephemeral: true,
  body: [rows([['Scam & lookalike links', 'blocked'], ['Dangerous attachments', c.executables ? 'blocked (.exe .scr .bat .vbs .msi .ps1 …)' : 'allowed'], ['Punishment', `delete message + timeout ${c.timeoutMin} min`], ['Whitelisted domains', c.whitelist.length ? c.whitelist.slice(0, 15).join(', ') : '—']]), '> Staff and whitelisted members are never filtered.'] });

export const H: Record<string, Handler> = {
  async 'antiscam.enable'(c) {
    const cfg = cfgOf(c.store, c.guild.id); cfg.on = c.a.enabled === undefined ? true : !!c.a.enabled;
    if (c.a.timeout_minutes !== undefined) cfg.timeoutMin = Math.min(1440, Math.max(1, Math.floor(Number(c.a.timeout_minutes)) || 10));
    if (cfg.on && !c.me.permissions.has(P.ManageMessages)) return '⛔ I need **Manage Messages** to delete scam messages.';
    save(c.store, c.guild.id, cfg); return card(cfg);
  },
  async 'antiscam.toggle-executables'(c) { const cfg = cfgOf(c.store, c.guild.id); cfg.executables = !cfg.executables; save(c.store, c.guild.id, cfg); return card(cfg); },
  async 'antiscam.whitelist-domain'(c) {
    const host = normalizeDomain(String(c.a.domain)); if (!host) return '⛔ Give a domain like `example.com`.';
    const cfg = cfgOf(c.store, c.guild.id);
    if (c.a.remove) cfg.whitelist = cfg.whitelist.filter((x) => x !== host);
    else { if (cfg.whitelist.length >= 50) return '⛔ The whitelist is full (50 domains).'; cfg.whitelist = [...new Set([...cfg.whitelist, host])]; }
    save(c.store, c.guild.id, cfg); return card(cfg);
  },
  async 'antiscam.status'(c) { return card(cfgOf(c.store, c.guild.id)); },
};

const alerted = new Map<string, number>(); // memory only: one alert per user per 30s
export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot) return;
    const cfg = cfgOf(d.store, m.guildId); if (!cfg.on) return;
    const g = m.guild, member = m.member ?? (await g.members.fetch(m.author.id).catch(() => null));
    if (!member || member.permissions.has(P.ManageMessages) || isExempt(d.store, g, member)) return;
    let reason: string | null = null;
    if (cfg.executables) for (const a of m.attachments.values()) { reason = attachmentFlag(a.name ?? ''); if (reason) break; }
    if (!reason && m.content) reason = scamReason(m.content, cfg.whitelist);
    if (!reason) return;
    await m.delete().catch(() => {});
    const now = Date.now(), key = `${g.id}:${m.author.id}`;
    for (const [k, t] of alerted) if (now - t > 30_000) alerted.delete(k);
    if (alerted.has(key)) return;
    alerted.set(key, now);
    const timedOut = member.moderatable && await member.timeout(cfg.timeoutMin * 60_000, `anti-scam: ${reason}`.slice(0, 500)).then(() => true, () => false);
    await incident(d, g, 'antiscam', m.author.id, `${reason} → message deleted; ${timedOut ? `timed out ${cfg.timeoutMin} min` : 'not timed out (above my role or missing permission)'}`, { title: '🎣 Anti-scam blocked a message', label: 'Anti-scam' });
  });
};
