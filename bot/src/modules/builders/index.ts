// Panel builders: one staff-only card per feature with menus for channels and roles, buttons for options, a modal for text,
// and action buttons. Edits stay in a draft; Publish runs the feature's existing commands, so every permission and safety
// check those commands have still applies. Nothing changes for members until a builder action runs.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, RoleSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild, type GuildMember } from 'discord.js';
import { direct, exec } from '../../core/dispatch.ts';
import type { Deps, Handler, Module, Reply } from '../../core/types.ts';
import { catalog } from '../../registry/defs.ts';
import { edit, panel } from '../../ui/componentsV2.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { cfgOf as ticketCfg } from '../tickets/config.ts';
import { cfgOf as verifyCfg } from '../verification/index.ts';
import { roleProblem } from '../rolebuilder.ts';
import * as wizard from '../giveaways/wizard.ts';
import { eph, gcfg, setGcfg } from '../util.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

type V = string | number | boolean | string[];
type Draft = Record<string, V>;
export type Field =
  | { t: 'channel'; key: string; label: string; category?: boolean; optional?: boolean }
  | { t: 'role'; key: string; label: string; optional?: boolean }
  | { t: 'roles'; key: string; label: string; max: number }
  | { t: 'text'; key: string; label: string; max: number; long?: boolean; optional?: boolean }
  | { t: 'cycle'; key: string; label: string; options: (string | number)[]; show?: (v: any) => string }
  | { t: 'toggle'; key: string; label: string };
interface Ctx { d: Deps; g: Guild; actor: GuildMember; i: any; v: Draft }
interface Action { label: string; emoji: string; style?: ButtonStyle; run: (x: Ctx) => Promise<Reply[]> }
export interface Spec { kind: string; root: string; title: string; perm: bigint; permName: string; load: (d: Deps, gid: string) => Draft; fields: Field[]; actions: Action[] }

const ch = (g: Guild, id: V) => (id ? g.channels.cache.get(String(id)) : undefined);
const rl = (g: Guild, id: V) => (id ? g.roles.cache.get(String(id)) : undefined);
const mentions = (ids: V) => (Array.isArray(ids) ? ids.map((r) => `<@&${r}>`).join(' ') : '');
/** Run an existing command as the builder's user. Pressing the builder button is the confirmation. */
const cmd = async (x: Ctx, root: string, name: string, a: Record<string, any>): Promise<Reply> => {
  const base = catalog.base(root, name); if (!base) return `⚠️ /${root} ${name} is not available.`;
  return exec(x.d, { guild: x.g, actor: x.actor, channel: x.i.channel, interaction: x.i, confirmed: true }, direct(base), Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== '')));
};
const hours = (v: any) => (v ? `${v}h` : 'Off');

// ── The builders ─────────────────────────────────────────────────────────────
export const SPECS: Spec[] = [
  { kind: 'ticket', root: 'ticket', title: `${EM.community.ticket} Ticket Panel Builder`, perm: P.ManageGuild, permName: 'Manage Server',
    load: (d, gid) => { const c = ticketCfg(d.store, gid); return { panel: '', log: c.log ?? '', transcripts: c.transcripts ?? '', category: '', staff: '', title: 'Need help?', description: 'Pick a topic below and a private ticket will open for you.', style: 'buttons', maxOpen: c.maxOpen, closeReason: c.closeReason, dmTranscript: c.dmTranscript, remind: c.remindHours ?? 0 }; },
    fields: [
      { t: 'channel', key: 'panel', label: 'Channel for the ticket panel' }, { t: 'channel', key: 'log', label: 'Ticket log channel', optional: true },
      { t: 'channel', key: 'transcripts', label: 'Transcript channel', optional: true }, { t: 'channel', key: 'category', label: 'Category for new tickets', category: true, optional: true },
      { t: 'role', key: 'staff', label: 'Support staff role', optional: true },
      { t: 'text', key: 'title', label: 'Panel title', max: 100 }, { t: 'text', key: 'description', label: 'Panel text', max: 1000, long: true, optional: true },
      { t: 'cycle', key: 'style', label: 'Style', options: ['buttons', 'select'], show: (v) => (v === 'select' ? 'Dropdown' : 'Buttons') },
      { t: 'cycle', key: 'maxOpen', label: 'Open per user', options: [1, 2, 3, 5] }, { t: 'cycle', key: 'remind', label: 'Remind after', options: [0, 12, 24, 48], show: hours },
      { t: 'toggle', key: 'closeReason', label: 'Close reason' }, { t: 'toggle', key: 'dmTranscript', label: 'DM transcript' },
    ],
    actions: [
      { label: 'Add starter ticket types', emoji: '🧩', run: async (x) => [await cmd(x, 'ticket', 'quicksetup', { category: ch(x.g, x.v.category), role: rl(x.g, x.v.staff), log: ch(x.g, x.v.log) })] },
      { label: 'Save & publish panel', emoji: '🚀', style: ButtonStyle.Success, run: async (x) => [
        await cmd(x, 'ticket', 'setup', { log: ch(x.g, x.v.log), transcripts: ch(x.g, x.v.transcripts), max_open: x.v.maxOpen, close_reason: x.v.closeReason, dm_transcript: x.v.dmTranscript, remind_hours: x.v.remind }),
        await cmd(x, 'ticket', 'panel', { channel: ch(x.g, x.v.panel), style: x.v.style, title: x.v.title, description: x.v.description })] },
    ] },

  { kind: 'welcome', root: 'welcome', title: '👋 Welcome Builder', perm: P.ManageGuild, permName: 'Manage Server',
    load: (d, gid) => { const w = gcfg<any>(d.store, gid, 'welcome', {}); return { welcome: w.welcome?.ch ?? '', leave: w.leave?.ch ?? '', boost: w.boost?.ch ?? '', welcomeMsg: w.welcome?.msg ?? '', leaveMsg: w.leave?.msg ?? '', boostMsg: w.boost?.msg ?? '' }; },
    fields: [
      { t: 'channel', key: 'welcome', label: 'Welcome channel (empty = off)', optional: true }, { t: 'channel', key: 'leave', label: 'Goodbye channel (empty = off)', optional: true },
      { t: 'channel', key: 'boost', label: 'Boost thank-you channel (empty = off)', optional: true },
      { t: 'text', key: 'welcomeMsg', label: 'Welcome message ({user} {server})', max: 500, long: true, optional: true },
      { t: 'text', key: 'leaveMsg', label: 'Goodbye message', max: 500, long: true, optional: true }, { t: 'text', key: 'boostMsg', label: 'Boost message', max: 500, long: true, optional: true },
    ],
    actions: [
      { label: 'Save', emoji: '💾', style: ButtonStyle.Success, run: async (x) => {
        const out: Reply[] = [], w = gcfg<any>(x.d.store, x.g.id, 'welcome', {});
        for (const k of ['welcome', 'leave', 'boost']) {
          if (x.v[k]) out.push(await cmd(x, 'welcome', 'set', { kind: k, channel: ch(x.g, x.v[k]), message: x.v[`${k}Msg`] || undefined }));
          else if (w[k]) { delete w[k]; setGcfg(x.d.store, x.g.id, 'welcome', w); out.push(`✅ ${k} card turned off.`); }
        }
        return out.length ? out : ['Pick at least one channel first.'];
      } },
      { label: 'Preview welcome', emoji: '👀', run: async (x) => [await cmd(x, 'welcome', 'test', { kind: 'welcome' })] },
    ] },

  { kind: 'verify', root: 'verify', title: '✅ Verification Builder', perm: P.ManageGuild, permName: 'Manage Server',
    load: (d, gid) => { const c = verifyCfg(d.store, gid); return { role: c?.role ?? '', channel: c?.channel ?? '', unverified: c?.unverified ?? '', log: c?.logChannel ?? '', mode: c?.mode ?? 'button', difficulty: c?.difficulty ?? 'medium', failure: c?.failure ?? 'cooldown', minAge: c?.minAgeDays ?? 0, kick: c?.kickAfterHours ?? 0, tries: c?.maxTries ?? 3, dm: c?.welcomeDm ?? false }; },
    fields: [
      { t: 'role', key: 'role', label: 'Role given after verifying' }, { t: 'channel', key: 'channel', label: 'Channel for the verify gate' },
      { t: 'role', key: 'unverified', label: 'Role while unverified', optional: true }, { t: 'channel', key: 'log', label: 'Verification log channel', optional: true },
      { t: 'cycle', key: 'mode', label: 'Check', options: ['button', 'captcha', 'hybrid'], show: (v) => ({ button: 'Button', captcha: 'Captcha', hybrid: 'Age + captcha' } as any)[v] },
      { t: 'cycle', key: 'difficulty', label: 'Difficulty', options: ['easy', 'medium', 'hard'] },
      { t: 'cycle', key: 'failure', label: 'On fail', options: ['silent', 'cooldown', 'quarantine', 'kick'] },
      { t: 'cycle', key: 'minAge', label: 'Min account age', options: [0, 1, 3, 7, 14, 30], show: (v) => (v ? `${v}d` : 'Any') },
      { t: 'cycle', key: 'kick', label: 'Kick unverified after', options: [0, 6, 12, 24, 48, 72], show: hours },
      { t: 'cycle', key: 'tries', label: 'Tries', options: [1, 3, 5, 10] }, { t: 'toggle', key: 'dm', label: 'Welcome DM' },
    ],
    actions: [{ label: 'Save & post gate', emoji: '🚀', style: ButtonStyle.Success, run: async (x) => [
      await cmd(x, 'verify', 'setup', { role: rl(x.g, x.v.role), channel: ch(x.g, x.v.channel), mode: x.v.mode, difficulty: x.v.difficulty, failure: x.v.failure, min_age: x.v.minAge || undefined }),
      await cmd(x, 'verify', 'config', { log_channel: ch(x.g, x.v.log), unverified_role: rl(x.g, x.v.unverified), kick_after_hours: x.v.kick, max_tries: x.v.tries, welcome_dm: x.v.dm })] }] },

  { kind: 'onboard', root: 'onboard', title: `${EM.information.logs} Onboarding Builder`, perm: P.ManageRoles, permName: 'Manage Roles',
    load: (d, gid) => { const c = d.store.get<any>('cfg:onboard', gid); return { channel: c?.channel ?? '', template: 'community', rules: c?.rules ?? '', starter: c?.starter ?? [], interests: c?.interests ?? [] }; },
    fields: [
      { t: 'channel', key: 'channel', label: 'Rules channel' }, { t: 'roles', key: 'starter', label: 'Starter roles given on accept', max: 10 },
      { t: 'roles', key: 'interests', label: 'Interest roles members can pick', max: 25 },
      { t: 'text', key: 'rules', label: 'Your rules (empty = use the template)', max: 3000, long: true, optional: true },
      { t: 'cycle', key: 'template', label: 'Template', options: ['community', 'gaming', 'study', 'creative'] },
    ],
    actions: [{ label: 'Save & post rules', emoji: '🚀', style: ButtonStyle.Success, run: async (x) => [await cmd(x, 'onboard', 'setup', { channel: ch(x.g, x.v.channel), template: x.v.template, rules: x.v.rules || undefined, starter_roles: mentions(x.v.starter), interests: mentions(x.v.interests) })] }] },

  { kind: 'suggest', root: 'suggest', title: '💡 Suggestions Builder', perm: P.ManageGuild, permName: 'Manage Server',
    load: (d, gid) => { const c = d.store.get<any>('cfg:suggest', gid); return { channel: c?.channel ?? '', reviewer: c?.role ?? '', anon: c?.anon ?? true }; },
    fields: [{ t: 'channel', key: 'channel', label: 'Suggestions channel' }, { t: 'role', key: 'reviewer', label: 'Reviewer role (besides Manage Server)', optional: true }, { t: 'toggle', key: 'anon', label: 'Anonymous posts' }],
    actions: [
      { label: 'Save', emoji: '💾', run: async (x) => [await cmd(x, 'suggest', 'setup', { channel: ch(x.g, x.v.channel), anonymous: x.v.anon, reviewer: rl(x.g, x.v.reviewer), post: false })] },
      { label: 'Save & post button', emoji: '🚀', style: ButtonStyle.Success, run: async (x) => [await cmd(x, 'suggest', 'setup', { channel: ch(x.g, x.v.channel), anonymous: x.v.anon, reviewer: rl(x.g, x.v.reviewer), post: true })] },
    ] },

  { kind: 'giveaway', root: 'giveaway', title: `${EM.community.giveaway} Giveaway Builder`, perm: P.ManageGuild, permName: 'Manage Server',
    load: () => ({ prize: '', description: '', channel: '', ping: '', required: '', duration: '1d', winners: 1 }),
    fields: [
      { t: 'channel', key: 'channel', label: 'Giveaway channel' }, { t: 'role', key: 'ping', label: 'Role to ping', optional: true }, { t: 'role', key: 'required', label: 'Role required to enter', optional: true },
      { t: 'text', key: 'prize', label: 'Prize', max: 200 }, { t: 'text', key: 'description', label: 'Description', max: 1000, long: true, optional: true },
      { t: 'cycle', key: 'duration', label: 'Runs for', options: ['30m', '1h', '6h', '12h', '1d', '3d', '1w'] }, { t: 'cycle', key: 'winners', label: 'Winners', options: [1, 2, 3, 5, 10] },
    ],
    actions: [{ label: 'Start giveaway', emoji: '🚀', style: ButtonStyle.Success, run: async (x) => (x.v.prize ? [await cmd(x, 'giveaway', 'create', { prize: x.v.prize, duration: x.v.duration, winners: x.v.winners, channel: ch(x.g, x.v.channel), description: x.v.description, ping_role: rl(x.g, x.v.ping), role: rl(x.g, x.v.required) })] : ['Set the prize first (✏️ Edit text).']) }] },
];
const spec = (kind: string) => SPECS.find((s) => s.kind === kind);

// ── Card + interactions ──────────────────────────────────────────────────────
const key = (gid: string, kind: string) => `${gid}:${kind}`;
const draftOf = (d: Deps, gid: string, s: Spec) => ({ ...s.load(d, gid), ...(d.store.get<Draft>('bdraft', key(gid, s.kind)) ?? {}) });
const shown = (f: Field, v: V): string => {
  if (f.t === 'channel') return v ? `<#${v}>` : '*not set*';
  if (f.t === 'role') return v ? `<@&${v}>` : '*not set*';
  if (f.t === 'roles') return Array.isArray(v) && v.length ? v.map((r) => `<@&${r}>`).join(' ') : '*none*';
  if (f.t === 'toggle') return v ? 'On' : 'Off';
  if (f.t === 'cycle') return f.show ? f.show(v) : String(v);
  const t = String(v ?? ''); return t ? (t.length > 120 ? `${t.slice(0, 120)}…` : t).replace(/\n/g, ' ') : '*empty*';
};
const id = (s: Spec, part: string) => `builders:${s.kind}:${part}`;
const rowsOf = (btns: ButtonBuilder[]) => Array.from({ length: Math.ceil(btns.length / 5) }, (_, k) => new ActionRowBuilder<ButtonBuilder>().addComponents(btns.slice(k * 5, k * 5 + 5)));

export function card(s: Spec, v: Draft, dirty: boolean) {
  const controls: ActionRowBuilder<any>[] = [];
  s.fields.forEach((f, n) => {
    if (f.t === 'channel') controls.push(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(new ChannelSelectMenuBuilder().setCustomId(id(s, `f${n}`)).setPlaceholder(`📍 ${f.label}`)
      .setChannelTypes(...(f.category ? [ChannelType.GuildCategory] : [ChannelType.GuildText, ChannelType.GuildAnnouncement])).setMinValues(f.optional ? 0 : 1).setMaxValues(1).setDefaultChannels(v[f.key] ? [String(v[f.key])] : [])));
    if (f.t === 'role' || f.t === 'roles') controls.push(new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(new RoleSelectMenuBuilder().setCustomId(id(s, `f${n}`)).setPlaceholder(`🏷️ ${f.label}`)
      .setMinValues(f.t === 'role' && !f.optional ? 1 : 0).setMaxValues(f.t === 'roles' ? f.max : 1).setDefaultRoles(f.t === 'roles' ? (v[f.key] as string[]) ?? [] : v[f.key] ? [String(v[f.key])] : [])));
  });
  const opts = s.fields.map((f, n) => [f, n] as const).filter(([f]) => f.t === 'cycle' || f.t === 'toggle')
    .map(([f, n]) => new ButtonBuilder().setCustomId(id(s, `f${n}`)).setLabel(`${f.label}: ${shown(f, v[f.key])}`.slice(0, 80)).setStyle(f.t === 'toggle' && v[f.key] ? ButtonStyle.Primary : ButtonStyle.Secondary));
  if (s.fields.some((f) => f.t === 'text')) opts.unshift(new ButtonBuilder().setCustomId(id(s, 'tx')).setEmoji('✏️').setLabel('Edit text').setStyle(ButtonStyle.Secondary));
  controls.push(...rowsOf(opts), ...rowsOf(s.actions.map((a, n) => new ButtonBuilder().setCustomId(id(s, `a${n}`)).setEmoji(a.emoji).setLabel(a.label).setStyle(a.style ?? ButtonStyle.Secondary))));
  const lines = s.fields.filter((f) => f.t !== 'cycle' && f.t !== 'toggle').map((f) => `**${f.label.replace(/ \(.*\)$/, '')}** · ${shown(f, v[f.key])}`);
  return panel({ title: s.title, badge: `-# ${dirty ? '🟡 Draft · unsaved changes' : '🟢 Matches the live settings'}`, thumbnail: false, dividers: true, ephemeral: true, accent: dirty ? COLOR.warn : COLOR.brand,
    body: [lines.join('\n')], controls, footer: `${sig('Builder')} · nothing changes for members until you press a 🚀 / 💾 button` });
}

const ok = (r: Reply) => typeof r !== 'string' || /^(✅|🗑️|🎉|📋)/u.test(r);
const text = (r: Reply) => (typeof r === 'string' ? r : (r as any)?.content ?? '✅ Done.');

export async function handle(i: any, d: Deps) {
  const [, kind, part] = i.customId.split(':'), s = spec(kind); if (!s) return void i.reply(eph('This builder no longer exists.'));
  if (!i.memberPermissions?.has(s.perm)) return void i.reply(eph(`⛔ You need ${s.permName} to use this builder.`));
  const k = key(i.guildId, s.kind), v = draftOf(d, i.guildId, s);
  const save = () => d.store.set('bdraft', k, v), show = () => i.update(edit(card(s, v, true)));
  if (part === 'tx') {
    const m = new ModalBuilder().setCustomId(id(s, 'txm')).setTitle(s.title.replace(/^\S+\s/, '').slice(0, 45));
    for (const f of s.fields) if (f.t === 'text') m.addLabelComponents(new LabelBuilder().setLabel(f.label.slice(0, 45)).setTextInputComponent(new TextInputBuilder().setCustomId(f.key).setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(f.max).setRequired(!f.optional).setValue(String(v[f.key] ?? '').slice(0, f.max))));
    return void i.showModal(m);
  }
  if (part === 'txm') { for (const f of s.fields) if (f.t === 'text') v[f.key] = i.fields.getTextInputValue(f.key).trim(); save(); return void (await show()); }
  if (part.startsWith('f')) {
    const f = s.fields[Number(part.slice(1))]; if (!f) return;
    if (f.t === 'cycle') { const o = f.options, at = o.indexOf(v[f.key] as any); v[f.key] = o[(at + 1) % o.length]; }
    else if (f.t === 'toggle') v[f.key] = !v[f.key];
    else if (f.t === 'channel') v[f.key] = i.values[0] ?? '';
    else if (f.t === 'role' || f.t === 'roles') {
      const bad: string[] = [], keep = (i.values as string[]).filter((rid) => { const r = i.guild.roles.cache.get(rid), why = roleProblem(i.guild, i.member, r); if (why) bad.push(`${r?.name ?? rid} ${why}`); return !why; });
      v[f.key] = f.t === 'roles' ? keep : keep[0] ?? ''; save(); await show(); if (bad.length) await i.followUp(eph(`⚠️ Skipped: ${bad.join('; ')}.`)); return;
    }
    save(); return void (await show());
  }
  if (part.startsWith('a')) {
    const a = s.actions[Number(part.slice(1))]; if (!a) return;
    await i.deferUpdate();
    const res = await a.run({ d, g: i.guild, actor: i.member, i, v }), good = res.every(ok);
    if (good) d.store.del('bdraft', k); else save();
    await i.editReply(edit(card(s, good ? draftOf(d, i.guildId, s) : v, !good))).catch(() => {});
    const preview = res.find((r) => typeof r !== 'string' && (r as any)?.embeds) as any;
    await i.followUp({ ...(preview ?? {}), content: res.map(text).filter(Boolean).join('\n').slice(0, 1900) || '✅ Done.', flags: MessageFlags.Ephemeral }).catch(() => {});
  }
}

export const H: Record<string, Handler> = Object.fromEntries(SPECS.map((s) => [`${s.root}.builder`, (async (c) => {
  if (!c.actor.permissions.has(s.perm)) return `⛔ You need ${s.permName} to use this builder.`;
  const d = { store: c.store, client: c.client } as Deps, saved = c.store.get<Draft>('bdraft', key(c.guild.id, s.kind));
  return card(s, draftOf(d, c.guild.id, s), !!saved);
}) as Handler]));
// /giveaway builder opens the four-step wizard with a live preview (giveaways/wizard.ts). The one-page spec above stays so builder messages that were already open keep working.
H['giveaway.builder'] = async (c) => (c.actor.permissions.has(P.ManageGuild) ? wizard.open(c.guild, c.actor.id, c.channel) : '⛔ You need Manage Server to use this builder.');
export const component: Module['component'] = (i, d) => handle(i, d);
