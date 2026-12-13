import type { Module } from './types.ts';

/** Handler files load on first use (dynamic import) with in-memory caching for zero latency. */
const L: Record<string, () => Promise<Module>> = {
  moderation: () => import('../modules/moderation.ts'),
  automod: () => import('../modules/automod.ts'),
  community: () => import('../modules/community.ts'),
  security: () => import('../modules/security/index.ts'),
  staff: () => import('../modules/staff/index.ts'),
  verification: () => import('../modules/verification/index.ts'),
  backups: () => import('../modules/backups/index.ts'),
  afk: () => import('../modules/afk/index.ts'),
  giveaways: () => import('../modules/giveaways/index.ts'),
  economy: () => import('../modules/economy.ts'),
  tickets: () => import('../modules/tickets/index.ts'),
  admin: () => import('../modules/admin.ts'),
  music: () => import('../modules/music.ts'),
  ai: () => import('../modules/ai.ts'),
  games: () => import('../modules/games.ts'),
  akinator: () => import('../modules/akinator.ts'),
  logs: () => import('../modules/logs/index.ts'),
  warnings: () => import('../modules/warnings.ts'),
  jail: () => import('../modules/jail/index.ts'),
  prefix: () => import('../modules/prefix/index.ts'),
  extra: () => import('../modules/extra.ts'),
  quick: () => import('../modules/quick/index.ts'),
  help: () => import('../modules/help/index.ts'),
  honeypot: () => import('../modules/honeypot/index.ts'),
  joingate: () => import('../modules/joingate/index.ts'),
  antiscam: () => import('../modules/antiscam/index.ts'),
  firewall: () => import('../modules/firewall/index.ts'),
  invites: () => import('../modules/invites/index.ts'),
  appeals: () => import('../modules/appeals/index.ts'),
  access: () => import('../modules/access/index.ts'),
  manage: () => import('../modules/manage/index.ts'),
  suggestions: () => import('../modules/suggestions/index.ts'),
  onboarding: () => import('../modules/onboarding/index.ts'),
  autosetup: () => import('../modules/autosetup/index.ts'),
  aimod: () => import('../modules/aimod/index.ts'),
  builders: () => import('../modules/builders/index.ts'),
  doomsday: () => import('../modules/doomsday/index.ts'),
  servertools: () => import('../modules/servertools/index.ts'),
  autoresponder: () => import('../modules/autoresponder/index.ts'),
  autoreact: () => import('../modules/autoreact/index.ts'),
  sticky: () => import('../modules/sticky/index.ts'),
  reactionrole: () => import('../modules/reactionrole/index.ts'),
  cleanup: () => import('../modules/cleanup/index.ts'),
  panels: () => import('../modules/panels/index.ts'),
  core: () => import('../modules/core.ts'),
  snipe: () => import('../modules/snipe/index.ts'),
  sentinel: () => import('../modules/sentinel/index.ts'),
  modreport: () => import('../modules/modreport/index.ts'),
  repeat: () => import('../modules/repeat/index.ts'),
  modcenter: () => import('../modules/modcenter/index.ts'),
  casework: () => import('../modules/casework/index.ts'),
  suspicious: () => import('../modules/suspicious/index.ts'),
  engage: () => import('../modules/engage/index.ts'),
  polls: () => import('../modules/polls/index.ts'),
  apply: () => import('../modules/apply/index.ts'),
  events: () => import('../modules/events/index.ts'),
  welcomebanner: () => import('../modules/welcomebanner/index.ts'),
  staffapp: () => import('../modules/applications/index.ts'),
  automation: () => import('../modules/automation/index.ts'),
  serverintelligence: () => import('../modules/serverintelligence/index.ts'),
  membermanagement: () => import('../modules/membermanagement/index.ts'),
};

const cache: Record<string, Module> = {};

export const MODULE_NAMES = Object.keys(L);
/** Modules that must subscribe to gateway events at startup. */
export const HOOK_MODULES = [...new Set(['automation', 'apply', 'suspicious', 'onboarding', 'autosetup', 'engage', 'repeat', 'snipe', 'welcomebanner', 'automod', 'community', 'security', 'afk', 'economy', 'ai', 'logs', 'jail', 'prefix', 'quick', 'honeypot', 'antiscam', 'firewall', 'invites', 'sticky', 'cleanup', 'verification', 'autoresponder', 'tickets', 'aimod', 'giveaways', 'doomsday', 'panels', 'autoreact'])];

export const loadModule = async (name: string): Promise<Module> => {
  if (cache[name]) return cache[name];
  const f = L[name];
  if (!f) throw new Error(`unknown module ${name}`);
  const mod = await f();
  cache[name] = mod;
  return mod;
};

export const reloadModule = async (name: string): Promise<Module> => {
  const f = L[name];
  if (!f) throw new Error(`unknown module ${name}`);
  const mod = await f();
  cache[name] = mod;
  return mod;
};
