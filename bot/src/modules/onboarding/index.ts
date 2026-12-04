// Onboarding: new members read the rules, press Accept, get the starter roles, then pick their interests.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, StringSelectMenuBuilder, type Guild, type Role } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig, brandFooter } from '../../ui/theme.ts';
import { roleIdsIn } from '../reactionrole/index.ts';
import { eph } from '../util.ts';

export interface OnboardCfg { channel: string; rules: string; starter: string[]; interests: string[]; accepted: number }
export const TEMPLATES: Record<string, string> = {
  community: '1. Be kind. No harassment, hate speech or personal attacks.\n2. No spam, ads or self-promotion without permission.\n3. Keep content safe for work.\n4. Use the right channels.\n5. Follow Discord\'s Terms of Service.\n6. Staff decisions are final; appeal politely in DMs.',
  gaming: '1. Respect other players, win or lose.\n2. No cheating, exploits or selling accounts.\n3. No spam or unsolicited invites.\n4. Keep voice chat friendly; no ear-rape soundboards.\n5. Spoilers go in spoiler tags.\n6. Follow Discord\'s Terms of Service.',
  study: '1. Stay on topic in study channels.\n2. No sharing exam answers or cheating help.\n3. Respect quiet hours in focus rooms.\n4. Ask clear questions and say what you tried.\n5. Be patient and kind with beginners.\n6. Follow Discord\'s Terms of Service.',
  creative: '1. Credit original creators; no art theft or tracing without credit.\n2. Give constructive, kind feedback.\n3. Mark sensitive work with spoiler tags.\n4. No unsolicited commission ads.\n5. Respect everyone\'s style and level.\n6. Follow Discord\'s Terms of Service.',
};
const cfgOf = (s: Deps['store'], gid: string) => s.get<OnboardCfg>('cfg:onboard', gid);

/** Roles a member may get from onboarding: present, not dangerous, and below the bot. Pure enough to test. */
export function usable(g: Pick<Guild, 'roles' | 'members'>, ids: string[]): Role[] {
  const top = g.members.me?.roles.highest.position ?? 0;
  return ids.map((id) => g.roles.cache.get(id)).filter((r): r is Role => !!r && !r.managed && !isDangerous(r) && r.position < top);
}
const rulesCard = (cfg: OnboardCfg, g: Guild) => ({
  embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle(`👋 Welcome to ${g.name}`.slice(0, 256)).setDescription(`**Server rules**\n${cfg.rules}`.slice(0, 4000))
    .addFields({ name: 'How to join in', value: `Read the rules, then press **I accept**.${cfg.interests.length ? ' You can then pick what you are interested in.' : ''}` }).setFooter(brandFooter('Onboarding'))],
  components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('onboarding:accept').setEmoji('✅').setLabel('I accept the rules').setStyle(ButtonStyle.Success),
    ...(cfg.interests.length ? [new ButtonBuilder().setCustomId('onboarding:pick').setEmoji('🎯').setLabel('Pick interests').setStyle(ButtonStyle.Secondary)] : []))],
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
    if (first) { d.store.set('onboarded', `${i.guildId}:${i.user.id}`, Date.now()); cfg.accepted++; d.store.set('cfg:onboard', i.guildId, cfg);
      audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'onboard.accept', phase: 'ok', detail: `${give.length} starter role(s)` }); }
    const menu = interestMenu(i.guild, cfg, have);
    return void i.reply(menu ? { ...menu, content: `✅ Thanks for accepting the rules${give.length ? ` — you got ${give.map((r) => r.name).join(', ')}` : ''}.\n${menu.content}` } : eph(`✅ Thanks for accepting the rules${give.length ? ` — you got ${give.map((r) => r.name).join(', ')}` : ''}. Enjoy the server!`));
  }
  if (kind === 'pick') { const menu = interestMenu(i.guild, cfg, have); return void i.reply(menu ?? eph('There are no interest roles to pick.')); }
  if (kind === 'int') {
    const roles = usable(i.guild, cfg.interests), want = new Set<string>(i.values);
    const add = roles.filter((r) => want.has(r.id) && !have.has(r.id)), rm = roles.filter((r) => !want.has(r.id) && have.has(r.id));
    if (add.length) await i.member.roles.add(add, 'onboarding interests').catch(() => {});
    if (rm.length) await i.member.roles.remove(rm, 'onboarding interests').catch(() => {});
    return void i.update({ content: `✅ Saved. ${add.length ? `Added ${add.map((r) => r.name).join(', ')}. ` : ''}${rm.length ? `Removed ${rm.map((r) => r.name).join(', ')}.` : ''}`.trim(), components: [] });
  }
};
