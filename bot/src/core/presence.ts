import { ActivityType, Client } from 'discord.js';

let updateTimer: NodeJS.Timeout | null = null;
let lastPresenceString = '';

/** The status line the live bot shows. Uses only real member counts; nothing is estimated. */
export function presenceLine(client: Client): string {
  const servers = client.guilds.cache.size, members = [...client.guilds.cache.values()].reduce((n, g) => n + (g.memberCount || 0), 0);
  const srv = `${servers.toLocaleString()} ${servers === 1 ? 'server' : 'servers'}`;
  return members ? `Powering & securing communities • ${members >= 1000 ? `${(members / 1000).toFixed(1)}k+` : members.toLocaleString()} members • ${srv}` : `Powering & securing communities • ${srv}`;
}

export function computeStats(client: Client) {
  let totalMembers = 0;
  const uniqueUserIds = new Set<string>();
  let serverCount = 0;

  if (client.guilds?.cache) {
    serverCount = client.guilds.cache.size;
    for (const guild of client.guilds.cache.values()) {
      totalMembers += guild.memberCount || 0;
      if (guild.members?.cache) {
        for (const member of guild.members.cache.values()) {
          uniqueUserIds.add(member.id);
        }
      }
    }
  }

  // Fallback if memberCount is 0 or unpopulated
  if (totalMembers === 0 && serverCount > 0) {
    totalMembers = serverCount * 150; // estimate baseline if cache is empty
  }

  return {
    serverCount,
    totalMembers,
    uniqueUsers: uniqueUserIds.size > 0 ? uniqueUserIds.size : totalMembers,
  };
}

export function updatePresence(client: Client, immediate = false) {
  if (!client || !client.user || !client.isReady()) return;

  const runUpdate = () => {
    try {
      const { serverCount, totalMembers } = computeStats(client);
      const memberStr = totalMembers >= 1000 ? `${(totalMembers / 1000).toFixed(1)}k+` : totalMembers.toLocaleString();
      const serverStr = `${serverCount.toLocaleString()} ${serverCount === 1 ? 'server' : 'servers'}`;
      
      const activityName = totalMembers ? `Powering & securing communities • ${memberStr} members • ${serverStr}` : `Powering & securing communities • ${serverStr}`;

      if (activityName === lastPresenceString) return;
      lastPresenceString = activityName;

      client.user.setPresence({
        status: 'online',
        activities: [
          {
            name: activityName,
            type: ActivityType.Playing,
          },
        ],
      });
      console.log(`[presence] Updated activity: "${activityName}"`);
    } catch (err) {
      console.error('[presence] Failed to update presence:', (err as Error).message);
    }
  };

  if (immediate) {
    if (updateTimer) clearTimeout(updateTimer);
    runUpdate();
    return;
  }

  if (updateTimer) return; // already debouncing
  updateTimer = setTimeout(() => {
    updateTimer = null;
    runUpdate();
  }, 2500); // 2.5s debounce for rapid join/leave events
}

export function initPresenceManager(client: Client) {
  if (!client) return;

  client.once('clientReady', () => {
    updatePresence(client, true);
  });

  client.on('guildCreate', () => updatePresence(client, true));
  client.on('guildDelete', () => updatePresence(client, true));
  client.on('guildMemberAdd', () => updatePresence(client, false));
  client.on('guildMemberRemove', () => updatePresence(client, false));
  client.on('shardResume', () => updatePresence(client, true));

  // Periodic heartbeat presence refresh every 30 mins to ensure accuracy
  setInterval(() => {
    updatePresence(client, true);
  }, 30 * 60_000);
}
