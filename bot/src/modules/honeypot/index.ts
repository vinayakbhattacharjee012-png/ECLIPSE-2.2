import { PermissionFlagsBits as P } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { incident } from '../security/index.ts';
import { cfgOf as secCfg } from '../security/engine.ts';
import { ACTIONS, applyAction, isAction, isExempt, type Action } from '../security/shield.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';

export interface HoneypotCfg { on: boolean; channel?: string; action: Action }
export const cfgOf = (s: any, gid: string): HoneypotCfg => ({ on: false, action: 'ban', ...(s.get('cfg:honeypot', gid) ?? {}) });
const status = (c: HoneypotCfg, quarantineSet: boolean) => panel({ title: 'Honeypot trap', badge: c.on ? STATUS.on : STATUS.off, accent: c.on ? 0x10b981 : COLOR.neutral, ephemeral: true,
  body: [rows([['Trap channel', c.channel ? `<#${c.channel}>` : '—'], ['Punishment', c.action]]), c.action === 'quarantine' && !quarantineSet ? '> ⚠️ No quarantine role is set. Run `/antinuke role` or offenders will only be flagged.' : '> Anyone who posts in the trap channel is punished. Staff and whitelisted members are exempt.'] });

export const H: Record<string, Handler> = {
  async 'honeypot.setup'(c) {
    const ch: any = c.a.channel;
    if (!ch?.isSendable?.() || !ch.guild) return '⛔ Pick a text channel I can send in.';
    if (!c.me.permissions.has(P.ManageMessages)) return '⛔ I need **Manage Messages** to delete messages in the trap.';
    const cfg = cfgOf(c.store, c.guild.id); cfg.channel = ch.id; cfg.on = true; c.store.set('cfg:honeypot', c.guild.id, cfg);
    await ch.send({ content: '🍯 **Do not post in this channel.** It is a security trap: anyone who sends a message here is automatically punished.', allowedMentions: { parse: [] } }).catch(() => {});
    return status(cfg, !!secCfg(c.store, c.guild.id).quarantine);
  },
  async 'honeypot.action'(c) {
    const a = String(c.a.action).toLowerCase(); if (!isAction(a)) return `⛔ action: ${ACTIONS.join(' | ')}`;
    const cfg = cfgOf(c.store, c.guild.id); cfg.action = a; c.store.set('cfg:honeypot', c.guild.id, cfg); return status(cfg, !!secCfg(c.store, c.guild.id).quarantine);
  },
  async 'honeypot.disable'(c) { const cfg = cfgOf(c.store, c.guild.id); cfg.on = false; c.store.set('cfg:honeypot', c.guild.id, cfg); return '⚫ Honeypot disabled. The channel and settings are kept.'; },
  async 'honeypot.status'(c) { return status(cfgOf(c.store, c.guild.id), !!secCfg(c.store, c.guild.id).quarantine); },
};

const recent = new Map<string, number>(); // user → last punished (ms). Memory only, pruned on use: no database writes.
export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot) return;
    const cfg = cfgOf(d.store, m.guildId);
    if (!cfg.on || m.channelId !== cfg.channel) return;
    const g = m.guild, member = m.member ?? (await g.members.fetch(m.author.id).catch(() => null));
    if (!member || isExempt(d.store, g, member)) return;
    await m.delete().catch(() => {});
    const now = Date.now(), key = `${g.id}:${m.author.id}`;
    for (const [k, t] of recent) if (now - t > 60_000) recent.delete(k);
    if (recent.has(key)) return; // a spray of messages is punished once
    recent.set(key, now);
    const out = await applyAction(d, g, member, cfg.action, 'honeypot: posted in the trap channel');
    await incident(d, g, 'honeypot', m.author.id, `posted in <#${cfg.channel}> → ${out}`, { title: '🍯 Honeypot triggered', label: 'Honeypot trap' });
  });
};
