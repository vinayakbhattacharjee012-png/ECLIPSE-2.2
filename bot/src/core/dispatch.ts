import { doneCard, eclipseEmbed, problemCard } from '../ui/theme.ts';
import { reportError } from './sentinel.ts';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type Client, type Guild, type GuildMember, type GuildTextBasedChannel } from 'discord.js';
import { catalog } from '../registry/defs.ts';
import { Catalog, type Base, type Entry } from '../registry/catalog.ts';
import { audit, categoryForAudit } from './audit.ts';
import { authorize, staffTier } from '../modules/staff/tiers.ts';
import { accessGranted } from '../modules/access/grants.ts';
import { loadModule } from './modules.ts';
import type { Deps, HCtx, Reply } from './types.ts';
import { recordAction } from '../../../src/lib/db.js';

import { recordCommandExecution, selfHealCheck } from './healer.ts';

export interface ExecCtx { guild: Guild; actor: GuildMember; channel: GuildTextBasedChannel | null; interaction?: any; message?: any; confirmed?: boolean; depth?: number }
type RunOpts = { user?: string; role?: string; channel?: string; text?: string; number?: number; flag?: boolean };

const NO_NEST = new Set(['core.eclipse.run', 'ai.workflow.run']);
const SECRET_ARG_KEY = /(token|secret|password|apikey|api_key|key)/i;
export const guildCfg = (deps: Deps, gid: string) => deps.store.get<any>('cfg:cfg', gid) ?? {};

function sanitizeArgs(a: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a ?? {})) {
    if (k.startsWith('_') || SECRET_ARG_KEY.test(k)) continue;
    if (v && typeof v === 'object' && 'id' in v) out[k] = String((v as any).id);
    else if (typeof v === 'string') out[k] = v.slice(0, 160);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/** Entry with no preset vars: used for direct slash invocation where the user supplies every option. */
export const direct = (b: Base): Entry => ({ ...catalog.entryOf(b, 0), vars: {}, name: `${b.module}.${b.name}`, path: `${b.root}/${b.name}` });

/** Map generic run options (or stored workflow ids) onto a base's option specs; preset vars win. */
export async function resolveRun(guild: Guild, b: Base, vars: Entry['vars'], o: RunOpts) {
  const a: Record<string, any> = {};
  for (const s of b.opts) {
    if (s.n in vars) { a[s.n] = vars[s.n]; continue; }
    if (s.t === 'u' && o.user) a[s.n] = await guild.client.users.fetch(o.user).catch(() => undefined);
    else if (s.t === 'r' && o.role) a[s.n] = guild.roles.cache.get(o.role) ?? (await guild.roles.fetch(o.role).catch(() => undefined));
    else if (s.t === 'c' && o.channel) a[s.n] = guild.channels.cache.get(o.channel);
    else if (s.t === 's') a[s.n] = o.text;
    else if (s.t === 'i' || s.t === 'n') a[s.n] = o.number;
    else if (s.t === 'b') a[s.n] = o.flag;
  }
  return a;
}

/** The single path every feature runs through: toggle → perms → cooldown → audit(intent) → handler → audit/action_log(result). */
export async function exec(deps: Deps, x: ExecCtx, entry: Entry, a: Record<string, any>): Promise<Reply> {
  const startTime = performance.now();
  const { guild, actor } = x, gid = guild.id, uid = actor.id, key = entry.handlerKey;
  const source = x.interaction ? (x.interaction.isContextMenuCommand?.() ? 'context' : 'slash') : x.message ? 'prefix' : 'run';
  const channelId = x.channel?.id ?? undefined;
  const actorTag = actor.user?.tag ?? undefined;
  const targetId = String(a?.user?.id ?? a?.userid ?? a?.role?.id ?? a?.channel?.id ?? '') || undefined;
  const safeMeta = sanitizeArgs(a);
  if ((x.depth ?? 0) > 0 && NO_NEST.has(key)) return '⛔ That entry cannot be nested.';
  if (entry.module !== 'core' && guildCfg(deps, gid).disabled?.includes(entry.module)) return `⛔ Module \`${entry.module}\` is disabled on this server.`;
  if (!authorize(entry.base, staffTier(deps.store, guild, actor), !entry.perms || actor.permissions.has(entry.perms)) && !accessGranted(deps.store, gid, actor, entry.base)) {
    audit(deps.store, deps.client, { guildId: gid, userId: uid, feature: entry.name, phase: 'deny', detail: 'missing permission/rank', channelId, actorTag, targetId, source, metadata: safeMeta });
    return '⛔ Your permissions or staff rank do not allow this action.';
  }
  const wait = deps.limiter.cooldown(`u:${gid}:${uid}:${key}`, entry.cooldownMs);
  if (wait) return `⏳ Cooldown: try again in ${(wait / 1000).toFixed(1)}s.`;
  if (entry.base.risk && !deps.limiter.bucket(`g:${gid}`, 20, 10_000)) return '⏳ This server is running consequential actions too fast. Slow down.';
  if (entry.base.risk) audit(deps.store, deps.client, { guildId: gid, userId: uid, feature: entry.name, phase: 'intent', detail: JSON.stringify(safeMeta).slice(0, 400), channelId, actorTag, targetId, source, metadata: safeMeta });
  const me = guild.members.me ?? (await guild.members.fetchMe());
  let progressMsg: any = null;
  const c: HCtx = {
    client: deps.client, guild, actor, me, store: deps.store, channel: x.channel, entry, a,
    member: (id) => guild.members.fetch(id).catch(() => null),
    progress: async (t) => {
      if (x.interaction && (x.interaction.deferred || x.interaction.replied)) await x.interaction.editReply({ content: t, components: [] }).catch(() => {});
      else if (x.message) {
        if (progressMsg) await progressMsg.edit({ content: t, components: [] }).catch(() => {});
        else progressMsg = await x.message.reply({ content: t, allowedMentions: { repliedUser: false } }).catch(() => null);
      }
    },
    confirm: (t) => (
      x.confirmed ? Promise.resolve(true)
        : x.interaction ? confirmUI(x.interaction, t)
        : x.message ? messageConfirmUI(x.message, uid, t)
        : Promise.resolve(false)
    ),
  };
  try {
    const H = (await loadModule(entry.module)).H, h = H[entry.base.root + '.' + entry.base.name] ?? H[entry.base.name];
    if (!h) return `⚠️ No handler for \`${key}\`.`;
    const r = await h(c);
    const latency = Math.round(performance.now() - startTime);
    recordCommandExecution(key, latency, true);
    if (entry.base.risk) {
      audit(deps.store, deps.client, { guildId: gid, userId: uid, feature: entry.name, phase: 'ok', detail: typeof r === 'string' ? r.slice(0, 240) : undefined, channelId, actorTag, targetId, source, metadata: safeMeta });
    } else {
      recordAction({
        guildId: gid,
        channelId,
        actorId: uid,
        actorTag,
        targetId,
        actionType: 'command',
        category: categoryForAudit(entry.name, 'ok'),
        source,
        phase: 'ok',
        feature: entry.name,
        detail: typeof r === 'string' ? r.slice(0, 240) : null,
        metadata: safeMeta,
      });
    }
    return r;
  } catch (e: any) {
    const latency = Math.round(performance.now() - startTime);
    recordCommandExecution(key, latency, false, e?.message);
    await selfHealCheck(deps, key, e);
    console.error(`[${key}]`, e);
  void reportError(deps, e, entry.module);
    const rawMsg = String(e?.message ?? e ?? 'Unknown error');
    audit(deps.store, deps.client, { guildId: gid, userId: uid, feature: entry.name, phase: 'fail', detail: rawMsg, channelId, actorTag, targetId, source, metadata: safeMeta });
    if (e?.code === 50001 || /missing access/i.test(rawMsg)) {
      return `⚠️ \`${key}\` failed: Missing Access (Discord 50001). Ensure Eclipse can view this channel/resource and was invited with \`bot\` and \`applications.commands\` scopes.`;
    }
    if (e?.code === 50013 || /missing permissions/i.test(rawMsg)) {
      return `⚠️ \`${key}\` failed: Missing Permissions (Discord 50013). Grant Eclipse the required permission and place its role above the target role/member.`;
    }
    return `⚠️ \`${key}\` failed: ${rawMsg.slice(0, 200)}`;
  }
}

/** The confirmation prompt shown before a risky action. */
const confirmCard = (text: string) => eclipseEmbed('warning', 'Please confirm', `${text}\n\n-# Only you can answer. This expires in 30 seconds.`);

/** A short, safe explanation of an error for the person who clicked: no stack traces, no internal details. */
export function friendlyError(e: any): string {
  const code = e?.code, msg = String(e?.message ?? '');
  if (code === 50013 || /missing permissions/i.test(msg)) return "⛔ I'm missing a Discord permission for that. Ask an admin to check my role and where it sits in the role list.";
  if (code === 50001 || /missing access/i.test(msg)) return "⛔ I can't see that channel or item. Ask an admin to check my access to it.";
  if (code === 10008) return '⚠️ That message no longer exists.';
  if (code === 10003) return '⚠️ That channel no longer exists.';
  if (code === 10011) return '⚠️ That role no longer exists.';
  if (code === 10007 || code === 10013) return '⚠️ That member is no longer in the server.';
  if (code === 429 || /rate.?limit/i.test(msg)) return '⏳ Discord is rate-limiting me. Try again in a few seconds.';
  return '⚠️ Something went wrong on my side. Please try again; if it keeps happening, tell the server staff.';
}
/** Interactions that can no longer be answered: expired (10062) or already answered (40060). Replying would only throw again. */
export const unanswerable = (e: any) => e?.code === 10062 || e?.code === 40060;
export const STALE = '⚠️ This panel was made before the last update. Run its command again to get a fresh one.';

export async function confirmUI(i: any, text: string): Promise<boolean> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('cf:ok').setLabel('Confirm').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cf:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  const payload = { embeds: [confirmCard(text)], components: [row] };
  const msg = i.deferred || i.replied ? await i.editReply(payload) : (await i.reply({ ...payload, withResponse: true })).resource.message;
  let b: any;
  try {
    b = await msg.awaitMessageComponent({ filter: (x: any) => x.user.id === i.user.id && x.customId.startsWith('cf:'), time: 300_000 });
  } catch { await i.editReply({ embeds: [eclipseEmbed('warning', 'Timed out', 'No answer within 5 minutes, so nothing was done.')], components: [] }).catch(() => {}); return false; }
  // The click is the decision; failing to redraw the prompt must not cancel what the user confirmed.
  await b.update({ content: '', embeds: [b.customId === 'cf:ok' ? eclipseEmbed('success', 'Confirmed', 'Working on it…') : eclipseEmbed('info', 'Cancelled', 'Nothing was changed.')], components: [] }).catch(() => {});
  return b.customId === 'cf:ok';
}

async function messageConfirmUI(message: any, actorId: string, text: string): Promise<boolean> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('cf:ok').setLabel('Confirm').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cf:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );
  const prompt = await message.reply({
    embeds: [confirmCard(text)],
    components: [row],
    allowedMentions: { repliedUser: false },
  }).catch(() => null);
  if (!prompt) return false;
  let b: any;
  try {
    b = await prompt.awaitMessageComponent({
      filter: (x: any) => x.user.id === actorId && x.customId.startsWith('cf:'),
      time: 300_000,
    });
  } catch {
    await prompt.edit({ embeds: [eclipseEmbed('warning', 'Timed out', 'No answer within 5 minutes, so nothing was done.')], components: [] }).catch(() => {});
    return false;
  }
  await b.update({ embeds: [b.customId === 'cf:ok' ? eclipseEmbed('success', 'Confirmed', 'Working on it…') : eclipseEmbed('info', 'Cancelled', 'Nothing was changed.')], components: [] }).catch(() => {});
  return b.customId === 'cf:ok';
}

/** Send a handler Reply on an interaction (auto-defer after 2s so nothing times out). */
export async function respond(i: any, r: Reply) {
  if (!r) return;
  const e = typeof r === 'string' ? problemCard(r) : null, ok = typeof r === 'string' && !e ? doneCard(r) : null;
  const o: Exclude<Reply, string | void> = e ? { embeds: [e], flags: MessageFlags.Ephemeral } : ok ? { embeds: [ok], allowedMentions: { parse: [] } } : typeof r === 'string' ? { content: r } : r;
  if (o.modal) return i.showModal(o.modal).catch(() => {});
  try {
    if (i.deferred || i.replied) { const { flags, ...rest } = o as any; return await i.editReply({ components: [], ...rest, ...((Number(flags) & MessageFlags.IsComponentsV2) ? { flags: MessageFlags.IsComponentsV2 } : {}) }); }
    return await i.reply(o);
  } catch (err: any) {
    if (err?.code === 10062 || err?.code === 40060 || /already been acknowledged|unknown interaction/i.test(err?.message)) {
      const { flags, ...rest } = o as any;
      return await i.followUp({ components: [], ...rest }).catch(() => {});
    }
    throw err;
  }
}
export function autoDefer(i: any, ephemeral = false) {
  return guardAnswer(i, ephemeral).stop;
}

const FIRST_ANSWERS = ['reply', 'update', 'deferReply', 'deferUpdate', 'showModal'] as const;
const editable = (p: any) => {
  const { flags, withResponse, fetchReply, ...rest } = typeof p === 'string' ? { content: p } : (p ?? {});
  return { ...rest, ...((Number(flags) & MessageFlags.IsComponentsV2) ? { flags: MessageFlags.IsComponentsV2 } : {}) };
};

/**
 * Discord accepts exactly one first answer per interaction, but discord.js only sets `replied`/`deferred` once the
 * HTTP response is back. A check of those flags therefore races an answer still in flight, and the loser fails with
 * 40060, so the panel never updates. This guard counts an answer the moment it starts, acknowledges the interaction
 * itself if nothing started within 2s, and routes a later answer to the deferred message instead of failing.
 * Install it synchronously when the interaction arrives, before any await, so every listener's answer passes through it.
 */
export function guardAnswer(i: any, ephemeral = false): { stop: () => void; settle: () => void } {
  if (i.__answerGuard) return i.__answerGuard;
  const orig: Record<string, (...a: any[]) => any> = {};
  const fromMessage = Boolean(i.isMessageComponent?.() || (i.isModalSubmit?.() && i.isFromMessage?.()));
  let started = false;
  let held: Promise<unknown> | null = null;
  const late = (k: string, p: any) => {
    if (k === 'deferReply' || k === 'deferUpdate') return undefined;
    if (k === 'showModal') return orig.showModal.call(i, p); // too late for a modal: discord.js reports it to the caller
    const withResponse = typeof p === 'object' && p?.withResponse;
    const sent = k === 'reply' && fromMessage
      ? i.followUp(typeof p === 'string' ? { content: p } : (({ withResponse: _w, fetchReply: _f, ...rest }) => rest)(p ?? {}))
      : i.editReply(editable(p));
    return withResponse ? sent.then((message: any) => ({ resource: { message } })) : sent;
  };
  for (const k of FIRST_ANSWERS) {
    const f = i[k];
    if (typeof f !== 'function') continue;
    orig[k] = f;
    i[k] = (...a: any[]) => {
      if (held) return held.then(() => late(k, a[0]));
      started = true;
      return f.apply(i, a);
    };
  }
  const ack = () => {
    if (started) return;
    started = true;
    held = (fromMessage ? orig.deferUpdate.call(i) : orig.deferReply.call(i, { flags: ephemeral ? MessageFlags.Ephemeral : undefined })).catch(() => {});
  };
  const t = setTimeout(ack, 2000);
  t.unref?.();
  return (i.__answerGuard = {
    stop: () => clearTimeout(t),
    // The handler returned: a click it never answered is acknowledged now, so Discord shows no "This interaction failed".
    settle: () => { clearTimeout(t); if (fromMessage) ack(); },
  });
}

/** Entry-lookup for `eclipse run`/workflows: numeric id or free-text search. */
export function findEntry(q: string): Entry | undefined {
  return /^\d+$/.test(q) ? catalog.entry(Number(q)) : catalog.search(q, 1)[0];
}
export { Catalog };
export type { Client };
