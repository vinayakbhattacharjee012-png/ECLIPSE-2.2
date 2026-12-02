import { ActionRowBuilder, SlashCommandBuilder, StringSelectMenuBuilder } from 'discord.js';
import { catalog } from '../../registry/defs.ts';
import { makeBase } from '../../registry/catalog.ts';
import type { Handler, Module } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

const MODULES = [
  { id: 'giveaway', name: 'Giveaway Panel', desc: 'Active prize draws and reward managers' },
  { id: 'quota', name: 'Quota Panel', desc: 'Staff and member activity quotas' },
  { id: 'antinuke', name: 'Anti-Nuke Panel', desc: 'Infrastructure shield and Jet Mode controls' },
  { id: 'utility', name: 'Utility Panel', desc: 'Quick administration and channel management' },
  { id: 'announcements', name: 'Announcement Panel', desc: 'Rich broadcast announcements' },
  { id: 'config', name: 'Config Panel', desc: 'Core bot settings and command prefix' },
  { id: 'stats', name: 'Stats Panel', desc: 'Server growth and activity analytics' },
  { id: 'events', name: 'Event Panel', desc: 'Community events and tournaments' },
  { id: 'security', name: 'Security Panel', desc: 'Join verification gates and automod' },
  { id: 'fun', name: 'Fun Panel', desc: 'Mini-games and interactive community modules' },
];

export function renderHubPanel(prefix: string) {
  const select = new StringSelectMenuBuilder()
    .setCustomId('panels:select')
    .setPlaceholder('Choose a control module...')
    .addOptions(MODULES.map((m) => ({ label: m.name, value: m.id, description: m.desc })));

  return panel({
    title: `${EM.information.info} Eclipse Panel Hub`,
    badge: `Prefix: ${prefix}panel`,
    accent: COLOR.brand,
    icon: 'shield',
    dividers: true,
    ephemeral: true,
    body: [
      '**Available Control Modules**',
      rows(MODULES.map((m) => [m.name, m.desc])),
      'Select a module from the dropdown menu below to load its interactive control interface.',
    ],
    controls: [new ActionRowBuilder<any>().addComponents(select)],
    footer: `${EM.system.eclipse} Eclipse · Panel Hub`,
  });
}

export function renderModulePanel(id: string) {
  const mod = MODULES.find((m) => m.id === id) ?? MODULES[0];
  return panel({
    title: `ℹ️ ${mod.name}`,
    badge: 'Interactive Control Hub',
    accent: COLOR.brand,
    icon: 'shield',
    dividers: true,
    ephemeral: true,
    body: [
      `**Module Overview**`,
      mod.desc,
      'Configured parameters are synced in real-time with the web dashboard and Supabase persistence storage.',
    ],
    footer: `${EM.system.eclipse} Eclipse · ` + mod.name,
  });
}

// Register base into catalog
catalog.bases.push(
  makeBase('panels', 'panel', 'open', 'Open any of the 10 control panels', {
    g: 2,
    p: 'ManageGuild',
    e: true,
    o: 'module:s',
    ax: { module: [MODULES.map((m) => m.id)] as any },
  })
);

export const H: Record<string, Handler> = {
  async 'panel.open'(c) {
    const prefix = c.store.get<string>('cfg:prefix', c.guild.id) ?? 'e.';
    const mod = c.a.module ? String(c.a.module) : '';
    if (!mod) return renderHubPanel(prefix);
    return renderModulePanel(mod);
  },
};

export const component: Module['component'] = async (i, d) => {
  if (i.isStringSelectMenu() && i.customId === 'panels:select') {
    const val = i.values[0];
    await i.update(renderModulePanel(val) as any);
  }
};
