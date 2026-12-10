// Command OS hub: one place showing what needs attention, built only from data the bot already records.
// Visible to Trusted Mods and above, the same rule as staff tasks.
import type { Guild, GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { staffTier } from '../modules/staff/tiers.ts';
import { reqs, TTL } from '../modules/modcenter/approval.ts';
import * as T from '../modules/staff/tasks.ts';
import * as CH from '../modules/backups/confighist.ts';
import { listSnaps } from '../modules/backups/index.ts';
import { cfgOf as secCfgOf } from '../modules/security/engine.ts';

type D = Pick<Deps, 'store' | 'client'>;
export type Card = { id: string; title: string; value: string; detail: string; tone: 'ok' | 'warn' | 'idle'; tab?: string };

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${Math.max(m, 1)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

/** Cards for the hub. Every number is read from the store; nothing is estimated or invented. */
export function cards(d: D, g: Guild, now = Date.now()): Card[] {
  const pending = reqs(d.store, g.id).filter((r) => r.status === 'pending' && now - r.ts <= TTL).length;
  const open = T.tasksOf(d.store, g.id, { status: 'open' }).length;
  const sec = secCfgOf(d.store, g.id);
  const snaps = listSnaps(d.store, g.id), latestSnap = snaps[0]?.snap.ts ?? null;
  const revs = CH.revs(d.store, g.id), latestRev = revs[0]?.ts ?? null;
  return [
    { id: 'approvals', title: 'Moderation approvals', value: String(pending), detail: pending ? 'waiting for a second staff member' : 'nothing waiting', tone: pending ? 'warn' : 'ok', tab: 'modcenter' },
    { id: 'tasks', title: 'Open staff tasks', value: String(open), detail: open ? 'see Staff Tasks' : 'no open tasks', tone: open ? 'warn' : 'ok', tab: 'stafftasks' },
    { id: 'antinuke', title: 'Anti-nuke', value: sec.on ? 'Armed' : 'Off', detail: sec.on ? 'watching for mass actions' : 'turn it on under Anti-Nuke', tone: sec.on ? 'ok' : 'warn', tab: 'shield' },
    { id: 'backups', title: 'Server backups', value: String(snaps.length), detail: latestSnap ? `latest ${ago(latestSnap)}` : 'no backup yet', tone: latestSnap ? 'ok' : 'idle' },
    { id: 'revisions', title: 'Settings revisions', value: String(revs.length), detail: latestRev ? `latest ${ago(latestRev)}` : 'save one before changing settings', tone: latestRev ? 'ok' : 'idle', tab: 'confighist' },
  ];
}

export function overview(d: D, g: Guild, m: GuildMember): { ok: true; data: { cards: Card[] } } | { ok: false; error: string } {
  if (staffTier(d.store, g, m) > 2) return { ok: false, error: 'Trusted Mods and above can open the Command OS.' };
  return { ok: true, data: { cards: cards(d, g) } };
}
