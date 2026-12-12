import { ApplicationCommandOptionType as T, ApplicationCommandType, ChannelType } from 'discord.js';
import { catalog } from '../registry/defs.ts';
import type { Base, OptSpec } from '../registry/catalog.ts';

const TYPE: Record<OptSpec['t'], number> = { s: T.String, i: T.Integer, n: T.Number, b: T.Boolean, u: T.User, r: T.Role, c: T.Channel, a: T.Attachment };
export const ROOT_DESC: Record<string, string> = {
  honeypot: 'Trap channel that punishes anyone who posts',
  joingate: 'Screen new joins: account age and raid speed',
  antiscam: 'Block scam links and dangerous attachments',
  webhookguard: 'Delete webhooks made by untrusted members',
  botguard: 'Handle unapproved bots (allow, quarantine, ban)',
  quarantine: 'Quarantine a member (reversible)',
  unquarantine: 'Release a quarantined member',
  invites: 'See who a member invited',
  'invite-leaderboard': 'Top inviters in this server',
  invitelog: 'Log joins and leaves with the inviter',
  appeal: 'Appeal bans, timeouts, warns and jail',
  access: 'Give roles or people exclusive command power',
  manage: 'Quick moderation panel with buttons',
  suggest: 'Suggestions with voting and staff review',
  modreport: 'Moderation reports from recorded cases',
  repeat: 'Repeat-offender history notices for staff',
  achievements: 'Achievements, badges and points',
  quest: 'Daily and weekly quests',
  recruit: 'Staff applications, reviews and interviews',
  casework: 'Case status, assignment, notes and evidence',
  ticketnote: 'Private staff notes on a ticket (the opener never sees them)',
  modcenter: 'Approval queue for sensitive actions and member risk profiles',
  automation: 'Automation Studio workflows: list, pause, resume, history',
  event: 'Community events: registration, waitlist, reminders, check-in',
  onboard: 'Rules acceptance, starter roles and interests',
  aimod: 'AI moderation assistant: review queue, explanations, summaries',
  doomsday: 'Emergency security mode: threat scoring, reversible restrictions and recovery',
  role: 'Add, remove or toggle roles on members',
  clear: 'Bulk-delete messages by user, bots, links and more',
  temprole: 'Give a role that is removed automatically later',
  tag: 'Saved text replies (custom commands)',
  announce: 'Schedule one-off or repeating announcements',
  autoresponder: 'Keyword auto-replies with placeholders',
  sticky: 'Sticky messages that stay at the bottom',
  snipe: 'Show deleted messages (opt-in, kept per channel)',
  banner: 'Generated welcome images for new members',
  sentinel: 'Error incidents, AI diagnosis and alerts (operators only)',
  autoslowmode: 'Automatic slowmode during chat spikes',
  reactionrole: 'Role buttons on embeds',
  'cleanup-stale': 'Prune stale giveaways, tickets and old data',
  botstats: 'Servers, modules, uptime, RAM and storage',
  mod: 'Moderation actions, cases & channel locks',
  automod: 'Auto-moderation rules, strikes & filters',
  info: 'Server, user, role & avatar info',
  poll: 'Create interactive button polls',
  panel: 'Self-assignable role button & select panels',
  starboard: 'Configure starboard highlights',
  welcome: 'Welcome, leave & boost cards',
  staff: 'Staff hierarchy & trust panel',
  trust: 'Delegate or revoke staff tier trust',
  dashboard: 'Interactive security & server dashboard',
  antinuke: 'Anti-nuke protection, quarantine & lockdown',
  antiraid: 'Anti-raid join shield & panic controls',
  verify: 'Member verification gate & overrides',
  backup: 'Server snapshots, diffs & additive restore',
  afk: 'AFK status & mention summaries',
  giveaway: 'Weighted giveaways & winner draws',
  setup: 'Auto Setup: organize a new server in minutes',
  economy: 'Economy wallet, daily, jobs & trading',
  shop: 'Server shop & item inventory',
  level: 'Levels, XP rank cards & role rewards',
  profile: 'Customizable member profile cards',
  embed: 'Saved embed templates & sender',
  ticket: 'Support ticket panels & transcripts',
  admin: 'Bulk role/channel & audit utilities',
  invite: 'Tracked invites & role grants',
  music: 'Music queue & playback status',
  ai: 'AI chat, code helper & summarizer',
  trigger: 'Keyword & regex auto-response triggers',
  remind: 'Scheduled personal reminders',
  workflow: 'Multi-step command automations',
  game: 'Coin toss, dice, RPS, trivia & duels',
  akinator: 'Play 20-questions character guessing',
  logs: '5-category segregated server logs & panel',
  warn: 'Warn a member with auto-escalation thresholds',
  warnings: 'Manage warnings, pardons & escalation thresholds',
  jail: 'Full jail system, timed sentences & channel sync',
  unjail: 'Release a jailed member and restore roles',
  ping: 'Bot latency and server count',
  commands: 'List every command group',
  kick: 'Kick a member',
  ban: 'Ban a member',
  timeout: 'Timeout a member',
  purge: 'Bulk delete messages',
  eightball: 'Magic 8-ball',
  cointoss: 'Coin toss (optionally call it)',
  rps: 'Rock paper scissors',
  userinfo: 'User information',
  eclipse: 'Eclipse search, runner & diagnostics',
  prefix: 'View or configure the server command prefix',
  help: 'Show prefix & slash command help',
  staffapp: 'Automated staff application system with adaptive questions',
  analytics: 'Complete server analytics & intelligence reports',
  membercard: 'Generate member profile cards',
  membersearch: 'Search server members',
  memberhistory: 'View member history',
  memberstats: 'Member statistics',
  membercompare: 'Compare member activity',
  membermilestone: 'Track member milestones',
  membertags: 'Add custom member tags',
  memberdirectory: 'Browse member directory',
  memberexport: 'Export member information',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

const opt = (o: OptSpec) => ({
  type: TYPE[o.t], name: o.n, description: cap(o.n), required: o.req, ...(o.ac ? { autocomplete: true } : {}),
  ...(o.t === 'c' ? { channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.PublicThread, ChannelType.GuildCategory] } : {}),
  ...(o.t === 'i' ? { min_value: 0 } : {}),
});
const opts = (b: Base) => [...b.opts].sort((a, c) => Number(c.req) - Number(a.req)).map(opt);

/** Slash JSON for every root + context menus (50 top-level commands regardless of registry size). */
export function buildCommands() {
  const roots = new Map<string, Base[]>();
  for (const b of catalog.bases) roots.set(b.root, [...(roots.get(b.root) ?? []), b]);
  const out: any[] = [];
  for (const [root, bs] of roots) {
    if (bs.length > 25) throw new Error(`root ${root} has >25 subcommands`);
    const rootDesc = ROOT_DESC[root];
    if (!rootDesc) throw new Error(`missing ROOT_DESC entry for command root "${root}"`);
    const direct = bs.length === 1 && bs[0].name === root;
    const perms = new Set(bs.map((b) => b.perms));
    out.push({
      name: root.toLowerCase(),
      description: (direct ? bs[0].desc : rootDesc).slice(0, 100),
      contexts: [0],
      integration_types: [0],
      // Only hide the whole command when every subcommand needs the same permission; dispatch re-checks per entry.
      ...(perms.size === 1 && bs[0].perms ? { default_member_permissions: String(bs[0].perms) } : {}),
      options: direct ? opts(bs[0]) : bs.map((b) => ({ type: T.Subcommand, name: b.name.toLowerCase(), description: b.desc.slice(0, 100), options: opts(b) })),
    });
  }
  for (const b of catalog.bases) if (b.ctx)
    out.push({ name: b.ctx.label.toLowerCase(), type: b.ctx.type === 'user' ? ApplicationCommandType.User : ApplicationCommandType.Message, contexts: [0], integration_types: [0] });
  return out;
}
