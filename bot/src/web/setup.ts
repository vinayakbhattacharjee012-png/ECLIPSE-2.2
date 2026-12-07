// Dashboard side of Auto Setup. Same engine as /setup. Viewing needs dashboard access; running, cancelling and rolling back need Administrator.
import { PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { hasMap } from '../modules/autosetup/bind.ts';
import { MODULES, PRESETS, presetOf } from '../modules/autosetup/presets.ts';
import { cancelRun, historyOf, isRunning, planFor, rollback, runOf, snapshot, startRun, type Run } from '../modules/autosetup/run.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): R<never> => ({ ok: false, error });
const needAdmin = (m: GuildMember) => (m.permissions.has(P.Administrator) ? null : 'Only server administrators can run, cancel or undo Auto Setup.');
/** Run records shown to the browser: no stored setting values, only what happened. */
const view = (r: Run) => ({ id: r.id, by: r.by, preset: r.preset, started: r.started, finished: r.finished ?? null, status: r.status, rolledBack: r.rolledBack ?? null,
  steps: r.steps.map((s) => ({ id: s.id, module: s.module, kind: s.kind, name: s.name, status: s.status, note: s.note ?? null })) });
const mods = (raw: unknown): string[] | undefined | 'bad' => { if (raw === undefined || raw === null) return undefined; if (!Array.isArray(raw) || raw.length > 40 || raw.some((x) => typeof x !== 'string')) return 'bad'; return raw as string[]; };

/** Server facts, a live checklist from the real configuration, and the catalog. */
export function overview(d: D, g: Guild) {
  const s = snapshot(d, g), has = hasMap(d.store, g.id), verify = d.store.get<{ role?: string; off?: boolean }>('cfg:verify', g.id);
  const checklist = [
    { id: 'logs', label: 'Moderation logs', done: has.logs, hint: 'Send logs to a private channel.' },
    { id: 'welcome', label: 'Welcome cards', done: has.welcome, hint: 'Greet new members.' },
    { id: 'tickets', label: 'Support tickets', done: has.tickets, hint: 'Set a ticket log channel.' },
    { id: 'verification', label: 'Verification', done: !!verify?.role && !verify.off, hint: 'Choose the gate with /verify setup.' },
    { id: 'giveaways', label: 'Giveaways channel', done: has.giveaways, hint: 'Pick where giveaways are announced.' },
    { id: 'events', label: 'Events channel', done: has.events, hint: 'Pick where events are announced.' },
    { id: 'suggestions', label: 'Suggestions', done: has.suggestions, hint: 'Let members share ideas.' },
    { id: 'automod', label: 'Automod', done: has.automod, hint: 'Turn on the basic filters.' },
    { id: 'antinuke', label: 'Anti-nuke', done: has.antinuke, hint: 'Catch mass deletes, bans and channel spam automatically.' },
    { id: 'antiraid', label: 'Anti-raid', done: has.antiraid, hint: 'Flag suspicious join waves.' },
  ];
  const last = historyOf(d.store, g.id)[0];
  return { guild: { id: g.id, name: s.name, icon: s.icon, members: s.memberCount, channels: s.channels.filter((c) => c.type !== 'category').length, categories: s.channels.filter((c) => c.type === 'category').length, roles: s.roles.length, boosts: s.boosts ?? 0 },
    bot: s.bot, checklist, progress: Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100), presets: PRESETS.map((p) => ({ id: p.id, label: p.label, blurb: p.blurb, icon: p.icon, modules: p.modules, channels: p.extra.map((e) => e.name) })),
    modules: MODULES.map((m) => ({ id: m.id, label: m.label, desc: m.desc, icon: m.icon })), running: isRunning(g.id), last: last ? view(last) : null };
}
export function plan(d: D, g: Guild, preset: unknown, rawMods: unknown): R<ReturnType<typeof planFor>> {
  if (typeof preset !== 'string' || !presetOf(preset)) return fail('Choose a server type.'); const m = mods(rawMods); if (m === 'bad') return fail('Modules must be a list of module ids.');
  return { ok: true, data: planFor(d, g, preset, m) };
}
export function run(d: D, g: Guild, m: GuildMember, b: { preset?: unknown; modules?: unknown; confirm?: unknown }): R<{ id: string }> {
  const no = needAdmin(m); if (no) return fail(no); if (b?.confirm !== true) return fail('Confirm the setup before it runs.');
  if (typeof b.preset !== 'string') return fail('Choose a server type.'); const sel = mods(b.modules); if (sel === 'bad') return fail('Modules must be a list of module ids.');
  const r = startRun(d, g, m.id, b.preset, sel); if (!r.ok) return fail(r.error); void r.done.catch(() => {}); return { ok: true, data: { id: r.id } };
}
export const runs = (d: D, g: Guild) => ({ runs: historyOf(d.store, g.id).map(view), running: isRunning(g.id) });
export function runById(d: D, g: Guild, id: string): R<ReturnType<typeof view>> { const r = runOf(d.store, g.id, id); return r ? { ok: true, data: view(r) } : fail('Run not found.'); }
export function cancel(d: D, g: Guild, m: GuildMember, id: string): R { const no = needAdmin(m); if (no) return fail(no); return cancelRun(d, g.id, id) ? { ok: true } : fail('That run is not running.'); }
export async function undo(d: D, g: Guild, m: GuildMember, id: string, confirm: unknown): Promise<R<{ undone: number; kept: number }>> {
  const no = needAdmin(m); if (no) return fail(no); if (confirm !== true) return fail('Confirm the undo first.');
  const r = await rollback(d, g, id, m.id); return r.ok ? { ok: true, data: { undone: r.undone, kept: r.kept } } : fail(r.error);
}
