// Per-server feature flags. A flag that was never set takes its default, so turning one off is an explicit per-server choice.
import type { Store } from '../storage/store.ts';

export const FLAGS = { modcenter: true, ticketStages: true, autoSetup: true, antiNukeProfiles: true } as const;
export type Flag = keyof typeof FLAGS;

export const isFlagOn = (s: Pick<Store, 'get'>, gid: string, f: Flag): boolean => {
  const v = s.get<Partial<Record<Flag, unknown>>>('cfg:flags', gid)?.[f];
  return typeof v === 'boolean' ? v : FLAGS[f];
};
export function setFlag(s: Pick<Store, 'get' | 'set'>, gid: string, f: string, on: unknown): string | null {
  if (!(f in FLAGS)) return `Unknown flag. Flags: ${Object.keys(FLAGS).join(', ')}.`;
  if (typeof on !== 'boolean') return 'The value must be true or false.';
  s.set('cfg:flags', gid, { ...(s.get<object>('cfg:flags', gid) ?? {}), [f]: on }); return null;
}
