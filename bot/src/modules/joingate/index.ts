import type { Handler } from '../../core/types.ts';
import { recover } from '../security/lockdown.ts';
import { raidCfg, saveRaid } from '../security/raid.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';

const card = (r: ReturnType<typeof raidCfg>) => panel({ title: 'Join gate', badge: r.active ? STATUS.lock : r.on ? STATUS.on : STATUS.off, accent: r.active ? 0xef4444 : r.on ? 0x10b981 : COLOR.neutral, icon: 'radar', ephemeral: true,
  body: [rows([['Account age gate', r.ageGate ? `accounts under **${r.minAgeDays}** days → ${r.action}` : 'off'], ['Raid trigger', `${r.joins} joins in ${r.windowSec}s → auto-lockdown ${r.autoLock ? 'on' : 'off'}`], ['Risk score threshold', r.scoreAt], ['Lockdown', r.active ? 'ACTIVE' : 'no']]), '> Change what happens to flagged accounts with `/antiraid config action:flag|quarantine|kick`.'] });

/** Friendly front-end over the existing anti-raid engine (same config, same hooks: nothing runs twice). */
export const H: Record<string, Handler> = {
  async 'joingate.enable'(c) { const r = raidCfg(c.store, c.guild.id), on = c.a.enabled === undefined ? true : !!c.a.enabled; r.on = on; r.ageGate = on; saveRaid(c.store, c.guild.id, r); return card(r); },
  async 'joingate.min-age'(c) {
    const days = Math.floor(Number(c.a.days)); if (!Number.isFinite(days) || days < 0 || days > 365) return '⛔ days must be 0-365.';
    const r = raidCfg(c.store, c.guild.id); r.minAgeDays = days; saveRaid(c.store, c.guild.id, r); return card(r);
  },
  async 'joingate.raid-threshold'(c) {
    const joins = Math.floor(Number(c.a.joins)), secs = Math.floor(Number(c.a.seconds));
    if (!(joins >= 2 && joins <= 100) || !(secs >= 1 && secs <= 300)) return '⛔ joins must be 2-100 and seconds 1-300.';
    const r = raidCfg(c.store, c.guild.id); r.joins = joins; r.windowSec = secs; saveRaid(c.store, c.guild.id, r); return card(r);
  },
  async 'joingate.unlock'(c) {
    if (!(await c.confirm('End raid mode? Channels are restored and invites resume.'))) return;
    const r = raidCfg(c.store, c.guild.id); r.active = false; saveRaid(c.store, c.guild.id, r);
    const l = await recover(c, c.guild, c.actor.id); return l.ok ? '✅ Unlocked: channels restored, invites resumed, raid mode off.' : `✅ Raid mode off. ${l.why}`;
  },
  async 'joingate.status'(c) { return card(raidCfg(c.store, c.guild.id)); },
};
