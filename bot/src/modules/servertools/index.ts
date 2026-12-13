import { MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { checkRole } from '../../core/hierarchy.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { factCard } from '../../ui/cards.ts';
import { auditReason, botNeeds, fmtDur, parseDurationStrict, target } from '../util.ts';
import { fill } from '../autoresponder/index.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

export const MAX_TAGS = 100, MAX_ANN = 25, REPEAT: Record<string, number> = { none: 0, daily: 86_400_000, weekly: 604_800_000 };
export const tagName = (s: unknown) => String(s ?? '').toLowerCase().trim();
export const validTag = (n: string) => /^[a-z0-9_-]{1,32}$/.test(n);
const eph = MessageFlags.Ephemeral as 64;

/** Text of a tag with placeholders filled, or null. Used by /tag show and by `<prefix><tagname>`. */
export function renderTag(s: Deps['store'], g: { id: string; name: string; memberCount: number }, name: string, user: { id: string; username: string }, channelId: string) {
  const t = s.get<{ content: string }>('tag', `${g.id}:${name}`); if (!t) return null;
  s.upd<any>('tag', `${g.id}:${name}`, () => t, (v) => { v.uses = (v.uses ?? 0) + 1; });
  return fill(t.content, { user: `<@${user.id}>`, username: user.username, server: g.name, channel: `<#${channelId}>`, members: g.memberCount }).slice(0, 2000);
}

export const H: Record<string, Handler> = {
  // ── temporary roles (Dyno/Carl) ──
  async 'temprole.add'(c) {
    const need = botNeeds(c, P.ManageRoles); if (need) return need;
    const e = checkRole(c.guild as any, c.actor as any, c.a.role); if (e) return `⛔ ${e}`;
    const ms = parseDurationStrict(c.a.duration); if (!ms || ms > 365 * 86_400_000) return 'Give a duration like `30m`, `12h`, `7d` (max 365d).';
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    const key = `${c.guild.id}:${t.member.id}:${c.a.role.id}`, old = c.store.get<any>('temprole', key); if (old?.jobId) c.store.del('jobs', old.jobId);
    await t.member.roles.add(c.a.role, auditReason(c));
    const until = Date.now() + ms, jobId = schedule(c as any, { at: until, kind: 'temprole', module: 'servertools', guildId: c.guild.id, data: { key } });
    c.store.set('temprole', key, { until, jobId, by: c.actor.id });
    return factCard({ tone: 'success', title: '⏳ Temporary Role Given', desc: `**${t.member.user.tag}** has the role until it expires.`, fields: [['Member', t.member.user.tag], ['Role', `<@&${c.a.role.id}>`], ['Duration', fmtDur(ms)], ['Removed', `<t:${Math.floor(until / 1000)}:R>`]], thumb: t.member.user.displayAvatarURL({ size: 256 }), context: 'Server tools' });
  },
  async 'temprole.remove'(c) {
    const key = `${c.guild.id}:${c.a.user.id}:${c.a.role.id}`, rec = c.store.get<any>('temprole', key); if (!rec) return 'That member has no temporary role like that.';
    if (rec.jobId) c.store.del('jobs', rec.jobId); c.store.del('temprole', key);
    const m = await c.member(c.a.user.id); await m?.roles.remove(c.a.role, auditReason(c)).catch(() => {}); return `✅ Removed <@&${c.a.role.id}> from ${c.a.user} early.`;
  },
  async 'temprole.list'(c) {
    const l = c.store.entries<any>('temprole', `${c.guild.id}:`).sort((a, b) => a[1].until - b[1].until).slice(0, 20);
    return factCard({ tone: 'brand', title: '⏳ Temporary Roles', desc: l.length ? `${l.length} active` : 'None active.', fields: l.map(([k, v]): [string, string] => { const [, u, r] = k.split(':'); return [`Expires <t:${Math.floor(v.until / 1000)}:R>`.slice(0, 256), `<@${u}> · <@&${r}>`]; }), ephemeral: true, context: 'Server tools' });
  },
  // ── tags / custom commands (Carl) ──
  async 'tag.create'(c) {
    const n = tagName(c.a.name); if (!validTag(n)) return 'Tag names use 1-32 lowercase letters, digits, `-` or `_`.';
    if (!c.store.get('tag', `${c.guild.id}:${n}`) && c.store.entries('tag', `${c.guild.id}:`).length >= MAX_TAGS) return `Limit reached (${MAX_TAGS} tags).`;
    c.store.set('tag', `${c.guild.id}:${n}`, { content: String(c.a.content).slice(0, 1800), by: c.actor.id, uses: 0, ts: Date.now() });
    const p = c.store.get<string>('cfg:prefix', c.guild.id) ?? 'e.';
    return factCard({ tone: 'success', title: '🏷️ Tag Saved', desc: `Use it with \`${p}${n}\` or \`/tag show name:${n}\`.`, fields: [['Name', n], ['Content', String(c.a.content).slice(0, 900)]], context: 'Server tools' });
  },
  async 'tag.delete'(c) { const n = tagName(c.a.name); if (!c.store.get('tag', `${c.guild.id}:${n}`)) return 'No tag with that name.'; c.store.del('tag', `${c.guild.id}:${n}`); return `🗑️ Deleted tag \`${n}\`.`; },
  async 'tag.show'(c) { const t = renderTag(c.store, c.guild, tagName(c.a.name), c.actor.user, c.channel?.id ?? ''); return t ? { content: t, allowedMentions: { parse: [] as never[] } } : 'No tag with that name.'; },
  async 'tag.list'(c) {
    const l = c.store.entries<any>('tag', `${c.guild.id}:`).map(([k, v]) => ({ n: k.split(':')[1], u: v.uses ?? 0 })).sort((a, b) => b.u - a.u);
    return factCard({ tone: 'brand', title: '🏷️ Tags', desc: l.length ? `${l.length} of ${MAX_TAGS}\n${l.slice(0, 60).map((x) => `\`${x.n}\` (${x.u})`).join(' · ')}` : 'No tags yet. Create one with `/tag create`.', ephemeral: true, context: 'Server tools' });
  },
  // ── scheduled announcements (Dyno) ──
  async 'announce.schedule'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
    const ms = parseDurationStrict(c.a.in); if (!ms || ms > 365 * 86_400_000) return 'Give a time like `30m`, `2h`, `1d` (max 365d).';
    const repeat = String(c.a.repeat ?? 'none'); if (!(repeat in REPEAT)) return 'Repeat must be none, daily or weekly.';
    if (c.store.entries('announce', `${c.guild.id}:`).length >= MAX_ANN) return `Limit reached (${MAX_ANN} scheduled announcements).`;
    const n = c.store.upd<{ n: number }>('annCtr', c.guild.id, () => ({ n: 0 }), (v) => { v.n++; }).n, at = Date.now() + ms;
    const jobId = schedule(c as any, { at, kind: 'announce', module: 'servertools', guildId: c.guild.id, data: { n } });
    c.store.set('announce', `${c.guild.id}:${n}`, { ch: ch.id, text: String(c.a.message).slice(0, 1800), title: c.a.title ? String(c.a.title).slice(0, 200) : undefined, repeat, jobId, at, by: c.actor.id });
    return factCard({ tone: 'success', title: `${EM.community.announce} Announcement Scheduled`, desc: 'It will be posted automatically.', fields: [['ID', `#${n}`], ['Channel', `<#${ch.id}>`], ['First post', `<t:${Math.floor(at / 1000)}:F>`], ['Repeats', repeat]], context: 'Server tools' });
  },
  async 'announce.list'(c) {
    const l = c.store.entries<any>('announce', `${c.guild.id}:`).sort((a, b) => a[1].at - b[1].at);
    return factCard({ tone: 'brand', title: `${EM.community.announce} Scheduled Announcements`, desc: l.length ? `${l.length} scheduled` : 'None scheduled.', fields: l.slice(0, 20).map(([k, v]): [string, string] => [`#${k.split(':')[1]} · ${v.repeat}`, `<#${v.ch}> <t:${Math.floor(v.at / 1000)}:R>\n${v.text.slice(0, 100)}`]), ephemeral: true, context: 'Server tools' });
  },
  async 'announce.cancel'(c) {
    const key = `${c.guild.id}:${Number(c.a.id)}`, a = c.store.get<any>('announce', key); if (!a) return 'No announcement with that ID.';
    if (a.jobId) c.store.del('jobs', a.jobId); c.store.del('announce', key); return `🗑️ Cancelled announcement #${c.a.id}.`;
  },
};

export const jobs: Module['jobs'] = {
  async temprole(j, d) {
    const rec = d.store.get<any>('temprole', j.data.key); if (!rec) return; d.store.del('temprole', j.data.key);
    const [gid, uid, rid] = String(j.data.key).split(':'), g = d.client.guilds.cache.get(gid);
    const m = await g?.members.fetch(uid).catch(() => null); await m?.roles.remove(rid, 'temporary role expired').catch(() => {});
  },
  async announce(j, d) {
    const key = `${j.guildId}:${j.data.n}`, a = d.store.get<any>('announce', key); if (!a) return;
    const ch: any = d.client.guilds.cache.get(j.guildId)?.channels.cache.get(a.ch);
    if (ch?.isSendable?.()) await ch.send(factCard({ tone: 'brand', title: a.title ?? `${EM.community.announce} Announcement`, desc: a.text, context: 'Announcement' })).catch(() => {});
    if (REPEAT[a.repeat]) { a.at += REPEAT[a.repeat]; while (a.at <= Date.now()) a.at += REPEAT[a.repeat]; a.jobId = schedule(d, { at: a.at, kind: 'announce', module: 'servertools', guildId: j.guildId, data: { n: j.data.n } }); d.store.set('announce', key, a); }
    else d.store.del('announce', key);
  },
};
