// Onboarding: new members read the rules, press Accept, get the starter roles, then pick their interests.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, StringSelectMenuBuilder, type Guild, type Role } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { panel } from '../../ui/componentsV2.ts';
import { roleIdsIn } from '../reactionrole/index.ts';
import { track } from '../engage/index.ts';
import { eph } from '../util.ts';

export interface OnboardCfg { channel: string; rules: string; starter: string[]; interests: string[]; accepted: number; guide?: Record<string, string> }
export type Step = 'rules' | 'interests' | 'verified';
export interface Prog { joined: number; steps: Partial<Record<Step, number>>; done?: number }
export const GUIDE: Record<string, string> = { rules: '📜 Rules', announcements: '📢 Announcements', general: '💬 General chat', support: '🛟 Support', events: '📅 Events' };
export const TEMPLATES: Record<string, string> = {
  community: '1. Be kind. No harassment, hate speech or personal attacks.\n2. No spam, ads or self-promotion without permission.\n3. Keep content safe for work.\n4. Use the right channels.\n5. Follow Discord\'s Terms of Service.\n6. Staff decisions are final; appeal politely in DMs.',
  gaming: '1. Respect other players, win or lose.\n2. No cheating, exploits or selling accounts.\n3. No spam or unsolicited invites.\n4. Keep voice chat friendly; no ear-rape soundboards.\n5. Spoilers go in spoiler tags.\n6. Follow Discord\'s Terms of Service.',
  study: '1. Stay on topic in study channels.\n2. No sharing exam answers or cheating help.\n3. Respect quiet hours in focus rooms.\n4. Ask clear questions and say what you tried.\n5. Be patient and kind with beginners.\n6. Follow Discord\'s Terms of Service.',
  creative: '1. Credit original creators; no art theft or tracing without credit.\n2. Give constructive, kind feedback.\n3. Mark sensitive work with spoiler tags.\n4. No unsolicited commission ads.\n5. Respect everyone\'s style and level.\n6. Follow Discord\'s Terms of Service.',
};
const cfgOf = (s: Deps['store'], gid: string) => s.get<OnboardCfg>('cfg:onboard', gid);
const pk = (gid: string, uid: string) => `${gid}:${uid}`;
const progOf = (s: Deps['store'], gid: string, uid: string, joined = Date.now()): Prog => s.get<Prog>('onbd', pk(gid, uid)) ?? { joined, steps: {} };
/** Verification is a required step only when a verification gate with a verified role is on. */
export const needsVerify = (s: Deps['store'], gid: string) => { const v = s.get<{ off?: boolean; role?: string }>('cfg:verify', gid); return !!v && !v.off && !!v.role; };
/** Records a finished step (once) and completes onboarding when every required step is done. Returns true at the moment it completes. */
export function mark(s: Deps['store'], gid: string, uid: string, step: Step, now = Date.now(), joined?: number): boolean {
  if (!cfgOf(s, gid)) return false;
  const p = progOf(s, gid, uid, joined ?? now); p.steps[step] ??= now;
  const just = !p.done && !!p.steps.rules && (!needsVerify(s, gid) || !!p.steps.verified); if (just) p.done = now;
  s.set('onbd', pk(gid, uid), p); return just;
}
/** Counts for the drop-off view. Only members seen since tracking began are included. */
export function funnel(all: Prog[], needV: boolean) {
  const n = (f: (p: Prog) => unknown) => all.filter(f).length, total = all.length, done = n((p) => p.done);
  return { total, rules: n((p) => p.steps.rules), interests: n((p) => p.steps.interests), verified: needV ? n((p) => p.steps.verified) : null, done, pending: total - done, rate: total ? Math.round((done / total) * 100) : 0 };
}
const gLink = (gid: string, ch: string) => `https://discord.com/channels/${gid}/${ch}`;
function progressCard(g: Guild, cfg: OnboardCfg, p: Prog, needV: boolean) {
  const rows: [string, boolean, boolean][] = [['Accept the rules', !!p.steps.rules, true], ...(cfg.interests.length ? [['Pick your interests (optional)', !!p.steps.interests, false] as [string, boolean, boolean]] : []), ...(needV ? [['Verify', !!p.steps.verified, true] as [string, boolean, boolean]] : [])];
  const required = rows.filter((r) => r[2]), got = required.filter((r) => r[1]).length;
  const links = Object.entries(cfg.guide ?? {}).filter(([, id]) => g.channels.cache.has(id)).slice(0, 5).map(([k, id]) => new ButtonBuilder().setLabel((GUIDE[k] ?? k).slice(0, 80)).setStyle(ButtonStyle.Link).setURL(gLink(g.id, id)));
  const act = [...(!p.steps.rules ? [new ButtonBuilder().setCustomId('onboarding:accept').setEmoji('✅').setLabel('I accept the rules').setStyle(ButtonStyle.Success)] : []), ...(cfg.interests.length ? [new ButtonBuilder().setCustomId('onboarding:pick').setEmoji('🎯').setLabel('Pick interests').setStyle(ButtonStyle.Secondary)] : [])];
  const controls = [...(act.length && !p.done ? [new ActionRowBuilder<ButtonBuilder>().addComponents(...act)] : []), ...(links.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(...links)] : [])];
  return panel({
    title: p.done ? '🎉 You are all set' : '🧭 Your onboarding', badge: `-# ${p.done ? 'Every required step is done' : `Progress **${got}/${required.length}** required steps`}`, accent: p.done ? COLOR.success : COLOR.brand,
    thumbUrl: g.iconURL?.({ size: 256 }) ?? undefined, thumbnail: !!g.iconURL?.(), body: [rows.map(([l, ok, req]) => `${ok ? '✅' : req ? '⬜' : '▫️'} ${l}`).join('\n'), ...(p.done ? ['Welcome aboard! Here is where to go next.'] : [])],
    controls, ephemeral: true, footer: sig(g.name.slice(0, 60)),
  });
}

/** Roles a member may get from onboarding: present, not dangerous, and below the bot. Pure enough to test. */
export function usable(g: Pick<Guild, 'roles' | 'members'>, ids: string[]): Role[] {
  const top = g.members.me?.roles.highest.position ?? 0;
  return ids.map((id) => g.roles.cache.get(id)).filter((r): r is Role => !!r && !r.managed && !isDangerous(r) && r.position < top);
}
const rulesCard = (cfg: OnboardCfg, g: Guild) => panel({
  title: `👋 Welcome to ${g.name}`.slice(0, 200), accent: COLOR.brand, thumbUrl: g.iconURL?.({ size: 256 }) ?? undefined, thumbnail: !!g.iconURL?.(), dividers: true,
  body: [`**Server rules**\n${cfg.rules}`.slice(0, 3200), `**How to join in**\nRead the rules, then press **I accept**.${cfg.interests.length ? ' You can then pick what you are interested in.' : ''}`],
  controls: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('onboarding:accept').setEmoji('✅').setLabel('I accept the rules').setStyle(ButtonStyle.Success),
    ...(cfg.interests.length ? [new ButtonBuilder().setCustomId('onboarding:pick').setEmoji('🎯').setLabel('Pick interests').setStyle(ButtonStyle.Secondary)] : []))],
  footer: sig('Onboarding'),
});
const interestMenu = (g: Guild, cfg: OnboardCfg, have: Set<string>) => {
  const roles = usable(g, cfg.interests); if (!roles.length) return null;
  return { content: 'Pick everything you are interested in. Unselect to remove.', flags: MessageFlags.Ephemeral as const,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('onboarding:int').setPlaceholder('Your interests').setMinValues(0).setMaxValues(roles.length)
      .addOptions(roles.map((r) => ({ label: r.name.slice(0, 100), value: r.id, default: have.has(r.id) }))))] };
};

export const H: Record<string, Handler> = {
  async 'onboard.setup'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
    const rules = String(c.a.rules ?? '').trim().replace(/\s*\|\s*/g, '\n') || TEMPLATES[String(c.a.template ?? 'community')] || TEMPLATES.community;
    const starter = roleIdsIn(String(c.a.starter_roles ?? '')).slice(0, 10), interests = roleIdsIn(String(c.a.interests ?? '')).slice(0, 25);
    for (const id of [...starter, ...interests]) {
      const r = c.guild.roles.cache.get(id); if (!r) return `⛔ Role ${id} not found.`;
      const e = checkRole(c.guild, c.actor, r) ?? (isDangerous(r) ? 'it has dangerous permissions, so it cannot be handed out automatically' : null); if (e) return `⛔ ${r.name}: ${e}.`;
    }
    const cfg: OnboardCfg = { channel: ch.id, rules: rules.slice(0, 3000), starter, interests, accepted: cfgOf(c.store, c.guild.id)?.accepted ?? 0 };
    c.store.set('cfg:onboard', c.guild.id, cfg);
    const m = await ch.send(rulesCard(cfg, c.guild)).catch(() => null); if (!m) return 'I could not post in that channel.';
    return `✅ Onboarding posted in <#${ch.id}> · ${starter.length} starter role(s) · ${interests.length} interest role(s).`;
  },
  async 'onboard.continue'(c) {
    const cfg = cfgOf(c.store, c.guild.id); if (!cfg) return eph('Onboarding is not set up in this server.');
    const v = c.store.get<{ role?: string }>('cfg:verify', c.guild.id); if (needsVerify(c.store, c.guild.id) && v?.role && c.actor.roles.cache.has(v.role)) mark(c.store, c.guild.id, c.actor.id, 'verified', Date.now(), c.actor.joinedTimestamp ?? undefined);
    return progressCard(c.guild, cfg, progOf(c.store, c.guild.id, c.actor.id, c.actor.joinedTimestamp ?? undefined), needsVerify(c.store, c.guild.id));
  },
  async 'onboard.guide'(c) {
    const cfg = cfgOf(c.store, c.guild.id); if (!cfg) return 'Run `/onboard setup` first.'; cfg.guide ??= {};
    for (const k of Object.keys(GUIDE)) { const ch = c.a[k]; if (ch) { if (!c.guild.channels.cache.has(ch.id)) return `⛔ ${k}: that channel is not in this server.`; cfg.guide[k] = ch.id; } }
    c.store.set('cfg:onboard', c.guild.id, cfg); return `✅ Getting-started links: ${Object.entries(cfg.guide).map(([k, id]) => `${GUIDE[k] ?? k} → <#${id}>`).join(' · ') || 'none yet'}.`;
  },
  async 'onboard.stats'(c) {
    if (!cfgOf(c.store, c.guild.id)) return eph('Onboarding is not set up in this server.');
    const f = funnel(c.store.entries<Prog>('onbd', `${c.guild.id}:`).map(([, v]) => v), needsVerify(c.store, c.guild.id));
    return eph(`📈 **Onboarding** (members seen since tracking began)\nJoined: **${f.total}** · Completed: **${f.done}** (${f.rate}%) · Still pending: **${f.pending}**\nAccepted rules: **${f.rules}** · Picked interests: **${f.interests}**${f.verified === null ? '' : ` · Verified: **${f.verified}**`}`);
  },
  async 'onboard.status'(c) {
    const cfg = cfgOf(c.store, c.guild.id); if (!cfg) return 'Onboarding is not set up. Run `/onboard setup`.';
    return eph(`📋 Onboarding in <#${cfg.channel}> · accepted by **${cfg.accepted}** member(s)\nStarter roles: ${cfg.starter.map((r) => `<@&${r}>`).join(' ') || 'none'}\nInterests: ${cfg.interests.map((r) => `<@&${r}>`).join(' ') || 'none'}`);
  },
};

export const component: Module['component'] = async (i, d) => {
  const kind = i.customId.split(':')[1], cfg = cfgOf(d.store, i.guildId); if (!cfg) return void i.reply(eph('Onboarding is not set up here anymore.'));
  const have = new Set<string>(i.member.roles.cache.keys());
  if (kind === 'accept') {
    const give = usable(i.guild, cfg.starter).filter((r) => !have.has(r.id)), first = !d.store.get('onboarded', `${i.guildId}:${i.user.id}`);
    if (give.length) await i.member.roles.add(give, 'accepted the rules (onboarding)').catch(() => {});
    if (first) { d.store.set('onboarded', `${i.guildId}:${i.user.id}`, Date.now()); cfg.accepted++; d.store.set('cfg:onboard', i.guildId, cfg); void track(d, i.guildId, i.user.id, 'onboard');
      audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'onboard.accept', phase: 'ok', detail: `${give.length} starter role(s)` }); }
    const menu = interestMenu(i.guild, cfg, have), fin = mark(d.store, i.guildId, i.user.id, 'rules', Date.now(), i.member.joinedTimestamp ?? undefined) ? '🎉 Onboarding complete! ' : '';
    return void i.reply(menu ? { ...menu, content: `${fin}✅ Thanks for accepting the rules${give.length ? ` — you got ${give.map((r) => r.name).join(', ')}` : ''}.\n${menu.content}` } : eph(`${fin}✅ Thanks for accepting the rules${give.length ? ` — you got ${give.map((r) => r.name).join(', ')}` : ''}. Enjoy the server!`));
  }
  if (kind === 'pick') { const menu = interestMenu(i.guild, cfg, have); return void i.reply(menu ?? eph('There are no interest roles to pick.')); }
  if (kind === 'int') {
    const roles = usable(i.guild, cfg.interests), want = new Set<string>(i.values);
    const add = roles.filter((r) => want.has(r.id) && !have.has(r.id)), rm = roles.filter((r) => !want.has(r.id) && have.has(r.id));
    if (add.length) await i.member.roles.add(add, 'onboarding interests').catch(() => {});
    if (rm.length) await i.member.roles.remove(rm, 'onboarding interests').catch(() => {});
    mark(d.store, i.guildId, i.user.id, 'interests', Date.now(), i.member.joinedTimestamp ?? undefined);
    return void i.update({ content: `✅ Saved. ${add.length ? `Added ${add.map((r) => r.name).join(', ')}. ` : ''}${rm.length ? `Removed ${rm.map((r) => r.name).join(', ')}.` : ''}`.trim(), components: [] });
  }
};

/** A new member gets a progress record right away, so onboarding can be resumed and drop-off counted. */
export const hook: Module['hook'] = (d) => {
  d.client.on('guildMemberAdd', (m) => { if (m.user.bot || !cfgOf(d.store, m.guild.id) || d.store.get('onbd', pk(m.guild.id, m.id))) return; d.store.set('onbd', pk(m.guild.id, m.id), { joined: Date.now(), steps: {} } satisfies Prog); });
};
