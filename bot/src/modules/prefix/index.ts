import { MessageFlags, type Guild, type Message } from 'discord.js';
import type { Base, OptSpec } from '../../registry/catalog.ts';
import { sig } from '../../ui/theme.ts';
import { factCard, statusCard } from '../../ui/cards.ts';
import { catalog } from '../../registry/defs.ts';
import { direct, exec } from '../../core/dispatch.ts';
import type { Handler, Module, Reply } from '../../core/types.ts';
import { parseDurationMs, parseDurationStrict } from '../util.ts';
import { firstTime } from '../../core/dedupe.ts';

export const DEFAULT_PREFIX = 'e.';
/** Split on spaces; "quoted text" stays one argument. */
export const tokenize = (s: string) => (s.match(/"[^"]*"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, ''));
/** Matches <@id>, <@!id>, <@&id>, <#id> or a raw snowflake. */
const ID = /^<?[@#&!]*(\d{17,20})>?$/;
const NO_TEXT = new Set<string>(); // All commands supported via prefix

const DEFAULT_SUBS: Record<string, string> = {
  logs: 'panel',
  giveaway: 'history',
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
  
  // 1. Check explicit root + name (e.g. "mod ban")
  const sub = catalog.base(a, b);
  if (sub) return { base: sub, rest: t.slice(2) };

  // 2. Check slash/hyphen separated (e.g. "mod/ban" or "mod-ban")
  if (a.includes('/') || a.includes('-')) {
    const parts = a.split(/[/_-]/);
    if (parts.length >= 2) {
      const splitSub = catalog.base(parts[0], parts[1]);
      if (splitSub) return { base: splitSub, rest: t.slice(1) };
    }
  }

  // 3. Check solo root (e.g. "help")
  const solo = catalog.base(a, a);
  if (solo) return { base: solo, rest: t.slice(1) };

  // 4. Check direct command name matching (e.g. "ban", "kick", "play", "start", "setup", etc.)
  const byName = catalog.bases.find((base) => base.name === a);
  if (byName) return { base: byName, rest: t.slice(1) };

  // 5. Check default sub for single token (e.g. "economy" -> "balance")
  if (t.length === 1 && DEFAULT_SUBS[a]) {
    const def = catalog.base(a, DEFAULT_SUBS[a]);
    if (def) return { base: def, rest: [] };
  }

  return undefined;
}

export const usage = (p: string, b: Base) =>
  `Usage: \`${p}${b.root === b.name ? b.name : `${b.root} ${b.name}`}${b.opts.length ? ' ' + b.opts.map((o) => (o.req ? `<${o.n}>` : `[${o.n}]`)).join(' ') : ''}\``;

/** What the member got wrong, in plain words. */
export function hintFor(o?: OptSpec): string {
  if (!o) return 'Something is missing from that command.';
  return o.t === 'u' ? 'Mention a server member or pass their user ID.' : o.t === 'r' ? 'Mention a role or pass its ID.' : o.t === 'c' ? 'Mention a channel or pass its ID.'
    : o.t === 'i' || o.t === 'n' ? `\`${o.n}\` needs a number.` : o.t === 'b' ? `\`${o.n}\` needs yes or no.` : o.t === 'a' ? 'Attach the file to your message.' : `Add the \`${o.n}\`.`;
}
/** "🔧 Needs a fix" card: the problem, the command's shape, and a filled-in example. */
export function usageCard(p: string, b: Base, opt?: OptSpec) {
  const cmd = `${p}${b.root === b.name ? b.name : `${b.root} ${b.name}`}`;
  const shape = (o: OptSpec) => (o.t === 'u' ? '@user' : o.t === 'r' ? '@role' : o.t === 'c' ? '#channel' : o.t === 'a' ? '(attach file)' : o.n);
  const sample = (o: OptSpec) => (o.t === 'u' ? 'userID' : o.t === 'r' ? 'roleID' : o.t === 'c' ? 'channelID' : o.t === 'i' || o.t === 'n' ? '1' : o.t === 'b' ? 'yes' : o.t === 'a' ? '(attach file)' : o.req ? `<${o.n}>` : `[${o.n}]`);
  const one = b.opts.map((o) => (o.req || o.t === 'u' ? shape(o) : `[${shape(o)}]`)).join(' '), two = b.opts.map(sample).join(' ');
  return factCard({ tone: 'warn', title: '🔧 Needs a fix', desc: hintFor(opt), fields: [['📘 Usage', `\`${cmd}${one ? ' ' + one : ''}\``], ...(two && two !== one ? [['💡 Example', `\`${cmd} ${two}\``] as [string, string]] : [])], context: 'Guide' });
}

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
export async function bindArgs(g: Guild, b: Base, t: string[], files: { url: string; name: string; size: number }[] = []): Promise<{ a: Record<string, any> } | { err: string; opt?: OptSpec }> {
  const a: Record<string, any> = {};
  for (let k = 0, i = 0; k < b.opts.length; k++) {
    const s = b.opts[k];
    if (s.t === 'a') { // file options come from the message's attachments, not from typed words
      const f = files.shift(); if (f) a[s.n] = f; else if (s.req) return { err: `Attach a file for \`${s.n}\`.`, opt: s };
      continue;
    }
    let raw = t[i];
    if (raw === undefined) {
      if (s.req) return { err: `Missing \`${s.n}\`.`, opt: s };
      continue;
    }
    const next = b.opts[k + 1];
    if (s.t === 's' && k === b.opts.length - 1) {
      raw = t.slice(i).join(' ');
      i = t.length;
    } else if (s.t === 's' && next && (next.n === 'duration' || next.n === 'in')) { // "Nitro Classic 1d": the text runs up to the first duration-looking word
      let j = i + 1; while (j < t.length && parseDurationStrict(t[j]) === null) j++;
      if (j < t.length) { raw = t.slice(i, j).join(' '); i = j; } else i++;
    } else {
      i++;
    }
    const id = ID.exec(raw)?.[1];
    switch (s.t) {
      case 'u': {
        const u = id ? await g.client.users.fetch(id).catch(() => null) : null;
        if (!u) return { err: `\`${s.n}\`: give a mention or user ID.`, opt: s };
        a[s.n] = u;
        break;
      }
      case 'r': {
        const r = id ? g.roles.cache.get(id) : undefined;
        if (!r) return { err: `\`${s.n}\`: give a role mention or ID.`, opt: s };
        a[s.n] = r;
        break;
      }
      case 'c': {
        const c = id ? g.channels.cache.get(id) : undefined;
        if (!c) return { err: `\`${s.n}\`: give a channel mention or ID.`, opt: s };
        a[s.n] = c;
        break;
      }
      case 'i':
      case 'n': {
        const n = parseNumberOrDuration(s.n, raw);
        if (!Number.isFinite(n)) return { err: `\`${s.n}\` must be a number.`, opt: s };
        a[s.n] = n;
        break;
      }
      case 'b': {
        if (!/^(true|yes|on|1|false|no|off|0)$/i.test(raw)) return { err: `\`${s.n}\` must be yes or no.`, opt: s };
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
  if (typeof r === 'string') { const e = statusCard(r, false); return void m.reply(e ? { ...e, allowedMentions } : { content: r, allowedMentions }).catch(() => {}); }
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
    if (!m.inGuild() || m.author.bot || !firstTime(`msg:${m.id}`, 120_000)) return;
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
      return void m.reply({ ...usageCard(p, base, bound.opt), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
    }
    const actor = m.member ?? (await m.guild.members.fetch(m.author.id).catch(() => null));
    if (!actor) return;
    send(m, await exec(d, { guild: m.guild, actor, channel: m.channel as any, message: m }, direct(base), bound.a));
  });
};
