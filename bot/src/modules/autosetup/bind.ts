// Writes ECLIPSE's own settings for the resources Auto Setup made. Each bind only runs when the module has nothing configured yet,
// remembers the previous value, and can be undone only if nobody changed it since.
import type { Store } from '../../storage/store.ts';
import { DEFAULTS } from '../automod.ts';
import { defaults as WELCOME_TEXT } from '../community.ts';
import { DEFAULT_REMIND } from '../events/index.ts';
import { DEFAULT_SETTINGS } from '../giveaways/model.ts';
import { defaultLogsCfg } from '../logs/index.ts';
import { freshSec } from '../security/engine.ts';
import { freshRaid } from '../security/raid.ts';
import { freshCfg } from '../tickets/config.ts';

type Ids = Record<string, string>;
export interface Binder { cfg: string; isSet: (cur: any) => boolean; make: (cur: any, ids: Ids) => any; need: string[] }
export const BINDS: Record<string, Binder> = {
  logs: { cfg: 'logs', need: ['logs.channel'], isSet: (c) => !!c && c.mode !== 'off', make: (c, i) => ({ ...defaultLogsCfg(), ...(c ?? {}), mode: 'single', singleChannel: i['logs.channel'] }) },
  welcome: { cfg: 'welcome', need: ['welcome.channel'], isSet: (c) => !!c?.welcome?.ch,
    make: (c, i) => ({ ...(c ?? {}), welcome: { ch: i['welcome.channel'], msg: WELCOME_TEXT.welcome }, ...(i['welcome.goodbye'] && !c?.leave?.ch ? { leave: { ch: i['welcome.goodbye'], msg: WELCOME_TEXT.leave } } : {}) }) },
  tickets: { cfg: 'tickets', need: ['tickets.log'], isSet: (c) => !!c?.log, make: (c, i) => ({ ...freshCfg(), ...(c ?? {}), log: i['tickets.log'] }) },
  giveaways: { cfg: 'gw3', need: ['giveaways.channel'], isSet: (c) => !!c?.announceCh, make: (c, i) => ({ ...DEFAULT_SETTINGS, ...(c ?? {}), announceCh: i['giveaways.channel'] }) },
  events: { cfg: 'events', need: ['events.channel'], isSet: (c) => !!c?.ch, make: (c, i) => ({ remind: DEFAULT_REMIND, next: 0, ...(c ?? {}), ch: i['events.channel'] }) },
  suggestions: { cfg: 'suggest', need: ['suggestions.channel'], isSet: (c) => !!c?.channel, make: (c, i) => ({ anon: true, next: 0, ...(c ?? {}), channel: i['suggestions.channel'] }) },
  automod: { cfg: 'automod', need: [], isSet: (c) => !!c, make: () => { const a = structuredClone(DEFAULTS); for (const r of ['spam', 'duplicates', 'mentions', 'zalgo']) if (a.rules[r]) a.rules[r].on = true; return a; } },
  antinuke: { cfg: 'security', need: [], isSet: (c) => !!c, make: () => ({ ...freshSec(), on: true }) },
  antiraid: { cfg: 'antiraid', need: [], isSet: (c) => !!c, make: () => ({ ...freshRaid(), on: true, action: 'flag', autoLock: false }) },
};
export const hasMap = (s: Store, gid: string): Record<string, boolean> => Object.fromEntries(Object.entries(BINDS).map(([m, b]) => [m, b.isSet(s.get(`cfg:${b.cfg}`, gid))]));
export interface BindResult { before: unknown; after: unknown }
export function applyBind(s: Store, gid: string, module: string, ids: Ids): BindResult | { skipped: string } {
  const b = BINDS[module]; if (!b) return { skipped: 'Nothing to configure.' };
  const cur = s.get<any>(`cfg:${b.cfg}`, gid); if (b.isSet(cur)) return { skipped: 'Already configured; left unchanged.' };
  const miss = b.need.find((k) => !ids[k]); if (miss) return { skipped: 'The channel it needs is not available.' };
  const after = b.make(cur, ids); s.set(`cfg:${b.cfg}`, gid, after);
  return JSON.stringify(s.get(`cfg:${b.cfg}`, gid)) === JSON.stringify(after) ? { before: cur ?? null, after } : { skipped: 'The setting did not save.' };
}
/** Restores the old value only if the setting is still exactly what Auto Setup wrote. */
export function revertBind(s: Store, gid: string, module: string, rec: BindResult): 'reverted' | 'changed' {
  const b = BINDS[module]; if (!b) return 'changed';
  if (JSON.stringify(s.get(`cfg:${b.cfg}`, gid)) !== JSON.stringify(rec.after)) return 'changed';
  rec.before === null ? s.del(`cfg:${b.cfg}`, gid) : s.set(`cfg:${b.cfg}`, gid, rec.before); return 'reverted';
}
