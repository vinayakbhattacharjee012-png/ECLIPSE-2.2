import { REST, Routes } from 'discord.js';
import { getEnv } from './env.ts';
import { buildCommands } from './commands.ts';

export interface RegisterContext {
  applicationId?: string;
  guildIds?: ReadonlySet<string>;
}

export function buildInviteUrl(clientId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&permissions=8&scope=bot%20applications.commands`;
}

/** PUT the full command set (global, or one guild when DEV_GUILD_ID is set). Idempotent. */
export async function registerCommands(ctx?: RegisterContext) {
  const e = getEnv();
  const clientId = e.clientId || ctx?.applicationId || '';
  if (!e.token || !clientId) {
    throw new Error('Set DISCORD_TOKEN and CLIENT_ID first (or connect the bot so Application ID can be auto-detected).');
  }
  if (ctx?.applicationId && clientId !== ctx.applicationId) {
    throw new Error(
      `CLIENT_ID (${clientId}) does not match the connected bot's Application ID (${ctx.applicationId}). Update CLIENT_ID to ${ctx.applicationId} or clear it to auto-detect.`,
    );
  }
  if (e.devGuildId && ctx?.guildIds && !ctx.guildIds.has(e.devGuildId)) {
    throw new Error(
      `DEV_GUILD_ID (${e.devGuildId}) is not a Discord server Eclipse has joined. Clear DEV_GUILD_ID to register globally, or invite Eclipse first: ${buildInviteUrl(clientId)}`,
    );
  }

  const cmds = buildCommands();
  const route = e.devGuildId
    ? Routes.applicationGuildCommands(clientId, e.devGuildId)
    : Routes.applicationCommands(clientId);
  const rest = new REST().setToken(e.token);

  try {
    await rest.put(route, { body: cmds });
  } catch (err: any) {
    const msg = String(err?.message ?? err ?? '');
    if (/401|unauthorized/i.test(msg)) {
      throw new Error(
        'Discord API returned 401 Unauthorized. Please check that your DISCORD_TOKEN is correct and valid in Discord Developer Portal → Bot → Token.',
      );
    }
    if (err?.code === 50001 || /missing access/i.test(msg)) {
      if (e.devGuildId) {
        throw new Error(
          `Missing Access (50001) deploying to guild ${e.devGuildId}. Re-invite Eclipse to that server with BOTH "bot" and "applications.commands" scopes (${buildInviteUrl(clientId)}), or clear DEV_GUILD_ID to deploy globally.`,
        );
      }
      throw new Error(
        `Missing Access (50001) for Application ID ${clientId}. Verify CLIENT_ID matches your bot's Application ID in Discord Developer Portal → General Information (not a Server or User ID).`,
      );
    }
    throw err;
  }

  const cleared = e.devGuildId ? 0 : await clearGuildCopies(rest, clientId, ctx?.guildIds);
  return `Registered ${cmds.length} commands (${e.devGuildId ? 'guild ' + e.devGuildId : 'global'}).${cleared ? ` Removed old server-only copies in ${cleared} server(s), so each command shows once.` : ''}`;
}

/**
 * A server that still has this bot's server-only commands (left from an earlier DEV_GUILD_ID deploy) shows every
 * command twice once the global set exists. Only this application's commands are touched; other bots keep theirs.
 */
export async function clearGuildCopies(rest: Pick<REST, 'get' | 'put'>, clientId: string, guildIds?: ReadonlySet<string>): Promise<number> {
  let cleared = 0;
  for (const gid of guildIds ?? []) {
    try {
      const existing = (await rest.get(Routes.applicationGuildCommands(clientId, gid))) as unknown[];
      if (!existing?.length) continue;
      await rest.put(Routes.applicationGuildCommands(clientId, gid), { body: [] });
      cleared++;
    } catch { /* no access to that server's commands: nothing of ours to clear */ }
  }
  return cleared;
}
