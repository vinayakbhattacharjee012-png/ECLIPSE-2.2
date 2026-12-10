import { AttachmentBuilder, EmbedBuilder, PermissionFlagsBits as P, type Guild } from 'discord.js';
import { COLOR, footerText, sig, brandFooter } from '../../ui/theme.ts';
import { audit } from '../../core/audit.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import { panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { staffTier } from '../staff/tiers.ts';
import { CATEGORY, diff, serialize, summarize, type ChSnap, type Snap } from './snapshot.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import * as centre from './centre.ts';
import { checksum, newCode, type SnapMeta } from './centre.ts';
import * as CH from './confighist.ts';

/** dm: owners/extra owners who get every auto-backup file in their DMs (Xenon-style). */
export interface BackupCfg { hours: number; keep: number; jobId?: string; dm?: string[] }
export const cfgOf = (s: Deps['store'], gid: string): BackupCfg => ({ hours: 0, keep: 10, ...(s.get<BackupCfg>('cfg:backup', gid) ?? {}) });
export const listSnaps = (s: Deps['store'], gid: string) => s.entries<Snap>('snap', `${gid}:`).map(([k, v]) => ({ id: Number(k.split(':')[1]), snap: v })).sort((a, b) => b.id - a.id);

export function takeSnapshot(d: Pick<Deps, 'store'>, g: Guild, auto = false, by?: string): number {
  const n = d.store.upd<{ n: number }>('snapCtr', g.id, () => ({ n: 0 }), (v) => { v.n++; }).n, s = serialize(g as any);
  d.store.set('snap', `${g.id}:${n}`, s);
  d.store.set('snapMeta', `${g.id}:${n}`, { code: newCode(), sum: checksum(s), auto, ...(by ? { by } : {}) } satisfies SnapMeta);
  const keep = cfgOf(d.store, g.id).keep; for (const old of listSnaps(d.store, g.id).slice(keep)) dropSnap(d.store, g.id, old.id);
  return n;
}
export const dropSnap = (s: Deps['store'], gid: string, n: number) => { s.del('snap', `${gid}:${n}`); s.del('snapMeta', `${gid}:${n}`); };
export function arm(d: Pick<Deps, 'store'>, gid: string) {
  const c = cfgOf(d.store, gid); if (c.jobId) d.store.del('jobs', c.jobId);
  c.jobId = c.hours > 0 ? schedule(d as Deps, { at: Date.now() + c.hours * 3600_000, kind: 'autobackup', module: 'backups', guildId: gid, data: {} }) : undefined; d.store.set('cfg:backup', gid, c);
}
/** Validate an uploaded backup file before anything touches the server. Returns the snapshot or an error string. */
export function parseBackup(text: string): Snap | string {
  let j: any; try { j = JSON.parse(text); } catch { return 'That file is not valid JSON.'; }
  const num = (x: unknown) => typeof x === 'string' && /^\d{1,20}$/.test(x);
  if (j?.v !== 1 || !Array.isArray(j.roles) || !Array.isArray(j.channels)) return 'That does not look like an Eclipse backup.';
  if (j.roles.length > 300 || j.channels.length > 600) return 'Backup is too large (max 300 roles / 600 channels).';
  for (const r of j.roles) if (typeof r?.name !== 'string' || !num(r.perms)) return 'Backup contains an invalid role.';
  for (const c of j.channels) if (typeof c?.name !== 'string' || typeof c.type !== 'number' || !Array.isArray(c.ow) || c.ow.some((o: any) => !num(o?.allow) || !num(o?.deny))) return 'Backup contains an invalid channel.';
  return j as Snap;
}
const prefixOf = (s: Deps['store'], gid: string) => s.get<string>('cfg:prefix', gid) ?? 'e.';
const idOf = (c: HCtx) => Number(c.a.id);

/** Additive restore: recreates missing roles, categories, channels (+ overwrites). Never deletes or edits anything that exists. */
export async function restoreMissing(g: Guild, s: Snap, progress: (t: string) => unknown = () => {}, max = 250) {
  const d = diff(s, g as any), roleMap = new Map<string, string>(), chMap = new Map<string, string>(); let roles = 0, chans = 0, failed = 0;
  for (const r of g.roles.cache.values()) roleMap.set(r.id, r.id);
  const byName = new Map([...g.roles.cache.values()].map((r) => [r.name, r.id]));
  for (const r of s.roles) if (byName.has(r.name)) roleMap.set(r.id, byName.get(r.name)!);
  for (const r of d.missingRoles.slice(0, max)) {
    const made = await g.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.perms), reason: 'backup restore' }).catch(() => null);
    if (made) { roleMap.set(r.id, made.id); roles++; } else failed++;
    if ((roles + failed) % 5 === 0) await progress(`♻️ Roles ${roles + failed}/${d.missingRoles.length}…`);
  }
  const live = new Map([...g.channels.cache.values()].map((c) => [`${c.type === CATEGORY ? 'c' : 'x'}:${c.name}`, c.id]));
  for (const c of s.channels) if (live.has(`${c.type === CATEGORY ? 'c' : 'x'}:${c.name}`)) chMap.set(c.id, live.get(`${c.type === CATEGORY ? 'c' : 'x'}:${c.name}`)!);
  const ow = (c: ChSnap) => c.ow.filter((o) => o.type !== 0 || roleMap.has(o.id)).map((o) => ({ id: o.type === 0 ? roleMap.get(o.id)! : o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }));
  const todo = d.missingChannels.slice(0, max);
  for (const c of todo) { // categories sort first in the snapshot, so parents exist before children
    const base: any = { name: c.name, type: c.type, topic: c.topic, nsfw: c.nsfw, rateLimitPerUser: c.slow, bitrate: c.bitrate, userLimit: c.limit, parent: c.parent ? chMap.get(c.parent) : undefined, reason: 'backup restore' };
    const made = await g.channels.create({ ...base, permissionOverwrites: ow(c) }).catch(() => g.channels.create(base).catch(() => null));
    if (made) { chMap.set(c.id, made.id); chans++; } else failed++;
    if ((chans + failed) % 5 === 0) await progress(`♻️ Channels ${chans + failed}/${todo.length}…`);
  }
  return { roles, channels: chans, failed };
}

/** The Eclipse Vault card plus the downloadable .json, used by /backup export, the backup panel and DM auto-backups. */
export async function exportPayload(g: Guild, s: Snap, n: number, prefix = 'e.') {
    const hooks = g.members.me?.permissions.has(P.ManageWebhooks) ? (await g.fetchWebhooks().catch(() => null))?.size ?? 0 : 0;
    const file = new AttachmentBuilder(Buffer.from(JSON.stringify({ ...s, webhooks: hooks, source: g.id }, null, 1)), { name: `eclipse-backup-${g.id}-${n}.json` });
    const code = (v: string | number) => `\`${v}\``;
    const e = new EmbedBuilder().setColor(COLOR.success).setTitle(`${EM.system.eclipse} Vault sealed · backup #${n}`).setThumbnail(g.iconURL({ size: 256 }))
      .setDescription(`Every role, channel and permission of **${g.name}** is locked into the file above.\nStore it somewhere safe; it is your way back after a raid or a bad edit.`)
      .addFields({ name: '🎭 Roles', value: code(s.roles.length), inline: true }, { name: '🗂️ Channels', value: code(s.channels.length), inline: true }, { name: '🪝 Webhooks', value: code(hooks), inline: true },
        { name: '🕰️ Captured', value: `<t:${Math.floor(s.ts / 1000)}:f>`, inline: true }, { name: '📦 File', value: code(`backup #${n}`), inline: true }, { name: '🏰 Server', value: code(g.name.slice(0, 40)), inline: true },
        { name: '♻️ Bring it back', value: `${code(`${prefix}antinuke restore`)} or ${code('/antinuke restore')} with this file attached. Only missing items are recreated.` })
      .setFooter(brandFooter(`Vault · ${new Date(s.ts).toISOString().slice(0, 16).replace('T', ' ')} UTC`)).setTimestamp(s.ts);
    return { embeds: [e], files: [file] };
}

export const H: Record<string, Handler> = {
  async 'backup.create'(c) { const n = takeSnapshot(c, c.guild, false, c.actor.id); audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'backup.create', phase: 'ok', detail: `#${n}` }); const m = centre.metaOf(c.store, c.guild.id, n)!; const s = c.store.get<Snap>('snap', `${c.guild.id}:${n}`)!; return `💾 Backup **#${n}**: ${s.roles.length} roles, ${s.channels.length} channels · ${centre.fmtBytes(centre.sizeOf(s))} · SHA-256 \`${m.sum.slice(0, 12)}…\`. Its restore code is in \`/backup info id:${n}\`.`; },
  async 'backup.export'(c) {
    const n = takeSnapshot(c, c.guild, false, c.actor.id); return exportPayload(c.guild, c.store.get<Snap>('snap', `${c.guild.id}:${n}`)!, n, prefixOf(c.store, c.guild.id));
  },
  async 'backup.dm'(c) {
    const cfg = cfgOf(c.store, c.guild.id), on = !!c.a.enabled, me = c.actor.id;
    cfg.dm = on ? [...new Set([...(cfg.dm ?? []), me])].slice(0, 5) : (cfg.dm ?? []).filter((x) => x !== me); c.store.set('cfg:backup', c.guild.id, cfg);
    if (on && !cfg.hours) return '📬 You will get backups in your DMs, but auto-backup is **off**. Turn it on with `/backup auto hours:24`.';
    return on ? `📬 Every auto-backup (every **${cfg.hours}h**) will be sent to your DMs as a \`.json\` file. Make sure your DMs are open.` : '📭 You will no longer get backups in your DMs.';
  },
  async 'antinuke.backup'(c) { return H['backup.export'](c); },
  async 'antinuke.restore'(c) { return H['backup.import'](c); },
  async 'backup.panel'(c) { return centre.centreView(c, c.guild); },
  async 'backup.reload'(c) { return centre.centreView(c, c.guild); },
  async 'backup.history'(c) { return centre.historyView(c, c.guild); },
  async 'backup.info'(c) { return centre.detailView(c, c.guild, idOf(c)) ?? 'No such backup.'; },
  async 'backup.validate'(c) { const n = idOf(c), s = c.store.get<Snap>('snap', `${c.guild.id}:${n}`); if (!s) return 'No such backup.'; const v = centre.validate(s, centre.metaOf(c.store, c.guild.id, n)); return `${v.ok ? '✅' : '⛔'} Backup #${n}: ${v.text}`; },
  async 'backup.import'(c) {
    const f = c.a.file; if (!f || !String(f.name).toLowerCase().endsWith('.json')) return 'Attach an Eclipse backup `.json` file.';
    if (f.size > 3_000_000) return 'File too large (max 3 MB).';
    const res = await fetch(f.url).catch(() => null); if (!res?.ok) return 'Could not download that file.';
    const s = parseBackup(await res.text()); if (typeof s === 'string') return `⛔ ${s}`;
    const d = diff(s, c.guild as any); if (!d.missingRoles.length && !d.missingChannels.length) return '✅ Nothing is missing; nothing to restore.';
    if (!(await c.confirm(`Restore from file (saved <t:${Math.floor(s.ts / 1000)}:R>)? This only CREATES missing items.\n${summarize(d)}`))) return;
    const r = await restoreMissing(c.guild, s, c.progress); return `✅ Restore finished: **${r.roles}** roles, **${r.channels}** channels created${r.failed ? `, ${r.failed} failed (check my permissions/hierarchy)` : ''}.`;
  },
  async 'backup.list'(c) {
    const cfg = cfgOf(c.store, c.guild.id), l = listSnaps(c.store, c.guild.id);
    return panel({ title: 'Backups', badge: cfg.hours ? `${STATUS.on} · auto every ${cfg.hours}h` : `${STATUS.off} · auto-backup`, accent: 0x10b981, ephemeral: true,
      body: [rows([['Snapshots', `${l.length}/${cfg.keep}`], ['Auto-backup', cfg.hours ? `every ${cfg.hours}h` : 'off'], ['Sent to DMs', cfg.dm?.length ? cfg.dm.map((x) => `<@${x}>`).join(' ') : 'nobody']]), l.slice(0, 10).map((x) => `> **#${x.id}** <t:${Math.floor(x.snap.ts / 1000)}:R> — ${x.snap.roles.length} roles · ${x.snap.channels.length} channels`).join('\n') || '> No snapshots yet. Use `/backup create`.'] });
  },
  async 'backup.diff'(c) { const s = c.store.get<Snap>('snap', `${c.guild.id}:${idOf(c)}`); if (!s) return 'No such snapshot.'; const d = diff(s, c.guild as any); return panel({ title: `Diff vs #${idOf(c)}`, accent: 0xf59e0b, ephemeral: true, body: [summarize(d), `> **Missing roles:** ${d.missingRoles.slice(0, 15).map((r) => r.name).join(', ') || '—'}\n> **Missing channels:** ${d.missingChannels.slice(0, 15).map((x) => x.name).join(', ') || '—'}`] }); },
  async 'backup.restore'(c) {
    const s = c.store.get<Snap>('snap', `${c.guild.id}:${idOf(c)}`); if (!s || s.v !== 1) return 'No such snapshot.';
    const d = diff(s, c.guild as any); if (!d.missingRoles.length && !d.missingChannels.length) return '✅ Nothing is missing; nothing to restore.';
    if (!(await c.confirm(`Restore snapshot #${idOf(c)}? This only CREATES missing items (never deletes/edits).\n${summarize(d)}\nRoles: ${d.missingRoles.slice(0, 8).map((r) => r.name).join(', ') || '—'}\nChannels: ${d.missingChannels.slice(0, 8).map((x) => x.name).join(', ') || '—'}`))) return;
    const r = await restoreMissing(c.guild, s, c.progress); return `✅ Restore finished: **${r.roles}** roles, **${r.channels}** channels created${r.failed ? `, ${r.failed} failed (check my permissions/hierarchy)` : ''}.`;
  },
  async 'backup.auto'(c) { const cfg = cfgOf(c.store, c.guild.id); cfg.hours = Math.min(720, Math.max(0, Number(c.a.hours))); c.store.set('cfg:backup', c.guild.id, cfg); arm(c, c.guild.id); return cfg.hours ? `⏱️ Auto-backup every **${cfg.hours}h** (keeping ${cfg.keep}).` : `${EM.community.afk} Auto-backup turned off.`; },
  async 'backup.delete'(c) { if (!c.store.get('snap', `${c.guild.id}:${idOf(c)}`)) return 'No such backup.'; dropSnap(c.store, c.guild.id, idOf(c)); audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'backup.delete', phase: 'ok', detail: `#${idOf(c)}` }); return `🗑️ Backup #${idOf(c)} deleted.`; },
  // Settings history (ECLIPSE's own configuration, not Discord structure).
  async 'backup.config-save'(c) {
    const r = CH.save(c.store, c.guild.id, c.actor.id, String(c.a.note ?? '')); if ('error' in r) return `⚠️ ${r.error}`;
    if (!r.created) return `✅ Settings are unchanged since revision **#${r.rev.id}**, so no new revision was needed.`;
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'backups.config.save', phase: 'ok', detail: `#${r.rev.id}` });
    return `✅ Saved settings revision **#${r.rev.id}** (${Object.keys(r.rev.data).length} settings groups).`;
  },
  async 'backup.config-list'(c) {
    const l = CH.revs(c.store, c.guild.id);
    if (!l.length) return panel({ title: 'Settings history', accent: COLOR.brand, ephemeral: true, body: ['No revisions yet. Save one with `/backup config-save`.'] });
    return panel({ title: 'Settings history', accent: COLOR.brand, ephemeral: true, body: [l.slice(0, 15).map((r) => `**#${r.id}** · <t:${Math.floor(r.ts / 1000)}:R> · <@${r.by}>${r.note ? ` · ${r.note}` : ''}`).join('\n')] });
  },
  async 'backup.config-diff'(c) {
    const r = CH.revOf(c.store, c.guild.id, idOf(c)); if (!r) return `⚠️ No settings revision #${idOf(c)}.`;
    const ch = CH.compare(CH.capture(c.store, c.guild.id), r.data);
    return panel({ title: `Rolling back to #${r.id} would change`, accent: COLOR.warn, ephemeral: true, body: [ch.length ? ch.slice(0, 25).map(CH.describe).join('\n') : 'Nothing: current settings already match this revision.'] });
  },
  async 'backup.config-restore'(c) {
    const r = CH.revOf(c.store, c.guild.id, idOf(c)); if (!r) return `⚠️ No settings revision #${idOf(c)}.`;
    const ch = CH.compare(CH.capture(c.store, c.guild.id), r.data); if (!ch.length) return '✅ Current settings already match this revision.';
    if (!(await c.confirm(`Roll ECLIPSE settings back to revision #${r.id}? Your current settings are saved first, so you can undo this.\n${ch.slice(0, 10).map(CH.describe).join('\n')}`))) return;
    const out = CH.restore(c.store, c.guild.id, r.id, c.actor.id);
    if ('error' in out) { audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'backups.config.restore', phase: 'fail', detail: out.error }); return `⚠️ ${out.error}`; }
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'backups.config.restore', phase: 'ok', detail: `to #${r.id}, ${out.applied.length} groups, undo with #${out.safety}` });
    return `✅ Settings rolled back to **#${r.id}** (${out.applied.length} groups changed). To undo, restore **#${out.safety}**.`;
  },
};

/** Send the snapshot file to every subscribed owner / extra owner. Anyone who lost that rank is dropped from the list. */
export async function dmBackup(d: Pick<Deps, 'store' | 'client'>, g: Guild, n: number) {
  const cfg = cfgOf(d.store, g.id), snap = d.store.get<Snap>('snap', `${g.id}:${n}`); if (!cfg.dm?.length || !snap) return;
  const keep: string[] = [];
  for (const id of cfg.dm) {
    const m = await g.members.fetch(id).catch(() => null); if (!m || staffTier(d.store, g, m) > 1) continue; keep.push(id);
    const p = await exportPayload(g, snap, n, prefixOf(d.store, g.id));
    await m.send({ ...p, content: `📬 Automatic backup of **${g.name}** (snapshot #${n}). Stop these with \`/backup dm enabled:false\`.` }).catch(() => {});
  }
  if (keep.length !== cfg.dm.length) { cfg.dm = keep; d.store.set('cfg:backup', g.id, cfg); }
}

export const jobs: Module['jobs'] = {
  async autobackup(j, d) {
    const g = d.client.guilds.cache.get(j.guildId); if (!g || d.store.get<any>('cfg:cfg', g.id)?.disabled?.includes('backups')) return;
    const n = takeSnapshot(d, g, true); audit(d.store, d.client, { guildId: g.id, userId: d.client.user!.id, feature: 'backup.auto', phase: 'ok', detail: `snapshot #${n}` }); arm(d, g.id);
    await dmBackup(d, g, n);
  },
};

export const component: Module['component'] = (i, d) => centre.component(i, d);
