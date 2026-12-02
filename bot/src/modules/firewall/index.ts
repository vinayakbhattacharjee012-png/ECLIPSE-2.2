import { AuditLogEvent as A, PermissionFlagsBits as P } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { incident } from '../security/index.ts';
import { cfgOf as secCfg } from '../security/engine.ts';
import { applyAction, isExempt } from '../security/shield.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';

export type BotMode = 'allow' | 'quarantine' | 'ban';
export interface FirewallCfg { webhooks: boolean; bot: BotMode }
export const BOT_MODES: BotMode[] = ['allow', 'quarantine', 'ban'];
export const cfgOf = (s: any, gid: string): FirewallCfg => ({ webhooks: false, bot: 'allow', ...(s.get('cfg:firewall', gid) ?? {}) });
const card = (c: FirewallCfg) => panel({ title: 'Webhook & bot firewall', badge: c.webhooks || c.bot !== 'allow' ? STATUS.on : STATUS.off, accent: c.webhooks || c.bot !== 'allow' ? 0x10b981 : COLOR.neutral, ephemeral: true,
  body: [rows([['Webhook guard', c.webhooks ? 'on: unauthorized webhooks are deleted at once' : 'off'], ['Bot guard', c.bot === 'allow' ? 'allow (anti-nuke rules still apply)' : `${c.bot}: unapproved bots and the member who added them`]]), '> Trusted: the owner, Extra Owners and anti-nuke-whitelisted members. Approve a bot first with `/antinuke approvebot`.'] });

export const H: Record<string, Handler> = {
  async 'webhookguard.enable'(c) {
    const cfg = cfgOf(c.store, c.guild.id), on = c.a.enabled === undefined ? true : !!c.a.enabled;
    if (on && !(c.me.permissions.has(P.ManageWebhooks) && c.me.permissions.has(P.ViewAuditLog))) return '⛔ I need **Manage Webhooks** and **View Audit Log**.';
    cfg.webhooks = on; c.store.set('cfg:firewall', c.guild.id, cfg); return card(cfg);
  },
  async 'webhookguard.status'(c) { return card(cfgOf(c.store, c.guild.id)); },
  async 'botguard.botguard'(c) {
    const mode = String(c.a.mode).toLowerCase() as BotMode; if (!BOT_MODES.includes(mode)) return `⛔ mode: ${BOT_MODES.join(' | ')}`;
    if (mode !== 'allow' && !c.me.permissions.has(P.ViewAuditLog)) return '⛔ I need **View Audit Log** to find who added a bot.';
    if (mode === 'quarantine' && !secCfg(c.store, c.guild.id).quarantine) return '⛔ Set a quarantine role first with `/antinuke role`.';
    const cfg = cfgOf(c.store, c.guild.id); cfg.bot = mode; c.store.set('cfg:firewall', c.guild.id, cfg); return card(cfg);
  },
};

const seen: string[] = []; // audit entries already handled (memory only, last 200)
const firstTime = (id: string) => { if (seen.includes(id)) return false; seen.push(id); if (seen.length > 200) seen.shift(); return true; };

export const hook: Module['hook'] = (d) => {
  d.client.on('webhooksUpdate', async (ch: any) => {
    if (!ch?.guild) return;
    const g = ch.guild, cfg = cfgOf(d.store, g.id); if (!cfg.webhooks) return;
    if (!g.members.me?.permissions.has(P.ViewAuditLog) || !g.members.me.permissions.has(P.ManageWebhooks)) return;
    const logs = await g.fetchAuditLogs({ type: A.WebhookCreate, limit: 5 }).catch(() => null);
    for (const e of logs?.entries.values() ?? []) {
      if (Date.now() - e.createdTimestamp > 15_000 || !e.executorId || e.executorId === d.client.user?.id || !firstTime(e.id)) continue;
      const m = await g.members.fetch(e.executorId).catch(() => null);
      if (m && isExempt(d.store, g, m, 1)) continue; // trusted: owner, Extra Owner+, whitelisted
      const w = (await ch.fetchWebhooks?.().catch(() => null))?.get(e.targetId ?? '');
      const gone = w ? await w.delete(`webhook firewall: created by an unauthorized member (${e.executorId})`).then(() => true, () => false) : false;
      await incident(d, g, 'webhookguard', e.executorId, `webhook ${w ? `"${w.name}" ` : ''}in <#${ch.id}> ${gone ? 'deleted' : 'could not be deleted'}`, { title: '🪝 Unauthorized webhook', label: 'Webhook firewall' });
    }
  });

  d.client.on('guildMemberAdd', async (m) => {
    if (!m.user.bot) return;
    const g = m.guild, cfg = cfgOf(d.store, g.id);
    if (cfg.bot === 'allow' || secCfg(d.store, g.id).approvedBots.includes(m.id)) return;
    const logs = g.members.me?.permissions.has(P.ViewAuditLog) ? await g.fetchAuditLogs({ type: A.BotAdd, limit: 5 }).catch(() => null) : null;
    const entry = logs?.entries.find((e) => e.targetId === m.id && Date.now() - e.createdTimestamp < 30_000);
    const adder = entry?.executorId ? await g.members.fetch(entry.executorId).catch(() => null) : null;
    const botOut = await applyAction(d, g, m, cfg.bot, 'bot firewall: unapproved bot');
    const addOut = !adder ? 'adder unknown (audit log unavailable)' : isExempt(d.store, g, adder, 1) ? 'adder is trusted, not punished' : await applyAction(d, g, adder, cfg.bot, `bot firewall: added unapproved bot ${m.user.tag}`);
    await incident(d, g, 'botguard', adder?.id ?? m.id, `unapproved bot **${m.user.tag}** → ${botOut}. Added by ${adder ? `<@${adder.id}>` : 'unknown'} → ${addOut}`, { title: '🤖 Unapproved bot blocked', label: 'Bot firewall' });
  });
};
