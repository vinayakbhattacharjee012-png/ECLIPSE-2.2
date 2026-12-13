import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';

/** Clamp a requested page to [0, pages-1] for `n` items shown `per` page. */
export function pageOf(n: number, per: number, want: unknown) {
  const pages = Math.max(1, Math.ceil(n / per)), page = Math.min(pages - 1, Math.max(0, Math.trunc(Number(want)) || 0));
  return { page, pages, start: page * per };
}

/** ◀ / "2 of 5" / ▶ row. Buttons carry `${id}:${page}`, so the click handler just reads the last part. Null when one page. */
export function pager(id: string, page: number, pages: number): ActionRowBuilder<ButtonBuilder> | null {
  if (pages <= 1) return null;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${id}:${page - 1}`).setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(`${id}:at`).setLabel(`${page + 1} of ${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`${id}:${page + 1}`).setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1));
}

/** Back / Home row for panels with sub-screens. Pass the customId each button should send; omit one to leave it out. */
export function navRow(o: { back?: string; home?: string }): ActionRowBuilder<ButtonBuilder> | null {
  const b: ButtonBuilder[] = [];
  if (o.back) b.push(new ButtonBuilder().setCustomId(o.back).setLabel('Back').setEmoji('↩️').setStyle(ButtonStyle.Secondary));
  if (o.home) b.push(new ButtonBuilder().setCustomId(o.home).setLabel('Home').setEmoji('🏠').setStyle(ButtonStyle.Secondary));
  return b.length ? new ActionRowBuilder<ButtonBuilder>().addComponents(...b) : null;
}

/** For public panels: only `ownerId` may press the controls. Answers anyone else privately and returns false. */
export async function onlyFor(i: any, ownerId: string): Promise<boolean> {
  if (i.user.id === ownerId) return true;
  await i.reply({ content: `⛔ These controls belong to <@${ownerId}>. Run the command yourself to get your own panel.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => {});
  return false;
}
