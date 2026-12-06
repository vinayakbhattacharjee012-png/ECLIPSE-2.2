// Turns loose input (slash options or dashboard JSON) into a valid giveaway, or an error message. One place, so every entry path obeys the same rules.
import { ACCENT_PRESETS } from '../../ui/theme.ts';
import { parseDurationStrict } from '../util.ts';
import { KINDS, LIMITS, blank, type Bonus, type Giveaway, type Kind, type Req } from './model.ts';

export function parseAccentColor(raw: unknown): number | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (s in ACCENT_PRESETS) return ACCENT_PRESETS[s];
  const hex = s.replace(/^#|^0x/, '');
  return /^[0-9a-f]{6}$/.test(hex) ? parseInt(hex, 16) : undefined;
}
export function validateImageUrl(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 300 || /[\s<>]/.test(s)) return undefined;
  try { const u = new URL(s); return u.protocol === 'https:' ? u.toString() : undefined; } catch { return undefined; }
}
export const DURATION_HELP = 'Use a duration with a unit, e.g. `30m`, `2h`, `1d 12h` or `1w` (10 seconds to 90 days).';

/** A moment in the future: `2h` from now, `2026-12-24 18:00` (UTC) or a Unix timestamp in seconds. */
export function parseWhen(raw: unknown, now = Date.now()): number | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d{9,11}$/.test(s)) return Number(s) * 1000;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
  if (iso) { const t = Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5]); return Number.isFinite(t) ? t : null; }
  const d = parseDurationStrict(s);
  return d ? now + d : null;
}

export interface GwInput {
  prize?: string; prizeType?: string; prizeValue?: string; kind?: string; winners?: number; durationMs?: number; startAt?: number;
  channelId?: string; announceCh?: string; host?: string; description?: string; imageUrl?: string; sponsor?: string; pingRole?: string;
  role?: string; excludedRole?: string; bypassRole?: string; minLevel?: number; minAgeDays?: number; minServerDays?: number; minCoins?: number; entryCost?: number;
  minInvites?: number; minMsgs?: number; minWeekMsgs?: number; activityMode?: string;
  bonusRole?: string; bonusN?: number; bonusInvites?: number; bonusMsgs?: number; bonusWeek?: number; verifiedBonus?: number;
  maxEntries?: number; claimHours?: number; claimCh?: string; claimReview?: boolean; revalidate?: boolean; showList?: string;
  accent?: unknown; footer?: string; button?: string; successMsg?: string; completionMsg?: string; dmWinner?: boolean;
  repeatEveryMs?: number; repeatCount?: number; milestoneMembers?: number;
  /** Dashboard builder can pass the rule lists directly. */
  reqs?: Req[]; activityReqs?: Req[]; bonuses?: Bonus[]; bypassRoles?: string[];
}

const num = (v: unknown, lo: number, hi: number): number | undefined | 'bad' => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : 'bad';
};
const text = (v: unknown, max: number): string | undefined => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : undefined; };
export type Built = { error: string } | { g: Giveaway };

const checkReq = (r: Req): string | null => {
  if (!r || typeof r !== 'object') return 'Bad requirement.';
  if ('n' in r && !(Number.isFinite(r.n) && r.n >= 0 && r.n <= 10_000_000)) return 'Requirement numbers must be between 0 and 10,000,000.';
  if ((r.t === 'role' || r.t === 'no_role') && !/^\d{15,22}$/.test(r.role)) return 'Requirement role is invalid.';
  if (r.t === 'role_any' && (!Array.isArray(r.roles) || !r.roles.length || r.roles.length > 10 || r.roles.some((x) => !/^\d{15,22}$/.test(x)))) return 'Pick 1 to 10 roles.';
  return null;
};
const checkBonus = (b: Bonus): string | null => {
  if (!b || typeof b !== 'object') return 'Bad bonus.';
  if (b.t === 'role' && (!/^\d{15,22}$/.test(b.role) || !(b.n >= 1 && b.n <= 10))) return 'A role bonus needs a role and 1 to 10 extra entries.';
  if (b.t === 'verified' && !(b.n >= 1 && b.n <= 10)) return 'The verified bonus must be 1 to 10 entries.';
  if ((b.t === 'invites' || b.t === 'msgs' || b.t === 'week') && !(b.per >= 1 && b.per <= 10_000_000)) return 'Bonus blocks must be at least 1.';
  if (b.t === 'event' && !(b.n >= 1 && b.n <= 10 && b.to > b.from)) return 'An event bonus needs 1 to 10 entries and an end after its start.';
  return null;
};

/** Build a draft from input. `ctx.memberCount` lets milestone giveaways check their target. Never touches the store. */
export function build(i: GwInput, ctx: { id: string; gid: string; actor: string; ch: string; now?: number; memberCount?: number }): Built {
  const now = ctx.now ?? Date.now(), prize = text(i.prize, 200);
  if (!prize) return { error: 'A giveaway needs a prize.' };
  const kind = (i.kind ?? 'standard') as Kind;
  if (!KINDS.includes(kind)) return { error: `Unknown type. Choose one of: ${KINDS.join(', ')}.` };
  const winners = num(i.winners ?? 1, 1, LIMITS.winners); if (winners === 'bad' || winners === undefined) return { error: `Winners must be 1 to ${LIMITS.winners}.` };
  const dur = i.durationMs ?? 0;
  if (dur < LIMITS.minMs || dur > LIMITS.maxMs) return { error: `Invalid duration. ${DURATION_HELP}` };
  const startAt = i.startAt ?? now;
  if (i.startAt !== undefined && i.startAt < now + 5_000) return { error: 'The start time must be in the future.' };
  if (i.startAt !== undefined && i.startAt > now + 365 * 86_400_000) return { error: 'A giveaway can be scheduled at most a year ahead.' };

  const fields = { minLevel: num(i.minLevel, 0, 1000), minAge: num(i.minAgeDays, 0, 3650), minServer: num(i.minServerDays, 0, 3650), minCoins: num(i.minCoins, 0, 1e9), cost: num(i.entryCost, 0, 1e9),
    minInv: num(i.minInvites, 1, 1000), minMsgs: num(i.minMsgs, 1, 10_000_000), minWeek: num(i.minWeekMsgs, 1, 1_000_000), bn: num(i.bonusN ?? 1, 1, 10), bInv: num(i.bonusInvites, 1, 1000),
    bMsgs: num(i.bonusMsgs, 1, 10_000_000), bWeek: num(i.bonusWeek, 1, 1_000_000), vb: num(i.verifiedBonus, 1, 10), max: num(i.maxEntries, 1, 100_000), claimH: num(i.claimHours, 0, LIMITS.claimHours), ms: num(i.milestoneMembers, 1, 10_000_000), rc: num(i.repeatCount, 1, LIMITS.repeatMax) };
  const badField = Object.entries(fields).find(([, v]) => v === 'bad');
  if (badField) return { error: `Check the number you gave for \`${badField[0]}\`: it is out of range.` };
  const F = fields as Record<string, number | undefined>;

  const reqs: Req[] = [...(i.reqs ?? [])], act: Req[] = [...(i.activityReqs ?? [])], bonuses: Bonus[] = [...(i.bonuses ?? [])];
  if (i.role) reqs.push({ t: 'role', role: i.role });
  if (i.excludedRole) reqs.push({ t: 'no_role', role: i.excludedRole });
  if (F.minLevel) reqs.push({ t: 'level', n: F.minLevel });
  if (F.minAge) reqs.push({ t: 'acct_days', n: F.minAge });
  if (F.minServer) reqs.push({ t: 'server_days', n: F.minServer });
  if (F.minCoins) reqs.push({ t: 'coins', n: F.minCoins });
  if (F.minInv) act.push({ t: 'invites', n: F.minInv });
  if (F.minMsgs) act.push({ t: 'msgs', n: F.minMsgs });
  if (F.minWeek) act.push({ t: 'week_msgs', n: F.minWeek });
  if (i.bonusRole) bonuses.push({ t: 'role', role: i.bonusRole, n: F.bn ?? 1 });
  if (F.bInv) bonuses.push({ t: 'invites', per: F.bInv });
  if (F.bMsgs) bonuses.push({ t: 'msgs', per: F.bMsgs });
  if (F.bWeek) bonuses.push({ t: 'week', per: F.bWeek });
  if (F.vb) bonuses.push({ t: 'verified', n: F.vb });
  for (const r of [...reqs, ...act]) { const e = checkReq(r); if (e) return { error: e }; }
  for (const b of bonuses) { const e = checkBonus(b); if (e) return { error: e }; }
  if (reqs.length + act.length > 12 || bonuses.length > 8) return { error: 'Too many rules: at most 12 requirements and 8 bonuses.' };
  if (i.activityMode && !['all', 'any'].includes(i.activityMode)) return { error: 'Activity mode must be `all` or `any`.' };

  const accent = i.accent === undefined || i.accent === '' ? undefined : parseAccentColor(i.accent);
  if (i.accent !== undefined && i.accent !== '' && accent === undefined) return { error: 'Invalid color. Use hex like `#9b5cff` or a preset such as `purple` or `gold`.' };
  const imageUrl = i.imageUrl ? validateImageUrl(i.imageUrl) : undefined;
  if (i.imageUrl && !imageUrl) return { error: 'Invalid image. Provide a direct `https://` link.' };
  if (i.button && String(i.button).length > 40) return { error: 'The button text must be 40 characters or fewer.' };
  if (i.showList && !['all', 'staff'].includes(i.showList)) return { error: 'showList must be `all` or `staff`.' };

  // type-specific rules: each type must actually be what it says it is
  const hasRole = reqs.some((r) => r.t === 'role' || r.t === 'role_any');
  if (kind === 'multi' && winners < 2) return { error: 'A multiple-winner giveaway needs at least 2 winners.' };
  if (kind === 'role' && !hasRole) return { error: 'A role-exclusive giveaway needs a required role.' };
  if (kind === 'invite' && !act.some((r) => r.t === 'invites') && !bonuses.some((b) => b.t === 'invites')) return { error: 'An invite-based giveaway needs `min_invites` or `bonus_invites`.' };
  if (kind === 'activity' && !act.some((r) => r.t === 'msgs' || r.t === 'week_msgs') && !bonuses.some((b) => b.t === 'msgs' || b.t === 'week')) return { error: 'An activity-based giveaway needs a message requirement or message bonus.' };
  if (kind === 'custom' && reqs.length + act.length === 0) return { error: 'A custom-eligibility giveaway needs at least one requirement.' };
  if (kind === 'sponsored' && !text(i.sponsor, 80)) return { error: 'A sponsored giveaway needs a sponsor.' };
  if (kind === 'scheduled' && i.startAt === undefined) return { error: 'A scheduled giveaway needs a start time.' };
  if (kind === 'recurring') {
    if (!i.repeatEveryMs || i.repeatEveryMs < 3_600_000 || i.repeatEveryMs > 365 * 86_400_000) return { error: 'A recurring giveaway needs a repeat interval between 1 hour and 1 year.' };
    if (i.repeatEveryMs < dur) return { error: 'The repeat interval must be at least as long as the giveaway itself.' };
  }
  if (kind === 'milestone') {
    if (!F.ms) return { error: 'A milestone giveaway needs a member-count target.' };
    if (ctx.memberCount !== undefined && F.ms <= ctx.memberCount) return { error: `The server already has ${ctx.memberCount} members. Pick a higher target.` };
  }
  if (kind !== 'recurring' && i.repeatEveryMs) return { error: 'Only the recurring type can repeat.' };
  if (kind !== 'milestone' && F.ms) return { error: 'Only the milestone type uses a member-count target.' };

  const g = blank({ id: ctx.id, gid: ctx.gid, prize, host: i.host ?? ctx.actor, ch: i.channelId ?? ctx.ch }, now);
  Object.assign(g, {
    kind, winners, startAt, endAt: startAt + dur, durMs: dur, prizeType: text(i.prizeType, 40), prizeValue: text(i.prizeValue, 60), description: text(i.description, 600), imageUrl, sponsor: text(i.sponsor, 80),
    announceCh: i.announceCh, pingRole: i.pingRole, reqs, activity: { mode: i.activityMode === 'any' ? 'any' : 'all', reqs: act }, bypassRoles: [...new Set([...(i.bypassRoles ?? []), ...(i.bypassRole ? [i.bypassRole] : [])])].slice(0, 5), bonuses,
    maxEntries: F.max, entryCost: F.cost || undefined, revalidate: i.revalidate !== false, showList: i.showList === 'staff' ? 'staff' : 'all', claim: { hours: F.claimH ?? 0, ch: i.claimCh, review: !!i.claimReview },
    style: { accent, footer: text(i.footer, 100), button: text(i.button, 40), success: text(i.successMsg, 200), completion: text(i.completionMsg, 300) }, dmWinner: i.dmWinner !== false,
    repeat: kind === 'recurring' ? { everyMs: i.repeatEveryMs!, left: F.rc } : undefined, milestone: kind === 'milestone' ? { members: F.ms! } : undefined,
  });
  if (kind === 'milestone') g.startAt = g.endAt = now; // the real times are set when the target is reached
  return { g };
}

export interface EditInput { host?: string; claimCh?: string; dmWinner?: boolean; prize?: string; description?: string; sponsor?: string; winners?: number; maxEntries?: number; claimHours?: number; accent?: unknown; imageUrl?: string; footer?: string; button?: string; addMs?: number; durationMs?: number }
/** Apply an edit to a draft, scheduled, active or paused giveaway. Changes the record in place; the caller saves it and reschedules. */
export function applyEdit(g: Giveaway, p: EditInput, now = Date.now()): string | null {
  if (p.prize !== undefined) { const s = text(p.prize, 200); if (!s) return 'The prize cannot be empty.'; g.prize = s; }
  if (p.description !== undefined) g.description = text(p.description, 600);
  if (p.sponsor !== undefined) g.sponsor = text(p.sponsor, 80);
  if (p.winners !== undefined) { const n = num(p.winners, 1, LIMITS.winners); if (n === 'bad' || n === undefined) return `Winners must be 1 to ${LIMITS.winners}.`; g.winners = n; }
  if (p.maxEntries !== undefined) { const n = Number(p.maxEntries); if (!Number.isInteger(n) || n < 0 || n > 100_000) return 'Entry cap must be 0 to 100000 (0 removes it).'; if (n && n < g.count) return `The cap cannot be below the ${g.count} members already entered.`; g.maxEntries = n || undefined; }
  if (p.claimHours !== undefined) { const n = num(p.claimHours, 0, LIMITS.claimHours); if (n === 'bad' || n === undefined) return `Claim hours must be 0 to ${LIMITS.claimHours}.`; g.claim.hours = n; }
  if (p.accent !== undefined) { const c = parseAccentColor(p.accent); if (c === undefined) return 'Invalid color. Use hex like `#9b5cff` or a preset.'; g.style.accent = c; }
  if (p.imageUrl !== undefined) { if (p.imageUrl === '') g.imageUrl = undefined; else { const u = validateImageUrl(p.imageUrl); if (!u) return 'Invalid image. Provide a direct `https://` link.'; g.imageUrl = u; } }
  if (p.footer !== undefined) g.style.footer = text(p.footer, 100);
  if (p.host) g.host = p.host;
  if (p.claimCh) g.claim.ch = p.claimCh;
  if (p.dmWinner !== undefined) g.dmWinner = p.dmWinner;
  if (p.button !== undefined) { if (p.button.length > 40) return 'The button text must be 40 characters or fewer.'; g.style.button = text(p.button, 40); }
  const left = g.status === 'paused' ? (g.remainingMs ?? 60_000) : g.status === 'active' ? g.endAt - now : g.endAt - g.startAt;
  const next = p.durationMs !== undefined ? p.durationMs : p.addMs !== undefined ? left + p.addMs : undefined;
  if (next !== undefined) {
    if (next < LIMITS.minMs || next > LIMITS.maxMs) return `Invalid duration. ${DURATION_HELP}`;
    if (g.status === 'paused') g.remainingMs = next; else if (g.status === 'active') { g.endAt = now + next; g.durMs = g.endAt - g.startAt; } else { g.durMs = next; g.endAt = g.startAt + next; }
  }
  return null;
}

/** Set, change or (with 0) remove entry rules on a draft or scheduled giveaway. Changing rules under live entrants would be unfair, so it is refused there. */
export function applyRules(g: Giveaway, i: GwInput): string | null {
  if (g.status !== 'draft' && g.status !== 'scheduled') return 'Rules can only be changed on a draft or scheduled giveaway, before anyone enters.';
  const N = (k: keyof GwInput, hi: number) => num(i[k], 0, hi);
  const set = (list: Req[], t: Req['t'], v: number | undefined | 'bad', mk: (n: number) => Req): Req[] | string => {
    if (v === 'bad') return `Check the number you gave for ${t}.`; if (v === undefined) return list;
    const rest = list.filter((r) => r.t !== t); return v > 0 ? [...rest, mk(v)] : rest;
  };
  let reqs = g.reqs, act = g.activity.reqs;
  const steps: [Req['t'], 'reqs' | 'act', number | undefined | 'bad', (n: number) => Req][] = [
    ['level', 'reqs', N('minLevel', 1000), (n) => ({ t: 'level', n })], ['acct_days', 'reqs', N('minAgeDays', 3650), (n) => ({ t: 'acct_days', n })], ['server_days', 'reqs', N('minServerDays', 3650), (n) => ({ t: 'server_days', n })],
    ['coins', 'reqs', N('minCoins', 1e9), (n) => ({ t: 'coins', n })], ['invites', 'act', N('minInvites', 1000), (n) => ({ t: 'invites', n })], ['msgs', 'act', N('minMsgs', 10_000_000), (n) => ({ t: 'msgs', n })], ['week_msgs', 'act', N('minWeekMsgs', 1_000_000), (n) => ({ t: 'week_msgs', n })],
  ];
  for (const [t, where, v, mk] of steps) { const r = set(where === 'reqs' ? reqs : act, t, v, mk); if (typeof r === 'string') return r; if (where === 'reqs') reqs = r; else act = r; }
  if (i.role !== undefined) reqs = [...reqs.filter((r) => r.t !== 'role'), ...(i.role ? [{ t: 'role', role: i.role } as Req] : [])];
  if (i.excludedRole !== undefined) reqs = [...reqs.filter((r) => r.t !== 'no_role'), ...(i.excludedRole ? [{ t: 'no_role', role: i.excludedRole } as Req] : [])];
  const bonus = (t: Bonus['t'], v: number | undefined | 'bad', mk: (n: number) => Bonus): string | null => {
    if (v === 'bad') return `Check the number you gave for ${t} bonus.`; if (v === undefined) return null;
    g.bonuses = g.bonuses.filter((b) => b.t !== t); if (v > 0) g.bonuses.push(mk(v)); return null;
  };
  const bn = num(i.bonusN ?? 1, 1, 10); if (bn === 'bad') return 'Bonus entries must be 1 to 10.';
  const errs = [bonus('invites', N('bonusInvites', 1000), (per) => ({ t: 'invites', per })), bonus('msgs', N('bonusMsgs', 10_000_000), (per) => ({ t: 'msgs', per })), bonus('week', N('bonusWeek', 1_000_000), (per) => ({ t: 'week', per })), bonus('verified', N('verifiedBonus', 10), (n) => ({ t: 'verified', n }))];
  if (i.bonusRole) { g.bonuses = g.bonuses.filter((b) => b.t !== 'role'); g.bonuses.push({ t: 'role', role: i.bonusRole, n: bn ?? 1 }); }
  const e = errs.find(Boolean); if (e) return e;
  if (i.activityMode !== undefined) { if (!['all', 'any'].includes(i.activityMode)) return 'Activity mode must be `all` or `any`.'; g.activity.mode = i.activityMode as 'all' | 'any'; }
  if (i.bypassRole !== undefined) g.bypassRoles = i.bypassRole ? [i.bypassRole] : [];
  if (i.entryCost !== undefined) { const c = N('entryCost', 1e9); if (c === 'bad') return 'Entry cost must be a whole number.'; g.entryCost = c || undefined; }
  if (reqs.length + act.length > 12 || g.bonuses.length > 8) return 'Too many rules: at most 12 requirements and 8 bonuses.';
  g.reqs = reqs; g.activity.reqs = act;
  return null;
}
