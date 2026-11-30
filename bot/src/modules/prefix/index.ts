import { MessageFlags, type Guild, type Message } from 'discord.js';
import type { Base } from '../../registry/catalog.ts';
import { catalog } from '../../registry/defs.ts';
import { direct, exec } from '../../core/dispatch.ts';
import type { Handler, Module, Reply } from '../../core/types.ts';
import { parseDurationMs } from '../util.ts';

export const DEFAULT_PREFIX = 'e.';
/** Split on spaces; "quoted text" stays one argument. */
export const tokenize = (s: string) => (s.match(/"[^"]*"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, ''));
/** Matches <@id>, <@!id>, <@&id>, <#id> or a raw snowflake. */
const ID = /^<?[@#&!]*(\d{17,20})>?$/;
const NO_TEXT = new Set(['core.eclipse.run', 'ai.workflow.run']); // these take their arguments from slash-only pickers

const DEFAULT_SUBS: Record<string, string> = {
  logs: 'panel',
  giveaway: 'panel',
  jail: 'panel',
  warnings: 'panel',
  antinuke: 'panel',
  antiraid: 'panel',
  staff: 'panel',
  backup: 'list',
  verify: 'status',
  economy: 'balance',
  shop: 'list',
  level: 'rank',
  profile: 'view',
  music: 'queue',
  ai: 'chat',
  trigger: 'list',
  game: 'toss',
  akinator: 'start',
  afk: 'set',
  info: 'server',
  prefix: 'show',
  remind: 'list',
};

export function getGuildPrefix(store: { get<T>(ns: string, k: string): T | undefined }, guildId?: string | null): string {
  if (!guildId) return DEFAULT_PREFIX;
  return store.get<string>('cfg:prefix', guildId) ?? DEFAULT_PREFIX;
}

/** `mod kick ...` → mod/kick; `kick ...` → kick/kick (single-feature roots). */
export function resolveBase(t: string[]): { base: Base; rest: string[] } | undefined {
  const a = (t[0] ?? '').toLowerCase();
  const b = (t[1] ?? '').toLowerCase();
  const sub = catalog.base(a, b);
  if (sub) return { base: sub, rest: t.slice(2) };
  const solo = catalog.base(a, a);
  if (solo) return { base: solo, rest: t.slice(1) };
  if (t.length === 1 && DEFAULT_SUBS[a]) {
    const def = catalog.base(a, DEFAULT_SUBS[a]);
    if (def) return { base: def, rest: [] };
  }
  return undefined;
}

export const usage = (p: string, b: Base) =>
  `Usage: \`${p}${b.root === b.name ? b.name : `${b.root} ${b.name}`}${b.opts.length ? ' ' + b.opts.map((o) => (o.req ? `<${o.n}>` : `[${o.n}]`)).join(' ') : ''}\``;

function parseNumberOrDuration(optName: string, raw: string): number {
  const isMin = optName === 'minutes' || optName.endsWith('_minutes');
  const isHr = optName === 'hours' || optName.endsWith('_hours');
  const isSec = optName === 'seconds' || optName.endsWith('_seconds');
  if (isMin || isHr || isSec) {
    const unit = isHr ? 'h' : isSec ? 's' : 'm';
    const ms = parseDurationMs(raw, unit);
    if (ms !== null) {
      const div = isHr ? 3_600_000 : isSec ? 1000 : 60_000;
      return Math.max(0, Math.round(ms / div));
    }
  }
  return Number(raw);
}

/** Bind positional tokens to the feature's options, in declaration order. The last string option takes the rest of the line. */
export async function bindArgs(g: Guild, b: Base, t: string[], files: { url: string; name: string; size: number }[] = []): Promise<{ a: Record<string, any> } | { err: string }> {
  const a: Record<string, any> = {};
  for (let k = 0, i = 0; k < b.opts.length; k++) {
    const s = b.opts[k];
    if (s.t === 'a') { // file options come from the message's attachments, not from typed words
      const f = files.shift(); if (f) a[s.n] = f; else if (s.req) return { err: `Attach a file for \`${s.n}\`.` };
      continue;
    }
    let raw = t[i];
    if (raw === undefined) {
      if (s.req) return { err: `Missing \`${s.n}\`.` };
      continue;
    }
    if (s.t === 's' && k === b.opts.length - 1) {
      raw = t.slice(i).join(' ');
      i = t.length;
    } else {
      i++;
    }
    const id = ID.exec(raw)?.[1];
    switch (s.t) {
      case 'u': {
        const u = id ? await g.client.users.fetch(id).catch(() => null) : null;
        if (!u) return { err: `\`${s.n}\`: give a mention or user ID.` };
        a[s.n] = u;
        break;
      }
      case 'r': {
        const r = id ? g.roles.cache.get(id) : undefined;
        if (!r) return { err: `\`${s.n}\`: give a role mention or ID.` };
        a[s.n] = r;
        break;
      }
      case 'c': {
        const c = id ? g.channels.cache.get(id) : undefined;
        if (!c) return { err: `\`${s.n}\`: give a channel mention or ID.` };
        a[s.n] = c;
        break;
      }
      case 'i':
      case 'n': {
        const n = parseNumberOrDuration(s.n, raw);
        if (!Number.isFinite(n)) return { err: `\`${s.n}\` must be a number.` };
        a[s.n] = n;
        break;
      }
      case 'b': {
        if (!/^(true|yes|on|1|false|no|off|0)$/i.test(raw)) return { err: `\`${s.n}\` must be yes or no.` };
        a[s.n] = /^(true|yes|on|1)$/i.test(raw);
        break;
      }
      default:
        a[s.n] = raw;
    }
  }
  return { a };
}

/** Send a handler reply as a normal message. Ephemeral and modal replies can't exist here. */
function send(m: Message, r: Reply) {
  const allowedMentions = { parse: [] as never[], repliedUser: false };
  if (!r) return;
  if (typeof r === 'string') return void m.reply({ content: r, allowedMentions }).catch(() => {});
  if ((r as any).modal) return void m.reply({ content: 'Use the slash command for this one.', allowedMentions }).catch(() => {});
  const { flags, modal, ...rest } = r as any;
  void modal;
  m.reply({ ...rest, flags: Number(flags) & MessageFlags.IsComponentsV2 ? MessageFlags.IsComponentsV2 : undefined, allowedMentions }).catch(() => {});
}

export const H: Record<string, Handler> = {
  'prefix.set': async (c) => {
    const next = String(c.a.prefix ?? '').trim();
    if (!next || next.length > 8 || /\s/.test(next)) {
      return '⚠️ Prefix must be 1–8 non-whitespace characters (e.g. `e.`, `!`, `?`).';
    }
    c.store.set('cfg:prefix', c.guild.id, next);
    return `✅ Server command prefix updated to \`${next}\`. Try \`${next}ping\` or \`${next}help\`.`;
  },
  'prefix.show': async (c) => {
    const cur = getGuildPrefix(c.store, c.guild.id);
    return `💬 Current prefix for **${c.guild.name}** is \`${cur}\`. Admins can change it with \`${cur}prefix set <prefix>\` or \`/prefix set\`.`;
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot) return;
    const p = getGuildPrefix(d.store, m.guildId);
    if (!m.content.startsWith(p)) return;
    const found = resolveBase(tokenize(m.content.slice(p.length)));
    if (!found) { // `<prefix><tagname>` posts a tag, Carl-style
      const name = m.content.slice(p.length).trim().split(/\s+/)[0]?.toLowerCase() ?? '', { renderTag } = await import('../servertools/index.ts');
      const t = name && renderTag(d.store, m.guild, name, m.author, m.channelId); if (t) await m.channel.send({ content: t, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    const { base, rest } = found;
    if (NO_TEXT.has(base.handlerKey)) {
      return void m.reply({ content: 'Use the slash command for this one.', allowedMentions: { parse: [] } }).catch(() => {});
    }
    const bound = await bindArgs(m.guild, base, rest, [...(m.attachments?.values() ?? [])]);
    if ('err' in bound) {
      return void m.reply({ content: `⚠️ ${bound.err}\n${usage(p, base)}`, allowedMentions: { parse: [] } }).catch(() => {});
    }
    const actor = m.member ?? (await m.guild.members.fetch(m.author.id).catch(() => null));
    if (!actor) return;
    send(m, await exec(d, { guild: m.guild, actor, channel: m.channel as any, message: m }, direct(base), bound.a));
  });
};
