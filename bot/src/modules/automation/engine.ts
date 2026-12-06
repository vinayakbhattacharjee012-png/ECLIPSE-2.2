// AUTOMATION STUDIO core: workflow model, validation, conditions, variables, schedules and the step runner.
// Pure: no Discord calls and no store access. The Discord side (index.ts) supplies the context and performs the actions.

export const TRIGGERS = {
  member_join: 'Member joins', member_leave: 'Member leaves', message_create: 'Message created', message_edit: 'Message edited', message_delete: 'Message deleted',
  reaction_add: 'Reaction added', reaction_remove: 'Reaction removed', role_added: 'Member receives a role', role_removed: 'Member loses a role',
  ticket_open: 'Ticket opened', ticket_close: 'Ticket closed', app_submitted: 'Staff application submitted', event_register: 'Event registration received', schedule: 'Scheduled',
} as const;
export type TriggerType = keyof typeof TRIGGERS;
export type Data = 'user' | 'message' | 'channel' | 'ticket' | 'event' | 'app';
/** What each trigger can supply. Conditions, actions and variables are only allowed when their data is available. */
export const PROVIDES: Record<TriggerType, Data[]> = {
  member_join: ['user'], member_leave: ['user'], message_create: ['user', 'message', 'channel'], message_edit: ['user', 'message', 'channel'], message_delete: ['message', 'channel'],
  reaction_add: ['user', 'message', 'channel'], reaction_remove: ['user', 'message', 'channel'], role_added: ['user'], role_removed: ['user'],
  ticket_open: ['user', 'ticket', 'channel'], ticket_close: ['user', 'ticket'], app_submitted: ['user', 'app'], event_register: ['user', 'event'], schedule: [],
};

export const LIMITS = { workflows: 25, nodes: 25, depth: 3, vars: 10, name: 60, text: 2000, runsPerMinuteGuild: 120, runsPerMinuteWorkflow: 30, inflight: 5, history: 200, actionsPerRun: 25 };

export type Schedule =
  | { kind: 'once'; at: number }
  | { kind: 'interval'; minutes: number }
  | { kind: 'daily'; time: string; tz: string }
  | { kind: 'weekly'; dow: number; time: string; tz: string };
export interface Trigger { type: TriggerType; channelId?: string; roleId?: string; emoji?: string; schedule?: Schedule }

export type Leaf = { t: 'has_role' | 'no_role'; roleId: string } | { t: 'contains'; words: string } | { t: 'channel_is'; channelId: string }
  | { t: 'account_age_gte' | 'account_age_lt'; days: number } | { t: 'ticket_priority'; priority: string } | { t: 'event_count_gte'; n: number }
  | { t: 'members_multiple_of'; n: number } | { t: 'prev_ok' } | { t: 'prev_failed' };
export interface Group { op: 'and' | 'or'; items: (Leaf | Group)[] }
const isGroup = (x: Leaf | Group): x is Group => 'op' in x;

export const ACTIONS = ['send_message', 'send_embed', 'send_dm', 'add_role', 'remove_role', 'add_reaction', 'delete_message', 'create_thread', 'timeout', 'create_case', 'notify_staff'] as const;
export type ActionType = (typeof ACTIONS)[number];
export type Step = { kind: 'action'; id: string; type: ActionType; p: Record<string, string | number> } | { kind: 'if'; id: string; cond: Group; then: Step[]; else: Step[] };
export interface Def { trigger: Trigger; steps: Step[]; vars: Record<string, string> }
export interface Workflow { id: string; gid: string; name: string; status: 'draft' | 'active' | 'paused'; draft: Def; live?: Def; version: number; createdBy: string; createdAt: number; updatedAt: number; publishedAt?: number; publishedBy?: string }

interface ActionSpec { label: string; needs: Data[]; fields: { k: string; kind: 'channel' | 'role' | 'text' | 'long' | 'int' | 'choice' | 'color'; req?: boolean; max?: number; min?: number; choices?: string[]; label: string }[] }
export const ACTION_SPECS: Record<ActionType, ActionSpec> = {
  send_message: { label: 'Send message', needs: [], fields: [{ k: 'channelId', kind: 'channel', req: true, label: 'Channel' }, { k: 'content', kind: 'long', req: true, max: 2000, label: 'Message' }] },
  send_embed: { label: 'Send embed', needs: [], fields: [{ k: 'channelId', kind: 'channel', req: true, label: 'Channel' }, { k: 'title', kind: 'text', max: 256, label: 'Title' }, { k: 'content', kind: 'long', req: true, max: 2000, label: 'Description' }, { k: 'color', kind: 'color', label: 'Color (hex)' }] },
  send_dm: { label: 'Send DM to member', needs: ['user'], fields: [{ k: 'content', kind: 'long', req: true, max: 1800, label: 'Message' }] },
  add_role: { label: 'Assign role', needs: ['user'], fields: [{ k: 'roleId', kind: 'role', req: true, label: 'Role' }] },
  remove_role: { label: 'Remove role', needs: ['user'], fields: [{ k: 'roleId', kind: 'role', req: true, label: 'Role' }] },
  add_reaction: { label: 'Add reaction', needs: ['message', 'channel'], fields: [{ k: 'emoji', kind: 'text', req: true, max: 64, label: 'Emoji' }] },
  delete_message: { label: 'Delete message', needs: ['message', 'channel'], fields: [] },
  create_thread: { label: 'Create thread', needs: [], fields: [{ k: 'channelId', kind: 'channel', label: 'Channel (default: where it happened)' }, { k: 'name', kind: 'text', req: true, max: 100, label: 'Thread name' }] },
  timeout: { label: 'Timeout member', needs: ['user'], fields: [{ k: 'minutes', kind: 'int', req: true, min: 1, max: 1440, label: 'Minutes (1–1440)' }, { k: 'reason', kind: 'text', max: 200, label: 'Reason' }] },
  create_case: { label: 'Create moderation case', needs: ['user'], fields: [{ k: 'type', kind: 'choice', req: true, choices: ['warn', 'note'], label: 'Type' }, { k: 'reason', kind: 'long', req: true, max: 300, label: 'Reason' }] },
  notify_staff: { label: 'Notify staff', needs: [], fields: [{ k: 'channelId', kind: 'channel', req: true, label: 'Staff channel' }, { k: 'roleId', kind: 'role', label: 'Role to ping (optional)' }, { k: 'content', kind: 'long', req: true, max: 1800, label: 'Message' }] },
};
const LEAF_NEEDS: Record<Leaf['t'], Data[]> = { has_role: ['user'], no_role: ['user'], contains: ['message'], channel_is: ['channel'], account_age_gte: ['user'], account_age_lt: ['user'], ticket_priority: ['ticket'], event_count_gte: ['event'], members_multiple_of: [], prev_ok: [], prev_failed: [] };
export const LEAVES = Object.keys(LEAF_NEEDS) as Leaf['t'][];

/** Variables and the data each needs. `trusted` ones are safe to render as-is; the rest are user-controlled and get neutralised. */
export const VARIABLES: Record<string, { needs: Data | null; trusted: boolean }> = {
  'user.name': { needs: 'user', trusted: false }, 'user.id': { needs: 'user', trusted: true }, 'user.mention': { needs: 'user', trusted: true },
  'server.name': { needs: null, trusted: false }, 'server.members': { needs: null, trusted: true },
  'channel.name': { needs: 'channel', trusted: false }, 'channel.id': { needs: 'channel', trusted: true },
  'message.content': { needs: 'message', trusted: false },
  'ticket.id': { needs: 'ticket', trusted: true }, 'ticket.priority': { needs: 'ticket', trusted: true }, 'ticket.type': { needs: 'ticket', trusted: false },
  'event.name': { needs: 'event', trusted: false }, 'event.registration_count': { needs: 'event', trusted: true },
  'application.id': { needs: 'app', trusted: true }, 'application.position': { needs: 'app', trusted: false },
  timestamp: { needs: null, trusted: true },
};
const VAR_RE = /\{\{\s*([a-z_][a-z0-9_.]*)\s*\}\}/gi, VARNAME = /^[a-z_][a-z0-9_]{0,23}$/, SNOWFLAKE = /^\d{15,25}$/;

export interface Ctx {
  user?: { id: string; name: string; ageDays: number; roles: string[] };
  server: { id: string; name: string; members: number };
  channel?: { id: string; name: string };
  message?: { id: string; content: string };
  ticket?: { number: number; type: string; priority: string };
  event?: { n: number; title: string; going: number };
  app?: { id: number; pos: string };
  now: number; prev: boolean | null;
}

/** Stops user-controlled text from pinging anyone or breaking out of the message it is placed in. */
export const neutralise = (v: string, max = 300) => v.slice(0, max).replace(/@(everyone|here)/gi, '@​$1').replace(/<(@[!&]?\d+|#\d+)>/g, '<​$1>').replace(/[‪-‮⁦-⁩]/g, '');
const lookup = (name: string, c: Ctx, vars: Record<string, string>): string | null => {
  if (name.startsWith('var.')) return name.slice(4) in vars ? neutralise(vars[name.slice(4)], 200) : null;
  const spec = VARIABLES[name]; if (!spec) return null;
  const raw: Record<string, string | undefined> = {
    'user.name': c.user?.name, 'user.id': c.user?.id, 'user.mention': c.user ? `<@${c.user.id}>` : undefined, 'server.name': c.server.name, 'server.members': String(c.server.members),
    'channel.name': c.channel?.name, 'channel.id': c.channel?.id, 'message.content': c.message?.content, 'ticket.id': c.ticket ? String(c.ticket.number) : undefined, 'ticket.priority': c.ticket?.priority, 'ticket.type': c.ticket?.type,
    'event.name': c.event?.title, 'event.registration_count': c.event ? String(c.event.going) : undefined, 'application.id': c.app ? String(c.app.id) : undefined, 'application.position': c.app?.pos, timestamp: new Date(c.now).toISOString(),
  };
  const v = raw[name]; return v === undefined ? '' : spec.trusted ? v : neutralise(v);
};
/** Plain text substitution. There is no expression syntax, so a value can never run anything. Unknown names render empty. */
export const render = (text: string, c: Ctx, vars: Record<string, string> = {}) => text.replace(VAR_RE, (_, n: string) => lookup(n.toLowerCase(), c, vars) ?? '');

/** Whether a condition is true. Unknown or unavailable data is false, so a broken rule never fires an action. */
export function evalCond(x: Leaf | Group, c: Ctx): boolean {
  if (isGroup(x)) return x.op === 'and' ? x.items.length > 0 && x.items.every((i) => evalCond(i, c)) : x.items.some((i) => evalCond(i, c));
  switch (x.t) {
    case 'has_role': return !!c.user?.roles.includes(x.roleId);
    case 'no_role': return !!c.user && !c.user.roles.includes(x.roleId);
    case 'contains': return !!c.message && x.words.split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean).some((w) => c.message!.content.toLowerCase().includes(w));
    case 'channel_is': return c.channel?.id === x.channelId;
    case 'account_age_gte': return !!c.user && c.user.ageDays >= x.days;
    case 'account_age_lt': return !!c.user && c.user.ageDays < x.days;
    case 'ticket_priority': return c.ticket?.priority === x.priority;
    case 'event_count_gte': return !!c.event && c.event.going >= x.n;
    case 'members_multiple_of': return x.n > 0 && c.server.members > 0 && c.server.members % x.n === 0;
    case 'prev_ok': return c.prev === true;
    case 'prev_failed': return c.prev === false;
    default: return false;
  }
}

// ── validation ──────────────────────────────────────────────────────────────
const textVars = (t: string) => [...t.matchAll(VAR_RE)].map((m) => m[1].toLowerCase());
export function validateSchedule(s: Schedule | undefined, now = Date.now()): string | null {
  if (!s) return 'Choose when this workflow runs.';
  if (s.kind === 'once') return Number.isFinite(s.at) && s.at > now ? null : 'Pick a time in the future.';
  if (s.kind === 'interval') return Number.isInteger(s.minutes) && s.minutes >= 5 && s.minutes <= 10_080 ? null : 'The interval is 5 minutes to 7 days.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) return 'Time must look like 09:30.';
  try { new Intl.DateTimeFormat('en-US', { timeZone: s.tz }); } catch { return 'Unknown time zone.'; }
  if (s.kind === 'weekly' && !(Number.isInteger(s.dow) && s.dow >= 0 && s.dow <= 6)) return 'Pick a weekday.';
  return null;
}
function checkLeaf(x: Leaf | Group, has: Set<Data>, trig: TriggerType, depth: number): string | null {
  if (isGroup(x)) {
    if (depth > LIMITS.depth) return `Conditions can be nested ${LIMITS.depth} levels deep.`;
    if (!['and', 'or'].includes(x.op) || !Array.isArray(x.items) || !x.items.length || x.items.length > 10) return 'A condition group needs 1 to 10 conditions joined by AND or OR.';
    for (const i of x.items) { const e = checkLeaf(i, has, trig, depth + 1); if (e) return e; } return null;
  }
  const need = LEAF_NEEDS[x.t]; if (!need) return 'Unknown condition.';
  if (need.some((n) => !has.has(n))) return `The condition "${x.t}" needs a ${need.find((n) => !has.has(n))}, which "${TRIGGERS[trig]}" does not provide.`;
  if ('roleId' in x && !SNOWFLAKE.test(String(x.roleId))) return 'Pick a role for the condition.';
  if ('channelId' in x && !SNOWFLAKE.test(String(x.channelId))) return 'Pick a channel for the condition.';
  if (x.t === 'contains' && (!x.words.trim() || x.words.length > 300)) return 'Keywords are required (max 300 characters, separated by commas).';
  if ('days' in x && !(Number.isInteger(x.days) && x.days >= 0 && x.days <= 3650)) return 'Account age is 0–3650 days.';
  if (x.t === 'ticket_priority' && !['low', 'normal', 'high', 'urgent'].includes(x.priority)) return 'Pick a ticket priority.';
  if ((x.t === 'event_count_gte' || x.t === 'members_multiple_of') && !(Number.isInteger(x.n) && x.n >= 1 && x.n <= 1_000_000)) return 'The number must be a whole number of at least 1.';
  return null;
}
/** Structural validation of a definition. Role/channel existence and the editor's own authority are checked by the caller, who has the guild. */
export function validateDef(d: Def, now = Date.now()): string | null {
  const t = d?.trigger; if (!t || !(t.type in TRIGGERS)) return 'Choose a trigger.';
  const has = new Set(PROVIDES[t.type]);
  if (t.type === 'schedule') { const e = validateSchedule(t.schedule, now); if (e) return e; }
  if ((t.type === 'role_added' || t.type === 'role_removed') && !SNOWFLAKE.test(String(t.roleId ?? ''))) return 'Pick the role this trigger watches.';
  if (t.channelId && !SNOWFLAKE.test(t.channelId)) return 'Invalid channel filter.';
  if (t.emoji && t.emoji.length > 64) return 'Emoji filter is too long.';
  const vars = d.vars ?? {}, names = Object.keys(vars);
  if (names.length > LIMITS.vars) return `At most ${LIMITS.vars} custom variables.`;
  for (const n of names) { if (!VARNAME.test(n)) return `Variable "${n}" must be lowercase letters, digits or _ (max 24).`; if (typeof vars[n] !== 'string' || vars[n].length > 200) return `Variable "${n}" must be text up to 200 characters.`; }
  let count = 0;
  const checkVars = (s: string, where: string): string | null => {
    for (const v of textVars(s)) {
      if (v.startsWith('var.')) { if (!(v.slice(4) in vars)) return `${where}: unknown custom variable {{${v}}}.`; continue; }
      const spec = VARIABLES[v]; if (!spec) return `${where}: unknown variable {{${v}}}.`;
      if (spec.needs && !has.has(spec.needs)) return `${where}: {{${v}}} is not available for "${TRIGGERS[t.type]}".`;
    } return null;
  };
  const walk = (steps: Step[], depth: number): string | null => {
    if (!Array.isArray(steps)) return 'Steps must be a list.';
    for (const s of steps) {
      if (++count > LIMITS.nodes) return `A workflow can have at most ${LIMITS.nodes} steps.`;
      if (s.kind === 'if') {
        if (depth >= LIMITS.depth) return `Branches can be nested ${LIMITS.depth} levels deep.`;
        const e = checkLeaf(s.cond, has, t.type, 1) ?? walk(s.then, depth + 1) ?? walk(s.else, depth + 1); if (e) return e; continue;
      }
      const spec = ACTION_SPECS[s.type]; if (!spec) return 'Unknown action.';
      const miss = spec.needs.find((n) => !has.has(n)); if (miss) return `"${spec.label}" needs a ${miss}, which "${TRIGGERS[t.type]}" does not provide.`;
      for (const f of spec.fields) {
        const v = s.p?.[f.k], str = v === undefined || v === null ? '' : String(v).trim();
        if (!str) { if (f.req) return `${spec.label}: ${f.label} is required.`; continue; }
        if ((f.kind === 'channel' || f.kind === 'role') && !SNOWFLAKE.test(str)) return `${spec.label}: pick a ${f.kind}.`;
        if ((f.kind === 'text' || f.kind === 'long') && str.length > (f.max ?? 2000)) return `${spec.label}: ${f.label} is at most ${f.max} characters.`;
        if (f.kind === 'int' && !(Number.isInteger(Number(str)) && Number(str) >= (f.min ?? 0) && Number(str) <= (f.max ?? 1e9))) return `${spec.label}: ${f.label} must be ${f.min}–${f.max}.`;
        if (f.kind === 'choice' && !f.choices!.includes(str)) return `${spec.label}: choose ${f.choices!.join(' or ')}.`;
        if (f.kind === 'color' && !/^#?[0-9a-f]{6}$/i.test(str)) return `${spec.label}: color must be a hex code like #7c3aed.`;
        if (f.kind === 'text' || f.kind === 'long') { const e = checkVars(str, spec.label); if (e) return e; }
      }
    } return null;
  };
  return walk(d.steps ?? [], 0);
}

// ── schedules ───────────────────────────────────────────────────────────────
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const zoned = (t: number, tz: string) => {
  const o: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' }).formatToParts(new Date(t))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, H: +o.hour % 24, M: +o.minute, dow: DOW.indexOf(o.weekday) };
};
const offsetAt = (t: number, tz: string) => { const p = zoned(t, tz); return Date.UTC(p.y, p.m - 1, p.d, p.H, p.M) - Math.floor(t / 60_000) * 60_000; };
const fromLocal = (y: number, m: number, d: number, H: number, M: number, tz: string) => { const g = Date.UTC(y, m - 1, d, H, M); const t = g - offsetAt(g, tz); return g - offsetAt(t, tz); };
/** The first run strictly after `after`, or null when there is none (a one-time run that is already past). Daily and weekly times are wall-clock in `tz`, so DST is respected. */
export function nextRun(s: Schedule, after: number): number | null {
  if (s.kind === 'once') return s.at > after ? s.at : null;
  if (s.kind === 'interval') return after + s.minutes * 60_000;
  const [H, M] = s.time.split(':').map(Number), base = zoned(after, s.tz);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(Date.UTC(base.y, base.m - 1, base.d + i)), y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate(), t = fromLocal(y, m, d, H, M, s.tz), z = zoned(t, s.tz);
    if (t > after && z.H === H && z.M === M && (s.kind === 'daily' || z.dow === s.dow)) return t;
  }
  return null;
}

// ── runner ──────────────────────────────────────────────────────────────────
export interface StepRec { label: string; ok: boolean; skipped?: boolean; err?: string; detail?: string }
export interface RunResult { ok: boolean; steps: StepRec[]; ms: number }
/** Performs one action and returns a short detail line. Throws an Error with a readable message to fail the step. */
export type Perform = (a: Extract<Step, { kind: 'action' }>, say: (t: string) => string) => Promise<string>;

/** Walks the steps in order. A failed action does not stop the run: later steps can branch on `prev_failed`. */
export async function execute(def: Def, ctx: Ctx, perform: Perform, now = () => Date.now()): Promise<RunResult> {
  const t0 = now(), out: StepRec[] = [], say = (t: string) => render(t, ctx, def.vars); let actions = 0, failed = false;
  const run = async (steps: Step[]): Promise<void> => {
    for (const s of steps) {
      if (s.kind === 'if') { const yes = evalCond(s.cond, ctx); out.push({ label: `If → ${yes ? 'then' : 'else'}`, ok: true, detail: yes ? 'condition met' : 'condition not met' }); await run(yes ? s.then : s.else); continue; }
      const label = ACTION_SPECS[s.type].label;
      if (++actions > LIMITS.actionsPerRun) { out.push({ label, ok: false, skipped: true, err: 'Action limit per run reached.' }); failed = true; continue; }
      try { out.push({ label, ok: true, detail: await perform(s, say) }); ctx.prev = true; } catch (e) { failed = true; ctx.prev = false; out.push({ label, ok: false, err: String((e as Error)?.message ?? e).slice(0, 200) }); }
    }
  };
  await run(def.steps);
  return { ok: !failed, steps: out, ms: Math.max(0, now() - t0) };
}

/** Whether an event passes the trigger's own filters (channel, role, emoji). */
export function triggerMatches(t: Trigger, e: { type: TriggerType; channelId?: string; roleId?: string; emoji?: string }): boolean {
  if (t.type !== e.type) return false;
  if (t.channelId && e.channelId !== t.channelId) return false;
  if ((t.type === 'role_added' || t.type === 'role_removed') && t.roleId !== e.roleId) return false;
  if (t.emoji && e.emoji !== t.emoji) return false;
  return true;
}

// ── health ──────────────────────────────────────────────────────────────────
export interface RunRec { id: string; wf: string; name: string; trigger: TriggerType; ts: number; ms: number; ok: boolean; dry?: boolean; retryOf?: string; err?: string; steps: StepRec[]; snap?: Ctx }
/** Healthy ≥ 90% of the last 20 real runs succeeded; degraded ≥ 60%; otherwise failing. "idle" when it never ran. */
export function health(runs: Pick<RunRec, 'ok' | 'dry'>[]): 'idle' | 'healthy' | 'degraded' | 'failing' {
  const r = runs.filter((x) => !x.dry).slice(-20); if (!r.length) return 'idle';
  const rate = r.filter((x) => x.ok).length / r.length; return rate >= 0.9 ? 'healthy' : rate >= 0.6 ? 'degraded' : 'failing';
}

// ── templates ───────────────────────────────────────────────────────────────
export interface Template { id: string; name: string; blurb: string; needs: string[]; def: () => Def }
const uid = () => Math.random().toString(36).slice(2, 9);
const act = (type: ActionType, p: Record<string, string | number>): Step => ({ kind: 'action', id: uid(), type, p });
/** Templates have empty channel/role fields on purpose: the editor must pick them before publishing, so nothing posts to a wrong place. */
export const TEMPLATES: Template[] = [
  { id: 'welcome', name: 'Welcome new members', blurb: 'Post a welcome message when someone joins.', needs: ['a channel'], def: () => ({ trigger: { type: 'member_join' }, vars: {}, steps: [act('send_message', { channelId: '', content: 'Welcome to {{server.name}}, {{user.mention}}! You are member #{{server.members}}.' })] }) },
  { id: 'autorole', name: 'Automatic role on join', blurb: 'Give new members a starter role.', needs: ['a role'], def: () => ({ trigger: { type: 'member_join' }, vars: {}, steps: [act('add_role', { roleId: '' })] }) },
  { id: 'milestone', name: 'Member milestone announcement', blurb: 'Announce every 100th member.', needs: ['a channel'], def: () => ({ trigger: { type: 'member_join' }, vars: {}, steps: [{ kind: 'if', id: uid(), cond: { op: 'and', items: [{ t: 'members_multiple_of', n: 100 }] }, then: [act('send_embed', { channelId: '', title: '🎉 {{server.members}} members!', content: '{{user.name}} just became member #{{server.members}}. Thank you all!' })], else: [] }] }) },
  { id: 'antispam', name: 'Invite-link response', blurb: 'Delete messages with invite links, warn the member and tell staff.', needs: ['a staff channel'], def: () => ({ trigger: { type: 'message_create' }, vars: {}, steps: [{ kind: 'if', id: uid(), cond: { op: 'and', items: [{ t: 'contains', words: 'discord.gg/, discord.com/invite/' }, { t: 'account_age_lt', days: 7 }] }, then: [act('delete_message', {}), act('create_case', { type: 'warn', reason: 'Posted an invite link (automation)' }), act('notify_staff', { channelId: '', content: 'Removed an invite link from {{user.mention}} in <#{{channel.id}}>.' })], else: [] }] }) },
  { id: 'ticket_notify', name: 'Ticket staff notification', blurb: 'Tell staff when an urgent ticket opens.', needs: ['a staff channel'], def: () => ({ trigger: { type: 'ticket_open' }, vars: {}, steps: [{ kind: 'if', id: uid(), cond: { op: 'or', items: [{ t: 'ticket_priority', priority: 'urgent' }, { t: 'ticket_priority', priority: 'high' }] }, then: [act('notify_staff', { channelId: '', roleId: '', content: '{{ticket.priority}} ticket #{{ticket.id}} opened by {{user.mention}}.' })], else: [] }] }) },
  { id: 'event_confirm', name: 'Event registration confirmation', blurb: 'DM members who register for an event.', needs: [], def: () => ({ trigger: { type: 'event_register' }, vars: {}, steps: [act('send_dm', { content: 'You are registered for {{event.name}}. {{event.registration_count}} people have signed up so far.' })] }) },
  { id: 'app_notify', name: 'Staff application notification', blurb: 'Ping reviewers about each new application.', needs: ['a staff channel'], def: () => ({ trigger: { type: 'app_submitted' }, vars: {}, steps: [act('notify_staff', { channelId: '', roleId: '', content: 'New {{application.position}} application #{{application.id}} from {{user.mention}}.' })] }) },
  { id: 'weekly', name: 'Weekly announcement', blurb: 'Post a message every week.', needs: ['a channel'], def: () => ({ trigger: { type: 'schedule', schedule: { kind: 'weekly', dow: 1, time: '09:00', tz: 'UTC' } }, vars: {}, steps: [act('send_message', { channelId: '', content: 'New week, {{server.name}}! We are {{server.members}} strong.' })] }) },
  { id: 'mod_notify', name: 'Moderation notification', blurb: 'Tell staff when a member leaves.', needs: ['a staff channel'], def: () => ({ trigger: { type: 'member_leave' }, vars: {}, steps: [act('notify_staff', { channelId: '', content: '{{user.name}} left the server.' })] }) },
];
