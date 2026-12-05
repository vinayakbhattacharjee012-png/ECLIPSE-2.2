// Message snipe: keeps the messages a server has opted into, so deleted ones can be shown again.
// Discord does not keep deleted messages, so only what the bot saw after it was switched on can be shown.
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Message, type PartialMessage } from 'discord.js';
import { edit, panel, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';

export interface SnipeCfg { on: boolean; keep: number }
export interface SnipeRec { id: string; ch: string; uid: string; name: string; content: string; files: string[]; ts: number; del?: number }
export const MAX_KEEP = 200;
const cfgOf = (s: Deps['store'], gid: string): SnipeCfg => ({ on: false, keep: 50, ...(s.get<SnipeCfg>('cfg:snipe', gid) ?? {}) });
const chKey = (gid: string, ch: string) => `${gid}:${ch}`;
const recsOf = (s: Deps['store'], gid: string, ch: string) => s.get<SnipeRec[]>('snipe', chKey(gid, ch)) ?? [];
const when = (ms: number) => `<t:${Math.floor(ms / 1000)}:f> · <t:${Math.floor(ms / 1000)}:R>`;

/** Deleted records in a channel, newest first, optionally only one author's. */
export function deleted(recs: SnipeRec[], uid?: string) {
  return recs.filter((r) => r.del && (!uid || r.uid === uid)).sort((a, b) => (b.del ?? 0) - (a.del ?? 0));
}

function show(list: SnipeRec[], pos: number, total: number, ch: string, uid: string | undefined, amount: number) {
  const r = list[pos];
  const nav = (p: number, label: string, emoji: string, disabled: boolean) => new ButtonBuilder().setCustomId(`snipe:pg:${ch}:${p}:${uid ?? '-'}:${amount}`).setLabel(label).setEmoji(emoji).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  return panel({ title: `🗑️ Deleted message ${pos + 1} of ${total}`, accent: COLOR.danger, ephemeral: true,
    body: [`👤 **Author** · <@${r.uid}> (${r.name})\n📍 **Channel** · <#${r.ch}>\n🕒 **Deleted** · ${when(r.del!)}\n🕰️ **Sent** · <t:${Math.floor(r.ts / 1000)}:R>`,
      `**📝 Content**\n${r.content ? r.content.slice(0, 1500) : '_No text was captured (the message had none, or it was not text)._'}`,
      r.files.length ? `📎 **Attachments** · ${r.files.slice(0, 10).join(', ')}` : '📎 **Attachments** · none',
      `-# Only messages seen after snipe was switched on can appear. Who deleted it is not recorded.`],
    controls: [new ActionRowBuilder<ButtonBuilder>().addComponents(nav(pos - 1, 'Previous', '◀️', pos <= 0), nav(pos + 1, 'Next', '▶️', pos >= total - 1))] });
}

export const H: Record<string, Handler> = {
  async snipe(c: HCtx) {
    const action = String(c.a.action ?? 'show'), gid = c.guild.id, ch = c.channel!.id;
    if (action === 'on' || action === 'off') {
      const cfg = cfgOf(c.store, gid); cfg.on = action === 'on'; if (c.a.keep) cfg.keep = Math.min(MAX_KEEP, Math.max(5, Number(c.a.keep)));
      c.store.set('cfg:snipe', gid, cfg);
      return cfg.on ? `${STATUS.on} Sniping is **on**. Up to **${cfg.keep}** messages per channel are kept.` : `${STATUS.off} Sniping is **off**. Existing records are kept until cleared.`;
    }
    if (action === 'stats') {
      const cfg = cfgOf(c.store, gid), all = c.store.entries<SnipeRec[]>('snipe', `${gid}:`);
      const kept = all.reduce((n, [, l]) => n + l.length, 0), gone = all.reduce((n, [, l]) => n + deleted(l).length, 0);
      return panel({ title: 'Snipe statistics', badge: cfg.on ? STATUS.on : STATUS.off, accent: COLOR.brand, ephemeral: true,
        body: [`• **Messages kept** · ${kept}\n• **Deleted messages captured** · ${gone}\n• **Channels with history** · ${all.length}\n• **Keep per channel** · ${cfg.keep}`] });
    }
    if (action === 'clear') {
      if (!(await c.confirm(`Clear the snipe history of <#${ch}>? This cannot be undone.`))) return;
      c.store.del('snipe', chKey(gid, ch)); return '🗑️ Snipe history cleared for this channel.';
    }
    const cfg = cfgOf(c.store, gid);
    const list = deleted(recsOf(c.store, gid, ch), c.a.user?.id);
    if (!list.length) return panel({ title: '🗑️ Nothing to snipe', accent: COLOR.neutral, ephemeral: true,
      body: [cfg.on ? 'No deleted messages have been captured in this channel yet.' : 'Sniping is **off** in this server. Turn it on with `/snipe action:on`.'] });
    const amount = Math.min(10, Math.max(1, Number(c.a.amount ?? 10)));
    return show(list.slice(0, amount), 0, Math.min(amount, list.length), ch, c.a.user?.id, amount);
  },
};

/** Keep a message the server opted into, bounded by its retention limit. */
export function capture(d: Pick<Deps, 'store'>, m: Message) {
  const cfg = cfgOf(d.store, m.guildId!); if (!cfg.on || m.author.bot) return;
  const k = chKey(m.guildId!, m.channelId), list = recsOf(d.store, m.guildId!, m.channelId);
  list.push({ id: m.id, ch: m.channelId, uid: m.author.id, name: m.author.username, content: m.content.slice(0, 2000), files: [...m.attachments.values()].map((a) => a.name ?? 'file'), ts: m.createdTimestamp });
  d.store.set('snipe', k, list.slice(-cfg.keep));
}
/** Mark captured messages as deleted now. Messages the bot never captured are left alone. */
export function markDeleted(d: Pick<Deps, 'store'>, gid: string, ch: string, ids: string[]) {
  const list = recsOf(d.store, gid, ch), now = Date.now(); let hit = false;
  for (const r of list) if (!r.del && ids.includes(r.id)) { r.del = now; hit = true; }
  if (hit) d.store.set('snipe', chKey(gid, ch), list);
}

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', (m) => { if (m.inGuild()) capture(d, m); });
  d.client.on('messageDelete', (m: Message | PartialMessage) => { if (m.guildId) markDeleted(d, m.guildId, m.channelId, [m.id]); });
  d.client.on('messageDeleteBulk', (msgs, ch) => { const g = (ch as any).guildId as string | undefined; if (g) markDeleted(d, g, ch.id, [...msgs.keys()]); });
};

export const component: Module['component'] = async (i, d) => {
  const [, , ch, p, uid, amount] = i.customId.split(':');
  const list = deleted(recsOf(d.store, i.guildId, ch), uid && uid !== '-' ? uid : undefined);
  const n = Math.min(Number(amount) || 10, list.length), pos = Math.min(Math.max(0, Number(p)), Math.max(0, n - 1));
  if (!n) return void i.update(edit(panel({ title: '🗑️ Nothing to snipe', accent: COLOR.neutral, ephemeral: true, body: ['The history changed. Run `/snipe` again.'] })));
  return void i.update(edit(show(list.slice(0, n), pos, n, ch, uid && uid !== '-' ? uid : undefined, n)));
};
