// ECLIPSE Giveaway Builder: a four-step wizard with a live preview of the real giveaway card.
// It only collects input. Publishing goes through engine.create(), the same path as /giveaway create, so every limit, permission and
// validation rule is shared. Drafts live in memory, one per wizard message, so two admins (or two windows) never overwrite each other.
// shortcut: a bot restart or 30 idle minutes drops an unfinished draft (the message then says so), upgrade to the store if people ask for resumable drafts.
import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, ContainerBuilder, LabelBuilder, ModalBuilder, PermissionFlagsBits, RoleSelectMenuBuilder, StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { done, gate } from '../../core/guard.ts';
import type { Deps } from '../../core/types.ts';
import { edit, panel, rows, v2, type V2Payload } from '../../ui/componentsV2.ts';
import { ECLIPSE_EMOJIS as EM, statusify } from '../../ui/emojis.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { parseDurationStrict } from '../util.ts';
import * as eng from './engine.ts';
import { LIMITS, type Giveaway } from './model.ts';
import { DURATION_HELP, build, parseWhen, validateImageUrl, type GwInput } from './validate.ts';
import { btn, card, jump } from './view.ts';

type Step = 1 | 2 | 3 | 4;
export interface Draft {
  id: string; gid: string; uid: string; step: Step; at: number; busy: boolean;
  prize?: string; description?: string; imageUrl?: string; sponsor?: string; winners: number;
  channelId?: string; pingRole?: string; durationMs: number; startAt?: number;
  role?: string; excludedRole?: string; minLevel?: number; minAgeDays?: number; minServerDays?: number; maxEntries?: number;
}

const TTL = 30 * 60_000, CAP = 300, DAY = 86_400_000;
const TITLES = ['Prize', 'Channel and timing', 'Who can enter', 'Review and publish'] as const;
const POSTABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const PRESETS: [string, number][] = [['30 minutes', DAY / 48], ['1 hour', DAY / 24], ['3 hours', DAY / 8], ['6 hours', DAY / 4], ['12 hours', DAY / 2], ['1 day', DAY], ['2 days', 2 * DAY], ['3 days', 3 * DAY], ['5 days', 5 * DAY], ['1 week', 7 * DAY], ['2 weeks', 14 * DAY], ['30 days', 30 * DAY]];
const drafts = new Map<string, Draft>();

const human = (ms: number) => { const out: string[] = []; let s = Math.round(ms / 1000); for (const [u, n] of [['w', 604_800], ['d', 86_400], ['h', 3_600], ['m', 60], ['s', 1]] as const) if (s >= n) { out.push(`${Math.floor(s / n)}${u}`); s %= n; } return out.join(' ') || '0s'; };
const ts = (ms: number, f = 'f') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const clock = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const say = (text: string) => (/^(✅|⛔|⚠️|⏳)/u.test(text) ? statusify(text) : `${EM.system.warning} ${text}`);

// ── draft store ──────────────────────────────────────────────────────────────
export function start(guild: Pick<Guild, 'id'>, uid: string, channel?: { id: string; type: number } | null, now = Date.now()): Draft {
  for (const [k, v] of drafts) if (now - v.at > TTL) drafts.delete(k);
  while (drafts.size >= CAP) drafts.delete(drafts.keys().next().value!);
  let id = randomBytes(4).toString('hex'); while (drafts.has(id)) id = randomBytes(4).toString('hex');
  const dr: Draft = { id, gid: guild.id, uid, step: 1, at: now, busy: false, winners: 1, durationMs: DAY, channelId: channel && POSTABLE.includes(channel.type) ? channel.id : undefined };
  drafts.set(id, dr); return dr;
}
/** Only the person who opened a builder can drive it, and only in the server it was opened in. */
const find = (id: string, i: { user: { id: string }; guildId: string | null }, now = Date.now()): Draft | undefined => {
  const dr = drafts.get(id);
  if (!dr || dr.uid !== i.user.id || dr.gid !== i.guildId) return undefined;
  if (now - dr.at > TTL) { drafts.delete(id); return undefined; }
  return dr;
};
export const draftOf = (id: string) => drafts.get(id);

// ── input and checks ─────────────────────────────────────────────────────────
/** The same shape /giveaway create builds, so the engine cannot tell the two apart. Kind follows the old "New giveaway" button: sponsored when there is a sponsor. */
export const toInput = (dr: Draft): GwInput => ({
  prize: dr.prize, durationMs: dr.durationMs, winners: dr.winners, kind: dr.startAt ? 'scheduled' : dr.sponsor ? 'sponsored' : undefined, channelId: dr.channelId, description: dr.description,
  imageUrl: dr.imageUrl, sponsor: dr.sponsor, pingRole: dr.pingRole, role: dr.role, excludedRole: dr.excludedRole, minLevel: dr.minLevel, minAgeDays: dr.minAgeDays, minServerDays: dr.minServerDays,
  maxEntries: dr.maxEntries, startAt: dr.startAt, host: dr.uid,
});
const made = (dr: Draft, guild: Pick<Guild, 'memberCount'>, now: number) => build({ ...toInput(dr), prize: dr.prize ?? 'Your prize' }, { id: 'preview', gid: dr.gid, actor: dr.uid, ch: dr.channelId ?? '', now, memberCount: guild.memberCount });
/** What stops this draft from being published. Empty means it is ready. */
export function problems(dr: Draft, guild: Pick<Guild, 'memberCount'>, now = Date.now()): string[] {
  const out: string[] = [];
  if (!dr.prize) out.push('Add a prize in step 1.');
  if (!dr.channelId) out.push('Pick a channel in step 2.');
  if (dr.role && dr.role === dr.excludedRole) out.push('The required role and the excluded role are the same, so nobody could enter.');
  const m = made(dr, guild, now); if ('error' in m && dr.prize) out.push(m.error);
  return out;
}

// ── view ─────────────────────────────────────────────────────────────────────
const id = (dr: Draft, act: string, arg?: string | number) => `giveaways:wz:${dr.id}:${act}${arg === undefined ? '' : `:${arg}`}`;
const row = (...c: any[]) => new ActionRowBuilder<any>().addComponents(...c);
const text = (s: string) => new TextDisplayBuilder().setContent(s);
const back = (dr: Draft) => btn(id(dr, 'back', dr.step), 'Back');
const next = (dr: Draft, label = 'Next', disabled = false) => btn(id(dr, 'next', dr.step), label, ButtonStyle.Primary).setDisabled(disabled);
const discard = (dr: Draft) => btn(id(dr, 'x'), 'Discard', ButtonStyle.Danger);
const roleMenu = (dr: Draft, act: string, placeholder: string, value?: string) => { const m = new RoleSelectMenuBuilder().setCustomId(id(dr, act)).setPlaceholder(placeholder).setMinValues(0).setMaxValues(1); return row(value ? m.setDefaultRoles(value) : m); };

function previewOf(dr: Draft, guild: Pick<Guild, 'memberCount'>, now: number): ContainerBuilder {
  const m = made(dr, guild, now);
  if ('error' in m) return new ContainerBuilder().setAccentColor(COLOR.warn).addTextDisplayComponents(text(`-# Preview unavailable\n${EM.system.warning} ${m.error}`));
  m.g.status = m.g.startAt > now ? 'scheduled' : 'active';
  return card(m.g, { preview: true }).components[0];
}
const compactPreview = (dr: Draft) => new ContainerBuilder().setAccentColor(COLOR.brand).addTextDisplayComponents(text(`-# ${EM.system.eclipse} The full preview is too long to show here\n## ${EM.community.giveaway} ${(dr.prize ?? 'Your prize').slice(0, 200)}`));

function stepOf(dr: Draft, guild: Guild, o: { bad: string[]; channelProblem?: string | null }): { body: string; controls: ActionRowBuilder<any>[]; accent: number } {
  const ch = dr.channelId ? `<#${dr.channelId}>` : 'not chosen yet', limits = [dr.minLevel && `level ${dr.minLevel}+`, dr.minAgeDays && `account ${dr.minAgeDays}d+`, dr.minServerDays && `${dr.minServerDays}d in server`, dr.maxEntries && `first ${dr.maxEntries} entries`].filter(Boolean).join(' · ');
  if (dr.step === 1) return { accent: COLOR.brand, body: dr.prize ? 'Prize saved. Edit it any time, or continue to the channel and timing.' : 'Start with the prize. You can also set how many people win and add a description, an image and a sponsor.',
    controls: [row(btn(id(dr, 'prize'), dr.prize ? 'Edit prize details' : 'Add prize details', dr.prize ? ButtonStyle.Secondary : ButtonStyle.Primary), next(dr, 'Next', !dr.prize), discard(dr))] };
  if (dr.step === 2) {
    const dur = new StringSelectMenuBuilder().setCustomId(id(dr, 'dur')).setPlaceholder('⏳ How long it runs'), preset = PRESETS.some(([, ms]) => ms === dr.durationMs);
    dur.addOptions([...(preset ? [] : [{ label: `Custom · ${human(dr.durationMs)}`, value: String(dr.durationMs), default: true }]), ...PRESETS.map(([label, ms]) => ({ label, value: String(ms), default: ms === dr.durationMs }))]);
    const pick = new ChannelSelectMenuBuilder().setCustomId(id(dr, 'ch')).setPlaceholder('📍 Post in channel').setChannelTypes(...POSTABLE).setMinValues(1).setMaxValues(1);
    return { accent: COLOR.brand, body: `Choose where it posts, who to ping and how long it runs.\n${rows([['Starts', dr.startAt ? ts(dr.startAt) : 'as soon as you publish']])}\nUse **Custom timing** for an exact length or a later start.${dr.channelId ? '' : '\nPick a channel to continue.'}`,
      controls: [row(dr.channelId ? pick.setDefaultChannels(dr.channelId) : pick), roleMenu(dr, 'ping', '📣 Role to ping when it starts (optional)', dr.pingRole), row(dur), row(back(dr), btn(id(dr, 'time'), 'Custom timing'), next(dr, 'Next', !dr.channelId), discard(dr))] };
  }
  if (dr.step === 3) return { accent: COLOR.brand, body: `Everyone can enter unless you add a rule. Pick roles with the menus, and set number limits with the button.\n${rows([['Limits', limits || 'none']])}\nBonus entries, coin fees and activity rules come after you save a draft: use \`/giveaway rules\`.`,
    controls: [roleMenu(dr, 'req', '🏷️ Required role (optional)', dr.role), roleMenu(dr, 'exc', '🚫 Excluded role (optional)', dr.excludedRole), row(back(dr), btn(id(dr, 'min'), 'Set limits'), next(dr), discard(dr))] };
  const ping = dr.pingRole ? guild.roles.cache.get(dr.pingRole) : undefined, quiet = !!ping && !ping.mentionable && !guild.members.me?.permissions.has(PermissionFlagsBits.MentionEveryone);
  const issues = [...o.bad, ...(o.channelProblem ? [o.channelProblem] : [])], blocked = issues.length > 0, go = dr.startAt ? 'Schedule giveaway' : 'Publish giveaway', rules = [dr.role, dr.excludedRole, dr.minLevel, dr.minAgeDays, dr.minServerDays, dr.maxEntries].filter(Boolean).length;
  const facts = rows([['Channel', ch], ['Timing', `runs ${human(dr.durationMs)} · ${dr.startAt ? `starts ${ts(dr.startAt)}` : 'starts right away'}`], ['Pings', dr.pingRole ? `<@&${dr.pingRole}>` : 'nobody'], ['Entry rules', rules ? `${rules} set, listed in the preview` : 'none, everyone can enter']]);
  const verdict = blocked ? `${issues.map((x) => `${EM.system.warning} ${x}`).join('\n')}\nFix these, then publish.` : `${EM.system.check} Ready. ${dr.startAt ? 'Scheduling posts the card at the start time.' : `Publishing posts the card in ${ch}.`}`;
  return { accent: blocked ? COLOR.warn : COLOR.success, body: `${facts}\n\n${verdict}${quiet ? `\n${EM.system.warning} <@&${dr.pingRole}> is not mentionable and I lack Mention Everyone, so the ping will not notify anyone.` : ''}`,
    controls: [row(back(dr), ...(dr.startAt ? [] : [btn(id(dr, 'draft', 4), 'Save as draft').setDisabled(blocked)]), btn(id(dr, 'go', 4), go, ButtonStyle.Success).setDisabled(blocked), discard(dr))] };
}

/** The whole builder message: the live card on top, the current step below. */
export function view(dr: Draft, guild: Guild, x: { notice?: string; channelProblem?: string | null; now?: number } = {}): V2Payload {
  const now = x.now ?? Date.now(), s = stepOf(dr, guild, { bad: problems(dr, guild, now), channelProblem: x.channelProblem });
  const controls = panel({ title: TITLES[dr.step - 1], badge: `-# Giveaway builder · step ${dr.step} of 4`, accent: s.accent, thumbnail: false, ephemeral: true, body: [`${x.notice ? `${say(x.notice)}\n\n` : ''}${s.body}`], controls: s.controls, footer: `${sig('Giveaway builder')} · nothing is posted until you publish` });
  try { return v2([previewOf(dr, guild, now), ...controls.components], [], true); } catch { return v2([compactPreview(dr), ...controls.components], [], true); }
}

/** First screen of a new builder. `channel` (where it was opened) is preselected when it can host a giveaway. */
export const open = (guild: Guild, uid: string, channel?: { id: string; type: number } | null): V2Payload => view(start(guild, uid, channel), guild);

const panelOf = (title: string, badge: string, accent: number, body: string, buttons: ButtonBuilder[]) => panel({ title, badge: `-# ${badge}`, accent, thumbnail: false, ephemeral: true, body: [body], controls: [row(...buttons)], footer: sig('Giveaway builder') });
const again = () => btn('giveaways:wz:-:open', 'Start a new giveaway', ButtonStyle.Primary);
const gone = (title: string, why: string) => panelOf(title, 'Giveaway builder', COLOR.neutral, why, [again()]);
function result(g: Giveaway): V2Payload {
  const live = g.status === 'active', sched = g.status === 'scheduled', manage = btn(`giveaways:act:refresh:${g.id}`, 'Manage');
  const info = rows([['Prize', g.prize], ['Channel', `<#${g.ch}>`], [sched ? 'Starts' : live ? 'Ends' : 'Runs for', sched ? ts(g.startAt) : live ? ts(g.endAt, 'R') : human(g.durMs)], ['Winners', g.winners], ['ID', `\`${g.id}\``]]);
  if (live) return panelOf('Giveaway published', '🟢 Live', COLOR.success, info, [...(g.msg ? [new ButtonBuilder().setLabel('Open giveaway').setStyle(ButtonStyle.Link).setURL(jump(g))] : []), manage, again()]);
  if (sched) return panelOf('Giveaway scheduled', '🕒 Waiting for its start time', COLOR.success, info, [manage, again()]);
  return panelOf('Draft saved', '📝 Not posted yet', COLOR.brand, `${info}\nPublish it when you are ready, or tune the rules first with \`/giveaway rules\`.`, [btn(`giveaways:act:publish:${g.id}`, 'Publish now', ButtonStyle.Success), manage, again()]);
}

// ── modals ───────────────────────────────────────────────────────────────────
const field = (key: string, label: string, o: { max: number; value?: string; long?: boolean; required?: boolean; ph?: string }) => {
  const t = new TextInputBuilder().setCustomId(key).setStyle(o.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(o.max).setRequired(!!o.required);
  if (o.value) t.setValue(o.value.slice(0, o.max)); if (o.ph) t.setPlaceholder(o.ph);
  return new LabelBuilder().setLabel(label).setTextInputComponent(t);
};
const modal = (dr: Draft, act: string, title: string, ...f: LabelBuilder[]) => new ModalBuilder().setCustomId(id(dr, act)).setTitle(title).addLabelComponents(...f);
const prizeModal = (dr: Draft) => modal(dr, 'prizem', 'Prize details', field('prize', 'Prize', { max: 200, required: true, value: dr.prize }), field('winners', `Winners (1 to ${LIMITS.winners})`, { max: 2, value: String(dr.winners) }),
  field('description', 'Description (optional)', { max: 300, long: true, value: dr.description, ph: 'Shown on the giveaway card' }), field('image', 'Image link (optional)', { max: 300, value: dr.imageUrl, ph: 'A direct https:// link to an image' }), field('sponsor', 'Sponsor (optional)', { max: 80, value: dr.sponsor }));
const timeModal = (dr: Draft) => modal(dr, 'timem', 'Custom timing', field('duration', 'How long it runs', { max: 30, required: true, value: human(dr.durationMs), ph: 'e.g. 2h, 1d 12h, 1w' }),
  field('start', 'Start later (optional)', { max: 20, value: dr.startAt ? clock(dr.startAt) : undefined, ph: '2h, or 2026-12-24 18:00 (UTC)' }));
const limitsModal = (dr: Draft) => modal(dr, 'minm', 'Entry limits', field('level', 'Minimum level', { max: 4, value: dr.minLevel?.toString(), ph: 'Leave empty for no limit' }), field('age', 'Minimum account age (days)', { max: 4, value: dr.minAgeDays?.toString() }),
  field('server', 'Minimum days in this server', { max: 4, value: dr.minServerDays?.toString() }), field('max', 'Maximum entries', { max: 6, value: dr.maxEntries?.toString(), ph: 'The giveaway fills up after this many' }));

// ── interactions ─────────────────────────────────────────────────────────────
/** Step 4 checks the channel with Discord first, so it acknowledges before it edits. Every other step edits in one call. */
async function render(i: any, d: Deps, dr: Draft, notice?: string): Promise<void> {
  if (dr.step !== 4) return void (await i.update(edit(view(dr, i.guild, { notice }))));
  await i.deferUpdate();
  const channelProblem = dr.channelId ? await eng.sendable(d, i.guild, dr.channelId) : null;
  await i.editReply(edit(view(dr, i.guild, { notice, channelProblem })));
}

async function publish(i: any, d: Deps, dr: Draft, mode: 'publish' | 'draft'): Promise<void> {
  if (dr.step !== 4) return render(i, d, dr);
  if (dr.busy) return void (await i.deferUpdate());
  const bad = problems(dr, i.guild); if (bad.length) return render(i, d, dr, bad[0]);
  const why = gate(d, i, { feature: 'giveaway.create', module: 'giveaways', risk: true, ms: 1500 }); if (why) return render(i, d, dr, why);
  dr.busy = true;
  try {
    await i.deferUpdate();
    const r = await eng.create(d, i.guild, i.user.id, toInput(dr), mode, dr.channelId);
    if (!r.ok) return void (await i.editReply(edit(view(dr, i.guild, { notice: r.error }))));
    drafts.delete(dr.id); done(d, i, 'giveaway.create', true, `${r.g.prize} · ${r.g.kind} · ${r.g.status}`);
    await i.editReply(edit(result(r.g)));
  } finally { dr.busy = false; }
}

/** Buttons, menus and modals of a builder: `giveaways:wz:<builder id>:<action>[:<step it was drawn on>]`. */
export async function handle(i: any, d: Deps, nonce: string, act: string, arg?: string): Promise<void> {
  if (act === 'open') return void (await i.update(edit(open(i.guild, i.user.id, i.channel))));
  const dr = find(nonce, i);
  if (!dr) return void (await i.update(edit(gone('This builder expired', 'Builders close after 30 minutes without a click, or when the bot restarts. Nothing was posted.'))));
  dr.at = Date.now();
  const f = (k: string) => String(i.fields?.getTextInputValue(k) ?? '').trim(), pick = (k: string, lo: number, hi: number, what: string, errs: string[]): number | undefined | null => {
    const s = f(k); if (!s) return undefined; const n = Number(s);
    if (Number.isInteger(n) && n >= lo && n <= hi) return n; errs.push(`${what} must be a whole number from ${lo} to ${hi}.`); return null;
  };
  switch (act) {
    case 'x': drafts.delete(dr.id); return void (await i.update(edit(gone('Builder closed', 'Nothing was posted and the draft was discarded.'))));
    case 'back': case 'next': {
      if (arg !== String(dr.step)) return render(i, d, dr); // a double click or an old button: stay where we are
      if (act === 'next' && ((dr.step === 1 && !dr.prize) || (dr.step === 2 && !dr.channelId))) return render(i, d, dr, dr.step === 1 ? 'Add a prize first.' : 'Pick a channel first.');
      dr.step = Math.min(4, Math.max(1, dr.step + (act === 'next' ? 1 : -1))) as Step; return render(i, d, dr);
    }
    case 'prize': return void (await i.showModal(prizeModal(dr)));
    case 'time': return void (await i.showModal(timeModal(dr)));
    case 'min': return void (await i.showModal(limitsModal(dr)));
    case 'prizem': {
      const errs: string[] = [], prize = f('prize'), w = f('winners'), img = f('image'), url = validateImageUrl(img);
      if (prize) dr.prize = prize.slice(0, 200); else errs.push('The prize cannot be empty.');
      if (w) { const n = Number(w); if (Number.isInteger(n) && n >= 1 && n <= LIMITS.winners) dr.winners = n; else errs.push(`Winners must be a whole number from 1 to ${LIMITS.winners}.`); }
      dr.description = f('description') || undefined; dr.sponsor = f('sponsor') || undefined;
      if (!img) dr.imageUrl = undefined; else if (url) dr.imageUrl = url; else errs.push('The image must be a direct https:// link.');
      return render(i, d, dr, errs.join(' '));
    }
    case 'timem': {
      const errs: string[] = [], now = Date.now(), dur = parseDurationStrict(f('duration')), s = f('start'), t = s ? parseWhen(s, now) : undefined;
      if (dur && dur >= LIMITS.minMs && dur <= LIMITS.maxMs) dr.durationMs = dur; else errs.push(`That length is not valid. ${DURATION_HELP}`);
      if (t === undefined) dr.startAt = undefined;
      else if (t === null) errs.push('The start time is not valid. Use `2h`, `1d 6h`, `2026-12-24 18:00` (UTC) or a Unix timestamp.');
      else if (t < now + 5_000) errs.push('The start time must be in the future.');
      else if (t > now + 365 * DAY) errs.push('A giveaway can be scheduled at most a year ahead.');
      else dr.startAt = t;
      return render(i, d, dr, errs.join(' '));
    }
    case 'minm': {
      const errs: string[] = [], set = (k: 'minLevel' | 'minAgeDays' | 'minServerDays' | 'maxEntries', v: number | undefined | null) => { if (v !== null) dr[k] = v || undefined; };
      set('minLevel', pick('level', 0, 1000, 'Minimum level', errs)); set('minAgeDays', pick('age', 0, 3650, 'Account age', errs)); set('minServerDays', pick('server', 0, 3650, 'Time in this server', errs)); set('maxEntries', pick('max', 1, 100_000, 'Maximum entries', errs));
      return render(i, d, dr, errs.join(' '));
    }
    case 'ch': dr.channelId = i.values?.[0]; return render(i, d, dr);
    case 'dur': { const n = Number(i.values?.[0]); if (Number.isInteger(n) && n >= LIMITS.minMs && n <= LIMITS.maxMs) dr.durationMs = n; return render(i, d, dr); }
    case 'ping': case 'req': case 'exc': {
      const v: string | undefined = i.values?.[0]; if (v === dr.gid) return render(i, d, dr, '@everyone cannot be used here. Pick a regular role.');
      dr[act === 'ping' ? 'pingRole' : act === 'req' ? 'role' : 'excludedRole'] = v; return render(i, d, dr);
    }
    case 'draft': return publish(i, d, dr, 'draft');
    case 'go': return publish(i, d, dr, 'publish');
    default: return render(i, d, dr);
  }
}
