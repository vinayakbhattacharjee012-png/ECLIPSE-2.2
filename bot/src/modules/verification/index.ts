import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, MessageFlags } from 'discord.js';
import { audit } from '../../core/audit.ts';
import { mark } from '../onboarding/index.ts';
import { gate, refuse } from '../../core/guard.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { target } from '../util.ts';
import { FLOWS, STATE_TTL, isFlow, newState, pagesOf, quizOK, scrollPage, type Flow, type ScrollState } from './scroll.ts';
import { successEmbed, warnEmbed } from '../../ui/theme.ts';
import { CHALLENGE_TTL, COOLDOWN_MS, LEVELS, MAX_TRIES, check, makeChallenge, needsChallenge, resolveLevel, type Difficulty, type Failure, type Level, type Mode } from './challenge.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

export interface VerifyCfg { level?: Level; mode: Mode; role: string; channel?: string; difficulty: Difficulty; failure: Failure; minAgeDays: number; quarantine?: string; logChannel?: string; unverified?: string; joinRole?: string; kickAfterHours?: number; maxTries?: number; welcomeDm?: boolean ; off?: boolean; message?: string ; flow?: Flow; pages?: string[]; question?: string; answer?: string }
export const cfgOf = (s: Deps['store'], gid: string) => s.get<VerifyCfg>('cfg:verify', gid);
const label = { button: 'Button click', captcha: 'Math / code captcha', hybrid: 'Account-age + captcha' } as const;
const failLabel = { silent: 'Silent (try again)', cooldown: 'Retry cooldown (5 min)', quarantine: 'Quarantine', kick: 'Kick' } as const;

export const gateCard = (cfg: VerifyCfg, guildName: string) => {
  const L = cfg.level ? LEVELS[cfg.level] : undefined;
  return panel({ title: 'Verification Required', badge: L ? `🔒 Level ${cfg.level} of 3 · ${L.name}` : 'Prove you are human to gain access', accent: L?.color, icon: 'shield', thumbnail: true,
    body: [cfg.message ? cfg.message.replace(/\{server\}/gi, guildName).slice(0, 1000) : `Welcome to **${guildName.slice(0, 80)}**. Complete verification to unlock the server.`,
      rows([...(L ? [['Level', `${cfg.level} · ${L.name}`] as [string, string]] : []), ['Method', cfg.flow ? `${FLOWS[cfg.flow].emoji} ${FLOWS[cfg.flow].label}` : label[cfg.mode]], ...(cfg.flow ? [] : [['Difficulty', cfg.mode === 'button' ? 'none' : cfg.difficulty] as [string, string]]), ['On failure', failLabel[cfg.failure]]]) + (cfg.mode === 'hybrid' ? `\n> **Auto-pass:** accounts older than ${cfg.minAgeDays} days` : '')],
    footer: `Posted <t:${Math.floor(Date.now() / 1000)}:R>`,
    controls: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('verification:start').setLabel('Start Verification').setStyle(ButtonStyle.Success).setEmoji('✅'))] });
};

export const H: Record<string, Handler> = {
  async 'verify.setup'(c) {
    const role = c.a.role, e = checkRole(c.guild, c.actor, role) ?? (isDangerous(role) ? 'Verification role has dangerous permissions.' : null); if (e) return `⛔ ${e}`;
    const r = resolveLevel(c.a.level, { mode: c.a.mode, difficulty: c.a.difficulty, failure: c.a.failure, minAge: c.a.min_age === undefined ? undefined : Number(c.a.min_age) });
    if (!r) return 'Level must be 1 (Basic), 2 (Standard) or 3 (Strict).';
    const cfg: VerifyCfg = { ...r, role: role.id, channel: (c.a.channel ?? c.channel)?.id, quarantine: c.a.quarantine?.id };
    if (!(cfg.mode in label) || !['easy', 'medium', 'hard'].includes(cfg.difficulty) || !(cfg.failure in failLabel)) return 'Check mode (button|captcha|hybrid), difficulty (easy|medium|hard), failure (silent|cooldown|quarantine|kick).';
    if (cfg.failure === 'quarantine' && !cfg.quarantine) return cfg.level === 3 && c.a.failure === undefined ? 'Level 3 quarantines people who fail, so it needs a `quarantine` role (or pass `failure:kick` / `failure:cooldown`).' : 'Failure action `quarantine` needs a `quarantine` role.';
    c.store.set('cfg:verify', c.guild.id, cfg); const ch: any = c.guild.channels.cache.get(cfg.channel!); await ch.send(gateCard(cfg, c.guild.name)); return { content: `✅ Verification gate posted (Level ${cfg.level}: ${LEVELS[cfg.level!].name}).`, flags: MessageFlags.Ephemeral };
  },
  async 'verify.status'(c) { const g = cfgOf(c.store, c.guild.id); return g ? panel({ title: 'Verification', badge: '🟢 Enabled', ephemeral: true, body: [rows([...(g.level ? [['Level', `${g.level} · ${LEVELS[g.level].name}`] as [string, string]] : []), ['Method', label[g.mode]], ['Role', `<@&${g.role}>`], ['Difficulty', g.difficulty], ['On failure', failLabel[g.failure]], ['Gate channel', g.channel ? `<#${g.channel}>` : '—'], ['Unverified role', g.unverified ? `<@&${g.unverified}>` : '—'], ['Log channel', g.logChannel ? `<#${g.logChannel}>` : '—'], ['Auto-kick', g.kickAfterHours ? `after ${g.kickAfterHours}h` : 'off'], ['Max tries', String(g.maxTries ?? MAX_TRIES)], ['Welcome DM', g.welcomeDm ? 'on' : 'off']])] }) : 'Not configured. Use `/verify setup`.'; },
  async 'verify.config'(c) {
    const g = cfgOf(c.store, c.guild.id); if (!g) return 'Run `/verify setup` first.';
    if (c.a.log_channel) g.logChannel = c.a.log_channel.id;
    if (c.a.unverified_role) { const e = checkRole(c.guild, c.actor, c.a.unverified_role); if (e) return `⛔ ${e}`; g.unverified = c.a.unverified_role.id; }
    if (c.a.join_role) { const e = checkRole(c.guild, c.actor, c.a.join_role); if (e) return `⛔ ${e}`; g.joinRole = c.a.join_role.id; }
    if (c.a.kick_after_hours !== undefined) g.kickAfterHours = Number(c.a.kick_after_hours) || undefined;
    if (c.a.max_tries !== undefined) g.maxTries = Math.min(10, Math.max(1, Number(c.a.max_tries)));
    if (c.a.welcome_dm !== undefined) g.welcomeDm = !!c.a.welcome_dm;
    c.store.set('cfg:verify', c.guild.id, g);
    return `✅ Log ${g.logChannel ? `<#${g.logChannel}>` : 'off'} · unverified role ${g.unverified ? `<@&${g.unverified}>` : 'off'} · join role ${g.joinRole ? `<@&${g.joinRole}>` : 'off'} · auto-kick ${g.kickAfterHours ? `${g.kickAfterHours}h` : 'off'} · tries ${g.maxTries ?? MAX_TRIES} · welcome DM ${g.welcomeDm ? 'on' : 'off'}`;
  },
  async 'verify.stats'(c) {
    const s = c.store.get<Record<string, number>>('vstat', c.guild.id) ?? { pass: 0, fail: 0, kicked: 0 }, pending = c.store.entries('vjoin', `${c.guild.id}:`).length;
    return panel({ title: 'Verification stats', ephemeral: true, body: [rows([['Verified', String(s.pass)], ['Failed attempts', String(s.fail)], ['Auto-kicked', String(s.kicked)], ['Waiting now', String(pending)]])] });
  },
  async 'verify.scroll'(c) {
    const g = cfgOf(c.store, c.guild.id); if (!g) return 'Run `/verify setup` first.';
    const p = String(c.a.preset);
    if (p === 'off') { delete g.flow; c.store.set('cfg:verify', c.guild.id, g); return '✅ Scroll verification off. The classic gate is back.'; }
    if (!isFlow(p)) return `Preset must be one of: ${Object.keys(FLOWS).join(', ')}, off.`;
    if (c.a.rules) { const pages = String(c.a.rules).split('||').map((x) => x.trim()).filter(Boolean).slice(0, 10).map((x) => x.slice(0, 1500)); if (pages.length) g.pages = pages; }
    if (p === 'quiz') { if (c.a.question) g.question = String(c.a.question).slice(0, 200); if (c.a.answer) g.answer = String(c.a.answer).slice(0, 100); if (!g.question || !g.answer) return 'The quiz needs a `question` and an `answer` (several answers can be split with `|`).'; }
    g.flow = p; c.store.set('cfg:verify', c.guild.id, g);
    return `✅ ${FLOWS[p].emoji} **${FLOWS[p].label}** is on, with ${pagesOf(p, g.pages).length} page(s). Re-post the gate with \`/verify setup\` or from the dashboard so the card shows the new method.`;
  },
  async 'verify.override'(c) {
    const g = cfgOf(c.store, c.guild.id); if (!g) return 'Not configured.'; const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    const role = c.guild.roles.cache.get(g.role); if (!role || isDangerous(role) || c.me.roles.highest.position <= role.position) return '⛔ I cannot assign the verification role.';
    await t.member.roles.add(role, `verify override by ${c.actor.user.tag}`); c.store.del('vfail', `${c.guild.id}:${t.member.id}`); mark(c.store, c.guild.id, t.member.id, 'verified'); return `✅ Verified ${t.member}.`;
  },
};

const stat = (d: Deps, gid: string, k: 'pass' | 'fail' | 'kicked') => d.store.upd<Record<string, number>>('vstat', gid, () => ({ pass: 0, fail: 0, kicked: 0 }), (v) => { v[k] = (v[k] ?? 0) + 1; });
async function vlog(d: Deps, g: any, cfg: VerifyCfg, text: string) { const ch: any = cfg.logChannel && g.channels.cache.get(cfg.logChannel); await ch?.send?.({ content: text, allowedMentions: { parse: [] } }).catch(() => {}); }
async function grant(i: any, d: Deps, g: VerifyCfg, how: string) {
  const role = i.guild.roles.cache.get(g.role);
  if (!role || isDangerous(role) || i.guild.members.me.roles.highest.position <= role.position) return false;
  await i.member.roles.add(role, `verification (${how})`); d.store.del('vfail', `${i.guildId}:${i.user.id}`); d.store.del('vjoin', `${i.guildId}:${i.user.id}`); mark(d.store, i.guildId, i.user.id, 'verified');
  if (g.unverified) await i.member.roles.remove(g.unverified, 'verified').catch(() => {});
  stat(d, i.guildId, 'pass'); void vlog(d, i.guild, g, `✅ ${i.user} verified (${how}).`);
  if (g.welcomeDm) void i.user.send(`Welcome to **${i.guild.name}**! You are verified.`).catch(() => {});
  audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'verify.pass', phase: 'ok', detail: how }); return true;
}
async function punish(i: any, d: Deps, g: VerifyCfg) {
  const me = i.guild.members.me, canAct = me.roles.highest.position > i.member.roles.highest.position && i.user.id !== i.guild.ownerId;
  if (g.failure === 'kick' && canAct && me.permissions.has('KickMembers')) { await i.member.kick('failed verification').catch(() => {}); return 'Too many failed attempts: you were removed. Rejoin to try again.'; }
  if (g.failure === 'quarantine' && g.quarantine && canAct) { await i.member.roles.add(g.quarantine, 'failed verification').catch(() => {}); return 'Too many failed attempts: you were quarantined. Contact staff.'; }
  return g.failure === 'cooldown' ? 'Too many failed attempts. Try again in 5 minutes.' : 'Incorrect. Press **Start Verification** to try again.';
}

/** Count a wrong answer; after the last try, apply the server's failure action. Returns the message to show. */
async function failAttempt(i: any, d: Deps, g: VerifyCfg, f: { n: number; until: number }, fk: string) {
  f.n++; stat(d, i.guildId, 'fail'); void vlog(d, i.guild, g, `❌ ${i.user} failed attempt ${f.n}/${g.maxTries ?? MAX_TRIES}.`); audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'verify.fail', phase: 'fail', detail: `attempt ${f.n}` });
  if (f.n < (g.maxTries ?? MAX_TRIES)) { d.store.set('vfail', fk, f); return `❌ Incorrect (${f.n}/${g.maxTries ?? MAX_TRIES}). Press **Start Verification** to try again.`; }
  d.store.set('vfail', fk, { n: 0, until: g.failure === 'cooldown' ? Date.now() + COOLDOWN_MS : 0 }); return `❌ ${await punish(i, d, g)}`;
}

/** The scroll reader's steps. Returns true when it handled the interaction. */
async function scrollFlow(i: any, d: Deps, g: VerifyCfg & { flow: Flow }, f: { n: number; until: number }, fk: string): Promise<boolean> {
  const [, act, arg] = String(i.customId).split(':'), pages = pagesOf(g.flow, g.pages), lastIdx = pages.length - 1;
  const show = (p: any) => (i.isButton() || i.isFromMessage?.() ? i.update(p) : i.reply({ ...p, flags: MessageFlags.Ephemeral }));
  const end = async (how: string) => { d.store.del('vscroll', fk); const ok = await grant(i, d, g, how);
    return show({ embeds: [ok ? successEmbed('✅ Verified!', `Welcome to **${i.guild.name}**. You now have access to the server.`) : warnEmbed('⚠️ Almost there', 'I could not give you the member role. Please tell the staff.')], components: [] }); };
  const wrong = async () => { d.store.del('vscroll', fk); return show({ embeds: [warnEmbed(`${EM.system.x} Not quite`, await failAttempt(i, d, g, f, fk))], components: [] }); };
  if (act === 'start' && i.isButton()) { const st = newState(); d.store.set('vscroll', fk, st); await i.reply({ ...scrollPage(g.flow, pages, 0, st, i.guild.name, g.question), flags: MessageFlags.Ephemeral }); return true; }
  if (!['pg', 'ok', 'emo', 'quiz', 'qa'].includes(act)) return false;
  const st = d.store.get<ScrollState>('vscroll', fk);
  if (!st || st.exp < Date.now()) { await show({ embeds: [warnEmbed('⌛ Expired', 'This verification timed out. Press **Start Verification** again.')], components: [] }); return true; }
  if (act === 'pg') { const p = Math.min(Math.max(0, Number(arg) || 0), lastIdx); st.seen = Math.max(st.seen, p); st.exp = Date.now() + STATE_TTL; d.store.set('vscroll', fk, st); await show(scrollPage(g.flow, pages, p, st, i.guild.name, g.question)); return true; }
  if (st.seen < lastIdx) { await refuse(i, '📜 Read every page first: use **Next ▶** to reach the end.'); return true; } // can't skip the rules by replaying an old button
  if (act === 'ok' && (g.flow === 'scroll' || g.flow === 'fast')) { await end('scroll'); return true; }
  if (act === 'emo' && g.flow === 'emoji') { await (Number(arg) === st.target ? end('scroll-emoji') : wrong()); return true; }
  if (act === 'quiz' && g.flow === 'quiz') {
    await i.showModal(new ModalBuilder().setCustomId('verification:qa').setTitle('Verification question').addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${(g.question ?? '').slice(0, 300)}**`))
      .addLabelComponents(new LabelBuilder().setLabel('Your answer').setTextInputComponent(new TextInputBuilder().setCustomId('a').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)))); return true;
  }
  if (act === 'qa' && g.flow === 'quiz' && i.isModalSubmit()) { await (quizOK(i.fields.getTextInputValue('a'), g.answer ?? '') ? end('scroll-quiz') : wrong()); return true; }
  return false;
}

export const component: Module['component'] = async (i, d) => {
  const paging = String(i.customId).startsWith('verification:pg:'); // turning pages must feel instant; answers keep the stricter limit
  const why = gate(d, i, { feature: paging ? 'verify.page' : 'verify.attempt', module: 'verification', ms: paging ? 250 : 1500 }); if (why) return void refuse(i, why);
  const g = cfgOf(d.store, i.guildId); if (!g || g.off) return void refuse(i, 'Verification is turned off on this server.');
  const fk = `${i.guildId}:${i.user.id}`, f = d.store.get<{ n: number; until: number }>('vfail', fk) ?? { n: 0, until: 0 };
  if (i.member.roles.cache.has(g.role)) return void refuse(i, '✅ You are already verified.');
  if (f.until > Date.now()) return void refuse(i, `⏳ Try again <t:${Math.floor(f.until / 1000)}:R>.`);
  if (g.flow && isFlow(g.flow) && (await scrollFlow(i, d, g as VerifyCfg & { flow: Flow }, f, fk))) return;
  if (i.isButton()) {
    const age = (Date.now() - i.user.createdTimestamp) / 86_400_000;
    if (!needsChallenge(g.mode, age, g.minAgeDays)) return void ((await grant(i, d, g, g.mode === 'button' ? 'button' : 'age-pass')) ? refuse(i, '✅ Verified! Welcome in.') : refuse(i, '⚠️ I cannot assign the verification role; tell staff.'));
    const ch = makeChallenge(Math.random() < 0.5 ? 'math' : 'code', g.difficulty); d.store.set('vchal', fk, { answer: ch.answer, exp: Date.now() + CHALLENGE_TTL });
    return void i.showModal(new ModalBuilder().setCustomId('verification:ans').setTitle('Verification').addTextDisplayComponents(new TextDisplayBuilder().setContent(ch.prompt))
      .addLabelComponents(new LabelBuilder().setLabel('Your answer').setTextInputComponent(new TextInputBuilder().setCustomId('a').setStyle(TextInputStyle.Short).setMaxLength(12).setRequired(true))));
  }
  if (i.isModalSubmit()) {
    const c = d.store.get<{ answer: string; exp: number }>('vchal', fk); d.store.del('vchal', fk);
    if (!c || c.exp < Date.now()) return void refuse(i, '⌛ Challenge expired. Press **Start Verification** again.');
    if (check(i.fields.getTextInputValue('a'), c.answer)) return void ((await grant(i, d, g, 'captcha')) ? refuse(i, '✅ Verified! Welcome in.') : refuse(i, '⚠️ I cannot assign the verification role; tell staff.'));
    return void refuse(i, await failAttempt(i, d, g, f, fk));
  }
};

/** Gate new joins with the unverified role and sweep members who never verified. */
export const hook: Module['hook'] = (d) => {
  d.client.on('guildMemberAdd', async (m) => {
    const g = cfgOf(d.store, m.guild.id); if (!g || g.off || m.user.bot) return;
    d.store.set('vjoin', `${m.guild.id}:${m.id}`, Date.now());
    if (g.unverified) await m.roles.add(g.unverified, 'awaiting verification').catch(() => {});
    if (g.joinRole) await m.roles.add(g.joinRole, 'member role on join').catch(() => {});
  });
  setInterval(async () => {
    for (const [k, ts] of d.store.entries<number>('vjoin', '')) {
      const [gid, uid] = k.split(':'), g = cfgOf(d.store, gid), guild = d.client.guilds.cache.get(gid);
      if (!g?.kickAfterHours || !guild || Date.now() - ts < g.kickAfterHours * 3600_000) continue;
      const m = await guild.members.fetch(uid).catch(() => null); d.store.del('vjoin', k);
      if (!m || m.roles.cache.has(g.role) || !guild.members.me?.permissions.has('KickMembers') || guild.members.me.roles.highest.position <= m.roles.highest.position) continue;
      await m.kick('did not verify in time').catch(() => {}); stat(d, gid, 'kicked'); void vlog(d, guild, g, `👢 ${m.user.tag} was removed: not verified within ${g.kickAfterHours}h.`);
    }
  }, 10 * 60_000).unref();
};
