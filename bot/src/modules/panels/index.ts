// ECLIPSE Control Center: one private, navigable panel over every feature. It reads each feature's own config for the
// status read-outs and changes settings only by running the feature's existing command handler through exec(), so
// permission checks, confirmations, cooldowns and audit logging are exactly the same as for the slash command.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, FileUploadBuilder, LabelBuilder, ModalBuilder, PermissionFlagsBits as P, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, type Guild, type GuildMember,
} from 'discord.js';
import { catalog } from '../../registry/defs.ts';
import type { Base } from '../../registry/catalog.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { direct, exec } from '../../core/dispatch.ts';
import { gate, refuse } from '../../core/guard.ts';
import { MODULE_NAMES } from '../../core/modules.ts';
import { resolveLogChannelId, type AuditRec } from '../../core/audit.ts';
import { auditV2, edit, editFor, panel, rows, V2, type V2Payload } from '../../ui/componentsV2.ts';
import { notice } from '../../ui/cards.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { staffTier } from '../staff/tiers.ts';
import { render as dashTab } from '../security/dashboard.ts';
import { FEATURES, SECTION_IDS, SECTIONS, featureById, type Feature, type SectionId, type Status } from './features.ts';

type D = Pick<Deps, 'client' | 'store'>;
interface Ctx { d: D; g: Guild; m: GuildMember }
const GATE = { feature: 'panels.controlcenter', module: 'panels', perms: P.ManageGuild, grant: 2, ms: 300 };
const NOT_TOGGLEABLE = new Set(['core', 'panels', 'help', 'prefix']);

// ── small builders ──────────────────────────────────────────────────────────
const btn = (id: string, label: string, style = ButtonStyle.Secondary, emoji?: string, disabled = false) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled); if (emoji) b.setEmoji(emoji); return b;
};
const row = (...c: any[]) => new ActionRowBuilder<any>().addComponents(...c);
/** Home · Back · Refresh · Close. `self` and `parent` are view ids (see view()). Ids differ so Discord accepts them together. */
export const navRow = (self: string, parent: string | null) => row(
  btn('panels:go:h', 'Home', ButtonStyle.Secondary, '🏠', self === 'h'),
  btn(`panels:back:${parent ?? 'h'}`, 'Back', ButtonStyle.Secondary, '◀️', !parent),
  btn(`panels:re:${self}`, 'Refresh', ButtonStyle.Secondary, '🔄'),
  btn('panels:x', 'Close', ButtonStyle.Danger, '✖️'));
const sectionSelect = (current?: SectionId) => row(new StringSelectMenuBuilder().setCustomId('panels:nav').setPlaceholder('🧭 Jump to a section')
  .addOptions([{ label: 'Overview', value: 'h', emoji: '🎛️', default: !current }, ...SECTION_IDS.map((id) => ({ label: SECTIONS[id].name, value: id, emoji: SECTIONS[id].emoji, description: SECTIONS[id].desc.slice(0, 100), default: id === current }))]));
const icon = (g: Guild) => g.iconURL?.({ size: 256 }) ?? undefined;
const frame = (g: Guild, o: { title: string; badge?: string; accent?: number; body: string[]; controls: ActionRowBuilder<any>[]; ctx: string }) =>
  panel({ title: o.title, badge: o.badge, accent: o.accent ?? COLOR.brand, thumbUrl: icon(g), thumbnail: !!icon(g), dividers: true, body: o.body, controls: o.controls, ephemeral: true, footer: sig(`Control Center · ${o.ctx}`) });

const disabledMods = (d: D, gid: string): string[] => d.store.get<any>('cfg:cfg', gid)?.disabled ?? [];
const statusOf = (f: Feature, d: D, g: Guild): Status => { try { return f.status(d.store, g); } catch { return { on: null, facts: [] }; } };
const dot = (on: boolean | null, off = false) => (off ? '🚫' : on === true ? '🟢' : on === false ? '⚪' : '▫️');
const stateWord = (on: boolean | null, off = false) => (off ? 'Module switched off' : on === true ? 'On' : on === false ? 'Off' : 'Not set up');
const ago = (ms: number) => { const m = Math.floor(ms / 60_000); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`; };

// ── Overview ────────────────────────────────────────────────────────────────
const BOT_PERMS: [bigint, string][] = [[P.ManageRoles, 'Manage Roles'], [P.ManageChannels, 'Manage Channels'], [P.BanMembers, 'Ban Members'], [P.KickMembers, 'Kick Members'], [P.ModerateMembers, 'Timeout Members'], [P.ManageMessages, 'Manage Messages'], [P.ViewAuditLog, 'View Audit Log'], [P.ManageWebhooks, 'Manage Webhooks']];

/** Real problems worth an admin's attention, from stored config and the bot's own permissions. Pure enough to test. */
export function warnings(d: D, g: Guild, now = Date.now()): string[] {
  const s = d.store, w: string[] = [], st = (id: string) => statusOf(featureById(id)!, d, g).on;
  if (st('antinuke') !== true) w.push('Anti-Nuke is off. Turn it on in **Security → Anti-Nuke**.');
  if (!resolveLogChannelId(s, g.id, 'security')) w.push('No channel receives security alerts. Set one in **Logs → Logging**.');
  if (st('logging') !== true) w.push('Logging is off, so actions are not posted anywhere.');
  const snaps = s.entries<any>('snap', `${g.id}:`).map(([, v]) => v.ts as number).sort((a, b) => b - a);
  if (!snaps.length) w.push('There are no backups yet. Make one in **Backups**.');
  else if (now - snaps[0] > 7 * 86_400_000) w.push(`The newest backup is ${Math.floor((now - snaps[0]) / 86_400_000)} days old.`);
  if (st('verification') === null) w.push('Verification is not set up.');
  const me = g.members?.me, missing = me && !me.permissions.has(P.Administrator) ? BOT_PERMS.filter(([p]) => !me.permissions.has(p)).map(([, n]) => n) : [];
  if (missing.length) w.push(`ECLIPSE is missing permissions: ${missing.join(', ')}.`);
  const off = disabledMods(d, g.id); if (off.length) w.push(`${off.length} module${off.length === 1 ? ' is' : 's are'} switched off: ${off.slice(0, 6).map((x) => `\`${x}\``).join(', ')}.`);
  return w;
}

const activity = (d: D, gid: string, k: number) => (d.store.get<AuditRec[]>('audit', gid) ?? []).slice(-k).reverse()
  .map((x) => `> <t:${Math.floor(x.ts / 1000)}:R> ${x.phase === 'fail' ? '❌' : x.phase === 'deny' ? '⛔' : '✅'} \`${String(x.feature).slice(0, 40)}\` · <@${x.userId}>`).join('\n');

export function home(c: Ctx): V2Payload {
  const { d, g } = c, off = new Set(disabledMods(d, g.id));
  const all = FEATURES.map((f) => ({ f, st: statusOf(f, d, g) })), setUp = all.filter((x) => x.st.on !== null).length;
  const on = (id: string) => { const x = all.find((y) => y.f.id === id)!; return `${dot(x.st.on, off.has(x.f.modules[0]))} ${x.f.name}`; };
  const w = warnings(d, g), recent = activity(d, g.id, 5);
  const created = Math.floor(((g as any).createdTimestamp ?? Date.now()) / 1000), ping = d.client?.ws?.ping ?? -1;
  return frame(g, {
    title: '🌑 ECLIPSE Control Center', badge: `-# ${g.name} · ${((g as any).memberCount ?? 0).toLocaleString()} members`, ctx: 'Overview', accent: w.length ? COLOR.warn : COLOR.brand,
    body: [
      `**🏰 Server** · owner <@${g.ownerId}> · created <t:${created}:D>\n${rows([['Channels', String((g as any).channels?.cache?.size ?? '—')], ['Roles', String((g as any).roles?.cache?.size ?? '—')], ['Boosts', String((g as any).premiumSubscriptionCount ?? 0)]])}`,
      `**🤖 ECLIPSE** · 🟢 online · ping ${ping >= 0 ? `${ping}ms` : '—'} · up ${ago(process.uptime() * 1000)} · storage \`${(d.store as any).backend ?? 'unknown'}\`\n**Features set up** · ${setUp}/${FEATURES.length}`,
      `**🛡️ Security**\n${['antinuke', 'antiraid', 'automod', 'verification'].map(on).join(' · ')}`,
      w.length ? `**⚠️ Needs attention**\n${w.map((x) => `> ${x}`).join('\n')}` : '**✅ No warnings.** Everything checked here looks fine.',
      `**🕑 Recent activity**\n${recent || '> Nothing recorded yet.'}`,
    ],
    controls: [sectionSelect(), row(btn('panels:go:s.security', 'Security', ButtonStyle.Primary, '🛡️'), btn('panels:go:s.moderation', 'Moderation', ButtonStyle.Secondary, '🔨'), btn('panels:go:s.logs', 'Logs', ButtonStyle.Secondary, '📜'), btn('panels:go:s.backups', 'Backups', ButtonStyle.Secondary, '💾')), navRow('h', null)],
  });
}

// ── Section ─────────────────────────────────────────────────────────────────
export function section(c: Ctx, id: SectionId): V2Payload {
  const { d, g } = c, sec = SECTIONS[id], off = new Set(disabledMods(d, g.id)), list = FEATURES.filter((f) => f.section === id);
  const lines = list.map((f) => { const st = statusOf(f, d, g), x = off.has(f.modules[0]), fact = st.facts[0]; return `${dot(st.on, x)} ${f.emoji} **${f.name}** — ${x ? 'module switched off' : fact ? `${fact[0]}: ${fact[1]}` : stateWord(st.on)}`; });
  const extra = id === 'logs' ? [`**🕑 Recently logged**\n${activity(d, g.id, 8) || '> Nothing recorded yet.'}`] : [];
  return frame(g, {
    title: `${sec.emoji} ${sec.name}`, badge: `-# ${sec.desc}`, ctx: sec.name,
    body: [lines.join('\n'), ...extra, '-# 🟢 on · ⚪ off · ▫️ not set up · 🚫 module switched off. Pick a feature below to view or change it.'],
    controls: [sectionSelect(id), row(new StringSelectMenuBuilder().setCustomId('panels:feat').setPlaceholder('Open a feature').addOptions(list.slice(0, 25).map((f) => ({ label: f.name, value: f.id, emoji: f.emoji, description: f.desc.slice(0, 100) })))), navRow(`s.${id}`, 'h')],
  });
}

// ── Feature ─────────────────────────────────────────────────────────────────
/** The existing commands that belong to a feature. */
export function commandsFor(f: Feature): Base[] {
  const seen = new Set<string>();
  return catalog.bases.filter((b) => f.modules.includes(b.module) && f.roots.includes(b.root) && !b.ctx)
    .filter((b) => { const k = `${b.root} ${b.name}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
const toggleable = (f: Feature) => MODULE_NAMES.includes(f.modules[0]) && !NOT_TOGGLEABLE.has(f.modules[0]);
const cmdLabel = (b: Base) => (b.root === b.name ? `/${b.root}` : `/${b.root} ${b.name}`);

export function feature(c: Ctx, fid: string, note?: string): V2Payload {
  const { d, g } = c, f = featureById(fid)!, st = statusOf(f, d, g), off = disabledMods(d, g.id).includes(f.modules[0]), cmds = commandsFor(f);
  const tools = [...(f.panel ? [btn(`panels:open:${f.id}`, 'Open panel', ButtonStyle.Primary, '🎛️')] : []), ...(f.tab ? [btn(`panels:tab:${f.id}`, 'Detailed view', ButtonStyle.Secondary, '📋')] : []),
    ...(toggleable(f) ? [btn(`panels:tog:${f.id}`, off ? 'Switch module on' : 'Switch module off', off ? ButtonStyle.Success : ButtonStyle.Danger, off ? '▶️' : '⏸️')] : [])];
  return frame(g, {
    title: `${f.emoji} ${f.name}`, badge: `-# ${dot(st.on, off)} ${stateWord(st.on, off)} · ${SECTIONS[f.section].name}`, ctx: f.name, accent: off ? COLOR.neutral : st.on === false ? COLOR.warn : COLOR.brand,
    body: [...(note ? [note.slice(0, 1500)] : []), f.desc, ...(st.facts.length ? [rows(st.facts)] : []),
      cmds.length ? `**Settings & actions** · ${cmds.length} command${cmds.length === 1 ? '' : 's'}${cmds.length > 25 ? ' (first 25 shown)' : ''}. Pick one below: you fill in its options here, then **Save** runs it with the same checks as the slash command.` : 'This feature has no settings to change here.'],
    controls: [...(cmds.length ? [row(new StringSelectMenuBuilder().setCustomId(`panels:cmd:${f.id}`).setPlaceholder('⚙️ Change a setting or run an action').addOptions(cmds.slice(0, 25).map((b) => ({ label: cmdLabel(b).slice(0, 100), value: `${b.root}.${b.name}`, description: b.desc.slice(0, 100), emoji: b.risk ? '⚠️' : '⚙️' }))))] : []),
      ...(tools.length ? [row(...tools)] : []), navRow(`f.${f.id}`, `s.${f.section}`)],
  });
}

// ── Command form ────────────────────────────────────────────────────────────
interface Draft { fid: string; key: string; v: Record<string, string | number | boolean>; ts: number; files?: Record<string, any> }
const drafts = new Map<string, Draft>(), DRAFT_MS = 30 * 60_000, MAX_SELECTS = 5;
const draftKey = (msgId: string, uid: string) => `${msgId}:${uid}`;
const sweep = (now = Date.now()) => { for (const [k, x] of drafts) if (now - x.ts > DRAFT_MS) drafts.delete(k); };
const baseOf = (key: string) => { const [root, name] = key.split('.'); return catalog.bases.find((b) => b.root === root && b.name === name && !b.ctx); };
const choicesOf = (b: Base, n: string) => b.axes.find(([k]) => k === n)?.[1];
/** Which options get a picker (channel, role, user, yes/no, short choice list) and which go in the text form. */
export function layout(b: Base) {
  const opts = b.opts.filter((o) => o.t !== 'a'), pick = opts.filter((o) => 'cru b'.includes(o.t) || ((choicesOf(b, o.n)?.length ?? 99) <= 25));
  const selects = pick.slice(0, MAX_SELECTS), sel = new Set(selects.map((o) => o.n));
  return { opts, selects, text: opts.filter((o) => !sel.has(o.n)), files: b.opts.filter((o) => o.t === 'a') };
}
const show = (t: string, v: unknown) => (v === undefined || v === '' ? '—' : t === 'c' ? `<#${v}>` : t === 'r' ? `<@&${v}>` : t === 'u' ? `<@${v}>` : t === 'b' ? (v ? 'yes' : 'no') : `\`${String(v).slice(0, 80).replaceAll('`', "'")}\``);
const TYPE = { s: 'text', i: 'whole number', n: 'number', b: 'yes / no', u: 'member', r: 'role', c: 'channel', a: 'file' } as const;

export function form(c: Ctx, dr: Draft, note?: string): V2Payload {
  const f = featureById(dr.fid)!, b = baseOf(dr.key)!, { opts: plain, selects, text, files } = layout(b), opts = [...plain, ...files], self = `c.${f.id}.${dr.key}`;
  const pickers = selects.map((o) => {
    const id = `panels:fv:${o.n}`, v = dr.v[o.n], ph = `${o.n}${o.req ? ' (required)' : ''}`.slice(0, 150), ch = choicesOf(b, o.n);
    if (o.t === 'c') { const m = new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).setMinValues(0).setMaxValues(1); if (v) m.setDefaultChannels(String(v)); return row(m); }
    if (o.t === 'r') { const m = new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).setMinValues(0).setMaxValues(1); if (v) m.setDefaultRoles(String(v)); return row(m); }
    if (o.t === 'u') { const m = new UserSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).setMinValues(0).setMaxValues(1); if (v) m.setDefaultUsers(String(v)); return row(m); }
    const values = o.t === 'b' ? [['Yes', 'true'], ['No', 'false']] : (ch ?? []).map((x) => [String(x), String(x)]);
    return row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).setMinValues(0).setMaxValues(1).addOptions(values.map(([label, value]) => ({ label: label.slice(0, 100), value: value.slice(0, 100), default: v !== undefined && String(v) === value }))));
  });
  const chunks = Array.from({ length: Math.ceil(text.length / 5) }, (_, k) => text.slice(k * 5, k * 5 + 5));
  const textRow = chunks.length || files.length ? [row(...chunks.slice(0, 3).map((ch, k) => btn(`panels:txt:${k}`, `Fill in ${ch.map((o) => o.n).join(', ')}`.slice(0, 80), ButtonStyle.Primary, '✏️')),
    ...files.slice(0, 2).map((o) => btn(`panels:up:${o.n}`, `Upload ${o.n}`.slice(0, 80), ButtonStyle.Primary, '📎')))] : [];
  return frame(c.g, {
    title: `✏️ ${cmdLabel(b)}`, badge: `-# ${b.desc}`, ctx: f.name,
    body: [...(note ? [note.slice(0, 1200)] : []),
      opts.length ? opts.map((o) => `${o.req ? '**•**' : '•'} **${o.n}**${o.req ? ' *' : ''} · ${TYPE[o.t]} · ${o.t === 'a' ? (dr.files?.[o.n] ? `\`${String(dr.files[o.n].name).slice(0, 60)}\`` : '—') : show(o.t, dr.v[o.n])}`).join('\n') : 'This command has no options. Press **Save** to run it.',
      `-# * required.${b.risk ? ' This action asks you to confirm before it runs.' : ''} Your permissions are checked when you save, the same as the slash command. Unsaved changes expire after 30 minutes.`],
    controls: [...pickers, ...textRow, row(btn('panels:run', b.risk ? 'Run' : 'Save', ButtonStyle.Success, '💾'), btn(`panels:go:f.${f.id}`, 'Cancel', ButtonStyle.Secondary, '↩️')), navRow(self, `f.${f.id}`)],
  });
}

/** Form values → the argument objects a slash command would pass (User, Role, Channel, number, boolean, string). */
export async function toArgs(g: Guild, client: any, b: Base, v: Draft['v'], files: Draft['files'] = {}): Promise<{ a: Record<string, any> } | { err: string }> {
  const a: Record<string, any> = {};
  for (const o of b.opts) {
    if (o.t === 'a') { if (files[o.n]) a[o.n] = files[o.n]; else if (o.req) return { err: `**${o.n}**: upload a file first.` }; continue; }
    const x = v[o.n]; if (x === undefined || x === '') { if (o.req) return { err: `**${o.n}** is required.` }; continue; }
    const id = String(x).replace(/[<@#&!>]/g, '');
    if (o.t === 'c') { const ch = g.channels.cache.get(id); if (!ch) return { err: `**${o.n}**: that channel was not found.` }; a[o.n] = ch; }
    else if (o.t === 'r') { const r = g.roles.cache.get(id); if (!r) return { err: `**${o.n}**: that role was not found.` }; a[o.n] = r; }
    else if (o.t === 'u') { const u = await client?.users?.fetch?.(id).catch(() => null); if (!u) return { err: `**${o.n}**: that user was not found.` }; a[o.n] = u; }
    else if (o.t === 'i' || o.t === 'n') { const num = Number(x); if (!Number.isFinite(num) || (o.t === 'i' && !Number.isInteger(num))) return { err: `**${o.n}** must be a ${TYPE[o.t]}.` }; a[o.n] = num; }
    else if (o.t === 'b') a[o.n] = x === true || x === 'true';
    else a[o.n] = String(x).slice(0, 4000);
  }
  return { a };
}

// ── other views ─────────────────────────────────────────────────────────────
/** Add Home/Back/Refresh/Close under a feature's own panel when the card has room for it. */
export function withNav(p: V2Payload, self: string, parent: string): V2Payload {
  const box: any = p.components?.[0];
  if (p.components?.length !== 1 || typeof box?.addActionRowComponents !== 'function') return p;
  const nav = navRow(self, parent); box.addActionRowComponents(nav);
  if (auditV2(p.components).problems.length) box.spliceComponents?.(box.components.length - 1, 1);
  return p;
}
const tabView = (c: Ctx, f: Feature) => withNav(dashTab(f.tab!, c.d, c.g, staffTier(c.d.store, c.g, c.m)), `t.${f.id}`, `f.${f.id}`);

export function view(c: Ctx, v: string, msgId?: string): V2Payload {
  const [k, ...rest] = v.split('.'), arg = rest.join('.');
  if (k === 's' && (SECTION_IDS as string[]).includes(arg)) return section(c, arg as SectionId);
  if (k === 'f' && featureById(arg)) return feature(c, arg);
  if (k === 't' && featureById(arg)?.tab) return tabView(c, featureById(arg)!);
  if (k === 'c') {
    const [fid, ...key] = arg.split('.'), dkey = key.join('.');
    if (featureById(fid) && baseOf(dkey)) {
      const dr = msgId ? drafts.get(draftKey(msgId, c.m.id)) : undefined;
      return form(c, dr && dr.key === dkey ? dr : { fid, key: dkey, v: {}, ts: Date.now() });
    }
  }
  return home(c);
}

// ── answering ───────────────────────────────────────────────────────────────
const put = (i: any, p: V2Payload) => { const x = { ...edit(p), ...(p.files?.length ? { files: p.files } : {}) }; return i.deferred || i.replied ? i.editReply(x) : i.update(x); };
const quote = (t: string) => t.split('\n').map((l) => `> ${l}`).join('\n');

/** Show what a handler returned: its own card (with navigation added), or its message as a note on the feature page. */
async function showResult(i: any, c: Ctx, f: Feature, r: any) {
  if (r && typeof r === 'object' && r.modal) {
    if (!i.deferred && !i.replied) return void (await i.showModal(r.modal));
    return void (await put(i, feature(c, f.id, quote('This action opens its own form. Run it from its slash command.'))));
  }
  if (r && typeof r === 'object' && (Number(r.flags) & V2) && r.components?.length) return void (await put(i, withNav(r, `f.${f.id}`, `f.${f.id}`)));
  if (r && typeof r === 'object' && r.embeds?.length) {
    await i.followUp({ ...r, flags: 64 }).catch(() => {}); // 64 = ephemeral
    return void (await put(i, feature(c, f.id, quote('✅ Done. The result was sent to you below.'))));
  }
  const text = typeof r === 'string' ? r : r?.content ? String(r.content) : '✅ Done.';
  return void (await put(i, feature(c, f.id, quote(text))));
}

const ctxOf = (i: any, d: D): Ctx => ({ d, g: i.guild, m: i.member });
const runCtx = (i: any) => ({ guild: i.guild, actor: i.member, channel: i.channel, interaction: i });

export const component: Module['component'] = async (i, deps) => {
  const why = gate(deps, i, GATE); if (why) return void refuse(i, why);
  const [, act, ...rest] = String(i.customId).split(':'), arg = rest.join(':'), c = ctxOf(i, deps); sweep();
  if (act === 'launch') return void (await i.reply(home(c)));
  if (act === 'go' || act === 'back' || act === 're') return void (await put(i, view(c, arg, i.message?.id)));
  if (act === 'nav') return void (await put(i, view(c, i.values?.[0] === 'h' || !i.values?.length ? 'h' : `s.${i.values[0]}`)));
  if (act === 'feat') return void (await put(i, view(c, `f.${i.values?.[0]}`)));
  if (act === 'x') { try { await i.deferUpdate(); await i.deleteReply(); } catch { await i.editReply(edit(notice('info', '🌑 Control Center closed', 'Open it again with `/panel open`.'))).catch(() => {}); } return; }
  const f = featureById(arg.split('.')[0]);
  if (act === 'cmd' && f) {
    const key = String(i.values?.[0] ?? ''); if (!baseOf(key)) return void (await put(i, feature(c, f.id, quote('That command is no longer available.'))));
    const dr: Draft = { fid: f.id, key, v: {}, ts: Date.now() }; drafts.set(draftKey(i.message.id, i.user.id), dr); return void (await put(i, form(c, dr)));
  }
  if (act === 'open' && f?.panel) { const [root, name] = f.panel.split(' '), b = baseOf(`${root}.${name}`); if (!b) return void (await put(i, feature(c, f.id, quote('That panel is not available.')))); return void (await showResult(i, c, f, await exec(deps, runCtx(i), direct(b), {}))); }
  if (act === 'tab' && f?.tab) return void (await put(i, tabView(c, f)));
  if (act === 'tog' && f && toggleable(f)) {
    const b = baseOf('eclipse.module'); if (!b) return;
    await i.deferUpdate(); // the module switch asks for confirmation, which replaces this card until answered
    const r = await exec(deps, runCtx(i), direct(b), { name: f.modules[0], enabled: disabledMods(deps, i.guildId).includes(f.modules[0]) });
    return void (await put(i, feature(c, f.id, quote(typeof r === 'string' ? r : '✅ Done.'))));
  }
  // form actions need the draft that belongs to this message and this user
  const dr = i.message ? drafts.get(draftKey(i.message.id, i.user.id)) : undefined;
  if (act === 'fv' || act === 'txt' || act === 'm' || act === 'up' || act === 'fu' || act === 'run') {
    if (!dr) return void (await put(i, home(c)).catch(() => refuse(i, 'This form expired. Open it again from the Control Center.')));
    const b = baseOf(dr.key)!, { text } = layout(b);
    if (act === 'fv') { const o = b.opts.find((x) => x.n === arg); if (o) { const v = i.values?.[0]; if (v === undefined) delete dr.v[o.n]; else dr.v[o.n] = o.t === 'b' ? v === 'true' : v; } dr.ts = Date.now(); return void (await put(i, form(c, dr))); }
    if (act === 'up') {
      const o = b.opts.find((x) => x.n === arg && x.t === 'a'); if (!o) return void (await put(i, form(c, dr)));
      const up = new FileUploadBuilder().setCustomId(o.n).setMinValues(1).setMaxValues(1).setRequired(true);
      return void (await i.showModal(new ModalBuilder().setCustomId(`panels:fu:${o.n}`).setTitle(cmdLabel(b).slice(0, 45)).addLabelComponents(new LabelBuilder().setLabel(`${o.n} (file)`.slice(0, 45)).setFileUploadComponent(up))));
    }
    if (act === 'fu') {
      const o = b.opts.find((x) => x.n === arg && x.t === 'a'), file = o ? i.fields.getUploadedFiles?.(o.n)?.first?.() : null;
      if (o && file) (dr.files ??= {})[o.n] = file;
      dr.ts = Date.now(); return void (await put(i, form(c, dr, file ? undefined : quote('⛔ No file was received. Try again.'))));
    }
    if (act === 'txt') {
      const part = text.slice(Number(arg) * 5, Number(arg) * 5 + 5); if (!part.length) return void (await put(i, form(c, dr)));
      const m = new ModalBuilder().setCustomId(`panels:m:${Number(arg)}`).setTitle(cmdLabel(b).slice(0, 45));
      for (const o of part) m.addComponents(row(new TextInputBuilder().setCustomId(o.n).setLabel(`${o.n} (${TYPE[o.t]})`.slice(0, 45)).setRequired(false)
        .setStyle(o.t === 's' ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(o.t === 's' ? 4000 : 20).setValue(dr.v[o.n] === undefined ? '' : String(dr.v[o.n]).slice(0, 4000))));
      return void (await i.showModal(m));
    }
    if (act === 'm') {
      const bad: string[] = [];
      for (const o of text.slice(Number(arg) * 5, Number(arg) * 5 + 5)) {
        const v = String(i.fields.getTextInputValue(o.n) ?? '').trim();
        if (!v) { delete dr.v[o.n]; continue; }
        if ((o.t === 'i' || o.t === 'n') && !Number.isFinite(Number(v))) { bad.push(o.n); continue; }
        dr.v[o.n] = v;
      }
      dr.ts = Date.now(); return void (await put(i, form(c, dr, bad.length ? quote(`⛔ ${bad.join(', ')} must be a number.`) : undefined)));
    }
    // run
    const fe = featureById(dr.fid)!, args = await toArgs(i.guild, deps.client, b, dr.v, dr.files);
    if ('err' in args) return void (await put(i, form(c, dr, quote(`⛔ ${args.err}`))));
    if (b.risk) await i.deferUpdate(); // a confirmation prompt replaces this card while it waits
    const r = await exec(deps, runCtx(i), direct(b), args.a);
    drafts.delete(draftKey(i.message.id, i.user.id));
    return void (await showResult(i, c, fe, r));
  }
  return void (await put(i, home(c)));
};

// ── persistent launcher ────────────────────────────────────────────────────
interface Post { ch: string; msg: string }
/** The public launcher: no server data on it, just a button that opens a private Control Center for staff. */
export function launcher(g: Guild): V2Payload {
  return panel({
    title: '🌑 ECLIPSE Control Center', badge: `-# ${g.name}`, thumbUrl: icon(g), thumbnail: !!icon(g), accent: COLOR.brand, dividers: true,
    body: ['Manage every ECLIPSE feature from one place: security, moderation, community, automation, logs, backups and settings.',
      'Press **Open Control Center**. It opens privately, only for you. Staff need **Manage Server** or a staff rank.'],
    controls: [row(btn('panels:launch', 'Open Control Center', ButtonStyle.Primary, '🎛️'))], footer: sig('Control Center'),
  });
}
/** The stored launcher message: the Message, null if it or its channel was deleted, undefined if it could not be checked. */
async function fetchPost(g: Guild, p: Post): Promise<any> {
  const ch: any = g.channels.cache.get(p.ch) ?? (await g.channels.fetch(p.ch).catch((e: any) => (e?.code === 10003 ? null : undefined)));
  if (!ch) return ch;
  return ch.messages?.fetch(p.msg).catch((e: any) => (e?.code === 10008 ? null : undefined));
}
const posting = new Set<string>();

export const H: Record<string, Handler> = {
  async 'panel.open'(c) {
    const x: Ctx = { d: { client: c.client, store: c.store }, g: c.guild, m: c.actor };
    const s = c.a.section ? String(c.a.section) : '';
    return (SECTION_IDS as string[]).includes(s) ? section(x, s as SectionId) : home(x);
  },
  async 'panel.post'(c) {
    if (posting.has(c.guild.id)) return '⏳ A launcher is already being posted. Try again in a moment.';
    posting.add(c.guild.id);
    try {
      const rec = c.store.get<Post>('ccpost', c.guild.id), old = rec ? await fetchPost(c.guild, rec) : null;
      if (c.a.remove) {
        if (old) await old.delete().catch(() => {}); c.store.del('ccpost', c.guild.id);
        return rec ? '🗑️ The Control Center launcher was removed.' : 'There is no launcher to remove.';
      }
      const ch: any = c.a.channel ?? c.channel; if (!ch?.isSendable?.()) return '⛔ Pick a text channel I can send in.';
      const perms = ch.permissionsFor?.(c.me); if (perms && !perms.has([P.ViewChannel, P.SendMessages])) return `⛔ I cannot send messages in <#${ch.id}>.`;
      if (old && old.channelId === ch.id) { await old.edit(editFor(old, launcher(c.guild))); return `✅ The launcher was refreshed: ${old.url}`; }
      if (old) await old.delete().catch(() => {});
      const m = await ch.send(launcher(c.guild)); c.store.set('ccpost', c.guild.id, { ch: ch.id, msg: m.id });
      return `✅ The launcher was posted: ${m.url}${old ? '\nThe old one was removed.' : ''}`;
    } finally { posting.delete(c.guild.id); }
  },
};

/** After a restart: refresh each stored launcher, and forget ones whose message or channel was deleted. */
export async function reconcile(d: D) {
  for (const [gid, rec] of d.store.entries<Post>('ccpost')) {
    const g = d.client.guilds.cache.get(gid); if (!g) continue;
    const m = await fetchPost(g, rec);
    if (m === null) { d.store.del('ccpost', gid); continue; }
    if (m) await m.edit(editFor(m, launcher(g))).catch(() => {});
  }
}
export const hook: Module['hook'] = (d) => {
  const run = () => void reconcile(d).catch((e) => console.warn(`[panels] launcher check failed: ${(e as Error).message}`));
  if (d.client.isReady?.()) run(); else d.client.once('clientReady' as any, run);
};
