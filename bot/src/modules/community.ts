import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder, type GuildMember, type Message } from 'discord.js';
import type { Handler, Module } from '../core/types.ts';
import { schedule } from '../core/scheduler.ts';
import { checkRole, isDangerous } from '../core/hierarchy.ts';
import { edit, panel as v2Panel } from '../ui/componentsV2.ts';
import { editFor } from '../ui/componentsV2.ts';
import { builderComponent, builderHandler } from './rolebuilder.ts';
import { card, eph, gcfg, setGcfg } from './util.ts';
import { bar, BADGE, BOOST_PINK, brandEmbed, COLOR, inlineFields, sig, brandFooter } from '../ui/theme.ts';
import { armedBar, toggleStates } from './security/controlcenter.ts';
import { staffTier, TIER_NAMES } from './staff/tiers.ts';
import { activePoints, renderWarningsPanel, warnMax } from './warnings.ts';
import { ECLIPSE_EMOJIS as EM } from '../ui/emojis.ts';

const ts = (d?: Date | number | null) => (d ? `<t:${Math.floor(+d / 1000)}:R>` : 'n/a');
const roleIds = (s: string) => [...new Set([...s.matchAll(/<@&(\d+)>/g)].map((m) => m[1]))].slice(0, 25);

export const H: Record<string, Handler> = {
  async server(c) {
    const g = c.guild, sec = armedBar(toggleStates(c.store, g.id)), ch = g.channels.cache, voice = ch.filter((x) => x.isVoiceBased()).size;
    const e = inlineFields(brandEmbed(g.name, `${BADGE.protected} ${sec}`).setThumbnail(g.iconURL()), [
      ['Owner', `<@${g.ownerId}>`], ['Members', g.memberCount.toLocaleString()], ['Created', ts(g.createdAt)],
      ['Channels', `${ch.size - voice} text · ${voice} voice`], ['Roles', g.roles.cache.size], ['Verification', String(g.verificationLevel)],
      ['Boost level', bar(g.premiumTier, 3, 3, `Tier ${g.premiumTier} · ${g.premiumSubscriptionCount ?? 0} boosts`)]]);
    return { embeds: [e], allowedMentions: { parse: [] } };
  },
  async user(c) {
    const u = c.a.user ?? c.actor.user, m = await c.member(u.id), gid = c.guild.id;
    const tier = m ? staffTier(c.store, c.guild, m) : 4, pts = activePoints(c.store, gid, u.id), quar = !!c.store.get('quar', `${gid}:${u.id}`);
    const e = inlineFields(brandEmbed(u.tag, quar ? BADGE.quarantined : tier <= 3 ? `${BADGE.protected} ${TIER_NAMES[tier]}` : undefined).setThumbnail(u.displayAvatarURL({ size: 256 })), [
      ['ID', `\`${u.id}\``], ['Created', ts(u.createdAt)], ['Joined', ts(m?.joinedAt)],
      ['Top role', m ? String(m.roles.highest) : 'n/a'], ['Roles', m ? m.roles.cache.size - 1 : 0], ['Warnings', bar(pts, warnMax(c.store, gid))]]);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`community:ui:avatar:${u.id}`).setLabel('Avatar').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`community:ui:warns:${u.id}`).setLabel('Warnings').setStyle(ButtonStyle.Secondary));
    return { embeds: [e], components: [row], allowedMentions: { parse: [] } };
  },
  async role(c) { const r = c.a.role; return card(r.name, `**ID:** ${r.id}\n**Members:** ${r.members.size}\n**Position:** ${r.position}\n**Color:** ${r.hexColor}\n**Mentionable:** ${r.mentionable}\n**Dangerous perms:** ${isDangerous(r) ? 'yes' : 'no'}`, r.color || COLOR.brand); },
  async avatar(c) { const u = c.a.user ?? c.actor.user; return card(`${u.tag}`, '', undefined, { image: u.displayAvatarURL({ size: 1024 }) }); },
  async poll(c) {
    const opts = String(c.a.options).split('|').map((s) => s.trim()).filter(Boolean).slice(0, 5);
    if (opts.length < 2) return 'Give 2–5 options separated by `|`.';
    const min = Math.min(10080, Math.max(1, Number(c.a.minutes ?? 60))), end = Date.now() + min * 60_000;
    const row = pollRow(opts);
    const ch: any = c.channel; const msg = await ch.send(card(`📊 ${String(c.a.question).slice(0, 200)}`, `${opts.map((o) => `• ${o} — 0`).join('\n')}\nEnds <t:${Math.floor(end / 1000)}:R>`, undefined, { controls: [row] }));
    c.store.set('poll', msg.id, { opts, votes: {}, q: String(c.a.question), end });
    schedule({ client: c.client, store: c.store } as any, { at: end, kind: 'pollend', module: 'community', guildId: c.guild.id, data: { ch: ch.id, id: msg.id } });
    return eph('Poll posted.');
  },
  buttons: (c) => panel(c, 'buttons'), select: (c) => panel(c, 'select'), reactions: (c) => panel(c, 'react'), 'panel.builder': (c) => builderHandler(c), // arrow: rolebuilder imports this file

  async set(c) { // starboard.set | welcome.set share the key `set`; split by root
    if (c.entry.base.root === 'starboard') { setGcfg(c.store, c.guild.id, 'star', { ch: c.a.channel.id, n: Number(c.a.threshold ?? 3), emoji: String(c.a.emoji ?? '⭐') }); return '✅ Starboard configured.'; }
    const w = gcfg<any>(c.store, c.guild.id, 'welcome', {}); w[String(c.a.kind)] = { ch: c.a.channel.id, msg: String(c.a.message ?? defaults[String(c.a.kind)]).slice(0, 500) };
    setGcfg(c.store, c.guild.id, 'welcome', w); return `✅ ${c.a.kind} card configured.`;
  },
  async test(c) { const w = gcfg<any>(c.store, c.guild.id, 'welcome', {})[String(c.a.kind)]; return w ? { ...welcomeCard(c.actor, String(c.a.kind), w.msg, welcomeLinks(c.store, c.guild)), allowedMentions: { parse: [] } } : 'Not configured. Use `/welcome set`.'; },
};
export const defaults: Record<string, string> = { welcome: 'Hey {user}, welcome to **{server}**! Grab your roles, read the rules and say hi. 💬', leave: '**{username}** has left **{server}**. We hope to see you again!', boost: `Thank you {user} for boosting **{server}**! ${EM.community.vip}` };
export const ordinal = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** Welcome / goodbye / boost card. {user} is a mention, {username} the plain name, {server} and {count} as before. Welcomes ping the new member. */
/** Where the welcome card's buttons point: the rules channel and a published role board, only if they exist. */
export function welcomeLinks(store: any, g: { id: string; rulesChannelId?: string | null }) {
  const rules = store.get('cfg:onboard', g.id)?.channel ?? g.rulesChannelId ?? undefined;
  const roles = (store.entries('rboard', `${g.id}:`) as [string, any][]).map(([, b]) => b.ch).find(Boolean);
  return { rules, roles } as { rules?: string; roles?: string };
}
export function welcomeCard(m: GuildMember, kind: string, tpl: string, links: { rules?: string; roles?: string } = {}) {
  const g = m.guild, n = g.memberCount, ts = (x?: number | null) => (x ? `<t:${Math.floor(x / 1000)}:R>` : 'unknown');
  const text = tpl.replaceAll('{user}', `<@${m.id}>`).replaceAll('{username}', m.user.username).replaceAll('{server}', g.name).replaceAll('{count}', String(n)).slice(0, 1500);
  const e = new EmbedBuilder().setAuthor({ name: g.name, iconURL: g.iconURL() ?? undefined }).setDescription(text).setThumbnail(m.user.displayAvatarURL({ size: 256 })).setTimestamp();
  if (kind === 'welcome') e.setColor(COLOR.success).setTitle(`👋 Welcome to ${g.name.slice(0, 200)}!`).setDescription(`${text}\n-# Say hi in chat, grab your roles and enjoy the server.`)
    .addFields({ name: `${EM.community.member} Member`, value: `\`${m.user.username}\``, inline: true }, { name: `${EM.community.giveaway} You are our`, value: `\`${ordinal(n)}\` member`, inline: true }, { name: '📅 Account created', value: ts(m.user.createdTimestamp), inline: true })
    .setFooter(brandFooter('Welcome'));
  else if (kind === 'leave') e.setColor(COLOR.danger).setTitle(`👋 Goodbye, ${m.user.username}`)
    .addFields({ name: '📅 Joined', value: ts(m.joinedTimestamp), inline: true }, { name: '👥 Members now', value: `\`${n}\``, inline: true })
    .setFooter(brandFooter('Farewell'));
  else e.setColor(BOOST_PINK).setTitle(`${EM.community.vip} New Server Boost!`)
    .addFields({ name: '🚀 Boosts', value: `\`${g.premiumSubscriptionCount ?? 0}\``, inline: true }, { name: '⭐ Boost level', value: `\`${g.premiumTier}\``, inline: true })
    .setFooter(brandFooter('Boost'));
  const url = (ch: string) => `https://discord.com/channels/${g.id}/${ch}`;
  const nav = kind === 'welcome' ? [links.rules && new ButtonBuilder().setLabel('Read the rules').setEmoji('📜').setStyle(ButtonStyle.Link).setURL(url(links.rules)),
    links.roles && new ButtonBuilder().setLabel('Get roles').setEmoji('🎭').setStyle(ButtonStyle.Link).setURL(url(links.roles))].filter(Boolean) as ButtonBuilder[] : [];
  return { content: kind === 'leave' ? undefined : `<@${m.id}>`, embeds: [e], allowedMentions: { users: kind === 'leave' ? [] : [m.id] }, ...(nav.length ? { components: [new ActionRowBuilder<ButtonBuilder>().addComponents(nav)] } : {}) };
}

export interface RolePanel { gid: string; roles: string[]; exclusive?: boolean; max?: number; hours?: number; emojis?: Record<string, string> }
export type RoleMode = 'buttons' | 'select' | 'react';
export interface RoleBoard { title: string; description: string; roles: { id: string; name: string; color: number }[]; mode: RoleMode; exclusive?: boolean; max?: number; min?: number; hours?: number }
/** One distinct, light emoji per role on a reaction board. Discord allows 20 reactions per message. */
export const REACTION_EMOJIS = [`${EM.community.giveaway}`, `${EM.community.announce}`, '✨', '🔔', '🎮', '🎨', '🎵', '🎬', '📚', '💎', '🌙', '🔥', '🌸', '🍀', '⚡', '🎯', '🏆', '🧩', '🛒', '💬'];
export const reactionMap = (roleIds: string[]): Record<string, string> => Object.fromEntries(roleIds.slice(0, REACTION_EMOJIS.length).map((r, k) => [r, REACTION_EMOJIS[k]]));
/** What a button click on a role panel should do. Pure, exported for tests. */
export function buttonPlan(p: RolePanel, held: Set<string>, roleId: string): { add?: string; remove: string[] } | { error: string } {
  if (held.has(roleId)) return { remove: [roleId] };
  const mine = p.roles.filter((r) => held.has(r));
  if (p.exclusive) return { add: roleId, remove: mine };
  if (p.max && mine.length >= p.max) return { error: `You can hold at most ${p.max} role(s) from this panel. Remove one first.` };
  return { add: roleId, remove: [] };
}
const expireLater = (d: any, gid: string, uid: string, roleIds: string[], hours?: number) => {
  if (hours) for (const role of roleIds) schedule(d, { at: Date.now() + hours * 3_600_000, kind: 'rpexpire', module: 'community', guildId: gid, data: { uid, role } });
};

/** The posted self-role card. Light on emoji: on reaction boards the only emojis are the role ones. */
export function rolePanelCard(title: string, description: string, roles: { id: string; color: number; emoji?: string }[], o: { exclusive?: boolean; max?: number; min?: number; hours?: number }, controls: ActionRowBuilder<any>[]) {
  const react = roles.some((r) => r.emoji);
  const rule = o.exclusive ? 'Pick one · choosing another swaps it' : o.max ? `Pick up to ${o.max}` : 'Pick as many as you like';
  const extra = [o.min ? `at least ${o.min}` : '', o.hours ? `expires after ${o.hours}h` : ''].filter(Boolean).join(' · ');
  const hint = react ? 'React to get a role · remove your reaction to drop it' : rule;
  const list = roles.map((r) => (r.emoji ? `• ${r.emoji} — <@&${r.id}>` : `> <@&${r.id}>`)).join('\n');
  return v2Panel({ title: title.slice(0, 120), badge: `-# ${hint}${extra ? ` · ${extra}` : ''}`, thumbnail: false, dividers: true,
    accent: roles.find((r) => r.color)?.color || COLOR.brand,
    body: [description.trim().slice(0, 1000) || (react ? 'React below to get a role.' : 'Tap a role below to add it. Tap it again to remove it.'), list],
    controls, footer: `${sig('Self Roles')} · ${roles.length} role${roles.length === 1 ? '' : 's'}` });
}

/** Buttons (5 per row) or one dropdown for a role board. */
export function roleControls(roles: { id: string; name: string }[], select: boolean, o: { exclusive?: boolean; max?: number; min?: number }) {
  return select
    ? [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('community:rps').setPlaceholder(o.exclusive ? 'Pick one role' : 'Pick roles').setMinValues(Math.min(o.min ?? 0, roles.length)).setMaxValues(o.exclusive ? 1 : Math.min(o.max ?? roles.length, roles.length)).addOptions(roles.map((r) => ({ label: r.name.slice(0, 100), value: r.id }))))]
    : Array.from({ length: Math.ceil(Math.min(roles.length, 25) / 5) }, (_, k) => new ActionRowBuilder<ButtonBuilder>().addComponents(roles.slice(k * 5, k * 5 + 5).map((r) => new ButtonBuilder().setCustomId(`community:rp:${r.id}`).setLabel(r.name.slice(0, 70)).setStyle(ButtonStyle.Secondary))));
}

/** Post a self-role board (or edit it in place) and save its click rules. Reaction boards get one emoji per role, which the bot adds. */
export async function sendRoleBoard(store: any, gid: string, ch: any, b: RoleBoard, existing?: any) {
  const emojis = b.mode === 'react' ? reactionMap(b.roles.map((r) => r.id)) : undefined;
  const payload = rolePanelCard(b.title, b.description, b.roles.map((r) => ({ ...r, emoji: emojis?.[r.id] })), b, b.mode === 'react' ? [] : roleControls(b.roles, b.mode === 'select', b));
  const msg = existing ? await existing.edit(edit(payload)) : await ch.send(payload);
  if (existing) await msg.reactions?.removeAll().catch(() => {}); // old reactions would mean nothing on the new layout
  for (const e of Object.values(emojis ?? {})) await msg.react(e).catch(() => {});
  const rec: RolePanel = { gid, roles: b.roles.map((r) => r.id), exclusive: b.exclusive || undefined, max: b.max, hours: b.hours, emojis };
  store.set('rpanel', msg.id, JSON.parse(JSON.stringify(rec))); // drop undefined keys, as the saved copy would
  return msg;
}

async function panel(c: Parameters<Handler>[0], mode: RoleMode) {
  const ids = roleIds(String(c.a.roles)); if (!ids.length) return 'Mention the roles to include, e.g. `@Red @Blue`.';
  const roles = ids.map((id) => c.guild.roles.cache.get(id)).filter((r) => !!r);
  for (const r of roles) { const e = checkRole(c.guild, c.actor, r!) ?? (isDangerous(r!) ? `${r!.name} has dangerous permissions; refusing to put it on a self-service panel.` : null); if (e) return `⛔ ${r!.name}: ${e}`; }
  if (mode === 'react' && roles.length > REACTION_EMOJIS.length) return `⛔ A reaction board holds up to ${REACTION_EMOJIS.length} roles. Use buttons or a dropdown for more.`;
  const exclusive = !!c.a.exclusive, max = c.a.max ? Math.min(roles.length, Math.max(1, Number(c.a.max))) : undefined, hours = c.a.hours ? Math.min(8760, Math.max(1, Number(c.a.hours))) : undefined;
  const min = Math.min(exclusive ? 1 : max ?? roles.length, Math.max(0, Number(c.a.min ?? 0)));
  await sendRoleBoard(c.store, c.guild.id, c.a.channel ?? c.channel, { title: String(c.a.title), description: c.a.description ? String(c.a.description) : '', roles: roles as any[], mode, exclusive, max, min: mode === 'select' ? min : 0, hours });
  return eph('✅ Panel posted.');
}

async function toggle(i: any, roleId: string, add?: boolean) {
  const role = i.guild.roles.cache.get(roleId), me = i.guild.members.me;
  const err = !role ? 'Role no longer exists.' : isDangerous(role) ? 'That role is not self-assignable.' : checkRole(i.guild, i.member, { id: role.id, position: 0, managed: role.managed }) && me.roles.highest.position <= role.position ? 'I cannot assign that role.' : null;
  if (err) return err;
  const has = i.member.roles.cache.has(roleId), want = add ?? !has;
  if (want && !has) await i.member.roles.add(roleId, 'role panel'); else if (!want && has) await i.member.roles.remove(roleId, 'role panel');
  return `${want ? '✅ Added' : '➖ Removed'} **${role.name}**.`;
}

export const component: Module['component'] = async (i, deps) => {
  const [, kind, arg, arg2] = i.customId.split(':');
  if (kind === 'ui') { // quick actions on /userinfo
    const u = await i.client.users.fetch(arg2).catch(() => null); if (!u) return void i.reply(eph('That user could not be found.'));
    if (arg === 'avatar') return void i.reply({ embeds: [brandEmbed(u.tag).setImage(u.displayAvatarURL({ size: 1024 }))], flags: MessageFlags.Ephemeral });
    if (!i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) return void i.reply(eph('⛔ Only moderators can view warnings.'));
    return void i.reply(renderWarningsPanel(deps.store, i.guild, u, true));
  }
  if (kind === 'rb') return void (await builderComponent(i, deps, arg, arg2));
  if (kind === 'rp') {
    const p = deps.store.get<RolePanel>('rpanel', i.message.id); if (!p) return void i.reply(eph(await toggle(i, arg))); // panels made before panel rules existed
    const plan = buttonPlan(p, new Set<string>(i.member.roles.cache.keys()), arg); if ('error' in plan) return void i.reply(eph(plan.error));
    const out: string[] = []; for (const id of plan.remove) out.push(await toggle(i, id, false));
    if (plan.add) { const r = await toggle(i, plan.add, true); out.push(r); if (r.startsWith('✅')) expireLater(deps, i.guildId, i.user.id, [plan.add], p.hours); }
    return void i.reply(eph(out.join('\n') || 'No change.'));
  }
  if (kind === 'rps') {
    const opts: string[] = i.component.options.map((o: any) => o.value), p = deps.store.get<RolePanel>('rpanel', i.message.id), had = new Set<string>(i.member.roles.cache.keys());
    const out: string[] = []; for (const id of opts) out.push(await toggle(i, id, i.values.includes(id)));
    expireLater(deps, i.guildId, i.user.id, i.values.filter((id: string) => !had.has(id)), p?.hours);
    return void i.reply(eph(out.join('\n') || 'No change.'));
  }
  if (kind === 'poll') {
    const st = deps.store, p = st.get('poll', i.message.id); if (!p || Date.now() > p.end) return void i.reply(eph('This poll has ended.'));
    p.votes[i.user.id] = Number(arg); st.set('poll', i.message.id, p);
    const tally = p.opts.map((_: string, k: number) => Object.values(p.votes).filter((v) => v === k).length);
    await i.update(editFor(i.message, card(`📊 ${p.q}`, `${p.opts.map((o: string, k: number) => `• ${o} — ${tally[k]}`).join('\n')}\nEnds <t:${Math.floor(p.end / 1000)}:R>`, undefined, { controls: [pollRow(p.opts)] }))); // the buttons live inside the card, so redraw them
  }
};

/** The old /poll vote buttons: one per option. */
const pollRow = (opts: string[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(opts.map((o, i) => new ButtonBuilder().setCustomId(`community:poll:${i}`).setLabel(o.slice(0, 70)).setStyle(ButtonStyle.Primary)));

export const jobs: Module['jobs'] = {
  async rpexpire(j, d) {
    const g = d.client.guilds.cache.get(j.guildId), m = await g?.members.fetch(j.data.uid).catch(() => null);
    if (m?.roles.cache.has(j.data.role)) await m.roles.remove(j.data.role, 'self-role expired').catch(() => {});
  },
  async pollend(j, d) {
    const p = d.store.get<any>('poll', j.data.id); const ch: any = d.client.channels.cache.get(j.data.ch); if (!p || !ch) return;
    const msg = await ch.messages.fetch(j.data.id).catch(() => null); if (!msg) return;
    const tally = p.opts.map((_: string, k: number) => Object.values(p.votes).filter((v) => v === k).length);
    await msg.edit(editFor(msg, card(`📊 ${p.q} — final`, p.opts.map((o: string, k: number) => `• ${o} — **${tally[k]}**`).join('\n'), COLOR.warn)));
    d.store.del('poll', j.data.id);
  },
};

export const hook: Module['hook'] = (d) => {
  const sendCard = (m: GuildMember, kind: string) => { const w = gcfg<any>(d.store, m.guild.id, 'welcome', {})[kind]; const ch: any = w && m.guild.channels.cache.get(w.ch); if (ch?.isSendable()) void ch.send(welcomeCard(m, kind, w.msg, welcomeLinks(d.store, m.guild))).catch(() => {}); };
  d.client.on('guildMemberAdd', (m) => sendCard(m, 'welcome'));
  d.client.on('guildMemberRemove', (m) => sendCard(m as GuildMember, 'leave'));
  d.client.on('guildMemberUpdate', (o, n) => { if (!o.premiumSince && n.premiumSince) sendCard(n, 'boost'); });
  // Reaction role boards: react to get the role, remove the reaction to drop it. Bots and unknown emojis are ignored.
  const reactRole = async (r: any, user: any, add: boolean) => {
    if (user.bot) return;
    const m = r.message.partial ? await r.message.fetch().catch(() => null) : r.message; if (!m?.guildId) return;
    const p = d.store.get<RolePanel>('rpanel', m.id), roleId = p?.emojis && Object.keys(p.emojis).find((k) => p.emojis![k] === r.emoji.name); if (!p || !roleId) return;
    const g = m.guild ?? d.client.guilds.cache.get(m.guildId), mem = await g?.members.fetch(user.id).catch(() => null), role = g?.roles.cache.get(roleId);
    if (!g || !mem || !role || isDangerous(role) || role.managed || (g.members.me?.roles.highest.position ?? 0) <= role.position) return;
    if (!add) return void (await mem.roles.remove(roleId, 'role reaction').catch(() => {}));
    if (p.exclusive) {
      for (const other of p.roles) if (other !== roleId && mem.roles.cache.has(other)) await mem.roles.remove(other, 'role reaction (pick one)').catch(() => {});
      for (const [rid, emoji] of Object.entries(p.emojis!)) if (rid !== roleId) await m.reactions.cache.get(emoji)?.users.remove(user.id).catch(() => {});
    }
    await mem.roles.add(roleId, 'role reaction').catch(() => {});
    if (p.hours) expireLater(d, m.guildId, user.id, [roleId], p.hours);
  };
  d.client.on('messageReactionAdd', (r, u) => void reactRole(r, u, true).catch(() => {}));
  d.client.on('messageReactionRemove', (r, u) => void reactRole(r, u, false).catch(() => {}));
  d.client.on('messageReactionAdd', async (r) => {
    const m = r.partial ? await r.fetch().catch(() => null) : r; const msg = m?.message.partial ? await m.message.fetch().catch(() => null) : m?.message;
    if (!m || !msg?.inGuild()) return;
    const s = gcfg<any>(d.store, msg.guildId, 'star', null); if (!s || (m.emoji.name ?? m.emoji.toString()) !== s.emoji || m.count < s.n) return;
    if (d.store.get('starred', `${msg.guildId}:${msg.id}`) || msg.channelId === s.ch) return;
    d.store.set('starred', `${msg.guildId}:${msg.id}`, 1);
    const ch: any = msg.guild.channels.cache.get(s.ch); if (!ch?.isSendable()) return;
    void ch.send(card(`${s.emoji} ${m.count}`, `**${msg.author.tag}**\n${msg.content.slice(0, 1500)}\n\n[Jump](${msg.url})`, undefined, { thumbUrl: msg.author.displayAvatarURL(), image: msg.attachments.find((a: any) => a.contentType?.startsWith('image/'))?.url }));
  });
};
void ChannelType;
