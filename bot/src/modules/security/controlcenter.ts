import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P, type Guild } from 'discord.js';
import type { Lite } from '../../core/types.ts';
import { bar } from '../../ui/theme.ts';
import { DEFAULTS, type AmCfg } from '../automod.ts';
import { cfgOf, saveSec } from './engine.ts';
import { raidCfg, saveRaid } from './raid.ts';

/** The one-click switches on the Control Center card. Each reads/writes the same settings its slash command does. */
export const TOGGLES = [
  { key: 'nuke', label: 'Anti-Nuke' }, { key: 'raid', label: 'Join Gate' }, { key: 'scam', label: 'Anti-Scam' },
  { key: 'honeypot', label: 'Honeypot' }, { key: 'webhook', label: 'Webhook Guard' }, { key: 'automod', label: 'AutoMod' },
] as const;
export type ToggleKey = (typeof TOGGLES)[number]['key'];
export const isToggleKey = (k: string): k is ToggleKey => TOGGLES.some((t) => t.key === k);
const RELAXED_RULES = ['spam', 'invites', 'mentions'];

const amCfg = (s: any, gid: string): AmCfg => s.get('cfg:automod', gid) ?? structuredClone(DEFAULTS);
export function toggleStates(s: Lite['store'], gid: string): Record<ToggleKey, boolean> {
  return { nuke: cfgOf(s, gid).on, raid: raidCfg(s, gid).on, scam: !!s.get<any>('cfg:antiscam', gid)?.on, honeypot: !!s.get<any>('cfg:honeypot', gid)?.on, webhook: !!s.get<any>('cfg:firewall', gid)?.webhooks, automod: Object.values(amCfg(s, gid).rules).some((r) => r.on) };
}
export const armedCount = (st: Record<ToggleKey, boolean>) => Object.values(st).filter(Boolean).length;
export const armedBar = (st: Record<ToggleKey, boolean>) => `${bar(armedCount(st), TOGGLES.length, TOGGLES.length)} armed`;

/** Two rows of three buttons: green (Success) when ON, grey (Secondary) when OFF. Clicking one updates the card in place. */
export function toggleRows(st: Record<ToggleKey, boolean>, tab: string) {
  const btn = (t: (typeof TOGGLES)[number]) => new ButtonBuilder().setCustomId(`security:tg:${t.key}:${tab}`).setLabel(`${t.label} · ${st[t.key] ? 'ON' : 'OFF'}`).setStyle(st[t.key] ? ButtonStyle.Success : ButtonStyle.Secondary);
  return [TOGGLES.slice(0, 3), TOGGLES.slice(3)].map((g) => new ActionRowBuilder<ButtonBuilder>().addComponents(g.map(btn)));
}

/** Flip one switch. Returns a short reason when it cannot be flipped (missing channel/permission), else null. */
export function applyToggle(d: Lite, g: Guild, key: ToggleKey): string | null {
  const s = d.store, me = g.members.me, has = (p: bigint) => !!me?.permissions.has(p);
  switch (key) {
    case 'nuke': { const c = cfgOf(s, g.id); c.on = !c.on; saveSec(s, g.id, c); return null; }
    case 'raid': { const r = raidCfg(s, g.id); r.on = !r.on; r.ageGate = r.on; saveRaid(s, g.id, r); return null; }
    case 'scam': {
      const c = { on: false, executables: true, whitelist: [], timeoutMin: 10, ...(s.get<any>('cfg:antiscam', g.id) ?? {}) };
      if (!c.on && !has(P.ManageMessages)) return 'I need **Manage Messages** to delete scam messages.';
      c.on = !c.on; s.set('cfg:antiscam', g.id, c); return null;
    }
    case 'honeypot': {
      const c = { on: false, action: 'ban', ...(s.get<any>('cfg:honeypot', g.id) ?? {}) };
      if (!c.on && !c.channel) return 'No trap channel yet. Run `/honeypot setup` first.';
      c.on = !c.on; s.set('cfg:honeypot', g.id, c); return null;
    }
    case 'webhook': {
      const c = { webhooks: false, bot: 'allow', ...(s.get<any>('cfg:firewall', g.id) ?? {}) };
      if (!c.webhooks && !(has(P.ManageWebhooks) && has(P.ViewAuditLog))) return 'I need **Manage Webhooks** and **View Audit Log**.';
      c.webhooks = !c.webhooks; s.set('cfg:firewall', g.id, c); return null;
    }
    case 'automod': {
      const a = amCfg(s, g.id), anyOn = Object.values(a.rules).some((r) => r.on);
      for (const [k, r] of Object.entries(a.rules)) r.on = anyOn ? false : RELAXED_RULES.includes(k);
      s.set('cfg:automod', g.id, a); return null;
    }
  }
}
