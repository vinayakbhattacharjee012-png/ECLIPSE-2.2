// Top-level slash names for features that already exist under a group (e.g. /mod kick). Each delegates to `to`.
export interface Alias { root: string; name: string; desc: string; o: string; to: [string, string]; p?: string; g?: number; t?: number; risk?: boolean }
export const ALIASES: Alias[] = [
  { root: 'quarantine', name: 'quarantine', desc: 'Quarantine a member (reversible)', o: 'user:u!,reason:s', risk: true, g: 2, to: ['security', 'antinuke.quarantine'] },
  { root: 'unquarantine', name: 'unquarantine', desc: 'Release a quarantined member', o: 'user:u!', risk: true, t: 1, to: ['security', 'antinuke.release'] },
  { root: 'kick', name: 'kick', desc: 'Kick a member', p: 'KickMembers', o: 'user:u!,reason:s', risk: true, g: 2, to: ['moderation', 'kick'] },
  { root: 'ban', name: 'ban', desc: 'Ban a member', p: 'BanMembers', o: 'user:u!,reason:s', risk: true, g: 2, to: ['moderation', 'ban'] },
  { root: 'timeout', name: 'timeout', desc: 'Timeout a member', p: 'ModerateMembers', o: 'user:u!,minutes:i,reason:s', risk: true, g: 3, to: ['moderation', 'timeout'] },
  { root: 'purge', name: 'purge', desc: 'Bulk delete messages', p: 'ManageMessages', o: 'amount:i!,filter:s,user:u', risk: true, g: 3, to: ['moderation', 'purge'] },
  { root: 'eightball', name: 'eightball', desc: 'Magic 8-ball', o: 'input:s', to: ['extra', 'fun.eightball'] },
  { root: 'cointoss', name: 'cointoss', desc: 'Coin toss (optionally call it)', o: 'call:s', to: ['games', 'toss'] },
  { root: 'rps', name: 'rps', desc: 'Rock paper scissors', o: 'pick:s!', to: ['games', 'rps'] },
  { root: 'userinfo', name: 'userinfo', desc: 'User information', o: 'user:u', to: ['community', 'user'] },
];
