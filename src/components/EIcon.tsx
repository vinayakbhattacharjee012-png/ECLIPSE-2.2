/** Eclipse icon (the same artwork as the Discord custom emojis), shown at text size so it lines up with the words beside it. */
export const EIcon = ({ n, size = 20 }: { n: 'ban' | 'kick' | 'shield' | 'lock' | 'warning' | 'info' | 'settings' | 'logs' | 'database' | 'archive' | 'muted_mic' | 'denied' | 'approved' | 'timeout' | 'no_entry' | 'sword' | 'gavel' | 'bot' | 'member_shield'; size?: number }) => (
  <img src={`/emoji/ec_${n}.png`} alt="" width={size} height={size} className="inline-block align-[-4px]" />
);
