import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, AutoModerationActionType as AT, AutoModerationRuleEventType, AutoModerationRuleKeywordPresetType as KP, AutoModerationRuleTriggerType as TT, PermissionFlagsBits as P, type Guild, type Message } from 'discord.js';
import { audit, resolveLogChannelId } from '../core/audit.ts';
import { gate, refuse } from '../core/guard.ts';
import { staffTier } from './staff/tiers.ts';
import type { Deps, Handler, Module } from '../core/types.ts';
import { bar } from '../ui/theme.ts';
import { edit, panel } from '../ui/componentsV2.ts';
import { factCard } from '../ui/cards.ts';
import { addCase, gcfg, setGcfg, userCases } from './util.ts';
import {
  evaluateAutoMod5Message,
  getAutoMod5Config,
  recordAutoMod5Case,
  recordAutoMod5Log,
  resolveEscalation,
  getAutoMod5Logs,
  saveAutoMod5Config,
} from './security5/automod5.ts';

export type Rule = 'links' | 'lines' | 'stretch' | 'spam' | 'duplicates' | 'mentions' | 'invites' | 'caps' | 'zalgo' | 'emoji' | 'profanity';
export interface AmCfg { rules: Record<string, { on: boolean; limit: number; action: string }>; words: string[]; esc: { timeout: number; kick: number; ban: number }; exemptChannels: string[]; exemptRoles: string[]; allow: string[]; timeoutMin: number; notify: boolean;
  /** off = master switch for the whole filter; native = what is pushed into Discord's own AutoMod. */
  off?: boolean; native?: Native }
export interface Native { profanity: boolean; slurs: boolean; sexual: boolean; invites: boolean }
export const DEFAULTS: AmCfg = {
  rules: { spam: { on: false, limit: 5, action: 'timeout' }, duplicates: { on: false, limit: 3, action: 'delete' }, mentions: { on: false, limit: 5, action: 'timeout' }, invites: { on: false, limit: 1, action: 'delete' },
    caps: { on: false, limit: 70, action: 'delete' }, zalgo: { on: false, limit: 6, action: 'delete' }, emoji: { on: false, limit: 10, action: 'delete' }, profanity: { on: false, limit: 1, action: 'delete' },
    links: { on: false, limit: 1, action: 'delete' }, lines: { on: false, limit: 12, action: 'delete' }, stretch: { on: false, limit: 10, action: 'delete' } },
  words: ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'cock', 'pussy', 'whore', 'slut', 'nigger', 'faggot', 'tranny', 'retard', 'kys', 'suicide', 'nazi', 'hitler', 'scam', 'free nitro', 'steam gift', 'discord nitro free', 'grabify', 'iplogger'],
  esc: { timeout: 3, kick: 6, ban: 10 }, exemptChannels: [], exemptRoles: [], allow: [], timeoutMin: 15, notify: true,
};
const INVITE = /(discord\.gg|discord(?:app)?\.com\/invite)\/\w+/i;
// Small seed list of known phishing-lure patterns; extend per guild via profanity words.
const PHISH = /(dlscord|discorcl|disc0rd|discordnitro|steamcommunnity)\.\w{2,}|free[- ]nitro/i;
const EMOJI = /\p{Extended_Pictographic}|<a?:\w+:\d+>/gu;

/** Pure, deterministic evaluator: returns the first violated rule name or null. `hist` = recent messages by this user (newest last). */
const URL_RE = /\b(?:https?:\/\/|www\.)([^\s/<>]+)/gi;
export function evaluate(content: string, mentions: number, hist: { t: number; c: string }[], cfg: AmCfg, now = Date.now()): Rule | null {
  const on = (r: Rule) => cfg.rules[r]?.on, lim = (r: Rule) => cfg.rules[r].limit;
  if (on('links')) for (const m of content.matchAll(URL_RE)) { const h = m[1].toLowerCase().replace(/^www\./, ''); if (!cfg.allow.some((a) => h === a || h.endsWith('.' + a))) return 'links'; }
  if (on('lines') && content.split('\n').length > lim('lines')) return 'lines';
  if (on('stretch') && new RegExp(`(.)\\1{${Math.max(3, lim('stretch'))},}`, 'u').test(content)) return 'stretch';
  if (on('spam') && hist.filter((h) => now - h.t < 5000).length + 1 > lim('spam')) return 'spam';
  if (on('duplicates')) { let n = 1; for (let k = hist.length - 1; k >= 0 && hist[k].c === content; k--) n++; if (n >= lim('duplicates') && content) return 'duplicates'; }
  if (on('mentions') && mentions >= lim('mentions')) return 'mentions';
  if (on('invites') && (INVITE.test(content) || PHISH.test(content))) return 'invites';
  if (on('caps')) { const l = content.replace(/[^a-z]/gi, ''); if (l.length >= 12 && (l.replace(/[^A-Z]/g, '').length / l.length) * 100 >= lim('caps')) return 'caps'; }
  if (on('zalgo') && (content.match(/[̀-ͯ]/g)?.length ?? 0) >= lim('zalgo')) return 'zalgo';
  if (on('emoji') && (content.match(EMOJI)?.length ?? 0) >= lim('emoji')) return 'emoji';
  if (on('profanity') && cfg.words.length) { const lc = normalizeWord(content); if (cfg.words.some((w) => lc.includes(normalizeWord(w)))) return 'profanity'; }
  return null;
}
/** Lowercase, undo common leetspeak (f r3e -> free), collapse repeated letters (fuuuck -> fuck). Used so banned words can't be dodged by spelling tricks. */
export const normalizeWord = (s: string) => s.toLowerCase().replace(/[0]/g, 'o').replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/[@4]/g, 'a').replace(/[$5]/g, 's').replace(/7/g, 't').replace(/\s+/g, ' ').replace(/(.)\1+/g, '$1'); // single letters on both sides, so "free" and "fuuuck" match "fre" and "fuck"
/** Strike → escalation tier. */
export const tier = (strikes: number, e: AmCfg['esc']) => (strikes >= e.ban ? 'ban' : strikes >= e.kick ? 'kick' : strikes >= e.timeout ? 'timeout' : 'none');

export const cfgOf = (s: Deps['store'], gid: string): AmCfg => { const c = gcfg<AmCfg>(s, gid, 'automod', structuredClone(DEFAULTS)); return { ...structuredClone(DEFAULTS), ...c, rules: { ...structuredClone(DEFAULTS).rules, ...c.rules } }; };
const hist = new Map<string, { t: number; c: string }[]>();
export function resetAutomodMemory(): number {
  const n = hist.size;
  hist.clear();
  return n;
}

const AUTO_MOD_TOGGLES = [
  { key: 'spam', label: 'Spam guard', tier: 2 },
  { key: 'mentions', label: 'Mention guard', tier: 2 },
  { key: 'links', label: 'Link guard', tier: 1 },
  { key: 'invites', label: 'Invite guard', tier: 1 },
  { key: 'words', label: 'Word filter', tier: 1 },
  { key: 'ads', label: 'Ad protection', tier: 1 },
  { key: 'raid', label: 'Raid detection', tier: 1 },
  { key: 'suspicious', label: 'Risk scoring', tier: 1 },
  { key: 'ai', label: 'AI review', tier: 1 },
] as const;

function renderAutoModCenter(guild: Guild, store: Deps['store'], actorTier: number) {
  const cfg = getAutoMod5Config(store, guild.id);
  const logs = getAutoMod5Logs(store, guild.id);
  const enabled = AUTO_MOD_TOGGLES.filter((x) => cfg.modules[x.key].enabled).length;
  const recent = logs.slice(0, 3).map((x) => `• <t:${Math.floor(x.ts / 1000)}:R> · **${x.ruleName}** · <@${x.userId}> · ${x.reviewStatus.replace('_', ' ')}`);
  const master = new ButtonBuilder().setCustomId('automod:toggle:master')
    .setLabel(cfg.settings.masterEnabled ? 'Protection ON' : 'Protection OFF')
    .setEmoji(cfg.settings.masterEnabled ? '🛡️' : '⏸️')
    .setStyle(cfg.settings.masterEnabled ? ButtonStyle.Success : ButtonStyle.Danger)
    .setDisabled(actorTier !== 0);
  const toggles = AUTO_MOD_TOGGLES.map((x) => new ButtonBuilder()
    .setCustomId(`automod:toggle:${x.key}`)
    .setLabel(`${x.label} · ${cfg.modules[x.key].enabled ? 'ON' : 'OFF'}`)
    .setStyle(cfg.modules[x.key].enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
    .setDisabled(actorTier > x.tier));
  const controls = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(master),
    ...[toggles.slice(0, 5), toggles.slice(5)].map((group) => new ActionRowBuilder<ButtonBuilder>().addComponents(group)),
  ];
  return panel({
    title: 'ECLIPSE · AUTO MODERATION',
    badge: cfg.settings.masterEnabled ? '🟢 PROTECTION ACTIVE' : '🔴 PROTECTION PAUSED',
    accent: cfg.settings.masterEnabled ? 0x7c3aed : 0xef4444,
    icon: 'shield',
    ephemeral: true,
    body: [
      `**Protection coverage** · ${bar(enabled, AUTO_MOD_TOGGLES.length, 8)} ${enabled}/${AUTO_MOD_TOGGLES.length} modules enabled\n**Default timeout** · ${cfg.settings.defaultTimeoutMin} minutes\n**Staff alert channel** · ${cfg.settings.staffAlertChannelId ? `<#${cfg.settings.staffAlertChannelId}>` : 'Not configured'}\n**Incident records** · ${logs.length} retained`,
      `**Detection modules**\n${AUTO_MOD_TOGGLES.map((x) => `${cfg.modules[x.key].enabled ? '🟢' : '⚪'} ${x.label}`).join(' · ')}`,
      `**Recent incidents**\n${recent.join('\n') || 'No incidents recorded yet.'}`,
      `**Your authority** · ${['Server Owner', 'Extra Owner', 'Trusted Mod', 'Extra Mod', 'Member'][Math.min(actorTier, 4)]}\n-# Server Owner controls the master switch. Extra Owners manage standard protection. Trusted Mods can manage spam and mention protection only.`,
    ],
    controls,
    footer: 'ECLIPSE Security · AutoMod 5.0',
  });
}

const tierDenied = (c: { store: Deps['store']; guild: Guild; actor: any }, maxTier: number) => staffTier(c.store, c.guild, c.actor) <= maxTier ? null : '⛔ Your ECLIPSE staff tier does not authorize this AutoMod action.';

export const H: Record<string, Handler> = {
  async panel(c) {
    const actorTier = staffTier(c.store, c.guild, c.actor);
    return renderAutoModCenter(c.guild, c.store, actorTier);
  },
  async rule(c) {
    const name = String(c.a.rule);
    const lowRisk = ['spam', 'duplicates', 'mentions'].includes(name);
    const denied = tierDenied(c, lowRisk ? 2 : 1); if (denied) return denied;
    const cfg = cfgOf(c.store, c.guild.id);
    if (!cfg.rules[name]) return `Unknown rule. Use: ${Object.keys(cfg.rules).join(', ')}`;
    const r = cfg.rules[name]; if (c.a.enabled !== undefined) r.on = !!c.a.enabled; if (c.a.threshold) r.limit = Number(c.a.threshold);
    if (c.a.action) { if (!['delete', 'warn', 'timeout', 'kick'].includes(String(c.a.action))) return 'Action must be delete|warn|timeout|kick.'; r.action = String(c.a.action); }
    setGcfg(c.store, c.guild.id, 'automod', cfg); return `✅ \`${name}\`: ${r.on ? 'ON' : 'OFF'}, threshold ${r.limit}, action ${r.action}.`;
  },
  async status(c) {
    const cfg = cfgOf(c.store, c.guild.id);
    const n = Object.values(cfg.rules).filter((r) => r.on).length, tot = Object.keys(cfg.rules).length;
    return factCard({ tone: 'brand', title: `Automod · ${bar(n, tot, 8)} ${n}/${tot} rules`, desc: Object.entries(cfg.rules).map(([k, r]) => `${r.on ? '🟢' : '⚫'} **${k}** limit \`${r.limit}\` → ${r.action}`).join('\n') + `\n\n**Escalation** timeout@${cfg.esc.timeout} · kick@${cfg.esc.kick} · ban@${cfg.esc.ban}\n**Timeout** ${cfg.timeoutMin}m · **Notify** ${cfg.notify ? 'on' : 'off'}\n**Words** ${cfg.words.length} · **Allowed domains** ${cfg.allow.join(', ') || 'none'}\n**Exempt** ${cfg.exemptChannels.map((x) => `<#${x}>`).join(' ') || 'no channels'} · ${cfg.exemptRoles.map((x) => `<@&${x}>`).join(' ') || 'no roles'}`, context: 'Automod' });
  },
  async escalate(c) {
    const denied = tierDenied(c, 0); if (denied) return denied;
    const cfg = cfgOf(c.store, c.guild.id), [t, k, b] = [c.a.timeout_at, c.a.kick_at, c.a.ban_at].map(Number);
    if (!(t < k && k < b)) return 'Need timeout_at < kick_at < ban_at.';
    cfg.esc = { timeout: t, kick: k, ban: b }; setGcfg(c.store, c.guild.id, 'automod', cfg); return '✅ Escalation updated.';
  },
  async exempt(c) {
    const denied = tierDenied(c, 1); if (denied) return denied;
    const cfg = cfgOf(c.store, c.guild.id), rm = !!c.a.remove, up = (a: string[], id: string) => rm ? a.filter((x) => x !== id) : [...new Set([...a, id])].slice(0, 50);
    if (!c.a.channel && !c.a.role) return 'Pick a channel and/or role.';
    if (c.a.channel) cfg.exemptChannels = up(cfg.exemptChannels, c.a.channel.id); if (c.a.role) cfg.exemptRoles = up(cfg.exemptRoles, c.a.role.id);
    setGcfg(c.store, c.guild.id, 'automod', cfg); return `✅ Exemptions ${rm ? 'removed' : 'added'}.`;
  },
  async config(c) {
    const denied = tierDenied(c, 1); if (denied) return denied;
    const cfg = cfgOf(c.store, c.guild.id);
    if (c.a.timeout_minutes) cfg.timeoutMin = Math.min(40320, Math.max(1, Number(c.a.timeout_minutes)));
    if (c.a.notify !== undefined) cfg.notify = !!c.a.notify;
    const dom = c.a.domain ? String(c.a.domain).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].slice(0, 80) : '';
    if (dom) cfg.allow = c.a.remove ? cfg.allow.filter((x) => x !== dom) : [...new Set([...cfg.allow, dom])].slice(0, 100);
    setGcfg(c.store, c.guild.id, 'automod', cfg); return `✅ Updated: timeout ${cfg.timeoutMin}m, notify ${cfg.notify ? 'on' : 'off'}, ${cfg.allow.length} allowed domain(s).`;
  },
  async sync(c) {
    const denied = tierDenied(c, 0); if (denied) return denied;
    const cfg = cfgOf(c.store, c.guild.id), n = cfg.native ?? { profanity: false, slurs: false, sexual: false, invites: false };
    for (const k of ['profanity', 'slurs', 'sexual', 'invites'] as const) if (c.a[k] !== undefined) n[k] = !!c.a[k];
    cfg.native = n; setGcfg(c.store, c.guild.id, 'automod', cfg);
    const r = await syncNative(c.guild, c.store); if (r.error) return `⚠️ ${r.error}`;
    return `✅ Discord AutoMod synced: ${r.created} created, ${r.updated} updated, ${r.removed} removed. Presets: ${['profanity', 'slurs', 'sexual'].filter((k) => (n as any)[k]).join(', ') || 'none'} · invite blocker ${n.invites ? 'on' : 'off'} · ${cfg.words.length} banned words.`;
  },
  async strikes(c) { return `${c.a.user} has **${userCases(c.store, c.guild.id, c.a.user.id).filter((x) => x.type === 'automod').length}** automod strikes.`; },
  async clearstrikes(c) {
    const denied = tierDenied(c, 0); if (denied) return denied;
    let n = 0; for (const [k, v] of c.store.entries<any>('cases', `${c.guild.id}:`)) if (v.userId === c.a.user.id && v.type === 'automod') { v.type = 'automod-cleared'; c.store.set('cases', k, v); n++; }
    return `✅ Cleared ${n} strikes.`;
  },
  async wordadd(c) { const denied = tierDenied(c, 0); if (denied) return denied; const cfg = cfgOf(c.store, c.guild.id); cfg.words = [...new Set([...cfg.words, String(c.a.word).toLowerCase().slice(0, 40)])].slice(0, 1000); setGcfg(c.store, c.guild.id, 'automod', cfg); return '✅ Added.'; },
  async wordremove(c) { const denied = tierDenied(c, 0); if (denied) return denied; const cfg = cfgOf(c.store, c.guild.id); cfg.words = cfg.words.filter((w) => w !== String(c.a.word).toLowerCase()); setGcfg(c.store, c.guild.id, 'automod', cfg); return '✅ Removed.'; },
};

// ── Native Discord AutoMod: blocks before the message is posted, so it costs the bot nothing ──
export const NATIVE_PREFIX = 'Eclipse Shield · ';
const INVITE_RX = ['(discord\\.gg|discord(app)?\\.com/invite)/[a-zA-Z0-9-]+', '(dlscord|discorcl|disc0rd|discordnitro|steamcommunnity)\\.[a-z]{2,}', 'free[ -]?nitro'];
export interface NativeRule { name: string; triggerType: TT; triggerMetadata: any; actions: any[] }
/** The native rules Eclipse wants in a guild. Pure, so it is unit-tested. An empty list means "remove ours". */
export function nativePlan(cfg: AmCfg, logChannel?: string): NativeRule[] {
  if (cfg.off) return [];
  const n = cfg.native ?? { profanity: false, slurs: false, sexual: false, invites: false }, alert = logChannel ? [{ type: AT.SendAlertMessage, metadata: { channel: logChannel } }] : [];
  const block = (msg: string) => ({ type: AT.BlockMessage, metadata: { customMessage: msg.slice(0, 150) } }), out: NativeRule[] = [];
  const presets = [n.profanity && KP.Profanity, n.slurs && KP.Slurs, n.sexual && KP.SexualContent].filter(Boolean) as KP[];
  if (presets.length) out.push({ name: `${NATIVE_PREFIX}Language presets`, triggerType: TT.KeywordPreset, triggerMetadata: { presets }, actions: [block('Eclipse Shield blocked this message for harmful language.'), ...alert] });
  const words = [...new Set(cfg.words.map((w) => w.trim().toLowerCase()).filter((w) => w && w.length <= 60))].slice(0, 1000);
  if ((words.length && presets.length) || n.invites) out.push({ name: `${NATIVE_PREFIX}Banned words & links`, triggerType: TT.Keyword, triggerMetadata: { keywordFilter: words, regexPatterns: n.invites ? INVITE_RX : [] }, actions: [block('Eclipse Shield blocked a banned word or link.'), ...alert] });
  if (cfg.rules.mentions?.on) out.push({ name: `${NATIVE_PREFIX}Mention spam`, triggerType: TT.MentionSpam, triggerMetadata: { mentionTotalLimit: Math.min(50, Math.max(1, cfg.rules.mentions.limit)), mentionRaidProtectionEnabled: true },
    actions: [block('Too many mentions.'), { type: AT.Timeout, metadata: { durationSeconds: Math.min(2_419_200, cfg.timeoutMin * 60) } }, ...alert] });
  return out;
}
/** Create, update or remove Eclipse's native rules so Discord matches the plan. Rules made by other bots or by hand are never touched. */
export async function syncNative(guild: Guild, store: Deps['store']): Promise<{ created: number; updated: number; removed: number; error?: string }> {
  if (!guild.members.me?.permissions.has(P.ManageGuild)) return { created: 0, updated: 0, removed: 0, error: 'I need the Manage Server permission to manage Discord AutoMod.' };
  const cfg = cfgOf(store, guild.id), plan = nativePlan(cfg, resolveLogChannelId(store, guild.id, 'security') ?? undefined), r = { created: 0, updated: 0, removed: 0 };
  const exempt = { exemptRoles: cfg.exemptRoles.slice(0, 20), exemptChannels: cfg.exemptChannels.slice(0, 50) };
  try {
    const mine = [...(await guild.autoModerationRules.fetch()).values()].filter((x) => x.name.startsWith(NATIVE_PREFIX) && x.creatorId === guild.client.user?.id);
    for (const want of plan) {
      const have = mine.find((x) => x.name === want.name), data = { ...want, ...exempt, eventType: AutoModerationRuleEventType.MessageSend, enabled: true, reason: 'Eclipse Shield sync' };
      if (have) { await have.edit(data); r.updated++; } else { await guild.autoModerationRules.create(data); r.created++; }
    }
    for (const x of mine) if (!plan.some((w) => w.name === x.name)) { await x.delete('Eclipse Shield sync'); r.removed++; }
    return r;
  } catch (e) { return { ...r, error: `Discord refused: ${String((e as Error).message).slice(0, 160)}` }; }
}

const v5Hist = new Map<string, { ts: number; content: string; mentions: number; hasLinks: boolean; isPromo: boolean }[]>();
const v5Violations = new Map<string, { ts: number; category: any }[]>();
const ownerAlertCooldown = new Map<string, number>();

export const component: Module['component'] = async (i, d) => {
  if (!i.customId.startsWith('automod:toggle:')) return;
  const key = i.customId.split(':')[2];
  const actorTier = staffTier(d.store, i.guild, i.member);
  const requiredTier = key === 'master' ? 0 : key === 'spam' || key === 'mentions' ? 2 : 1;
  const why = gate(d, i, { feature: `automod.panel.${key}`, module: 'automod', tier: requiredTier, risk: true });
  if (why) return void refuse(i, why);
  const cfg = getAutoMod5Config(d.store, i.guildId);
  if (key === 'master') cfg.settings.masterEnabled = !cfg.settings.masterEnabled;
  else if (['spam', 'mentions', 'links', 'invites', 'words', 'ads', 'raid', 'suspicious', 'ai'].includes(key)) {
    const moduleKey = key as keyof typeof cfg.modules;
    cfg.modules[moduleKey].enabled = !cfg.modules[moduleKey].enabled;
  } else return void refuse(i, 'Unknown AutoMod control.');
  saveAutoMod5Config(d.store, i.guildId, cfg);
  audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: `automod.panel.${key}`, phase: 'ok', detail: key === 'master' ? `masterEnabled=${cfg.settings.masterEnabled}` : `${key}=${(cfg.modules as any)[key].enabled}` });
  await i.update(edit(renderAutoModCenter(i.guild, d.store, actorTier)));
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot || !m.member) return;
    const cfg5 = getAutoMod5Config(d.store, m.guildId);
    if (cfg5.settings.bypassStaffWithManageMessages && m.member.permissions.has(P.ManageMessages)) return;
    if (d.store.get<any>('cfg:security', m.guildId)?.trusted?.includes(m.author.id)) return;

    const now = Date.now();
    const key = `${m.guildId}:${m.author.id}`;
    const roleIds = [...m.member.roles.cache.keys()];

    // Run Auto Moderation 5.0 when a v5 config is persisted or active
    if (d.store.get('cfg:automod5', m.guildId) && cfg5.settings.masterEnabled) {
      const h5 = (v5Hist.get(key) ?? []).filter((x) => now - x.ts < 120_000);
      const rV = (v5Violations.get(key) ?? []).filter((x) => now - x.ts < 3_600_000);
      const evalRes = evaluateAutoMod5Message(
        {
          guildId: m.guildId,
          userId: m.author.id,
          username: m.author.username,
          channelId: m.channelId,
          messageId: m.id,
          content: m.content,
          userMentions: m.mentions.users.size,
          roleMentions: m.mentions.roles.size,
          roleIds,
          now,
          history: h5,
          recentViolations: rV,
        },
        cfg5,
      );
      h5.push({
        ts: now,
        content: m.content,
        mentions: m.mentions.users.size + m.mentions.roles.size,
        hasLinks: /https?:\/\/|www\./i.test(m.content),
        isPromo: /discord\.gg|twitch\.tv|youtube\.com\/@/i.test(m.content),
      });
      v5Hist.set(key, h5.slice(-25));
      if (v5Hist.size > 5000) v5Hist.delete(v5Hist.keys().next().value!);

      if (evalRes.matched && evalRes.primary) {
        const primary = evalRes.primary;
        const actions = evalRes.plannedActions;
        const executed: typeof actions = [];
        if (actions.includes('delete')) {
          await m.delete().catch(() => {});
          executed.push('delete');
        }
        rV.push({ ts: now, category: primary.category });
        v5Violations.set(key, rV.slice(-30));

        let caseNumber: number | undefined;
        let totalStrikes = rV.length;
        if (cfg5.settings.createCaseOnAction || actions.includes('createCase') || actions.includes('warn') || actions.includes('escalate')) {
          const rec = recordAutoMod5Case(d.store, m.guildId, m.author.id, d.client.user!.id, primary);
          caseNumber = rec.caseNumber;
          totalStrikes = rec.totalAutomodStrikes;
          executed.push('createCase');
        }

        const me = m.guild.members.me;
        const canAct = Boolean(me && me.roles.highest.position > m.member.roles.highest.position && m.author.id !== m.guild.ownerId);
        const escStep = actions.includes('escalate') ? resolveEscalation(cfg5, totalStrikes) : null;

        if (canAct && me) {
          if ((actions.includes('ban') || escStep?.action === 'ban') && primary.source !== 'ai' && me.permissions.has(P.BanMembers)) {
            await m.member.ban({ reason: `NEBULA AutoMod 5.0: ${primary.ruleName}` }).catch(() => {});
            executed.push('ban');
          } else if ((actions.includes('kick') || escStep?.action === 'kick') && primary.source !== 'ai' && me.permissions.has(P.KickMembers)) {
            await m.member.kick(`NEBULA AutoMod 5.0: ${primary.ruleName}`).catch(() => {});
            executed.push('kick');
          } else if ((actions.includes('timeout') || escStep?.action === 'timeout') && me.permissions.has(P.ModerateMembers)) {
            const mins = escStep?.durationMinutes ?? cfg5.settings.defaultTimeoutMin;
            await m.member.timeout(mins * 60_000, `NEBULA AutoMod 5.0: ${primary.ruleName}`).catch(() => {});
            executed.push('timeout');
          }
        }

        recordAutoMod5Log(d.store, {
          ts: now,
          guildId: m.guildId,
          userId: m.author.id,
          username: m.author.username,
          channelId: m.channelId,
          messageId: m.id,
          category: primary.category,
          ruleId: primary.ruleId,
          ruleName: primary.ruleName,
          reason: primary.reason,
          excerpt: m.content.slice(0, 260),
          actionsTaken: executed.length ? executed : actions,
          confidence: primary.confidence,
          source: primary.source,
          caseNumber,
          reviewStatus: evalRes.humanReviewRecommended ? 'pending_review' : 'none',
        });

        const severeIncident = primary.category === 'raid' || primary.category === 'suspicious' || (evalRes.riskScore >= 85 && evalRes.humanReviewRecommended);
        const lastOwnerAlert = ownerAlertCooldown.get(m.guildId) ?? 0;
        if (severeIncident && now - lastOwnerAlert >= 60_000) {
          ownerAlertCooldown.set(m.guildId, now);
          const ownerAlert = new EmbedBuilder()
            .setColor(0xef4444)
            .setTitle('ECLIPSE · Security incident')
            .setDescription('A high-risk moderation incident needs the server owner’s attention.')
            .addFields(
              { name: 'Detected rule', value: primary.ruleName.slice(0, 200), inline: true },
              { name: 'Category', value: primary.category, inline: true },
              { name: 'Member', value: `${m.author.username} (${m.author.id})`.slice(0, 200), inline: false },
              { name: 'Channel', value: `<#${m.channelId}>`, inline: true },
              { name: 'Confidence', value: `${Math.round(primary.confidence)}% · risk ${evalRes.riskScore}/100`, inline: true },
              { name: 'Response', value: executed.join(', ') || 'Flagged for review; no punitive action executed.', inline: false },
            )
            .setTimestamp(new Date(now));
          void m.guild.fetchOwner().then((owner) => owner.send({ embeds: [ownerAlert] })).catch(() => {});
        }

        if (cfg5.settings.notifyInChannel && evalRes.responseMessage && 'send' in m.channel) {
          void m.channel
            .send({ content: `🛡️ ${evalRes.responseMessage}`, allowedMentions: { users: [m.author.id] } })
            .then((x) => {
              if (cfg5.responses.deleteAfterSec > 0) setTimeout(() => x.delete().catch(() => {}), cfg5.responses.deleteAfterSec * 1000);
            })
            .catch(() => {});
        }
        return;
      }
      return;
    }

    // Legacy fallback when v5 config has not been customized yet
    if (m.member.permissions.has(P.ManageMessages)) return;
    const cfg = cfgOf(d.store, m.guildId); if (cfg.off || !Object.values(cfg.rules).some((r) => r.on)) return;
    if (cfg.exemptChannels.includes(m.channelId) || m.member.roles.cache.some((r) => cfg.exemptRoles.includes(r.id))) return;
    const h = (hist.get(key) ?? []).filter((x) => Date.now() - x.t < 30_000);
    const rule = evaluate(m.content, m.mentions.users.size, h, cfg);
    h.push({ t: Date.now(), c: m.content }); hist.set(key, h);
    if (hist.size > 5000) hist.delete(hist.keys().next().value!);
    if (!rule) return;
    const action = cfg.rules[rule].action;
    if (action === 'delete') { await m.delete().catch(() => {}); return; }
    addCase(d.store, m.guildId, 'automod', m.author.id, d.client.user!.id, `rule:${rule}`);
    const n = userCases(d.store, m.guildId, m.author.id).filter((x) => x.type === 'automod').length;
    const t = tier(n, cfg.esc), me = m.guild.members.me!;
    const ok = me.roles.highest.position > m.member.roles.highest.position && m.author.id !== m.guild.ownerId;
    if (ok) {
      if (t === 'ban' && me.permissions.has(P.BanMembers)) await m.member.ban({ reason: `automod: ${rule} (${n} strikes)` }).catch(() => {});
      else if (t === 'kick' && me.permissions.has(P.KickMembers)) await m.member.kick(`automod: ${rule}`).catch(() => {});
      else if ((t === 'timeout' || action === 'timeout') && me.permissions.has(P.ModerateMembers)) await m.member.timeout(cfg.timeoutMin * 60_000, `automod: ${rule}`).catch(() => {});
    }
    if (cfg.notify && 'send' in m.channel) void m.channel.send({ content: `⚠️ ${m.author}, that triggered automod (**${rule}**). Strikes: ${n}.`, allowedMentions: { users: [m.author.id] } }).then((x) => setTimeout(() => x.delete().catch(() => {}), 8000));
  });
};
