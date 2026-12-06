import { Catalog, makeBase, type AxisVal, type Base, type DefExtra } from './catalog.ts';
import { quickBases } from './quick.ts';
import { GUARDS } from '../modules/security/engine.ts';

const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const REASONS = ['spam', 'harassment', 'raid', 'nsfw', 'advertising', 'toxicity', 'scam', 'impersonation', 'ban-evasion', 'off-topic', 'threats', 'other'];
const SEVERITY = range(1, 5), DAYS = range(0, 7), MIN = range(1, 1440), HOURS = range(1, 720);
const BET = range(1, 1000), RULES = ['spam', 'duplicates', 'mentions', 'invites', 'links', 'lines', 'stretch', 'caps', 'zalgo', 'emoji', 'profanity'];
const DIFF = ['easy', 'medium', 'hard'];
const LOG_CATS = ['moderation', 'messages', 'members', 'server', 'security'];
const CATS = ['general', 'science', 'history', 'geography', 'tech', 'games', 'anime', 'music'];

const B: Base[] = [];
const d = (module: string, root: string, name: string, desc: string, x?: DefExtra) => B.push(makeBase(module, root, name, desc, x));
const axis = (o: Record<string, AxisVal[]>) => o;

// ── moderation ───────────────────────────────────────────────────────────────
d('moderation', 'mod', 'ban', 'Ban a member', { g: 2, p: 'BanMembers', risk: true, cd: 2000, o: 'user:u!,reason:s,days:i', ax: axis({ reason: REASONS, days: DAYS }) });
d('moderation', 'mod', 'unban', 'Unban by user ID', { g: 2, p: 'BanMembers', risk: true, o: 'userid:s!,reason:s', ax: axis({ reason: REASONS }) });
d('moderation', 'mod', 'tempban', 'Ban for N hours then auto-unban', { g: 2, p: 'BanMembers', risk: true, cd: 2000, o: 'user:u!,hours:i,reason:s,days:i', ax: axis({ hours: HOURS, reason: REASONS, days: [0, 1, 7] }) });
d('moderation', 'mod', 'softban', 'Ban+unban to purge recent messages', { g: 2, p: 'BanMembers', risk: true, cd: 2000, o: 'user:u!,reason:s,days:i', ax: axis({ reason: REASONS, days: range(1, 7) }) });
d('moderation', 'mod', 'kick', 'Kick a member', { g: 2, p: 'KickMembers', risk: true, o: 'user:u!,reason:s', ax: axis({ reason: REASONS }) });
d('moderation', 'mod', 'timeout', 'Timeout a member', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,minutes:i,reason:s', ax: axis({ minutes: MIN, reason: REASONS }) });
d('moderation', 'mod', 'unmute', 'Remove a timeout', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,reason:s', ax: axis({ reason: REASONS }) });
d('moderation', 'mod', 'warn', 'Warn a member (logged as a case)', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,reason:s,severity:i', ax: axis({ reason: REASONS, severity: SEVERITY }), ctx: { type: 'user', label: 'Eclipse Warn' } });
d('moderation', 'mod', 'cases', 'List cases for a user', { g: 3, p: 'ModerateMembers', o: 'user:u!' });
d('moderation', 'mod', 'case', 'Show one case', { g: 3, p: 'ModerateMembers', o: 'id:i!' });
d('moderation', 'mod', 'purge', 'Bulk delete recent messages', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'amount:i!,filter:s,user:u', ax: axis({ amount: range(1, 100), filter: ['all', 'bots', 'humans', 'links', 'attachments', 'embeds'] }) });
d('moderation', 'mod', 'slowmode', 'Set channel slowmode', { g: 3, p: 'ManageChannels', risk: true, o: 'seconds:i!,channel:c', ax: axis({ seconds: [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600] }) });
d('moderation', 'mod', 'note', 'Add a private staff note to a member', { g: 3, p: 'ModerateMembers', e: true, o: 'user:u!,text:s!' });
d('moderation', 'mod', 'notes', 'Show a member’s staff notes', { g: 3, p: 'ModerateMembers', e: true, o: 'user:u!' });
d('moderation', 'mod', 'history', 'Full moderation record for a member', { g: 3, p: 'ModerateMembers', e: true, o: 'user:u!' });
d('moderation', 'mod', 'reason', 'Edit the reason of a case', { g: 2, p: 'ModerateMembers', risk: true, e: true, o: 'id:i!,reason:s!' });
d('moderation', 'mod', 'modlog', 'Recent moderation actions (optionally by one moderator)', { g: 3, p: 'ModerateMembers', e: true, o: 'moderator:u' });
d('moderation', 'mod', 'nick', 'Set or reset a member’s nickname', { g: 3, p: 'ManageNicknames', risk: true, o: 'user:u!,nickname:s,reason:s' });
d('moderation', 'mod', 'role', 'Add or remove a role on a member', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!,remove:b,reason:s' });
d('moderation', 'mod', 'vckick', 'Disconnect a member from voice', { g: 3, p: 'MoveMembers', risk: true, o: 'user:u!,reason:s' });
d('moderation', 'mod', 'massban', 'Ban up to 25 user IDs at once', { g: 2, p: 'BanMembers', risk: true, cd: 10000, o: 'ids:s!,reason:s' });
d('moderation', 'mod', 'nuke', 'Wipe a channel by recreating it', { g: 2, p: 'ManageChannels', risk: true, cd: 10000, o: 'channel:c,reason:s' });
d('moderation', 'mod', 'lock', 'Lock a channel for @everyone', { p: 'ManageChannels', risk: true, o: 'channel:c,reason:s', ax: axis({ reason: REASONS }) });
d('moderation', 'mod', 'unlock', 'Unlock a channel', { p: 'ManageChannels', risk: true, o: 'channel:c,reason:s', ax: axis({ reason: REASONS }) });

// ── automod ──────────────────────────────────────────────────────────────────
d('automod', 'automod', 'rule', 'Enable/disable a rule and set its threshold', { p: 'ManageGuild', o: 'rule:s!,enabled:b,threshold:i,action:s', ax: axis({ rule: RULES, enabled: [true, false], threshold: range(1, 50), action: ['delete', 'warn', 'timeout', 'kick'] }) });
d('automod', 'automod', 'status', 'Show automod config', { p: 'ManageGuild' });
d('automod', 'automod', 'escalate', 'Strike counts that trigger timeout/kick/ban', { p: 'ManageGuild', o: 'timeout_at:i!,kick_at:i!,ban_at:i!', ax: axis({ timeout_at: range(1, 10), kick_at: range(2, 15), ban_at: range(3, 20) }) });
d('automod', 'automod', 'exempt', 'Exempt a channel/role from automod', { p: 'ManageGuild', o: 'channel:c,role:r,remove:b' });
d('automod', 'automod', 'config', 'Timeout length, notices and allowed link domains', { p: 'ManageGuild', o: 'timeout_minutes:i,notify:b,domain:s,remove:b', ax: axis({ timeout_minutes: [1, 5, 10, 30, 60, 1440], notify: [true, false] }) });
d('automod', 'automod', 'sync', 'Push presets, banned words and invite/mention blocking into Discord\'s own AutoMod', { p: 'ManageGuild', risk: true, cd: 15000, o: 'profanity:b,slurs:b,sexual:b,invites:b' });
d('automod', 'automod', 'strikes', 'Show a user’s strikes', { p: 'ModerateMembers', o: 'user:u!' });
d('automod', 'automod', 'clearstrikes', 'Clear a user’s strikes', { p: 'ModerateMembers', risk: true, o: 'user:u!' });
d('automod', 'automod', 'wordadd', 'Add a profanity word', { p: 'ManageGuild', o: 'word:s!' });
d('automod', 'automod', 'wordremove', 'Remove a profanity word', { p: 'ManageGuild', o: 'word:s!' });

// ── community (Carl/Dyno) ────────────────────────────────────────────────────
d('community', 'info', 'server', 'Server information');
d('community', 'info', 'user', 'User information', { o: 'user:u', ctx: { type: 'user', label: 'Eclipse Inspect' } });
d('community', 'info', 'role', 'Role information', { o: 'role:r!' });
d('community', 'info', 'avatar', 'Show an avatar', { o: 'user:u' });
d('community', 'poll', 'poll', 'Create a simple button poll', { cd: 5000, o: 'question:s!,options:s!,minutes:i', ax: axis({ minutes: [5, 15, 30, 60, 180, 720, 1440] }) });
const POLL_OPTS = 'question:s,options:s,description:s,mode:s,max:i,minutes:i,anonymous:b,hide_results:b,role:r,channel:c,image:s,template:s,repeat:s';
const POLL_AX = { mode: ['single', 'multi', 'ranked'], minutes: [0, 15, 60, 180, 720, 1440, 4320, 10080], template: ['decision', 'gaming', 'event', 'feedback', 'suggestion', 'staff', 'community'], repeat: ['daily', 'weekly'], max: range(1, 10) };
d('polls', 'poll', 'create', 'Create a poll: single, multiple or ranked choice, anonymous, role-restricted, timed', { p: 'ManageMessages', risk: true, cd: 3000, o: POLL_OPTS, ax: axis(POLL_AX) });
d('polls', 'poll', 'quick', 'Quick poll, Yes/No by default, closes in an hour', { cd: 20000, o: 'question:s!,options:s,minutes:i', ax: axis({ minutes: [15, 60, 180, 720, 1440] }) });
d('polls', 'poll', 'schedule', 'Schedule a poll to be posted later', { p: 'ManageMessages', risk: true, o: POLL_OPTS + ',when:s!,tz:i', ax: axis(POLL_AX) });
d('polls', 'poll', 'close', 'Close a poll now and announce the result', { o: 'id:i!' });
d('polls', 'poll', 'results', 'Show results (voter names only for public polls, staff only)', { e: true, o: 'id:i!,voters:b' });
d('polls', 'poll', 'edit', 'Change a poll question or description', { o: 'id:i!,question:s,description:s' });
d('polls', 'poll', 'duplicate', 'Post a fresh copy of a poll', { risk: true, o: 'id:i!' });
d('polls', 'poll', 'delete', 'Delete a poll and its votes', { risk: true, o: 'id:i!' });
d('polls', 'poll', 'history', 'Closed polls and their results', { e: true, o: 'page:i' });
d('polls', 'poll', 'stats', 'Poll and participation totals', { e: true });
d('polls', 'poll', 'templates', 'Ready-made poll templates', { e: true });
d('polls', 'poll', 'config', 'Defaults: channel, duration, anonymity, result visibility, voter role', { p: 'ManageGuild', risk: true, o: 'channel:c,minutes:i,anonymous:b,hide_results:b,voter_role:r,clear_roles:b' });
d('community', 'panel', 'builder', 'Build and manage a self-role board with menus and buttons', { p: 'ManageRoles', e: true, o: 'id:s' });
d('community', 'panel', 'reactions', 'Role board: members react with an emoji to get a role', { p: 'ManageRoles', risk: true, o: 'title:s!,roles:s!,channel:c,description:s,exclusive:b,hours:i', ax: axis({ hours: [1, 6, 12, 24, 72, 168, 720] }) });
d('community', 'panel', 'buttons', 'Role panel with buttons', { p: 'ManageRoles', risk: true, o: 'title:s!,roles:s!,channel:c,description:s,exclusive:b,max:i,hours:i', ax: axis({ max: range(1, 25), hours: [1, 6, 12, 24, 72, 168, 720] }) });
d('community', 'panel', 'select', 'Role panel with a select menu', { p: 'ManageRoles', risk: true, o: 'title:s!,roles:s!,channel:c,description:s,exclusive:b,min:i,max:i,hours:i', ax: axis({ min: range(0, 25), max: range(1, 25), hours: [1, 6, 12, 24, 72, 168, 720] }) });
d('community', 'starboard', 'set', 'Configure the starboard', { p: 'ManageGuild', o: 'channel:c!,threshold:i,emoji:s', ax: axis({ threshold: range(1, 25) }) });
d('community', 'welcome', 'set', 'Configure welcome/leave/boost cards', { p: 'ManageGuild', o: 'kind:s!,channel:c!,message:s', ax: axis({ kind: ['welcome', 'leave', 'boost'] }) });
d('community', 'welcome', 'test', 'Preview a card', { p: 'ManageGuild', o: 'kind:s!', ax: axis({ kind: ['welcome', 'leave', 'boost'] }) });

// ── security (Wick) ──────────────────────────────────────────────────────────


// ── staff hierarchy, security, verification, backups, afk, giveaways (rank: t = hard tier, g = delegated tier) ──
const TIERS = ['extra_owner', 'trusted_mod', 'extra_mod'], PUNISH = ['ban', 'kick', 'strip', 'quarantine'], GUARD_KEYS = Object.keys(GUARDS);
d('staff', 'staff', 'panel', 'Interactive staff & trust panel', { t: 1, e: true });
d('staff', 'trust', 'trust', 'Add/remove a user or role in a staff tier', { t: 1, risk: true, o: 'tier:s!,user:u,role:r,remove:b', ax: axis({ tier: TIERS, remove: [false, true] }) });
d('security', 'dashboard', 'dashboard', 'Interactive control dashboard', { t: 1, e: true });
d('security', 'antinuke', 'panel', 'Anti-Nuke dashboard tab', { t: 1, e: true });
d('security', 'antinuke', 'toggle', 'Turn anti-nuke on/off', { t: 1, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antinuke', 'threshold', 'Set a guard threshold (owner only)', { t: 0, risk: true, o: 'guard:s!,limit:i!,window_sec:i!', ax: axis({ guard: GUARD_KEYS, limit: range(0, 25), window_sec: [5, 10, 20, 30, 60, 120, 300] }) });
d('security', 'antinuke', 'punish', 'Set the punishment (owner only)', { t: 0, risk: true, o: 'action:s!', ax: axis({ action: PUNISH }) });
d('security', 'antinuke', 'autorestore', 'Auto-restore from latest backup after an attack', { t: 1, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antinuke', 'whitelist', 'Whitelist a user/role from anti-nuke', { t: 1, risk: true, o: 'user:u,role:r,remove:b' });
d('security', 'antinuke', 'beastmode', 'Beast Mode: punish the first destructive action by anyone not whitelisted (owner only)', { t: 0, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antinuke', 'recovery', 'Instantly recreate deleted channels/roles and undo an attacker\'s bans', { t: 1, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antinuke', 'autolock', 'Lock every channel automatically when an attack is caught', { t: 1, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antinuke', 'incidents', 'Recent security incidents', { t: 1, e: true });
d('security', 'antinuke', 'approvebot', 'Approve a bot ID to be added', { t: 1, risk: true, o: 'botid:s!' });
d('security', 'antinuke', 'role', 'Set the quarantine role', { t: 1, risk: true, o: 'role:r!' });
d('security', 'antinuke', 'quarantine', 'Quarantine a member (reversible)', { g: 2, risk: true, o: 'user:u!,reason:s', ax: axis({ reason: REASONS }) });
d('security', 'antinuke', 'release', 'Release a quarantined member', { t: 1, risk: true, o: 'user:u!' });
d('security', 'antinuke', 'lockdown', 'Emergency: lock every text channel', { t: 1, risk: true, cd: 30000, o: 'reason:s', ax: axis({ reason: REASONS }) });
d('security', 'antinuke', 'jet', 'EMERGENCY Jet Mode: lock every channel, pause and delete all invites', { t: 1, risk: true, cd: 10000, o: 'reason:s' });
d('security', 'antinuke', 'recover', 'End lockdown and restore channels', { t: 1, risk: true, cd: 30000 });
d('security', 'antiraid', 'panel', 'Anti-Raid dashboard tab', { t: 1, e: true });
d('security', 'antiraid', 'toggle', 'Turn the join shield on/off', { t: 1, risk: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('security', 'antiraid', 'config', 'Tune surge/age/score/action', { t: 1, risk: true, o: 'joins:i,window_sec:i,min_age:i,score_at:i,action:s', ax: axis({ joins: range(2, 30), window_sec: [5, 10, 15, 30, 60], action: ['flag', 'quarantine', 'kick'] }) });
d('security', 'antiraid', 'panic', 'Panic lockdown (lock channels, pause invites)', { t: 1, risk: true, cd: 30000 });
d('security', 'antiraid', 'recover', 'Recover / unlock', { t: 1, risk: true, cd: 30000 });
d('verification', 'verify', 'setup', 'Post the verification gate', { t: 1, risk: true, o: 'role:r!,level:i,mode:s,channel:c,difficulty:s,failure:s,min_age:i,quarantine:r', ax: axis({ mode: ['button', 'captcha', 'hybrid'], difficulty: ['easy', 'medium', 'hard'], failure: ['silent', 'cooldown', 'quarantine', 'kick'], min_age: [1, 3, 7, 14, 30, 90] }) });
d('verification', 'verify', 'status', 'Show verification config', { g: 2, e: true });
d('verification', 'verify', 'config', 'Log channel, unverified role, join role, auto-kick, tries, welcome DM', { t: 1, risk: true, o: 'log_channel:c,unverified_role:r,join_role:r,kick_after_hours:i,max_tries:i,welcome_dm:b', ax: axis({ kick_after_hours: [1, 6, 12, 24, 48, 72], max_tries: range(1, 10), welcome_dm: [true, false] }) });
d('verification', 'verify', 'scroll', 'Interactive scroll verification: scroll, emoji, quiz, fast or off', { t: 1, risk: true, o: 'preset:s!,rules:s,question:s,answer:s', ax: axis({ preset: ['scroll', 'emoji', 'quiz', 'fast', 'off'] }) });
d('verification', 'verify', 'stats', 'Verification pass/fail statistics', { g: 2, e: true });
d('verification', 'verify', 'override', 'Manually verify a member', { g: 2, risk: true, o: 'user:u!' });
d('backups', 'backup', 'create', 'Snapshot roles, channels, overwrites, settings', { t: 1, risk: true, cd: 30000 });
d('backups', 'backup', 'export', 'Snapshot now and send it as a downloadable .json file', { t: 1, risk: true, cd: 30000 });
d('backups', 'antinuke', 'backup', 'Snapshot now and send it as a downloadable .json file', { t: 1, risk: true, cd: 30000 });
d('backups', 'antinuke', 'restore', 'Restore missing roles/channels from a backup .json file (owner only)', { t: 0, risk: true, cd: 60000, o: 'file:a!' });
d('backups', 'backup', 'panel', 'Backup Centre: stats, list, details, validate, restore, delete, history', { t: 1, e: true });
d('backups', 'backup', 'info', 'Details of one backup: size, checksum, what a restore would add', { t: 1, e: true, o: 'id:i!' });
d('backups', 'backup', 'validate', 'Check a backup\u2019s structure and SHA-256 checksum', { t: 1, e: true, o: 'id:i!' });
d('backups', 'backup', 'history', 'Recent backup activity (create, restore, delete, settings)', { t: 1, e: true });
d('backups', 'backup', 'reload', 'Refresh the Backup Centre', { t: 1, e: true });
d('backups', 'backup', 'import', 'Restore missing roles/channels from a backup .json file (owner only)', { t: 0, risk: true, cd: 60000, o: 'file:a!' });
d('backups', 'backup', 'list', 'List snapshots', { t: 1, e: true });
d('backups', 'backup', 'diff', 'Preview what a restore would add', { t: 1, o: 'id:i!' });
d('backups', 'backup', 'restore', 'Restore missing items from a snapshot (owner only)', { t: 0, risk: true, cd: 60000, o: 'id:i!' });
d('backups', 'backup', 'auto', 'Auto-backup interval in hours (0 = off)', { t: 1, risk: true, o: 'hours:i!', ax: axis({ hours: [0, 1, 3, 6, 12, 24, 48, 72, 168] }) });
d('backups', 'backup', 'dm', 'Get every auto-backup file in your DMs (owners only)', { t: 1, e: true, o: 'enabled:b!', ax: axis({ enabled: [true, false] }) });
d('backups', 'backup', 'delete', 'Delete a snapshot', { t: 1, risk: true, o: 'id:i!' });
d('afk', 'afk', 'set', 'Go AFK (mentions are logged and summarised)', { cd: 5000, o: 'reason:s' });
d('afk', 'afk', 'clear', 'Clear someone else’s AFK', { g: 3, o: 'user:u!' });
d('giveaways', 'giveaway', 'start', 'Start a giveaway', { g: 2, risk: true, o: 'prize:s!,duration:s!,winners:i,role:r,excluded_role:r,bypass_role:r,min_level:i,min_age_days:i,min_server_days:i,bonus_role:r,bonus_entries:i,max_entries:i,claim_hours:i,claim_channel:c,channel:c,host:u,sponsor:s,description:s,accent_color:s,image_url:s,ping_role:r,dm_winner:b,require:s,min_invites:i,min_messages:i,min_weekly_messages:i,bonus_invites:i,bonus_messages:i,bonus_weekly_messages:i,button_text:s', ax: axis({ duration: ['10m', '30m', '1h', '3h', '6h', '12h', '1d', '3d', '1w'], winners: range(1, 10), min_level: [0, 1, 5, 10, 20, 30], bonus_entries: [1, 2, 3, 5], claim_hours: [0, 6, 24, 48, 72] }) });
d('giveaways', 'giveaway', 'edit', 'Edit an active or paused giveaway', { g: 2, risk: true, o: 'message_id:s,prize:s,add_time:s,duration:s,winners:i,description:s,sponsor:s,max_entries:i,claim_hours:i,accent_color:s' });
d('giveaways', 'giveaway', 'pause', 'Pause or resume an active giveaway', { g: 2, risk: true, o: 'message_id:s,paused:b' });
d('giveaways', 'giveaway', 'end', 'End a giveaway now', { g: 2, risk: true, o: 'message_id:s' });
d('giveaways', 'giveaway', 'reroll', 'Reroll winners', { g: 2, risk: true, o: 'message_id:s,winners:i', ax: axis({ winners: range(1, 10) }) });
d('giveaways', 'giveaway', 'cancel', 'Cancel an active giveaway', { g: 2, risk: true, o: 'message_id:s' });
d('giveaways', 'giveaway', 'info', 'Inspect giveaway details, odds and staff actions', { g: 2, e: true, o: 'message_id:s' });
d('giveaways', 'giveaway', 'list', 'List active and recent giveaways', { g: 2, e: true });
d('giveaways', 'giveaway', 'panel', 'Interactive giveaways control panel', { g: 2, e: true });

// ── economy / shop / levels / aesthetics (Mimu) ──────────────────────────────
d('economy', 'economy', 'balance', 'Check balance', { o: 'user:u' });
d('economy', 'economy', 'daily', 'Claim daily coins', { cd: 5000 });
d('economy', 'economy', 'work', 'Work for coins', { cd: 5000 });
d('economy', 'economy', 'give', 'Give coins', { cd: 3000, risk: true, o: 'user:u!,amount:i!', ax: axis({ amount: BET }) });
d('economy', 'economy', 'rob', 'Attempt to rob someone', { cd: 8000, risk: true, o: 'user:u!' });
d('economy', 'economy', 'flip', 'Coin-flip bet', { cd: 3000, o: 'amount:i!,call:s!', ax: axis({ amount: BET, call: ['heads', 'tails'] }) });
d('economy', 'economy', 'slots', 'Slot machine', { cd: 3000, o: 'amount:i!,mode:s', ax: axis({ amount: BET, mode: ['safe', 'normal', 'high'] }) });
d('economy', 'economy', 'trade', 'Offer a coin-for-item trade', { cd: 5000, risk: true, o: 'user:u!,item:s!,price:i!', ax: axis({ price: BET }) });
d('economy', 'economy', 'top', 'Richest members');
d('economy', 'shop', 'list', 'Browse the server shop');
d('economy', 'shop', 'add', 'Add a shop item', { p: 'ManageGuild', o: 'name:s!,price:i!,kind:s,role:r', ax: axis({ kind: ['cosmetic', 'consumable', 'equip', 'role'] }) });
d('economy', 'shop', 'remove', 'Remove a shop item', { p: 'ManageGuild', o: 'name:s!' });
d('economy', 'shop', 'buy', 'Buy an item', { o: 'name:s!,qty:i', ax: axis({ qty: range(1, 25) }) });
d('economy', 'shop', 'inventory', 'Your inventory', { o: 'user:u' });
d('economy', 'shop', 'use', 'Use a consumable', { o: 'name:s!' });
d('economy', 'shop', 'equip', 'Equip an item to your profile', { o: 'name:s!' });
d('economy', 'level', 'rank', 'XP rank card', { o: 'user:u' });
d('economy', 'level', 'top', 'XP leaderboard: all time, this week or this month, text or voice', { o: 'period:s,source:s', ax: axis({ period: ['all', 'week', 'month'], source: ['all', 'text', 'voice'] }) });
d('economy', 'level', 'config', 'Level-up settings: XP range, cooldown, voice XP, announcement channel and message', { p: 'ManageGuild', o: 'min:i,max:i,cooldown:i,voice:i,channel:c,message:s,announce:b', ax: axis({ min: range(1, 100), max: range(1, 200), cooldown: [0, 10, 30, 60, 120, 300], voice: [0, 1, 2, 5, 10, 20], announce: [true, false] }) });
d('economy', 'level', 'rewards', 'List the level reward roles', { e: true });
d('economy', 'level', 'rewardadd', 'Role reward at a level', { p: 'ManageRoles', risk: true, o: 'level:i!,role:r!', ax: axis({ level: range(1, 100) }) });
d('economy', 'level', 'rewardremove', 'Remove a level reward', { p: 'ManageRoles', o: 'level:i!' });
d('economy', 'profile', 'view', 'Profile card', { o: 'user:u' });
d('economy', 'profile', 'set', 'Set bio/color', { o: 'bio:s,color:s' });
d('economy', 'embed', 'save', 'Save an embed template', { p: 'ManageMessages', o: 'name:s!,title:s!,description:s!,color:s' });
d('economy', 'embed', 'send', 'Send a saved embed template', { p: 'ManageMessages', o: 'name:s!,channel:c' });

// ── tickets / giveaways (Bravers/Astra) ──────────────────────────────────────
d('tickets', 'ticket', 'setup', 'Log channel, transcripts and ticket rules', { p: 'ManageGuild', risk: true, e: true, o: 'log:c,transcripts:c,max_open:i,close_reason:b,dm_transcript:b,name_pattern:s,transcript_format:s,remind_hours:i,close_mode:s,retain_hours:i', ax: axis({ close_mode: ['delete', 'keep'], retain_hours: [6, 24, 48, 72, 168] }) });
d('tickets', 'ticket', 'quicksetup', 'Add the Support, Report, Appeal, Partner types', { p: 'ManageGuild', risk: true, o: 'category:c,role:r,log:c' });
d('tickets', 'ticket', 'type-add', 'Add a ticket type', { p: 'ManageGuild', risk: true, o: 'id:s!,label:s!,category:c,role:r,emoji:s,description:s,reasons:s,welcome:s,priority:s,questions:s' });
d('tickets', 'ticket', 'type-edit', 'Edit a ticket type', { p: 'ManageGuild', risk: true, o: 'id:s!,label:s,category:c,add_role:r,remove_role:r,emoji:s,description:s,reasons:s,welcome:s,priority:s,questions:s' });
d('tickets', 'ticket', 'type-remove', 'Remove a ticket type', { p: 'ManageGuild', risk: true, o: 'id:s!' });
d('tickets', 'ticket', 'types', 'List ticket types, categories and reasons', { p: 'ManageGuild', e: true });
d('tickets', 'ticket', 'panel', 'Post the ticket panel', { p: 'ManageGuild', risk: true, o: 'channel:c,style:s,title:s,description:s,types:s' });
d('tickets', 'ticket', 'claim', 'Claim this ticket');
d('tickets', 'ticket', 'unclaim', 'Release your claim on this ticket');
d('tickets', 'ticket', 'transfer', 'Hand this ticket to another staff member', { o: 'user:u!' });
d('tickets', 'ticket', 'close', 'Close this ticket and save a transcript', { risk: true, o: 'reason:s' });
d('tickets', 'ticket', 'transcript', 'Post a transcript of this ticket');
d('tickets', 'ticket', 'adduser', 'Add a member to this ticket', { o: 'user:u!' });
d('tickets', 'ticket', 'removeuser', 'Remove a member from this ticket', { o: 'user:u!' });
d('tickets', 'ticket', 'rename', 'Rename this ticket channel', { o: 'name:s!' });
d('tickets', 'ticket', 'priority', 'Set this ticket priority', { o: 'level:s!' });
d('tickets', 'ticket', 'move', 'Move this ticket to another type', { o: 'type:s!' });
d('tickets', 'ticket', 'info', 'Show this ticket details', { e: true });
d('tickets', 'ticket', 'stats', 'Ticket ratings and response times', { p: 'ManageMessages', e: true });
d('tickets', 'ticket', 'list', 'List open tickets', { p: 'ManageMessages', e: true, o: 'type:s,user:u' });

// ── admin utilities / invites ───────────────────────────────────────────────
d('admin', 'admin', 'bulkrole', 'Add/remove a role for many members', { p: 'ManageRoles', risk: true, cd: 60000, o: 'action:s!,role:r!,filter:s', ax: axis({ action: ['add', 'remove'], filter: ['humans', 'bots', 'all'] }) });
d('admin', 'admin', 'bulkchannel', 'Delete channels by name prefix', { p: 'ManageChannels', risk: true, cd: 60000, o: 'prefix:s!' });
d('admin', 'admin', 'permaudit', 'Find dangerous permissions on roles', { p: 'ManageGuild' });
d('admin', 'admin', 'logchannel', 'Set the audit log channel', { p: 'ManageGuild', risk: true, o: 'channel:c!' });
d('admin', 'invite', 'create', 'Create an invite (optionally granting roles / for one user)', { p: 'CreateInstantInvite', risk: true, cd: 5000, o: 'channel:c,role:r,target_user:u,max_uses:i,hours:i', ax: axis({ max_uses: [0, 1, 5, 10, 25, 50, 100], hours: [0, 1, 6, 12, 24, 72, 168] }) });

// ── music (Astra) ────────────────────────────────────────────────────────────
for (const [n, desc, o] of [['play', 'Queue a track', 'query:s!'], ['queue', 'Show queue', ''], ['skip', 'Skip', ''], ['pause', 'Pause', ''], ['resume', 'Resume', ''],
  ['loop', 'Loop mode', 'mode:s!'], ['shuffle', 'Shuffle queue', ''], ['remove', 'Remove a queue position', 'pos:i!'], ['clear', 'Clear queue', ''], ['status', 'Audio backend status', '']] as const)
  d('music', 'music', n, desc, { o, cd: 1500, ...(n === 'loop' ? { ax: axis({ mode: ['off', 'track', 'queue'] }) } : {}) });

// ── AI / triggers / reminders / workflows (Edith, Kryton, Luna) ─────────────
d('ai', 'ai', 'chat', 'Chat with the configured AI', { cd: 8000, o: 'prompt:s!,persona:s', ax: axis({ persona: ['assistant', 'concise', 'teacher', 'critic', 'planner'] }) });
d('ai', 'ai', 'code', 'Code help', { cd: 8000, o: 'prompt:s!,lang:s', ax: axis({ lang: ['typescript', 'javascript', 'python', 'rust', 'go', 'java', 'c', 'cpp', 'sql', 'bash'] }) });
d('ai', 'ai', 'summarize', 'Summarise recent channel messages', { cd: 15000, p: 'ReadMessageHistory', o: 'count:i', ax: axis({ count: [10, 25, 50, 100] }), ctx: { type: 'message', label: 'Eclipse Summarize' } });
d('ai', 'ai', 'research', 'Research a topic (model knowledge only; no web search wired)', { cd: 15000, o: 'topic:s!,depth:s', ax: axis({ depth: ['brief', 'standard', 'deep'] }) });
d('ai', 'trigger', 'add', 'Add keyword/regex auto-responder', { p: 'ManageGuild', o: 'pattern:s!,response:s!,regex:b' });
d('ai', 'trigger', 'list', 'List triggers', { p: 'ManageGuild' });
d('ai', 'trigger', 'remove', 'Remove a trigger', { p: 'ManageGuild', o: 'id:i!' });
d('ai', 'remind', 'set', 'Set a reminder', { cd: 3000, o: 'minutes:i!,text:s!', ax: axis({ minutes: MIN }) });
d('ai', 'remind', 'list', 'List your reminders');
d('ai', 'remind', 'cancel', 'Cancel a reminder', { o: 'id:i!' });
d('ai', 'workflow', 'add', 'Append a registry step to a workflow', { p: 'ManageGuild', o: 'name:s!,feature:s!@,user:u,role:r,channel:c,text:s,number:n,flag:b' });
d('ai', 'workflow', 'show', 'Show a workflow', { p: 'ManageGuild', o: 'name:s!' });
d('ai', 'workflow', 'run', 'Run a workflow (explicit confirmation)', { p: 'ManageGuild', risk: true, cd: 10000, o: 'name:s!' });
d('ai', 'workflow', 'delete', 'Delete a workflow', { p: 'ManageGuild', o: 'name:s!' });

// ── games ────────────────────────────────────────────────────────────────────
d('games', 'game', 'toss', 'Coin toss', { cd: 2000, o: 'call:s', ax: axis({ call: ['heads', 'tails'] }) });
d('games', 'game', 'streak', 'Coin toss streak: keep calling until you miss', { cd: 5000 });
d('games', 'game', 'dice', 'Roll dice', { cd: 2000, o: 'sides:i,count:i', ax: axis({ sides: [4, 6, 8, 10, 12, 20, 100], count: range(1, 10) }) });
d('games', 'game', 'rps', 'Rock paper scissors', { cd: 2000, o: 'pick:s!', ax: axis({ pick: ['rock', 'paper', 'scissors'] }) });
d('games', 'game', 'trivia', 'Trivia question', { cd: 5000, o: 'category:s,difficulty:s', ax: axis({ category: CATS, difficulty: DIFF }) });
d('games', 'game', 'duel', 'Number duel vs another member', { cd: 10000, o: 'user:u!,max:i', ax: axis({ max: [10, 20, 50, 100, 500, 1000] }) });
d('games', 'game', 'top', 'Game leaderboard', { o: 'game:s', ax: axis({ game: ['toss', 'streak', 'rps', 'trivia', 'duel', 'akinator'] }) });
d('akinator', 'akinator', 'start', 'Think of a character; I will guess', { cd: 5000, o: 'deck:s', ax: axis({ deck: ['all', 'anime', 'games', 'movies'] }) });

// ── logs mode (5 segregated categories + panel) ───────────────────────────────
d('logs', 'logs', 'panel', 'Interactive 5-category logs control panel', { p: 'ManageGuild', g: 1, e: true });
d('logs', 'logs', 'mode', 'Switch logging mode (segregated, single, or off)', { p: 'ManageGuild', g: 1, risk: true, o: 'mode:s!,channel:c', ax: axis({ mode: ['segregated', 'single', 'off'] }) });
d('logs', 'logs', 'set', 'Assign a channel to one of the 5 log categories', { p: 'ManageGuild', g: 1, risk: true, o: 'category:s!,channel:c!', ax: axis({ category: LOG_CATS }) });
d('logs', 'logs', 'toggle', 'Enable or disable one of the 5 log categories', { p: 'ManageGuild', g: 1, o: 'category:s!,enabled:b!', ax: axis({ category: LOG_CATS, enabled: [true, false] }) });
d('logs', 'logs', 'ignore', 'Ignore or unignore a channel in message & voice logs', { p: 'ManageGuild', g: 1, o: 'channel:c!,ignore:b' });
d('logs', 'logs', 'test', 'Send a test log message to configured categories', { p: 'ManageGuild', g: 1, o: 'category:s', ax: axis({ category: LOG_CATS }) });
d('logs', 'logs', 'autosetup', 'Auto-create the 5 segregated log channels', { p: 'ManageChannels', g: 1, risk: true, cd: 15000 });
d('logs', 'logs', 'status', 'Show current 5-category logging status', { p: 'ManageGuild', g: 1, e: true });

// ── warning system ────────────────────────────────────────────────────────────
d('warnings', 'warn', 'warn', 'Warn a member (points & auto-escalation)', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,reason:s,points:i', ax: axis({ reason: REASONS, points: SEVERITY }) });
d('warnings', 'warnings', 'list', 'List active warnings for a member', { g: 3, p: 'ModerateMembers', o: 'user:u' });
d('warnings', 'warnings', 'panel', 'Interactive warnings panel for a member', { g: 3, p: 'ModerateMembers', o: 'user:u', e: true });
d('warnings', 'warnings', 'remove', 'Pardon a specific warning by ID', { g: 2, p: 'ModerateMembers', risk: true, o: 'user:u!,id:i!' });
d('warnings', 'warnings', 'clear', 'Clear all active warnings for a member', { g: 2, p: 'ModerateMembers', risk: true, o: 'user:u!' });
d('warnings', 'warnings', 'threshold', 'Configure auto-punishment at warning points', { p: 'ManageGuild', g: 1, risk: true, o: 'points:i!,action:s!,minutes:i', ax: axis({ points: range(1, 15), action: ['timeout', 'jail', 'kick', 'ban', 'none'] }) });
d('warnings', 'warnings', 'config', 'Configure warning expiration & DM notices', { p: 'ManageGuild', g: 1, o: 'expire_days:i,dm_user:b', ax: axis({ expire_days: [0, 7, 14, 30, 60, 90], dm_user: [true, false] }) });

// ── full-fledged jail system ──────────────────────────────────────────────────
d('jail', 'jail', 'user', 'Jail a member (strips roles, optional duration)', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,minutes:i,reason:s', ax: axis({ minutes: [15, 30, 60, 120, 360, 720, 1440], reason: REASONS }) });
d('jail', 'jail', 'release', 'Release a jailed member and restore roles', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,reason:s' });
d('jail', 'unjail', 'unjail', 'Release a jailed member and restore roles', { g: 3, p: 'ModerateMembers', risk: true, o: 'user:u!,reason:s' });
d('jail', 'jail', 'setup', 'Auto-create or configure jail role & holding channel', { p: 'ManageGuild', g: 1, risk: true, o: 'role:r,channel:c,log_channel:c,dm_user:b' });
d('jail', 'jail', 'allow', 'Allow or restrict a specific channel for jailed members', { p: 'ManageChannels', g: 1, risk: true, o: 'channel:c!,allow:b' });
d('jail', 'jail', 'logchannel', 'Set dedicated log channel for jail & unjail actions', { p: 'ManageGuild', g: 1, risk: true, o: 'channel:c!' });
d('jail', 'jail', 'panel', 'Interactive jail control panel & inmate roster', { g: 3, p: 'ModerateMembers', e: true });
d('jail', 'jail', 'list', 'List currently jailed members', { g: 3, p: 'ModerateMembers', e: true });
d('jail', 'jail', 'status', 'Check jail status & history for a member', { g: 3, p: 'ModerateMembers', o: 'user:u', e: true });
d('jail', 'jail', 'sync', 'Sync channel overwrites so jail cannot view restricted channels', { p: 'ManageChannels', g: 1, risk: true, cd: 10000 });

// ── core ─────────────────────────────────────────────────────────────────────
d('core', 'eclipse', 'search', 'Search the feature registry', { o: 'query:s!@' });
d('core', 'eclipse', 'run', 'Run any registry entry/preset', { risk: true, o: 'feature:s!@,user:u,role:r,channel:c,text:s,number:n,flag:b' });
d('core', 'eclipse', 'stats', 'Registry index stats');
d('core', 'eclipse', 'health', 'Latency, memory, registry, permission diagnostics', { p: 'ManageGuild' });
d('core', 'eclipse', 'module', 'Enable/disable a module for this server', { p: 'ManageGuild', risk: true, o: 'name:s!,enabled:b!' });
d('core', 'eclipse', 'bundle', 'List or apply preset bundles', { p: 'ManageGuild', risk: true, o: 'name:s,apply:b' });
d('prefix', 'prefix', 'set', 'Change the server command prefix', { p: 'ManageGuild', g: 1, risk: true, o: 'prefix:s!' });
d('prefix', 'prefix', 'show', 'Show the current server command prefix');
d('help', 'help', 'help', 'Show prefix & slash command help', { o: 'command:s' });

// ── security & server-management additions ───────────────────────────────────
d('honeypot', 'honeypot', 'setup', 'Make a channel a trap: anyone who posts is punished', { t: 1, risk: true, e: true, o: 'channel:c!' });
d('honeypot', 'honeypot', 'action', 'Set the trap punishment', { t: 1, risk: true, e: true, o: 'action:s!' });
d('honeypot', 'honeypot', 'disable', 'Turn the honeypot off', { t: 1, risk: true });
d('honeypot', 'honeypot', 'status', 'Show the honeypot settings', { t: 1, e: true });
d('joingate', 'joingate', 'enable', 'Screen new joins by account age and join speed', { t: 1, risk: true, e: true, o: 'enabled:b' });
d('joingate', 'joingate', 'min-age', 'Flag accounts newer than this many days', { t: 1, risk: true, e: true, o: 'days:i!' });
d('joingate', 'joingate', 'raid-threshold', 'Lock down when joins exceed N in S seconds', { t: 1, risk: true, e: true, o: 'joins:i!,seconds:i!' });
d('joingate', 'joingate', 'unlock', 'End a raid lockdown and restore channels', { t: 1, risk: true, cd: 30000 });
d('joingate', 'joingate', 'status', 'Show the join gate settings', { t: 1, e: true });
d('antiscam', 'antiscam', 'enable', 'Block scam links and dangerous files', { t: 1, risk: true, e: true, o: 'enabled:b,timeout_minutes:i' });
d('antiscam', 'antiscam', 'toggle-executables', 'Allow or block .exe/.scr/.bat/.vbs/.msi/.ps1 files', { t: 1, risk: true, e: true });
d('antiscam', 'antiscam', 'whitelist-domain', 'Allow or un-allow a domain', { t: 1, risk: true, e: true, o: 'domain:s!,remove:b' });
d('antiscam', 'antiscam', 'status', 'Show the anti-scam settings', { t: 1, e: true });
d('security', 'antinuke', 'restore-snapshot', 'Recreate deleted roles and channels from the latest snapshot', { t: 0, risk: true, cd: 60000 });
d('firewall', 'webhookguard', 'enable', 'Delete webhooks made by untrusted members at once', { t: 1, risk: true, e: true, o: 'enabled:b' });
d('firewall', 'webhookguard', 'status', 'Show the webhook guard', { t: 1, e: true });
d('firewall', 'botguard', 'botguard', 'What to do with unapproved bots: allow, quarantine or ban', { t: 1, risk: true, e: true, o: 'mode:s!' });
d('invites', 'invites', 'invites', 'See who someone invited', { o: 'user:u', cd: 3000 });
d('invites', 'invite-leaderboard', 'invite-leaderboard', 'Top inviters in this server', { cd: 5000 });
d('invites', 'invitelog', 'invitelog', 'Log joins and leaves with who invited each member', { p: 'ManageGuild', g: 1, risk: true, e: true, o: 'channel:c!,enabled:b' });
d('appeals', 'appeal', 'setup', 'Set the channel where appeals are reviewed', { p: 'ManageGuild', g: 2, risk: true, o: 'channel:c!' });
d('appeals', 'appeal', 'submit', 'Appeal a punishment', { o: 'type:s!', ax: axis({ type: ['ban', 'timeout', 'warn', 'jail'] }) });
d('appeals', 'appeal', 'file', 'File an appeal on behalf of a user (e.g. banned)', { p: 'ModerateMembers', g: 2, risk: true, o: 'user:u!,type:s!,reason:s!', ax: axis({ type: ['ban', 'timeout', 'warn', 'jail'] }) });
d('appeals', 'appeal', 'list', 'List recent appeals', { p: 'ModerateMembers', g: 2, e: true });
d('appeals', 'appeal', 'status', 'Check your latest appeal', { e: true });
d('suggestions', 'suggest', 'setup', 'Choose the suggestions channel and post the button', { p: 'ManageGuild', o: 'channel:c!,anonymous:b,reviewer:r,post:b' });
d('suggestions', 'suggest', 'submit', 'Post a suggestion for everyone to vote on', { cd: 30000, o: 'idea:s!,anonymous:b' });
d('suggestions', 'suggest', 'approve', 'Approve a suggestion', { o: 'id:i!,reason:s' });
d('suggestions', 'suggest', 'deny', 'Deny a suggestion', { o: 'id:i!,reason:s' });
d('suggestions', 'suggest', 'consider', 'Mark a suggestion as under consideration', { o: 'id:i!,reason:s' });
d('events', 'event', 'setup', 'Choose the events channel and reminder times', { p: 'ManageGuild', risk: true, o: 'channel:c!,reminders:s' });
d('events', 'event', 'create', 'Publish an event with registration, capacity and a waitlist', { p: 'ManageEvents', risk: true, o: 'title:s!,when:s!,tz:i,duration:i,capacity:i,category:s,description:s,channel:c,cohost:u,role:r,discord_event:b', ax: axis({ category: ['community', 'gaming', 'tournament', 'giveaway', 'competition', 'qa', 'meeting', 'celebration'], capacity: [0, 10, 25, 50, 100, 250], duration: [30, 60, 90, 120, 180, 360] }) });
d('events', 'event', 'list', 'Upcoming and live events', { e: true });
d('events', 'event', 'info', 'Show one event', { e: true, o: 'id:i!' });
d('events', 'event', 'manage', 'Host panel: participants, start, end, cancel', { e: true, o: 'id:i!' });
d('events', 'event', 'attend', 'Mark a registered member as present', { o: 'id:i!,user:u!' });
d('events', 'event', 'export', 'Download the participant list as CSV', { e: true, o: 'id:i!' });
d('modreport', 'modreport', 'view', 'Moderation report from recorded cases: types, staff, repeat offenders, trend', { p: 'ModerateMembers', e: true, cd: 5000, o: 'period:s,days:i', ax: axis({ period: ['daily', 'weekly', 'monthly'], days: [1, 3, 7, 14, 30, 60, 90, 180, 365] }) });
d('modreport', 'modreport', 'export', 'Download recorded cases as CSV', { p: 'ModerateMembers', e: true, cd: 10000, o: 'period:s,days:i', ax: axis({ period: ['daily', 'weekly', 'monthly'], days: [1, 3, 7, 14, 30, 60, 90, 180, 365] }) });
d('modreport', 'modreport', 'schedule', 'Post the report to a staff channel every day, week or month', { p: 'ManageGuild', risk: true, o: 'channel:c!,period:s', ax: axis({ period: ['daily', 'weekly', 'monthly'] }) });
d('modreport', 'modreport', 'off', 'Stop scheduled moderation reports', { p: 'ManageGuild', risk: true });
d('repeat', 'repeat', 'setup', 'Show staff a history notice when a new case involves a member with earlier records', { p: 'ManageGuild', risk: true, o: 'channel:c!,min:i,days:i', ax: axis({ min: [1, 2, 3, 5], days: [0, 30, 90, 180, 365] }) });
d('repeat', 'repeat', 'off', 'Turn repeat-offender notices off', { p: 'ManageGuild', risk: true });
d('tickets', 'ticket', 'reopen', 'Reopen this closed ticket');
d('tickets', 'ticket', 'delete', 'Delete this ticket channel (staff)', { risk: true });
d('tickets', 'ticket', 'summarize', 'AI summary of this ticket (staff)', { e: true, cd: 15000 });
d('engage', 'achievements', 'setup', 'Turn achievements and quests on or off (defaults included)', { p: 'ManageGuild', risk: true, o: 'on:b' });
d('engage', 'achievements', 'view', 'Show achievements, points and progress', { e: true, o: 'user:u' });
d('engage', 'achievements', 'award', 'Award a staff-only achievement (helper, champion)', { p: 'ManageGuild', risk: true, o: 'user:u!,key:s!', ax: axis({ key: ['helper', 'champion'] }) });
d('engage', 'achievements', 'config', 'Set points, a reward role or disable an achievement', { p: 'ManageGuild', risk: true, o: 'key:s!,points:i,role:r,off:b' });
d('engage', 'quest', 'list', 'Your daily and weekly quests and progress', { e: true });
d('engage', 'quest', 'create', 'Create a custom quest', { p: 'ManageGuild', risk: true, o: 'name:s!,signal:s!,target:i,period:s,points:i,description:s', ax: axis({ signal: ['msg', 'event', 'suggest'], period: ['daily', 'weekly'], target: [1, 3, 5, 10, 25] }) });
d('engage', 'quest', 'remove', 'Turn a quest off', { p: 'ManageGuild', risk: true, o: 'id:s!' });
d('apply', 'recruit', 'setup', 'Publish the staff application panel and set the private review channel and reviewer role', { p: 'ManageGuild', risk: true, o: 'review_channel:c!,reviewer_role:r!,panel_channel:c,cooldown_days:i', ax: axis({ cooldown_days: [0, 7, 14, 30, 60] }) });
d('apply', 'recruit', 'config', 'Reapply cooldown and the suggested role for each position', { p: 'ManageGuild', risk: true, o: 'cooldown_days:i,position:s,role:r', ax: axis({ position: ['moderator', 'administrator', 'support', 'community_manager', 'event_manager'], cooldown_days: [0, 7, 14, 30, 60] }) });
d('apply', 'recruit', 'list', 'List applications (reviewers only)', { e: true, o: 'status:s', ax: axis({ status: ['pending', 'info', 'hold', 'interview', 'approved', 'rejected', 'withdrawn'] }) });
d('apply', 'recruit', 'view', 'Open one application with its full history (reviewers only)', { e: true, o: 'id:i!' });
d('apply', 'recruit', 'feedback', 'Record interview feedback (reviewers only)', { o: 'id:i!,text:s!' });
d('apply', 'recruit', 'grant', 'Give the staff role to an approved applicant, after confirmation', { p: 'ManageRoles', risk: true, o: 'id:i!,role:r' });
d('apply', 'recruit', 'status', 'Check your own application', { e: true });
d('apply', 'recruit', 'withdraw', 'Withdraw your open application', { e: true });
d('onboarding', 'onboard', 'setup', 'Post rules with an Accept button, starter roles and interest picker', { p: 'ManageRoles', risk: true, o: 'channel:c!,template:s,rules:s,starter_roles:s,interests:s', ax: axis({ template: ['community', 'gaming', 'study', 'creative'] }) });
d('onboarding', 'onboard', 'continue', 'See your onboarding progress and the next step', { e: true });
d('onboarding', 'onboard', 'guide', 'Set the getting-started channel links', { p: 'ManageGuild', o: 'rules:c,announcements:c,general:c,support:c,events:c' });
d('onboarding', 'onboard', 'stats', 'Joined, completed and drop-off numbers', { p: 'ManageGuild', e: true });
d('onboarding', 'onboard', 'status', 'Show onboarding settings and how many accepted', { p: 'ManageGuild', e: true });
d('doomsday', 'doomsday', 'status', 'Current emergency level, threat score and active restrictions', { p: 'ManageGuild', e: true });
d('doomsday', 'doomsday', 'activate', 'Raise to DEFCON or DOOMSDAY (confirmation required)', { p: 'ManageGuild', risk: true, o: 'level:s!,reason:s', ax: axis({ level: ['DEFCON', 'DOOMSDAY'] }) });
d('doomsday', 'doomsday', 'deactivate', 'Begin a controlled recovery to normal', { p: 'ManageGuild', risk: true });
d('doomsday', 'doomsday', 'level', 'Set NORMAL, ALERT, DEFCON or DOOMSDAY (confirmation required for changes)', { p: 'ManageGuild', risk: true, o: 'level:s!,reason:s', ax: axis({ level: ['NORMAL', 'ALERT', 'DEFCON', 'DOOMSDAY'] }) });
d('doomsday', 'doomsday', 'history', 'Recent emergency events', { p: 'ManageGuild', e: true });
d('doomsday', 'doomsday', 'settings', 'Thresholds, quiet period and operator rules', { p: 'ManageGuild', e: true });
d('aimod', 'aimod', 'setup', 'Turn AI review on or off, pick the review channel and threshold', { p: 'ManageGuild', risk: true, o: 'review_channel:c!,threshold:i,on:b', ax: axis({ threshold: [60, 70, 80, 90, 95] }) });
d('aimod', 'aimod', 'queue', 'Messages waiting for staff review', { p: 'ManageMessages', e: true });
d('aimod', 'aimod', 'explain', 'AI explanation of a moderation case (suggestion only)', { p: 'ModerateMembers', e: true, cd: 10000, o: 'case:i!' });
d('aimod', 'aimod', 'summary', 'AI summary of recent moderation and security actions', { p: 'ManageGuild', e: true, cd: 30000, o: 'hours:i', ax: axis({ hours: [1, 6, 24, 72, 168] }) });
d('builders', 'ticket', 'builder', 'Set up tickets with menus and buttons, then publish the panel', { p: 'ManageGuild', e: true });
d('builders', 'welcome', 'builder', 'Set up welcome, goodbye and boost cards with menus', { p: 'ManageGuild', e: true });
d('builders', 'verify', 'builder', 'Set up the verification gate with menus and buttons', { p: 'ManageGuild', e: true });
d('builders', 'onboard', 'builder', 'Set up rules, starter roles and interests with menus', { p: 'ManageRoles', e: true });
d('builders', 'suggest', 'builder', 'Set up suggestions with menus and buttons', { p: 'ManageGuild', e: true });
d('builders', 'giveaway', 'builder', 'Build and start a giveaway with menus and buttons', { p: 'ManageGuild', e: true });
d('manage', 'manage', 'panel', 'Quick moderation panel: timeout, warn, kick, ban, roles', { g: 3, e: true });
d('access', 'access', 'panel', 'Command access panel: choose who may use each command group', { t: 0, e: true });
d('moderation', 'role', 'add', 'Add a role to a member', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!,reason:s' });
d('moderation', 'role', 'remove', 'Remove a role from a member', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!,reason:s' });
d('moderation', 'role', 'toggle', 'Add the role if missing, remove it if present', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!,reason:s' });
d('moderation', 'clear', 'user', 'Delete recent messages from one member', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'user:u!,amount:i' });
d('moderation', 'clear', 'bots', 'Delete recent bot messages', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'amount:i' });
d('moderation', 'clear', 'links', 'Delete recent messages containing links', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'amount:i' });
d('moderation', 'clear', 'attachments', 'Delete recent messages with attachments', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'amount:i' });
d('moderation', 'clear', 'contains', 'Delete recent messages containing text', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'text:s!,amount:i' });
d('moderation', 'clear', 'until', 'Delete every message after a message ID', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'message_id:s!' });
d('moderation', 'clear', 'all', 'Delete the last N messages', { g: 3, p: 'ManageMessages', risk: true, cd: 3000, o: 'amount:i!' });
d('servertools', 'temprole', 'add', 'Give a member a role for a set time', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!,duration:s!,reason:s' });
d('servertools', 'temprole', 'remove', 'Take a temporary role away early', { g: 2, p: 'ManageRoles', risk: true, o: 'user:u!,role:r!' });
d('servertools', 'temprole', 'list', 'Active temporary roles', { g: 3, p: 'ManageRoles', e: true });
d('servertools', 'tag', 'create', 'Create or update a tag (custom command)', { p: 'ManageMessages', g: 3, o: 'name:s!,content:s!' });
d('servertools', 'tag', 'delete', 'Delete a tag', { p: 'ManageMessages', g: 3, o: 'name:s!' });
d('servertools', 'tag', 'show', 'Post a tag', { cd: 2000, o: 'name:s!' });
d('servertools', 'tag', 'list', 'List every tag');
d('servertools', 'announce', 'schedule', 'Schedule an announcement (repeat: none, daily, weekly)', { p: 'ManageGuild', g: 2, risk: true, o: 'channel:c!,in:s!,message:s!,repeat:s,title:s', ax: axis({ repeat: ['none', 'daily', 'weekly'] }) });
d('servertools', 'announce', 'list', 'Scheduled announcements', { p: 'ManageGuild', g: 2, e: true });
d('servertools', 'announce', 'cancel', 'Cancel a scheduled announcement', { p: 'ManageGuild', g: 2, o: 'id:i!' });
d('autoresponder', 'autoresponder', 'add', 'Reply automatically when a message matches', { p: 'ManageGuild', g: 2, risk: true, o: 'trigger:s!,response:s!,match:s', ax: axis({ match: ['contains', 'exact', 'starts', 'word'] }) });
d('autoresponder', 'autoresponder', 'remove', 'Delete an auto responder', { p: 'ManageGuild', g: 2, risk: true, o: 'id:i!' });
d('autoresponder', 'autoresponder', 'toggle', 'Turn an auto responder on or off', { p: 'ManageGuild', g: 2, o: 'id:i!' });
d('autoresponder', 'autoresponder', 'list', 'List auto responders', { p: 'ManageGuild', g: 2, e: true });
d('autoresponder', 'autoresponder', 'clear', 'Delete every auto responder', { p: 'ManageGuild', g: 1, risk: true });
d('welcomebanner', 'banner', 'banner', 'Welcome banner: set it up, preview it, switch it on/off, pick a template', { p: 'ManageGuild', o: 'action:s,channel:c,template:s,message:s', ax: axis({ action: ['setup', 'preview', 'on', 'off', 'template'], template: ['midnight', 'aurora', 'neon', 'minimal', 'cosmic', 'glass'] }) });
d('sentinel', 'sentinel', 'sentinel', 'Error incidents, AI diagnosis and the alert channel (operators only)', { p: 'ManageGuild', e: true, o: 'action:s,id:s,channel:c', ax: axis({ action: ['status', 'incidents', 'diagnose', 'channel'] }) });
d('snipe', 'snipe', 'snipe', 'Show deleted messages in this channel, or manage snipe: stats, clear, on, off', { p: 'ManageMessages', e: true, o: 'action:s,amount:i,user:u,keep:i', ax: axis({ action: ['show', 'stats', 'clear', 'on', 'off'], amount: range(1, 10), keep: [5, 10, 25, 50, 100, 200] }) });
d('sticky', 'sticky', 'set', 'Keep a message at the bottom of a channel', { p: 'ManageMessages', g: 2, risk: true, o: 'message:s!,channel:c,title:s' });
d('sticky', 'sticky', 'remove', 'Remove the sticky message from a channel', { p: 'ManageMessages', g: 2, o: 'channel:c' });
d('sticky', 'sticky', 'list', 'List sticky messages', { p: 'ManageMessages', g: 2, e: true });
d('sticky', 'autoslowmode', 'enable', 'Slow a channel down automatically during chat spikes', { p: 'ManageChannels', g: 2, risk: true, e: true, o: 'msgs_per_10s:i!' });
d('sticky', 'autoslowmode', 'disable', 'Turn auto-slowmode off', { p: 'ManageChannels', g: 2, risk: true });
d('reactionrole', 'embed', 'create', 'Build and post a custom embed', { p: 'ManageMessages', g: 2, risk: true, e: true, o: 'title:s!,description:s!,color:s,image:s,thumbnail:s,footer:s,channel:c' });
d('reactionrole', 'reactionrole', 'add', 'Add a role button to one of my messages (max 5)', { p: 'ManageRoles', g: 1, risk: true, o: 'message_id:s!,role:r!,label:s,emoji:s,style:s,channel:c' });
d('reactionrole', 'reactionrole', 'remove', 'Remove a role button', { p: 'ManageRoles', g: 1, risk: true, o: 'message_id:s!,role:r!,channel:c' });
d('reactionrole', 'reactionrole', 'panel', 'Post an embed with up to 5 role buttons', { p: 'ManageRoles', g: 1, risk: true, e: true, o: 'title:s!,roles:s!,description:s,color:s,channel:c' });
d('cleanup', 'cleanup-stale', 'cleanup-stale', 'Remove old giveaways, orphaned tickets and data of servers the bot left', { t: 1, risk: true, e: true, cd: 30000 });
d('cleanup', 'botstats', 'botstats', 'Servers, modules, uptime, RAM and storage', { p: 'ManageGuild', g: 2, e: true, cd: 5000 });
d('staffapp', 'staffapp', 'setup', 'Set up staff applications channel and review channel', { p: 'ManageGuild', risk: true, o: 'channel:c!,review_channel:c!,role:r' });
d('staffapp', 'staffapp', 'status', 'Show staff applications statistics and overview', { p: 'ManageGuild', e: true });

// ── quick top-level commands & aliases ───────────────────────────────────────
B.push(...quickBases());

export const catalog = new Catalog(B);
