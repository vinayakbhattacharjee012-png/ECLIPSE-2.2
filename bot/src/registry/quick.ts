import { makeBase, type Base } from './catalog.ts';
import { ALIASES } from '../modules/quick/aliases.ts';

/** Top-level slash entries (module `quick`): ping, commands, and aliases of existing features. */
export const quickBases = (): Base[] => [
  makeBase('quick', 'ping', 'ping', 'Bot latency and server count', { cd: 2000 }),
  makeBase('quick', 'commands', 'commands', 'List every command group', { cd: 2000 }),
  ...ALIASES.map((a) => makeBase('quick', a.root, a.name, a.desc, { p: a.p, o: a.o, risk: a.risk, g: a.g, t: a.t, cd: 1500 })),
];
