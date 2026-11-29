import type { Store } from '../../storage/store.ts';

export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];
export const PRIORITY_ICON: Record<Priority, string> = { low: '🟢', normal: '🔵', high: '🟠', urgent: '🔴' };
export const PRIORITY_COLOR: Record<Priority, number> = { low: 0x57f287, normal: 0x5865f2, high: 0xfaa61a, urgent: 0xed4245 };

/** A ticket type = one button/option on the panel. `category` is WHERE its channels are created; `roles` are who handles it. */
export interface TicketType { id: string; label: string; emoji?: string; description: string; category?: string; roles: string[]; reasons: string[]; welcome?: string; priority: Priority }
export interface TicketCfg { types: Record<string, TicketType>; log?: string; transcripts?: string; maxOpen: number; closeReason: boolean; dmTranscript: boolean; namePattern: string }
export interface Ticket { gid: string; owner: string; type: string; number: number; reason: string; details: string; priority: Priority; created: number; claimed?: string; msg?: string; shot?: string }

export const MAX_TYPES = 25, MAX_BUTTON_TYPES = 10;
export const freshCfg = (): TicketCfg => ({ types: {}, maxOpen: 1, closeReason: false, dmTranscript: true, namePattern: '{type}-{number}' });
export const cfgOf = (s: Store, gid: string): TicketCfg => ({ ...freshCfg(), ...(s.get<TicketCfg>('cfg:tickets', gid) ?? {}) });
export const saveCfg = (s: Store, gid: string, c: TicketCfg) => s.set('cfg:tickets', gid, c);
export const nextNumber = (s: Store, gid: string) => s.upd<{ n: number }>('ticketCtr', gid, () => ({ n: 0 }), (v) => { v.n++; }).n;
export const openCount = (s: Store, gid: string, uid: string) => s.entries<Ticket>('ticket').filter(([, t]) => t.gid === gid && t.owner === uid).length;

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
/** Reasons are separated by `|` or new lines. At most 10 (a modal select shows them), 80 chars each. */
export const parseReasons = (raw: unknown): string[] => [...new Set(String(raw ?? '').split(/[|\n]/).map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 10);
export const isPriority = (p: unknown): p is Priority => PRIORITIES.includes(p as Priority);

const EMOJI = /^(\p{Extended_Pictographic}️?|<a?:\w{2,32}:\d{15,22}>)$/u;
/** Returns an error message, or null when the type is safe to put on a panel. */
export function validateType(t: TicketType): string | null {
  if (!t.id) return 'Type id must contain letters or numbers.';
  if (!t.label || t.label.length > 80) return 'Label must be 1-80 characters.';
  if (t.description.length > 100) return 'Description can be at most 100 characters.';
  if (t.emoji && !EMOJI.test(t.emoji)) return 'Emoji must be a single emoji (unicode or a custom emoji).';
  if ((t.welcome ?? '').length > 500) return 'Welcome message can be at most 500 characters.';
  if (!isPriority(t.priority)) return `Priority must be one of: ${PRIORITIES.join(', ')}.`;
  return null;
}

/** `{type}-{number}` style channel names. Always lowercase, channel-safe, ≤ 90 chars. */
export function ticketName(pattern: string, typeId: string, n: number, user: string): string {
  const raw = pattern.replaceAll('{type}', typeId).replaceAll('{number}', String(n).padStart(4, '0')).replaceAll('{user}', user);
  return sanitizeName(raw) || `ticket-${String(n).padStart(4, '0')}`;
}
export const sanitizeName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
export const validPattern = (p: string) => p.length > 0 && p.length <= 40 && p.includes('{number}'); // {number} keeps names unique

/** Staff = Manage Messages, or holds one of the ticket type's handler roles. */
export const isStaff = (memberRoleIds: string[], type: Pick<TicketType, 'roles'> | undefined, hasManageMessages: boolean) => hasManageMessages || !!type?.roles.some((r) => memberRoleIds.includes(r));

export interface Line { ts: string; author: string; content: string; attachments: string[] }
export function formatTranscript(header: string[], lines: Line[]): string {
  const body = lines.map((l) => `[${l.ts}] ${l.author}: ${l.content}${l.attachments.length ? ' ' + l.attachments.join(' ') : ''}`);
  return [...header, '-'.repeat(48), ...(body.length ? body : ['(no messages)'])].join('\n');
}

export const PRESETS: Omit<TicketType, 'category' | 'roles'>[] = [
  { id: 'support', label: 'Support', emoji: '🛠️', description: 'Get help from the team', reasons: ['General question', 'Account or access help', 'Something is broken'], priority: 'normal' },
  { id: 'report', label: 'Report', emoji: '🚩', description: 'Report a member, message or bug', reasons: ['Report a member', 'Report a message', 'Report a bug'], priority: 'high' },
  { id: 'appeal', label: 'Appeal', emoji: '⚖️', description: 'Appeal a ban, mute or warning', reasons: ['Ban appeal', 'Mute appeal', 'Warning appeal'], priority: 'normal' },
  { id: 'partnership', label: 'Partnership', emoji: '🤝', description: 'Partner or collaborate with us', reasons: ['Server partnership', 'Collaboration', 'Sponsorship'], priority: 'low' },
];
