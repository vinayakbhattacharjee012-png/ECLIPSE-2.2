// /setup: Auto Setup in Discord. Pick a server type, review exactly what will happen, confirm, watch it run, undo it if needed.
// The same engine powers the dashboard wizard. Only members with the Administrator permission can start, cancel or roll back.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits as P, StringSelectMenuBuilder, type Guild } from 'discord.js';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, brandFooter } from '../../ui/theme.ts';
import { eph } from '../util.ts';
import { MODULES, PRESETS, presetOf } from './presets.ts';
import { cancelRun, historyOf, isRunning, planFor, rollback, startRun, type Run } from './run.ts';
import type { Plan } from './plan.ts';

const ICON: Record<string, string> = { create: '➕', exists: '♻️', blocked: '⛔', set: '⚙️', kept: '🔒' };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const names = (plan: Plan, st: string) => plan.items.filter((i) => i.status === st).map((i) => `${i.kind === 'category' ? '📁' : i.kind === 'role' ? '🏷️' : i.kind === 'voice' ? '🔊' : i.kind === 'config' ? '⚙️' : '#'}${i.kind === 'config' ? ` ${i.name}` : i.name}${i.private ? ' 🔒' : ''}`);

export function planView(g: Guild, plan: Plan) {
  const p = presetOf(plan.preset)!, e = new EmbedBuilder().setColor(COLOR.brand).setTitle(`🌑 Auto Setup · ${p.label}`)
    .setDescription(`${p.blurb}\nNothing is created until an administrator presses **Run Auto Setup**. Existing channels, roles and settings are never changed.`.slice(0, 600));
  const sec = (title: string, st: string, max = 14) => { const l = names(plan, st); if (l.length) e.addFields({ name: `${ICON[st]} ${title} (${l.length})`, value: clip(l.slice(0, max).join(' · ') + (l.length > max ? ` · +${l.length - max} more` : ''), 1000) }); };
  sec('Will create', 'create'); sec('Will configure', 'set'); sec('Already exists, reused', 'exists'); sec('Already configured, kept', 'kept');
  const blocked = plan.items.filter((i) => i.status === 'blocked'); if (blocked.length) e.addFields({ name: `⛔ Cannot do (${blocked.length})`, value: clip(blocked.slice(0, 6).map((i) => `**${i.name}**: ${i.reason}`).join('\n'), 1000) });
  e.addFields({ name: 'Permission check', value: clip(plan.checks.map((c) => `${c.ok ? '✅' : '⚠️'} ${c.label}: ${c.detail}`).join('\n'), 1000) }).setFooter(brandFooter(g.name.slice(0, 60)));
  const menu = new StringSelectMenuBuilder().setCustomId('autosetup:pre').setPlaceholder('Server type').addOptions(PRESETS.map((x) => ({ label: x.label, description: x.blurb.slice(0, 100), value: x.id, default: x.id === plan.preset })));
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`autosetup:go:${plan.preset}`).setLabel('Run Auto Setup').setEmoji('🚀').setStyle(ButtonStyle.Success).setDisabled(!plan.canRun || (plan.blockers.length > 0 && plan.summary.create > 0) || isRunning(g.id)),
    new ButtonBuilder().setCustomId('autosetup:no').setLabel('Close').setStyle(ButtonStyle.Secondary));
  return { embeds: [e], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), row2], flags: MessageFlags.Ephemeral as 64 };
}

const SIGN: Record<string, string> = { created: '✅', reused: '♻️', set: '⚙️', kept: '🔒', failed: '❌', skipped: '⏭️', pending: '⏳', rolled_back: '↩️', kept_on_rollback: '🔒' };
export function runView(r: Run) {
  const done = r.steps.filter((s) => s.status !== 'pending').length, head = { running: '⏳ Running', done: '✅ Finished', partial: '⚠️ Finished with problems', cancelled: '🛑 Cancelled', failed: '❌ Failed', rolled_back: '↩️ Rolled back' }[r.status];
  const e = new EmbedBuilder().setColor(r.status === 'done' ? COLOR.success : r.status === 'running' ? COLOR.brand : COLOR.warn).setTitle(`${head} · ${presetOf(r.preset)?.label ?? r.preset}`)
    .setDescription(`${done}/${r.steps.length} steps handled. Every ✅ below was confirmed by Discord.`)
    .addFields({ name: 'Steps', value: clip(r.steps.map((s) => `${SIGN[s.status]} ${s.kind === 'config' ? s.name : s.name}${s.note && (s.status === 'failed' || s.status === 'skipped') ? ` — ${clip(s.note, 80)}` : ''}`).slice(0, 30).join('\n'), 1000) || '—' }).setFooter(brandFooter(`run ${r.id}`));
  const bad = r.steps.filter((s) => s.status === 'failed'); if (bad.length) e.addFields({ name: 'What to do', value: 'Fix the cause (usually a missing permission), then run Auto Setup again. It only retries what is still missing.' });
  const comps = r.status !== 'running' && r.steps.some((s) => s.status === 'created' || s.status === 'set') && r.status !== 'rolled_back' ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`autosetup:rb:${r.id}`).setLabel('Undo this setup').setStyle(ButtonStyle.Danger))] : [];
  return { embeds: [e], components: comps, flags: MessageFlags.Ephemeral as 64 };
}

export const H: Record<string, Handler> = {
  async 'setup.start'(c) { const preset = String(c.a.preset ?? 'community'); if (!presetOf(preset)) return eph('Unknown server type.'); return planView(c.guild, planFor(c, c.guild, preset)); },
  async 'setup.status'(c) { const r = historyOf(c.store, c.guild.id)[0]; return r ? runView(r) : eph('No setup has been run here yet. Use `/setup start`.'); },
  async 'setup.history'(c) {
    const l = historyOf(c.store, c.guild.id).slice(0, 10); if (!l.length) return eph('No setup has been run here yet.');
    return { embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('🌑 Setup history').setDescription(l.map((r) => `\`${r.id}\` · <t:${Math.floor(r.started / 1000)}:R> · **${presetOf(r.preset)?.label ?? r.preset}** · ${r.status} · ${r.steps.filter((s) => s.status === 'created').length} created`).join('\n'))], flags: MessageFlags.Ephemeral as 64 };
  },
  async 'setup.cancel'(c) { const r = historyOf(c.store, c.guild.id).find((x) => x.status === 'running'); return r && cancelRun(c, c.guild.id, r.id) ? eph('🛑 Cancelling. The step in progress will finish, then it stops. Nothing already created is removed.') : eph('No setup is running.'); },
  async 'setup.rollback'(c) {
    const r = c.a.run ? historyOf(c.store, c.guild.id).find((x) => x.id === String(c.a.run)) : historyOf(c.store, c.guild.id).find((x) => x.status !== 'running' && x.status !== 'rolled_back' && x.steps.some((s) => s.status === 'created' || s.status === 'set'));
    if (!r) return eph('There is no setup run to undo.'); return runView(r);
  },
};

export const component: Module['component'] = async (i, d: Deps) => {
  const [, kind, arg] = i.customId.split(':'), g: Guild = i.guild;
  if (kind === 'no') return void i.update({ content: 'Closed.', embeds: [], components: [] });
  if (!i.memberPermissions?.has(P.Administrator)) return void i.reply(eph('⛔ Only server administrators can use Auto Setup.'));
  if (kind === 'pre') return void i.update(planView(g, planFor(d, g, i.values[0])));
  if (kind === 'go') {
    const r = startRun(d, g, i.user.id, arg, undefined); if (!r.ok) return void i.reply(eph(`⚠️ ${r.error}`));
    await i.update(runView({ id: r.id, gid: g.id, by: i.user.id, preset: arg, modules: [], started: Date.now(), status: 'running', steps: [] }));
    const final = await r.done.catch(() => null); if (final) await i.editReply(runView(final)).catch(() => {}); return;
  }
  if (kind === 'rb') {
    const res = await rollback(d, g, arg, i.user.id); if (!res.ok) return void i.reply(eph(`⚠️ ${res.error}`));
    return void i.update({ ...runView(res.run), content: `↩️ Undid ${res.undone} item(s)${res.kept ? `; left ${res.kept} alone because they are in use or changed` : ''}.` });
  }
};

/** When ECLIPSE joins a server, tell the owner (once) how to set it up. Nothing is created or changed. */
export const hook: Module['hook'] = (d) => {
  d.client.on('guildCreate', async (g) => {
    if (d.store.get('autosetup:welcomed', g.id)) return; d.store.set('autosetup:welcomed', g.id, Date.now());
    const me = g.members.me, miss = [['Manage Channels', P.ManageChannels], ['Manage Roles', P.ManageRoles], ['View Channels', P.ViewChannel], ['Send Messages', P.SendMessages]].filter(([, f]) => !me?.permissions.has(f as bigint) && !me?.permissions.has(P.Administrator)).map(([n]) => n);
    const e = new EmbedBuilder().setColor(COLOR.brand).setTitle('🌑 ECLIPSE is in your server').setDescription(`Thanks for adding ECLIPSE to **${g.name}**.\n\nRun **/setup start** in the server (or open the dashboard's Auto Setup) to choose a server type, review exactly what will be created, and confirm. Nothing is created or changed until an administrator confirms.${miss.length ? `\n\n⚠️ ECLIPSE is missing: ${miss.join(', ')}. Auto Setup can only do what these permissions allow.` : ''}`).setFooter(brandFooter('Auto Setup'));
    const owner = await g.fetchOwner().catch(() => null); await owner?.send({ embeds: [e] }).catch(() => {});
  });
};
export { MODULES };
