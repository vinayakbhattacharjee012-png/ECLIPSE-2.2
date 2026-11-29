import type { Client } from 'discord.js';
import type { Store } from '../storage/store.ts';

export const guildOf = (a: any[]): string | undefined => a[0]?.guildId ?? a[0]?.guild?.id ?? a[0]?.message?.guildId ?? a[1]?.guild?.id;
export const moduleOff = (s: Store, gid: string | undefined, module: string) => !!gid && !!s.get<any>('cfg:cfg', gid)?.disabled?.includes(module);

/** A view of the client whose `.on` listeners are skipped for guilds that disabled `module` (per-guild toggles for gateway hooks). */
export function scopedClient(c: Client, module: string, store: Store): Client {
  return new Proxy(c, { get(t, p) {
    if (p === 'on') return (ev: string, fn: (...a: any[]) => any) => t.on(ev, (...a: any[]) => (moduleOff(store, guildOf(a), module) ? undefined : fn(...a)));
    const v = Reflect.get(t, p, t); return typeof v === 'function' ? v.bind(t) : v;
  } });
}
