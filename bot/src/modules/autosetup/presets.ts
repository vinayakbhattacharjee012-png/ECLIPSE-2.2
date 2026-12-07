// Auto Setup catalog: which modules exist, what each one needs created, and the six server-type presets.
// Pure data. Nothing here talks to Discord.
export type SpecKind = 'role' | 'category' | 'text' | 'voice';
export interface Spec { id: string; module: string; kind: SpecKind; name: string; parent?: string; topic?: string; private?: boolean; why: string }
export interface ModuleDef { id: string; label: string; desc: string; icon: string; /** configuration written only when nothing is configured yet */ binds?: string }

export const MODULES: ModuleDef[] = [
  { id: 'logs', label: 'Moderation logs', desc: 'A private channel where ECLIPSE records moderation and server events.', icon: 'scroll', binds: 'Send all logs to the new channel' },
  { id: 'welcome', label: 'Welcome & goodbye', desc: 'Greets new members and notes departures.', icon: 'hand', binds: 'Post welcome and goodbye cards there' },
  { id: 'announcements', label: 'Announcements', desc: 'A read-only-style channel for community news.', icon: 'megaphone' },
  { id: 'tickets', label: 'Tickets & support', desc: 'A support channel and a private ticket log.', icon: 'ticket', binds: 'Use the ticket log channel' },
  { id: 'verification', label: 'Verification', desc: 'A verify channel and a Verified role. You still choose the gate style with /verify setup.', icon: 'shield' },
  { id: 'staff', label: 'Staff & moderators', desc: 'Moderator and Staff roles (no permissions) and a private staff chat.', icon: 'users' },
  { id: 'giveaways', label: 'Giveaways', desc: 'A channel for giveaways.', icon: 'gift', binds: 'Announce giveaways there' },
  { id: 'events', label: 'Events', desc: 'A channel for event announcements.', icon: 'calendar', binds: 'Post event announcements there' },
  { id: 'applications', label: 'Staff applications', desc: 'A private channel where staff applications are reviewed. Publish the panel with /recruit setup.', icon: 'clipboard' },
  { id: 'suggestions', label: 'Suggestions', desc: 'A channel where members post ideas.', icon: 'bulb', binds: 'Use it as the suggestions channel' },
  { id: 'automod', label: 'Automod', desc: 'Turns on spam, duplicate, mass-mention and zalgo filters.', icon: 'filter', binds: 'Enable the four basic filters' },
  { id: 'antinuke', label: 'Anti-nuke', desc: 'Turns on automatic protection: mass channel, role, ban and webhook actions by anyone who is not the owner or trusted are caught and contained.', icon: 'shield', binds: 'Arm anti-nuke' },
  { id: 'antiraid', label: 'Basic anti-raid', desc: 'Flags suspicious join waves. It never kicks or locks anything on its own.', icon: 'radar', binds: 'Enable raid flagging' },
  { id: 'community', label: 'Community channels', desc: 'Starter chat channels that suit the server type.', icon: 'chat' },
];

const S = (id: string, module: string, kind: SpecKind, name: string, why: string, o: Partial<Spec> = {}): Spec => ({ id, module, kind, name, why, ...o });
/** Categories are created only when at least one channel inside them is created. */
export const CATEGORIES: Spec[] = [
  S('cat.info', 'core', 'category', 'Info', 'Groups the public information channels.'),
  S('cat.community', 'core', 'category', 'Community', 'Groups chat and activity channels.'),
  S('cat.support', 'core', 'category', 'Support', 'Groups the support channels.'),
  S('cat.staff', 'core', 'category', 'Staff', 'Private area for moderators.', { private: true }),
];
export const BASE: Spec[] = [
  S('logs.channel', 'logs', 'text', 'mod-logs', 'Receives moderation and server logs.', { parent: 'cat.staff', private: true, topic: 'ECLIPSE moderation and server logs.' }),
  S('welcome.channel', 'welcome', 'text', 'welcome', 'Welcome cards for new members.', { parent: 'cat.info', topic: 'Say hello to new members.' }),
  S('welcome.goodbye', 'welcome', 'text', 'goodbye', 'Notes members who leave.', { parent: 'cat.info' }),
  S('announcements.channel', 'announcements', 'text', 'announcements', 'Community news and updates.', { parent: 'cat.info', topic: 'Official announcements.' }),
  S('tickets.channel', 'tickets', 'text', 'support', 'Where members ask for help.', { parent: 'cat.support', topic: 'Need help? Open a ticket.' }),
  S('tickets.log', 'tickets', 'text', 'ticket-logs', 'Private record of ticket activity.', { parent: 'cat.staff', private: true }),
  S('verification.channel', 'verification', 'text', 'verify', 'Members verify here before entering.', { parent: 'cat.info', topic: 'Verify to access the server.' }),
  S('verification.role', 'verification', 'role', 'Verified', 'Given to members who pass verification.'),
  S('staff.mod', 'staff', 'role', 'Moderator', 'Recommended moderator role. Created with no permissions; you decide what it can do.'),
  S('staff.staff', 'staff', 'role', 'Staff', 'Recommended staff role. Created with no permissions.'),
  S('staff.chat', 'staff', 'text', 'staff-chat', 'Private chat for staff.', { parent: 'cat.staff', private: true }),
  S('giveaways.channel', 'giveaways', 'text', 'giveaways', 'Giveaway cards live here.', { parent: 'cat.community', topic: 'Enter giveaways here.' }),
  S('events.channel', 'events', 'text', 'events', 'Event announcements and sign-ups.', { parent: 'cat.community', topic: 'Upcoming community events.' }),
  S('applications.channel', 'applications', 'text', 'application-review', 'Staff applications are reviewed here.', { parent: 'cat.staff', private: true }),
  S('suggestions.channel', 'suggestions', 'text', 'suggestions', 'Members post ideas for the server.', { parent: 'cat.community', topic: 'Share your ideas.' }),
];

export interface Preset { id: string; label: string; blurb: string; icon: string; modules: string[]; extra: Spec[] }
const C = (id: string, name: string, why: string, kind: SpecKind = 'text', topic?: string): Spec => S(`community.${id}`, 'community', kind, name, why, { parent: 'cat.community', ...(topic ? { topic } : {}) });
const CORE = ['logs', 'welcome', 'announcements', 'staff', 'automod', 'antinuke', 'antiraid', 'community'];
export const PRESETS: Preset[] = [
  { id: 'gaming', label: 'Gaming community', icon: 'gamepad', blurb: 'Squads, clips and events.', modules: [...CORE, 'verification', 'giveaways', 'events', 'tickets'],
    extra: [C('chat', 'game-chat', 'Main chat.'), C('lfg', 'looking-for-group', 'Find teammates.'), C('clips', 'clips', 'Share highlights.'), C('lounge', 'Lounge', 'Voice hangout.', 'voice')] },
  { id: 'community', label: 'Community server', icon: 'heart', blurb: 'Friendly general-purpose community.', modules: [...CORE, 'verification', 'giveaways', 'events', 'suggestions', 'tickets'],
    extra: [C('general', 'general', 'Main chat.'), C('intro', 'introductions', 'Say hi.'), C('offtopic', 'off-topic', 'Everything else.'), C('lounge', 'Lounge', 'Voice hangout.', 'voice')] },
  { id: 'developer', label: 'Developer community', icon: 'code', blurb: 'Help, showcase and resources.', modules: [...CORE, 'tickets', 'suggestions', 'applications'],
    extra: [C('general', 'general', 'Main chat.'), C('help', 'help', 'Ask coding questions.'), C('showcase', 'showcase', 'Show what you built.'), C('resources', 'resources', 'Useful links.')] },
  { id: 'support', label: 'Support server', icon: 'lifebuoy', blurb: 'Tickets first, with FAQ and status.', modules: [...CORE, 'tickets', 'verification', 'suggestions'],
    extra: [C('faq', 'faq', 'Common questions.'), C('status', 'status-updates', 'Service status.'), C('general', 'general', 'Community chat.')] },
  { id: 'creator', label: 'Creator community', icon: 'sparkles', blurb: 'Showcase, feedback and collabs.', modules: [...CORE, 'giveaways', 'events', 'suggestions', 'applications'],
    extra: [C('general', 'general', 'Main chat.'), C('showcase', 'showcase', 'Share your work.'), C('feedback', 'feedback', 'Constructive feedback.'), C('collabs', 'collabs', 'Find collaborators.')] },
  { id: 'general', label: 'General purpose', icon: 'grid', blurb: 'The essentials only.', modules: [...CORE, 'tickets'], extra: [C('general', 'general', 'Main chat.')] },
];
export const presetOf = (id: string) => PRESETS.find((p) => p.id === id);
