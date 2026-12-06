// Entry rules: who may enter, and how many tickets they get. Pure functions over facts the server gathered itself.
import { LIMITS, type Bonus, type Giveaway, type Req } from './model.ts';

/** Everything about a member that rules can look at. Always built on the server from Discord and the bot's own records, never from the client. */
export interface Facts {
  uid: string; roles: Set<string>; accountDays: number; serverDays: number; level: number; coins: number;
  invites: number; msgs: number; weekMsgs: number; verifiedRole?: string; now: number;
}

const role = (id: string) => `<@&${id}>`;
/** The rule as text, for the requirements summary. `have` adds the member's own number where there is one. */
export function describeReq(r: Req, f?: Facts): string {
  const h = (n: number) => (f ? ` (you have ${n})` : '');
  switch (r.t) {
    case 'role': return `Have ${role(r.role)}`;
    case 'role_any': return `Have one of ${r.roles.map(role).join(', ')}`;
    case 'no_role': return `Not have ${role(r.role)}`;
    case 'acct_days': return `Discord account at least **${r.n}** day(s) old${h(Math.floor(f?.accountDays ?? 0))}`;
    case 'server_days': return `In this server for **${r.n}** day(s)${h(Math.floor(f?.serverDays ?? 0))}`;
    case 'level': return `Level **${r.n}+**${h(f?.level ?? 0)}`;
    case 'coins': return `At least **${r.n.toLocaleString()}** coins${h(f?.coins ?? 0)}`;
    case 'invites': return `**${r.n}** valid invites${h(f?.invites ?? 0)}`;
    case 'msgs': return `**${r.n}** total messages${h(f?.msgs ?? 0)}`;
    case 'week_msgs': return `**${r.n}** messages in the last 7 days${h(f?.weekMsgs ?? 0)}`;
    case 'verified': return 'Be a verified member';
  }
}

export function meets(r: Req, f: Facts): boolean {
  switch (r.t) {
    case 'role': return f.roles.has(r.role);
    case 'role_any': return r.roles.some((x) => f.roles.has(x));
    case 'no_role': return !f.roles.has(r.role);
    case 'acct_days': return f.accountDays >= r.n;
    case 'server_days': return f.serverDays >= r.n;
    case 'level': return f.level >= r.n;
    case 'coins': return f.coins >= r.n;
    case 'invites': return f.invites >= r.n;
    case 'msgs': return f.msgs >= r.n;
    case 'week_msgs': return f.weekMsgs >= r.n;
    case 'verified': return !!f.verifiedRole && f.roles.has(f.verifiedRole);
  }
}

export type Verdict = { ok: true; bypassed: boolean } | { ok: false; reasons: string[] };

/** Requirements only: no status, cap or cost. Used both at entry time and again at draw time. Excluded roles are hard: a bypass role does not lift them. */
export function qualifies(g: Pick<Giveaway, 'reqs' | 'activity' | 'bypassRoles'>, f: Facts): Verdict {
  const all = [...g.reqs, ...g.activity.reqs];
  const barred = all.filter((r) => r.t === 'no_role' && !meets(r, f));
  if (barred.length) return { ok: false, reasons: barred.map((r) => describeReq(r)) };
  if (g.bypassRoles.some((x) => f.roles.has(x))) return { ok: true, bypassed: true };
  const reasons = g.reqs.filter((r) => !meets(r, f)).map((r) => describeReq(r, f));
  if (g.activity.reqs.length) {
    const met = g.activity.reqs.filter((r) => meets(r, f)).length;
    const pass = g.activity.mode === 'any' ? met > 0 : met === g.activity.reqs.length;
    if (!pass) reasons.push(`${g.activity.mode === 'any' ? 'One of' : 'All of'}: ${g.activity.reqs.map((r) => `${meets(r, f) ? '✅' : '❌'} ${describeReq(r, f)}`).join(' · ')}`);
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, bypassed: false };
}

const cap = (b: { cap?: number }) => b.cap ?? 5;
/** Tickets: 1 base plus every bonus that applies, never more than the weight cap. `lines` is the breakdown shown to the member. */
export function tickets(g: Pick<Giveaway, 'bonuses'>, f: Facts): { weight: number; lines: string[] } {
  const lines: string[] = ['1 base entry'];
  let w = 1;
  const add = (n: number, why: string) => { if (n > 0) { w += n; lines.push(`+${n} ${why}`); } };
  for (const b of g.bonuses as Bonus[]) {
    if (b.t === 'role') { if (f.roles.has(b.role)) add(b.n, `for ${role(b.role)}`); }
    else if (b.t === 'verified') { if (f.verifiedRole && f.roles.has(f.verifiedRole)) add(b.n, 'verified member'); }
    else if (b.t === 'invites') add(Math.min(cap(b), Math.floor(f.invites / b.per)), `for ${f.invites} valid invites`);
    else if (b.t === 'msgs') add(Math.min(cap(b), Math.floor(f.msgs / b.per)), `for ${f.msgs} messages`);
    else if (b.t === 'week') add(Math.min(cap(b), Math.floor(f.weekMsgs / b.per)), `for ${f.weekMsgs} messages this week`);
    else if (b.t === 'event') { if (f.now >= b.from && f.now <= b.to) add(b.n, 'special event bonus'); }
  }
  if (w > LIMITS.weightCap) { lines.push(`capped at ${LIMITS.weightCap} total`); w = LIMITS.weightCap; }
  return { weight: w, lines };
}

/** Plain-language summary of the whole ruleset, for the card and the Requirements button. */
export function ruleLines(g: Giveaway, f?: Facts): string[] {
  const out: string[] = [];
  for (const r of g.reqs) out.push(`${f ? (meets(r, f) ? '✅' : '❌') : '•'} ${describeReq(r, f)}`);
  if (g.activity.reqs.length) out.push(`• ${g.activity.mode === 'any' ? 'Any one of' : 'All of'}: ${g.activity.reqs.map((r) => `${f ? (meets(r, f) ? '✅ ' : '❌ ') : ''}${describeReq(r, f)}`).join(' · ')}`);
  if (g.bypassRoles.length) out.push(`• Bypass: ${g.bypassRoles.map(role).join(', ')} skip the checks above`);
  if (g.entryCost) out.push(`• Ticket price: **${g.entryCost.toLocaleString()}** coins (refunded if you leave or it is cancelled)`);
  if (g.maxEntries) out.push(`• Limited to **${g.maxEntries}** entrants (${g.count} so far)`);
  return out;
}
export function bonusLines(g: Giveaway): string[] {
  return g.bonuses.map((b) => {
    if (b.t === 'role') return `+${b.n} for ${role(b.role)}`;
    if (b.t === 'verified') return `+${b.n} for verified members`;
    if (b.t === 'invites') return `+1 per ${b.per} valid invites (up to ${cap(b)})`;
    if (b.t === 'msgs') return `+1 per ${b.per} messages (up to ${cap(b)})`;
    if (b.t === 'week') return `+1 per ${b.per} messages this week (up to ${cap(b)})`;
    return `+${b.n} if you enter between <t:${Math.floor(b.from / 1000)}:f> and <t:${Math.floor(b.to / 1000)}:f>`;
  });
}
