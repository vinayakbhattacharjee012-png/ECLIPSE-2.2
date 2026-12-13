// Control Center feature map: which section each feature lives in, which existing commands configure it, and a read-only
// status summary taken from the feature's own stored config. Nothing here writes; every change goes through the real handlers.
import type { Guild } from 'discord.js';
import type { Store } from '../../storage/store.ts';
import type { Tab } from '../security/dashboard.ts';

export type SectionId = 'security' | 'moderation' | 'community' | 'automation' | 'management' | 'analytics' | 'logs' | 'backups' | 'settings';
export const SECTIONS: Record<SectionId, { name: string; emoji: string; desc: string }> = {
  security: { name: 'Security', emoji: '🛡️', desc: 'Anti-Nuke, Anti-Raid, Automod, verification and threat guards.' },
  moderation: { name: 'Moderation', emoji: '🔨', desc: 'Actions, warnings, jail, cases, appeals and reports.' },
  community: { name: 'Community', emoji: '🌱', desc: 'Welcome, onboarding, roles, polls, events, giveaways, levels and economy.' },
  automation: { name: 'Automation', emoji: '⚙️', desc: 'Auto-responder, auto-reactor, workflows and auto-slowmode.' },
  management: { name: 'Management', emoji: '👥', desc: 'Tickets, staff, recruitment, access and server tools.' },
  analytics: { name: 'Analytics', emoji: '📊', desc: 'Server activity, invites and bot statistics.' },
  logs: { name: 'Logs', emoji: '📜', desc: 'Where ECLIPSE logs go and what it recorded recently.' },
  backups: { name: 'Backups', emoji: '💾', desc: 'Server snapshots, exports, auto-backup and restore.' },
  settings: { name: 'Settings', emoji: '🔧', desc: 'Prefix, modules, Auto Setup and owner controls.' },
};
export const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];

/** on = true/false, or null when the feature has never been set up. Facts are short label/value pairs. */
export interface Status { on: boolean | null; facts: [string, string][] }
export interface Feature {
  id: string; name: string; emoji: string; section: SectionId; desc: string;
  /** Modules whose commands belong here; the first one is the module that can be switched off. */
  modules: string[]; roots: string[];
  /** A command that opens this feature's existing interactive panel. */
  panel?: string;
  /** A tab of the existing /dashboard with a detailed read-out. */
  tab?: Tab;
  status: (s: Store, g: Guild) => Status;
}

const get = <T = any>(s: Store, key: string, gid: string): T | undefined => s.get<T>(key, gid);
const ch = (id?: string | null) => (id ? `<#${id}>` : 'not set');
const yes = (b: unknown) => (b ? 'on' : 'off');
const n = (x: unknown[] | undefined | null) => String(x?.length ?? 0);
const count = (s: Store, col: string, gid: string) => s.entries(col, `${gid}:`).length;
const has = (s: Store, key: string, gid: string) => get(s, key, gid) !== undefined;

export const FEATURES: Feature[] = [
  // ── Security ──
  { id: 'antinuke', name: 'Anti-Nuke', emoji: '☢️', section: 'security', desc: 'Stops mass deletes, bans, webhook floods and permission tampering, then punishes the attacker.', modules: ['security'], roots: ['antinuke'], panel: 'antinuke panel', tab: 'antinuke',
    status: (s, g) => { const c = get<any>(s, 'cfg:security', g.id); return { on: c ? !!c.on : null, facts: [['Punishment', c?.punish ?? 'not set'], ['Auto-restore', yes(c?.autoRestore)], ['Trusted', n(c?.trusted)], ['Incidents logged', n(c?.incidents)]] }; } },
  { id: 'antiraid', name: 'Anti-Raid', emoji: '🌊', section: 'security', desc: 'Watches join surges, new accounts and name patterns, and can lock the server during a raid.', modules: ['security'], roots: ['antiraid'], panel: 'antiraid panel', tab: 'antiraid',
    status: (s, g) => { const c = get<any>(s, 'cfg:antiraid', g.id); return { on: c ? !!c.on : null, facts: [['Join surge', c ? `${c.joins} joins / ${c.windowSec}s` : 'default'], ['Account age gate', c ? `${c.minAgeDays} days` : 'default'], ['Action', c?.action ?? 'default'], ['Raid mode', c?.active ? '🔴 active' : 'idle']] }; } },
  { id: 'automod', name: 'Automod', emoji: '🤖', section: 'security', desc: 'Filters spam, links, caps, mentions and banned words with escalating punishments.', modules: ['automod'], roots: ['automod'], tab: 'automod',
    status: (s, g) => { const c = get<any>(s, 'cfg:automod', g.id), rules = Object.values<any>(c?.rules ?? {}); return { on: c ? rules.some((r) => r.on) : null, facts: [['Rules on', `${rules.filter((r) => r.on).length}/${rules.length || '—'}`], ['Timeout', c ? `${c.timeoutMin} min` : 'default'], ['Banned words', n(c?.words)], ['Exempt channels', n(c?.exemptChannels)]] }; } },
  { id: 'verification', name: 'Verification', emoji: '✅', section: 'security', desc: 'New members prove they are human before they can talk.', modules: ['verification'], roots: ['verify'], tab: 'verification',
    status: (s, g) => { const c = get<any>(s, 'cfg:verify', g.id); return { on: c ? true : null, facts: c ? [['Method', String(c.mode)], ['Verified role', `<@&${c.role}>`], ['Gate channel', ch(c.channel)], ['Join role', c.joinRole ? `<@&${c.joinRole}>` : 'none']] : [] }; } },
  { id: 'antiscam', name: 'Anti-Scam', emoji: '🎣', section: 'security', desc: 'Blocks scam links, lookalike domains and executable attachments.', modules: ['antiscam'], roots: ['antiscam'],
    status: (s, g) => { const c = get<any>(s, 'cfg:antiscam', g.id); return { on: c ? !!c.on : null, facts: [['Executables blocked', yes(c?.executables ?? true)], ['Allowed domains', n(c?.whitelist)], ['Timeout', `${c?.timeoutMin ?? 10} min`]] }; } },
  { id: 'aimod', name: 'AI Moderation', emoji: '🧠', section: 'security', desc: 'Flags harmful messages for staff review using the configured AI model.', modules: ['aimod'], roots: ['aimod'],
    status: (s, g) => { const c = get<any>(s, 'cfg:aimod', g.id); return { on: c ? !!c.on : null, facts: [['Review channel', ch(c?.channel)], ['Threshold', String(c?.threshold ?? '—')]] }; } },
  { id: 'firewall', name: 'Bot & Webhook Guard', emoji: '🧱', section: 'security', desc: 'Controls which bots may join and removes unapproved webhooks.', modules: ['firewall'], roots: ['botguard', 'webhookguard'],
    status: (s, g) => { const c = get<any>(s, 'cfg:firewall', g.id); return { on: c ? !!c.webhooks || c.bot !== 'allow' : null, facts: [['New bots', c?.bot ?? 'allow'], ['Webhook guard', yes(c?.webhooks)]] }; } },
  { id: 'honeypot', name: 'Honeypot', emoji: '🍯', section: 'security', desc: 'A trap channel: anyone who posts there is treated as a compromised account.', modules: ['honeypot'], roots: ['honeypot'],
    status: (s, g) => { const c = get<any>(s, 'cfg:honeypot', g.id); return { on: c ? !!c.on : null, facts: [['Trap channel', ch(c?.channel)], ['Action', c?.action ?? 'ban']] }; } },
  { id: 'joingate', name: 'Join Gate', emoji: '🚪', section: 'security', desc: 'Filters joins by account age, avatar and name rules.', modules: ['joingate'], roots: ['joingate'],
    status: (s, g) => { const r = get<any>(s, 'cfg:antiraid', g.id); return { on: !!r?.ageGate, facts: [['Minimum account age', `${r?.minAgeDays ?? 7} days`]] }; } }, // off until switched on
  { id: 'doomsday', name: 'Doomsday', emoji: '🚨', section: 'security', desc: 'Emergency levels: raise the server to a locked-down state in one step.', modules: ['doomsday'], roots: ['doomsday'], tab: 'doomsday',
    status: (s, g) => ({ on: has(s, 'cfg:doomsday', g.id) ? true : null, facts: [] }) },

  // ── Moderation ──
  { id: 'moderation', name: 'Moderation Actions', emoji: '🔨', section: 'moderation', desc: 'Ban, kick, timeout, purge and role actions. Every action is logged as a case.', modules: ['moderation'], roots: ['mod', 'clear', 'role'],
    status: (s, g) => ({ on: true, facts: [['Cases on record', String(count(s, 'cases', g.id))]] }) },
  { id: 'manage', name: 'Quick Moderation', emoji: '🧰', section: 'moderation', desc: 'One panel for timeout, warn, kick, ban and role changes on a member.', modules: ['manage'], roots: ['manage'], panel: 'manage panel',
    status: () => ({ on: true, facts: [] }) },
  { id: 'warnings', name: 'Warnings', emoji: '⚠️', section: 'moderation', desc: 'Warn members, with automatic punishments at set warning counts.', modules: ['warnings'], roots: ['warn', 'warnings'],
    status: (s, g) => ({ on: has(s, 'cfg:warn', g.id) ? true : null, facts: [['Members with warnings', String(count(s, 'warns', g.id))]] }) },
  { id: 'jail', name: 'Jail', emoji: '⛓️', section: 'moderation', desc: 'Move a member into an isolated jail channel instead of banning them.', modules: ['jail'], roots: ['jail', 'unjail'], panel: 'jail panel',
    status: (s, g) => ({ on: has(s, 'cfg:jail', g.id) ? true : null, facts: [] }) },
  { id: 'casework', name: 'Cases', emoji: '📂', section: 'moderation', desc: 'Look up, edit and review moderation cases.', modules: ['casework'], roots: ['casework'],
    status: (s, g) => ({ on: true, facts: [['Cases on record', String(count(s, 'cases', g.id))]] }) },
  { id: 'appeals', name: 'Appeals', emoji: '⚖️', section: 'moderation', desc: 'Members appeal bans, timeouts and warnings; staff approve or deny.', modules: ['appeals'], roots: ['appeal'], tab: 'appeals',
    status: (s, g) => { const c = get<any>(s, 'cfg:appeals', g.id), open = s.entries<any>('appeals', `${g.id}:`).filter(([, x]) => x.status === 'open').length; return { on: c ? true : null, facts: [['Review channel', ch(c?.channel)], ['Open appeals', String(open)]] }; } },
  { id: 'modreport', name: 'Member Reports', emoji: '📣', section: 'moderation', desc: 'Members report messages and users to staff privately.', modules: ['modreport'], roots: ['modreport'],
    status: (s, g) => { const c = get<any>(s, 'cfg:modreport', g.id); return { on: c ? true : null, facts: [] }; } },
  { id: 'repeat', name: 'Repeat Offenders', emoji: '📚', section: 'moderation', desc: 'Shows staff a member\'s earlier records when a new case is opened.', modules: ['repeat'], roots: ['repeat'],
    status: (s, g) => { const c = get<any>(s, 'cfg:repeat', g.id); return { on: c ? true : null, facts: c ? [['Alert channel', ch(c.ch)], ['Threshold', `${c.min} records`], ['Window', c.days ? `${c.days} days` : 'all time']] : [] }; } },
  { id: 'modcenter', name: 'Mod Approvals', emoji: '🛂', section: 'moderation', desc: 'Junior staff actions wait for a senior to approve them.', modules: ['modcenter'], roots: ['modcenter'],
    status: (s, g) => { const c = get<any>(s, 'cfg:modapproval', g.id); return { on: c ? !!c.on : null, facts: [['Needs approval', c?.actions?.join(', ') || '—']] }; } },

  // ── Community ──
  { id: 'welcome', name: 'Welcome & Farewell', emoji: '👋', section: 'community', desc: 'Welcome, goodbye and boost cards, plus the image banner.', modules: ['community', 'welcomebanner'], roots: ['welcome', 'banner'],
    status: (s, g) => { const w = get<any>(s, 'cfg:welcome', g.id); return { on: w ? Object.keys(w).length > 0 : null, facts: [['Welcome', ch(w?.welcome?.ch)], ['Goodbye', ch(w?.leave?.ch)], ['Boost', ch(w?.boost?.ch)]] }; } },
  { id: 'onboarding', name: 'Onboarding & Autoroles', emoji: '🧭', section: 'community', desc: 'Rules, accept button, starter roles given on accept, and interest roles.', modules: ['onboarding'], roots: ['onboard'],
    status: (s, g) => { const c = get<any>(s, 'cfg:onboard', g.id), v = get<any>(s, 'cfg:verify', g.id); return { on: c ? true : null, facts: [['Rules channel', ch(c?.channel)], ['Starter roles', n(c?.starter)], ['Interest roles', n(c?.interests)], ['Role on verify', v?.joinRole ? `<@&${v.joinRole}>` : 'none']] }; } },
  { id: 'selfroles', name: 'Self-Role Panels', emoji: '🎭', section: 'community', desc: 'Role boards with buttons, menus or reactions, and role-button posts.', modules: ['community', 'reactionrole'], roots: ['panel', 'reactionrole', 'embed'],
    status: (s, g) => { const boards = s.entries<any>('rpanel').filter(([, x]) => x.gid === g.id).length, rr = count(s, 'rr', g.id); return { on: boards + rr ? true : null, facts: [['Role boards', String(boards)], ['Role-button posts', String(rr)]] }; } },
  { id: 'polls', name: 'Polls', emoji: '📊', section: 'community', desc: 'Polls with timers, anonymous voting, templates and history.', modules: ['polls', 'community'], roots: ['poll'],
    status: (s, g) => { const c = get<any>(s, 'cfg:polls', g.id); return { on: c ? true : null, facts: [['Default channel', ch(c?.ch)], ['Anonymous', yes(c?.anon)], ['Polls made', String(Math.max(0, (c?.next ?? 1) - 1))]] }; } },
  { id: 'events', name: 'Events', emoji: '📅', section: 'community', desc: 'Community events with attendance, reminders and results.', modules: ['events'], roots: ['event'],
    status: (s, g) => { const c = get<any>(s, 'cfg:events', g.id); return { on: c ? true : null, facts: [['Events channel', ch(c?.ch)], ['Reminders', c?.remind?.length ? c.remind.map((m: number) => `${m}m`).join(', ') : 'none']] }; } },
  { id: 'giveaways', name: 'Giveaways', emoji: '🎉', section: 'community', desc: 'Timed prize draws with entry rules and rerolls.', modules: ['giveaways'], roots: ['giveaway'], tab: 'giveaways',
    status: () => ({ on: true, facts: [] }) },
  { id: 'suggestions', name: 'Suggestions', emoji: '💡', section: 'community', desc: 'Members suggest ideas; staff approve, deny or consider them.', modules: ['suggestions'], roots: ['suggest'],
    status: (s, g) => { const c = get<any>(s, 'cfg:suggest', g.id); return { on: c ? true : null, facts: [['Channel', ch(c?.channel)], ['Anonymous', yes(c?.anon)]] }; } },
  { id: 'leveling', name: 'Leveling', emoji: '📈', section: 'community', desc: 'XP for chat and voice, level-up messages and role rewards.', modules: ['economy'], roots: ['level'],
    status: (s, g) => { const c = get<any>(s, 'cfg:levels', g.id); return { on: c ? c.enabled !== false : null, facts: [['XP per message', c ? `${c.min}–${c.max}` : 'default'], ['Level-up messages', c ? yes(c.announce) : 'default'], ['Announce channel', ch(c?.channel)]] }; } },
  { id: 'economy', name: 'Economy & Shop', emoji: '💰', section: 'community', desc: 'Coins, daily rewards, games of chance and the server shop.', modules: ['economy'], roots: ['economy', 'shop', 'profile'],
    status: (s, g) => { const c = get<any>(s, 'cfg:econ2', g.id); return { on: c?.enabled !== undefined ? !!c.enabled : true, facts: [['Daily reward', String(c?.dailyAmount ?? 250)]] }; } }, // on by default
  { id: 'achievements', name: 'Achievements & Quests', emoji: '🏆', section: 'community', desc: 'Unlockable achievements and daily or weekly quests.', modules: ['engage'], roots: ['achievements', 'quest'],
    status: (s, g) => { const c = get<any>(s, 'cfg:ach', g.id); return { on: c ? !!c.on : null, facts: [] }; } },
  { id: 'starboard', name: 'Starboard', emoji: '⭐', section: 'community', desc: 'Messages with enough stars are reposted to a showcase channel.', modules: ['community'], roots: ['starboard'],
    status: (s, g) => { const c = get<any>(s, 'cfg:star', g.id); return { on: c ? true : null, facts: c ? [['Channel', ch(c.ch)], ['Stars needed', String(c.n)]] : [] }; } },
  { id: 'afk', name: 'AFK', emoji: '💤', section: 'community', desc: 'Members set an away note that is shown when they are mentioned.', modules: ['afk'], roots: ['afk'],
    status: () => ({ on: true, facts: [] }) },
  { id: 'sticky', name: 'Sticky Messages', emoji: '📌', section: 'community', desc: 'A message that stays at the bottom of a channel.', modules: ['sticky'], roots: ['sticky'],
    status: (s, g) => { const k = count(s, 'sticky', g.id); return { on: k ? true : null, facts: [['Sticky channels', String(k)]] }; } },

  // ── Automation ──
  { id: 'autoresponder', name: 'Auto-Responder', emoji: '💬', section: 'automation', desc: 'Automatic replies when a message matches a trigger.', modules: ['autoresponder'], roots: ['autoresponder'],
    status: (s, g) => { const c = get<any>(s, 'cfg:autoresponder', g.id), items: any[] = c?.items ?? []; return { on: items.length ? items.some((x) => x.on) : null, facts: [['Responses', `${items.filter((x) => x.on).length} on / ${items.length}`]] }; } },
  { id: 'autoreact', name: 'Auto-Reactor', emoji: '✨', section: 'automation', desc: 'Adds emoji reactions to messages in a channel, or to messages that match a trigger.', modules: ['autoreact'], roots: ['autoreact'],
    status: (s, g) => { const c = get<any>(s, 'cfg:autoreact', g.id), items: any[] = c?.items ?? []; return { on: items.length ? items.some((x) => x.on) : null, facts: [['Auto-reactions', `${items.filter((x) => x.on).length} on / ${items.length}`]] }; } },
  { id: 'automation', name: 'Workflows', emoji: '🔁', section: 'automation', desc: 'When-this-then-that workflows: triggers, conditions and actions.', modules: ['automation'], roots: ['automation'],
    status: (s, g) => { const c = get<any>(s, 'cfg:automation', g.id), w = count(s, 'wf', g.id); return { on: c ? c.on !== false : w ? true : null, facts: [['Failure alerts', ch(c?.alertChannel)]] }; } },
  { id: 'autoslowmode', name: 'Auto-Slowmode', emoji: '🐢', section: 'automation', desc: 'Turns slowmode on in busy channels and off again when they calm down.', modules: ['sticky'], roots: ['autoslowmode'],
    status: (s, g) => { const c = get<any>(s, 'cfg:autoslow', g.id); return { on: c ? !!c.on : null, facts: c ? [['Threshold', `${c.threshold} msgs`]] : [] }; } },

  // ── Management ──
  { id: 'tickets', name: 'Tickets', emoji: '🎫', section: 'management', desc: 'Support tickets with types, handler roles, transcripts and ratings.', modules: ['tickets'], roots: ['ticket', 'ticketnote'], tab: 'tickets',
    status: (s, g) => { const c = get<any>(s, 'cfg:tickets', g.id); return { on: c ? Object.keys(c.types ?? {}).length > 0 : null, facts: [['Ticket types', String(Object.keys(c?.types ?? {}).length)], ['Log channel', ch(c?.log)], ['Transcripts', ch(c?.transcripts)]] }; } },
  { id: 'staff', name: 'Staff & Trust', emoji: '👑', section: 'management', desc: 'Staff ranks (Extra Owner, Trusted Mod, Extra Mod) and who holds them.', modules: ['staff'], roots: ['staff', 'trust'], panel: 'staff panel', tab: 'staff',
    status: (s, g) => { const c = get<any>(s, 'cfg:staff', g.id), k = (t: string) => (c?.[t]?.u?.length ?? 0) + (c?.[t]?.r?.length ?? 0); return { on: c ? true : null, facts: [['Extra owners', String(k('1'))], ['Trusted mods', String(k('2'))], ['Extra mods', String(k('3'))]] }; } },
  { id: 'recruit', name: 'Recruitment', emoji: '📝', section: 'management', desc: 'Staff applications: questions, review channel, accept and reject.', modules: ['apply'], roots: ['recruit'],
    status: (s, g) => { const c = get<any>(s, 'cfg:recruit', g.id); return { on: c ? !c.closed : null, facts: [['Review channel', ch(c?.review)], ['Questions', n(c?.qs)], ['Status', c?.closed ? 'closed' : c ? 'open' : '—']] }; } },
  { id: 'staffapp', name: 'Staff Applications', emoji: '🗂️', section: 'management', desc: 'The older staff application form and its review queue.', modules: ['staffapp'], roots: ['staffapp'],
    status: (s, g) => ({ on: has(s, 'cfg:staffapp', g.id) ? true : null, facts: [] }) },
  { id: 'access', name: 'Command Access', emoji: '🔑', section: 'management', desc: 'Let chosen roles or users run a command group without Discord permissions.', modules: ['access'], roots: ['access'], panel: 'access panel',
    status: (s, g) => { const c = get<any>(s, 'cfg:access', g.id); return { on: c && Object.keys(c).length ? true : null, facts: [['Groups with grants', String(Object.keys(c ?? {}).length)]] }; } },
  { id: 'members', name: 'Members', emoji: '🧑‍🤝‍🧑', section: 'management', desc: 'Member notes, tags, directory and export.', modules: ['membermanagement'], roots: ['member'],
    status: () => ({ on: true, facts: [] }) },
  { id: 'utility', name: 'Utility', emoji: '🛠️', section: 'management', desc: 'Announcements, tags, temporary roles, bulk role and channel tools.', modules: ['servertools', 'admin'], roots: ['announce', 'tag', 'temprole', 'admin', 'invite'],
    status: () => ({ on: true, facts: [] }) },

  // ── Analytics ──
  { id: 'insights', name: 'Server Insights', emoji: '📊', section: 'analytics', desc: 'Activity, growth and engagement analysis from the bot\'s own records.', modules: ['serverintelligence'], roots: ['analytics'], tab: 'stats',
    status: () => ({ on: true, facts: [] }) },
  { id: 'invites', name: 'Invite Tracking', emoji: '📨', section: 'analytics', desc: 'Who invited whom, and invite leaderboards.', modules: ['invites'], roots: ['invites', 'invitelog'],
    status: (s, g) => { const c = get<any>(s, 'cfg:invites', g.id); return { on: c ? !!c.on : false, facts: [['Log channel', ch(c?.log)]] }; } },
  { id: 'botstats', name: 'Bot Statistics', emoji: '🤖', section: 'analytics', desc: 'Servers, modules, uptime, memory and storage.', modules: ['cleanup'], roots: ['botstats'],
    status: () => ({ on: true, facts: [] }) },

  // ── Logs ──
  { id: 'logging', name: 'Logging', emoji: '📜', section: 'logs', desc: 'Which events are logged and to which channels.', modules: ['logs'], roots: ['logs'], panel: 'logs panel', tab: 'logging',
    status: (s, g) => { const c = get<any>(s, 'cfg:logs', g.id); return { on: c ? c.mode !== 'off' : null, facts: [['Mode', c?.mode ?? 'off'], ['Ignore bots', yes(c?.ignoreBots)]] }; } },
  { id: 'snipe', name: 'Snipe', emoji: '🔍', section: 'logs', desc: 'Show recently deleted or edited messages to staff.', modules: ['snipe'], roots: ['snipe'],
    status: () => ({ on: true, facts: [] }) },

  // ── Backups ──
  { id: 'backups', name: 'Backups', emoji: '💾', section: 'backups', desc: 'Snapshots of roles, channels and permissions; export, auto-backup and restore.', modules: ['backups'], roots: ['backup'], panel: 'backup panel', tab: 'backups',
    status: (s, g) => { const c = get<any>(s, 'cfg:backup', g.id), k = count(s, 'snap', g.id); return { on: k || c?.hours ? true : null, facts: [['Snapshots', String(k)], ['Auto-backup', c?.hours ? `every ${c.hours}h` : 'off'], ['Sent to DMs', String(c?.dm?.length ?? 0)]] }; } },

  // ── Settings ──
  { id: 'prefix', name: 'Prefix', emoji: '⌨️', section: 'settings', desc: 'The prefix for text commands (slash commands always work).', modules: ['prefix'], roots: ['prefix'],
    status: (s, g) => ({ on: true, facts: [['Prefix', `\`${get<string>(s, 'cfg:prefix', g.id) ?? 'e.'}\``]] }) },
  { id: 'modules', name: 'Modules', emoji: '🧩', section: 'settings', desc: 'Switch whole modules on or off, apply preset bundles, run health checks.', modules: ['core'], roots: ['eclipse'],
    status: (s, g) => ({ on: true, facts: [['Modules switched off', String(get<any>(s, 'cfg:cfg', g.id)?.disabled?.length ?? 0)]] }) },
  { id: 'autosetup', name: 'Auto Setup', emoji: '🏗️', section: 'settings', desc: 'Build or roll back a full server structure from a plan.', modules: ['autosetup'], roots: ['setup'],
    status: () => ({ on: true, facts: [] }) },
  { id: 'sentinel', name: 'Sentinel (Owner)', emoji: '🛰️', section: 'settings', desc: 'Error and incident reports from the bot itself, for the owner.', modules: ['sentinel'], roots: ['sentinel'],
    status: (s, g) => ({ on: get<any>(s, 'cfg:sentinel', g.id)?.channel ? true : null, facts: [['Alert channel', ch(get<any>(s, 'cfg:sentinel', g.id)?.channel)]] }) },
];
export const featureById = (id: string) => FEATURES.find((f) => f.id === id);
