// Backup Centre: one Discord panel over the real Vault snapshots (stats, list, details, validate, restore, delete, history).
// Every number shown is computed from stored snapshots or the audit log; nothing is estimated.
import { createHash, randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit, type AuditRec } from '../../core/audit.ts';
import type { Deps } from '../../core/types.ts';
import { edit, panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';
import { eph } from '../util.ts';
import { staffTier } from '../staff/tiers.ts';
import { diff, summarize, type Snap } from './snapshot.ts';
import * as BK from './index.ts'; // circular, only used inside functions

export interface SnapMeta { code: string; sum: string; auto: boolean; by?: string }
export type Filter = 'all' | 'manual' | 'auto';
const PAGE = 5, FILTERS: Filter[] = ['all', 'manual', 'auto'];

export const checksum = (s: Snap) => createHash('sha256').update(JSON.stringify(s)).digest('hex');
export const newCode = () => `ECLIPSE-BKP-${randomBytes(4).toString('hex').toUpperCase()}`;
export const sizeOf = (s: Snap) => Buffer.byteLength(JSON.stringify(s));
export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
export const metaOf = (s: Deps['store'], gid: string, n: number) => s.get<SnapMeta>('snapMeta', `${gid}:${n}`);
const ts = (ms: number, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;

/** Integrity check: structure, then the SHA-256 recorded at creation. Backups made before the Centre have no checksum to compare. */
export function validate(s: Snap | undefined, m: SnapMeta | undefined): { ok: boolean; text: string } {
  if (!s || s.v !== 1 || !Array.isArray(s.roles) || !Array.isArray(s.channels)) return { ok: false, text: 'Structure is broken: this backup cannot be restored.' };
  if (!m) return { ok: true, text: 'Structure is valid. No checksum was recorded (made before the Backup Centre).' };
  return checksum(s) === m.sum ? { ok: true, text: 'Structure is valid and the SHA-256 checksum matches.' } : { ok: false, text: 'Checksum mismatch: the stored data changed after it was saved.' };
}

const btn = (id: string, label: string, style = ButtonStyle.Secondary, disabled = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const row = (...b: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(...b);
const AUTO_OPTS = [0, 6, 12, 24, 72, 168];

export function centreView(d: Pick<Deps, 'store'>, g: Guild, page = 0, filter: Filter = 'all') {
  const { cfgOf, listSnaps } = BK, cfg = cfgOf(d.store, g.id);
  const all = listSnaps(d.store, g.id).map((x) => ({ ...x, meta: metaOf(d.store, g.id, x.id) }));
  const autoN = all.filter((x) => x.meta?.auto).length, bytes = all.reduce((t, x) => t + sizeOf(x.snap), 0);
  const list = filter === 'all' ? all : all.filter((x) => (filter === 'auto') === !!x.meta?.auto);
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), p = Math.min(Math.max(0, page), pages - 1), shown = list.slice(p * PAGE, p * PAGE + PAGE);
  const stats = rows([['Backups', `${all.length}/${cfg.keep}`], ['Manual / auto', `${all.length - autoN} / ${autoN}`], ['Storage used', fmtBytes(bytes)],
    ['Latest', all[0] ? ts(all[0].snap.ts) : 'none yet'], ['Auto-backup', cfg.hours ? `every ${cfg.hours}h` : 'off'], ['Sent to DMs', cfg.dm?.length ? cfg.dm.map((x) => `<@${x}>`).join(' ') : 'nobody']]);
  const listTxt = shown.map((x) => `> **#${x.id}** · ${x.meta?.auto ? '⏱️ auto' : '💾 manual'} · ${ts(x.snap.ts)} · ${x.snap.roles.length} roles · ${x.snap.channels.length} channels · ${fmtBytes(sizeOf(x.snap))}`).join('\n')
    || (all.length ? '> No backups match this filter.' : '> No backups yet. Press **Create backup**.');
  const controls: ActionRowBuilder<any>[] = [];
  if (shown.length) controls.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`backups:pick:${p}:${filter}`).setPlaceholder('Open a backup…')
    .addOptions(shown.map((x) => ({ label: `#${x.id} · ${x.meta?.auto ? 'auto' : 'manual'} · ${new Date(x.snap.ts).toISOString().slice(0, 16).replace('T', ' ')} UTC`, value: String(x.id), description: `${x.snap.roles.length} roles · ${x.snap.channels.length} channels` })))));
  controls.push(row(btn('backups:new', 'Create backup', ButtonStyle.Success), btn(`backups:v:${p - 1}:${filter}`, '◀', ButtonStyle.Secondary, p === 0), btn(`backups:v:${p + 1}:${filter}`, '▶', ButtonStyle.Secondary, p >= pages - 1),
    btn(`backups:v:0:${FILTERS[(FILTERS.indexOf(filter) + 1) % 3]}`, `Filter: ${filter}`), btn(`backups:v:${p}:${filter}`, 'Reload')));
  controls.push(row(btn('backups:hist', 'History'), btn('backups:settings', 'Settings')));
  return panel({ title: 'Backup Centre', badge: cfg.hours ? `${STATUS.on} · auto every ${cfg.hours}h` : `${STATUS.off} · auto-backup`, accent: COLOR.brand, ephemeral: true,
    body: [stats, `**Backups** · page ${p + 1}/${pages} · filter **${filter}**\n${listTxt}`], controls });
}

export function detailView(d: Pick<Deps, 'store'>, g: Guild, n: number) {
  const s = d.store.get<Snap>('snap', `${g.id}:${n}`); if (!s) return null;
  const m = metaOf(d.store, g.id, n), v = validate(s, m), df = diff(s, g as any);
  return panel({ title: `Backup #${n}`, badge: v.ok ? `${STATUS.on} · valid` : `${STATUS.warn} · problem`, accent: v.ok ? COLOR.success : COLOR.danger, ephemeral: true,
    body: [rows([['Created', `${ts(s.ts, 'f')} (${ts(s.ts)})`], ['Type', m ? (m.auto ? 'automatic' : 'manual') : 'unknown (older backup)'], ['Made by', m?.by ? `<@${m.by}>` : '—'],
      ['Contents', `${s.roles.length} roles · ${s.channels.length} channels`], ['Size', fmtBytes(sizeOf(s))], ['Checksum', m ? `\`${m.sum.slice(0, 16)}…\`` : 'not recorded'], ['Backup code', m ? '`ECLIPSE-BKP-••••••••`' : 'none']]),
      `**Integrity** · ${v.text}\n**Restore would add** · ${summarize(df)}\n-# Restore only creates missing items. It never deletes or edits anything.`],
    controls: [row(btn(`backups:val:${n}`, 'Validate'), btn(`backups:code:${n}`, 'Reveal code', ButtonStyle.Secondary, !m), btn(`backups:rs:${n}`, 'Restore', ButtonStyle.Primary, !v.ok),
      btn(`backups:del:${n}`, 'Delete', ButtonStyle.Danger), btn('backups:v:0:all', 'Back'))] });
}

export function historyView(d: Pick<Deps, 'store'>, g: Guild) {
  const l = (d.store.get<AuditRec[]>('audit', g.id) ?? []).filter((r) => r.feature.startsWith('backup.') && r.phase !== 'intent').slice(-15).reverse();
  return panel({ title: 'Backup history', accent: COLOR.brand, ephemeral: true,
    body: [l.map((r) => `> ${ts(r.ts)} · **${r.feature.slice(7)}** · ${r.phase}${r.userId ? ` · <@${r.userId}>` : ''}${r.detail ? ` · ${String(r.detail).slice(0, 80)}` : ''}`).join('\n') || '> No backup activity recorded yet.'],
    controls: [row(btn('backups:v:0:all', 'Back'))] });
}

function settingsView(d: Pick<Deps, 'store'>, g: Guild) {
  const cfg = BK.cfgOf(d.store, g.id);
  return panel({ title: 'Backup settings', accent: COLOR.brand, ephemeral: true,
    body: [rows([['Auto-backup', cfg.hours ? `every ${cfg.hours}h` : 'off'], ['Keep', `${cfg.keep} newest backups (older ones are removed)`]])],
    controls: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('backups:auto').setPlaceholder('Auto-backup interval')
      .addOptions(AUTO_OPTS.map((h) => ({ label: h ? `Every ${h} hours` : 'Off', value: String(h), default: h === cfg.hours })))),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('backups:keep').setPlaceholder('How many to keep')
        .addOptions([5, 10, 15, 20, 25].map((k) => ({ label: `Keep ${k}`, value: String(k), default: k === cfg.keep })))),
      row(btn('backups:v:0:all', 'Back'))] });
}


export async function component(i: any, d: Deps) {
  const [, kind, a, b] = String(i.customId).split(':'), g: Guild = i.guild; if (!g) return;
  const tier = staffTier(d.store, g, i.member);
  if (tier > 1) return void i.reply(eph('⛔ Only the server owner and extra owners can use the Backup Centre.'));
  const show = (p: any) => i.update(edit(p));
  if (kind === 'v') return void show(centreView(d, g, Number(a) || 0, (FILTERS as string[]).includes(b) ? b as Filter : 'all'));
  if (kind === 'pick') { const v = detailView(d, g, Number(i.values[0])); return void (v ? show(v) : i.reply(eph('That backup no longer exists.'))); }
  if (kind === 'hist') return void show(historyView(d, g));
  if (kind === 'settings') return void show(settingsView(d, g));
  if (kind === 'auto' || kind === 'keep') {
    const cfg = BK.cfgOf(d.store, g.id), v = Number(i.values[0]);
    if (kind === 'auto') { cfg.hours = v; d.store.set('cfg:backup', g.id, cfg); BK.arm(d, g.id); } else { cfg.keep = v; d.store.set('cfg:backup', g.id, cfg); }
    audit(d.store, d.client, { guildId: g.id, userId: i.user.id, feature: 'backup.settings', phase: 'ok', detail: kind === 'auto' ? `auto ${v ? `every ${v}h` : 'off'}` : `keep ${v}` });
    return void show(settingsView(d, g));
  }
  if (kind === 'new') {
    const n = BK.takeSnapshot(d, g, false, i.user.id);
    audit(d.store, d.client, { guildId: g.id, userId: i.user.id, feature: 'backup.create', phase: 'ok', detail: `#${n}` });
    return void show(detailView(d, g, n));
  }
  const n = Number(a), s = d.store.get<Snap>('snap', `${g.id}:${n}`);
  if (!s) return void i.reply(eph('That backup no longer exists.'));
  if (kind === 'val') { const v = validate(s, metaOf(d.store, g.id, n)); return void i.reply(eph(`${v.ok ? '✅' : '⛔'} Backup #${n}: ${v.text}`)); }
  if (kind === 'code') { const m = metaOf(d.store, g.id, n); return void i.reply(eph(m ? `🔑 Code for backup #${n}: \`${m.code}\`\nYou need it to restore this backup. Do not share it.` : 'This backup has no code.')); }
  if (kind === 'del') return void show(panel({ title: `Delete backup #${n}?`, accent: COLOR.danger, ephemeral: true, body: ['This cannot be undone.'],
    controls: [row(btn(`backups:delgo:${n}`, 'Delete', ButtonStyle.Danger), btn(`backups:pick0:${n}`, 'Cancel'))] }));
  if (kind === 'pick0') return void show(detailView(d, g, n));
  if (kind === 'delgo') {
    d.store.del('snap', `${g.id}:${n}`); d.store.del('snapMeta', `${g.id}:${n}`);
    audit(d.store, d.client, { guildId: g.id, userId: i.user.id, feature: 'backup.delete', phase: 'ok', detail: `#${n}` });
    return void show(centreView(d, g));
  }
  if (kind === 'rs') {
    if (tier !== 0) return void i.reply(eph('⛔ Only the server owner can restore a backup.'));
    const m = metaOf(d.store, g.id, n);
    return void i.showModal(new ModalBuilder().setCustomId(`backups:rsgo:${n}`).setTitle(`Restore backup #${n}`).addLabelComponents(
      new LabelBuilder().setLabel(m ? 'Type the backup code (Reveal code shows it)' : `Type ${n} to confirm`).setTextInputComponent(new TextInputBuilder().setCustomId('code').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(24))));
  }
  if (kind === 'rsgo') {
    if (tier !== 0) return void i.reply(eph('⛔ Only the server owner can restore a backup.'));
    const m = metaOf(d.store, g.id, n), typed = String(i.fields.getTextInputValue('code')).trim().toUpperCase();
    if (typed !== (m ? m.code : String(n))) return void i.reply(eph('⛔ That code does not match. Nothing was changed.'));
    const v = validate(s, m); if (!v.ok) return void i.reply(eph(`⛔ ${v.text}`));
    const df = diff(s, g as any); if (!df.missingRoles.length && !df.missingChannels.length) return void i.reply(eph('✅ Nothing is missing; nothing to restore.'));
    await i.deferUpdate().catch(() => {});
    const safety = BK.takeSnapshot(d, g, false, i.user.id); // safety copy of the server as it is right now
    audit(d.store, d.client, { guildId: g.id, userId: i.user.id, feature: 'backup.restore', phase: 'intent', detail: `#${n}, safety #${safety}` });
    const r = await BK.restoreMissing(g, s);
    audit(d.store, d.client, { guildId: g.id, userId: i.user.id, feature: 'backup.restore', phase: r.failed ? 'fail' : 'ok', detail: `#${n}: ${r.roles} roles, ${r.channels} channels, ${r.failed} failed · safety #${safety}` });
    return void i.followUp(eph(`✅ Restored from backup #${n}: **${r.roles}** roles, **${r.channels}** channels created${r.failed ? `, ${r.failed} failed (check my permissions and role position)` : ''}.\nSafety backup of the state before restore: **#${safety}**.`));
  }
}
