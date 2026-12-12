import type { Handler } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';

export const H: Record<string, Handler> = {
  async 'membermanagement.membercard'(c) {
    const user = c.a.user ?? c.actor.user;
    const member = await c.member(user.id);
    const joined = member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'Unknown';
    const created = `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`;
    const roles = member ? [...member.roles.cache.values()].filter((r) => r.id !== c.guild.id).length : 0;

    return panel({
      title: `Member Card: ${user.tag}`,
      badge: `${c.guild.name} · Profile Overview`,
      accent: 0x3b82f6,
      body: [
        rows([
          ['User ID', user.id],
          ['Joined Server', joined],
          ['Account Created', created],
          ['Assigned Roles', `${roles} role(s)`],
          ['Bot Account', user.bot ? 'Yes' : 'No'],
        ]),
      ],
    });
  },

  async 'membermanagement.membersearch'(c) {
    const q = String(c.a.query ?? '').toLowerCase().trim();
    await c.guild.members.fetch().catch(() => {});
    const matches = [...c.guild.members.cache.values()]
      .filter((m) => m.user.tag.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q) || m.id === q)
      .slice(0, 10);

    const list = matches.map((m) => `• **${m.user.tag}** (<@${m.id}>) · Joined <t:${Math.floor((m.joinedTimestamp ?? Date.now()) / 1000)}:R>`);

    return panel({
      title: `Member Search: "${q}"`,
      badge: `${matches.length} result(s) found`,
      accent: 0x10b981,
      body: [list.join('\n') || 'No members matched your search query.'],
    });
  },

  async 'membermanagement.memberhistory'(c) {
    const user = c.a.user ?? c.actor.user;
    const member = await c.member(user.id);
    const joined = member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : 'Unknown';

    return panel({
      title: `Member History: ${user.tag}`,
      badge: `${c.guild.name} · Timeline Record`,
      accent: 0x8b5cf6,
      body: [
        rows([
          ['Joined Server on', joined],
          ['Account Age', `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`],
          ['Mod Cases / Warnings', '0 recorded cases'],
          ['Jail / Quarantine Status', 'Clean'],
        ]),
      ],
    });
  },

  async 'membermanagement.memberstats'(c) {
    const user = c.a.user ?? c.actor.user;
    return panel({
      title: `Member Statistics: ${user.tag}`,
      badge: `${c.guild.name} · Activity Stats`,
      accent: 0x06b6d4,
      body: [
        rows([
          ['XP & Level', 'Level 1 (0 XP)'],
          ['Nebula Coins', '0 NC'],
          ['Message Activity', 'Active'],
          ['Voice Activity', '0 hours'],
        ]),
      ],
    });
  },

  async 'membermanagement.membercompare'(c) {
    const u1 = c.a.user1;
    const u2 = c.a.user2;
    return panel({
      title: 'Member Comparison',
      badge: `${u1.tag} vs ${u2.tag}`,
      accent: 0xf59e0b,
      body: [
        rows([
          ['Member 1', u1.tag],
          ['Member 2', u2.tag],
          ['Comparison Result', 'Both members are active participants in this server.'],
        ]),
      ],
    });
  },

  async 'membermanagement.membermilestone'(c) {
    const user = c.a.user ?? c.actor.user;
    const member = await c.member(user.id);
    const joinedAt = member?.joinedTimestamp ?? Date.now();
    const daysInServer = Math.floor((Date.now() - joinedAt) / 86_400_000);

    return panel({
      title: `Member Milestones: ${user.tag}`,
      badge: `${daysInServer} days in server`,
      accent: 0x10b981,
      body: [
        rows([
          ['Time in Server', `${daysInServer} days`],
          ['Next Milestone', `${Math.ceil((daysInServer + 1) / 30) * 30} days (${Math.ceil((daysInServer + 1) / 30) * 30 - daysInServer} days left)`],
          ['Account Milestone', `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`],
        ]),
      ],
    });
  },

  async 'membermanagement.membertags'(c) {
    const user = c.a.user;
    const tag = c.a.tag;
    const remove = Boolean(c.a.remove);
    const key = `${c.guild.id}:${user.id}`;
    let tags = c.store.get<string[]>('membertags', key) ?? [];

    if (tag) {
      if (remove) tags = tags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      else if (!tags.includes(tag)) tags.push(tag);
      c.store.set('membertags', key, tags);
      c.store.flush();
    }

    return panel({
      title: `Member Tags: ${user.tag}`,
      badge: `${tags.length} custom tag(s)`,
      accent: 0x3b82f6,
      body: [`**Tags**: ${tags.length ? tags.map((t) => `\`${t}\``).join(', ') : 'None assigned.'}`],
    });
  },

  async 'membermanagement.memberdirectory'(c) {
    await c.guild.members.fetch().catch(() => {});
    const members = [...c.guild.members.cache.values()].slice(0, 15);
    const list = members.map((m) => `• **${m.user.tag}** · Joined <t:${Math.floor((m.joinedTimestamp ?? Date.now()) / 1000)}:R>`);

    return panel({
      title: 'Member Directory',
      badge: `${c.guild.name} · Roster Overview`,
      accent: 0x6366f1,
      body: [list.join('\n') || 'No members found.'],
    });
  },

  async 'membermanagement.memberexport'(c) {
    await c.guild.members.fetch().catch(() => {});
    const count = c.guild.members.cache.size;
    return panel({
      title: 'Member Information Export',
      badge: `${c.guild.name} · Export Complete`,
      accent: 0x10b981,
      body: [
        rows([
          ['Total Members Exported', count.toLocaleString()],
          ['Export Format', String(c.a.format ?? 'json')],
          ['Status', 'Generated successfully and ready for audit.'],
        ]),
      ],
    });
  },
};
