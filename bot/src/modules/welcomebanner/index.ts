// Welcome banner: a generated image (avatar, name, server, member count) posted when someone joins.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttachmentBuilder, type GuildMember, type User } from 'discord.js';
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';

const FONTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/fonts');
GlobalFonts.registerFromPath(resolve(FONTS, 'Orbitron-ExtraBold.ttf'), 'Orbitron');
GlobalFonts.registerFromPath(resolve(FONTS, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(resolve(FONTS, 'Rajdhani-Bold.ttf'), 'Rajdhani');

/** Colours come from the ECLIPSE palette. Each template is a background gradient plus one accent. */
export const TEMPLATES = {
  midnight: { from: '#080B14', to: '#151D30', accent: '#8B5CF6' },
  aurora: { from: '#080B14', to: '#0E3A4A', accent: '#38BDF8' },
  neon: { from: '#101525', to: '#3B1257', accent: '#D946EF' },
  minimal: { from: '#0B0F1A', to: '#101525', accent: '#F8FAFC' },
  cosmic: { from: '#06040F', to: '#2A1458', accent: '#A78BFA' },
  glass: { from: '#151D30', to: '#24314F', accent: '#38BDF8' },
} as const;
export type Template = keyof typeof TEMPLATES;
export interface BannerCfg { on: boolean; channel?: string; template: Template; message: string }
export const DEFAULT_MESSAGE = 'Glad to have you here. Read the rules and say hi!';
const cfgOf = (s: Deps['store'], gid: string): BannerCfg => ({ on: false, template: 'midnight', message: DEFAULT_MESSAGE, ...(s.get<BannerCfg>('cfg:banner', gid) ?? {}) });

/** Shrinks a font until the text fits the width, so long server names never spill out of the banner. */
function fit(ctx: SKRSContext2D, text: string, weight: string, size: number, family: string, maxW: number) {
  let px = size;
  do { ctx.font = `${weight} ${px}px "${family}"`; px -= 2; } while (ctx.measureText(text).width > maxW && px > 18);
  return text;
}

export async function renderBanner(o: { template: Template; server: string; user: string; count: number; message: string; avatar?: Buffer | null }): Promise<Buffer> {
  const W = 1024, H = 420, t = TEMPLATES[o.template] ?? TEMPLATES.midnight, c = createCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, t.from); bg.addColorStop(1, t.to); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = t.accent; x.globalAlpha = 0.12; x.beginPath(); x.arc(W - 120, 60, 220, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1; // one soft glow, not clutter
  x.fillStyle = t.accent; x.fillRect(0, H - 8, W, 8);
  // avatar (or initial when the avatar cannot be fetched)
  const AX = 210, AY = 200, R = 120;
  x.save(); x.beginPath(); x.arc(AX, AY, R + 8, 0, Math.PI * 2); x.fillStyle = t.accent; x.fill(); x.restore();
  x.save(); x.beginPath(); x.arc(AX, AY, R, 0, Math.PI * 2); x.closePath(); x.clip();
  if (o.avatar) { const img = await loadImage(o.avatar); x.drawImage(img, AX - R, AY - R, R * 2, R * 2); }
  else { x.fillStyle = '#151D30'; x.fillRect(AX - R, AY - R, R * 2, R * 2); x.fillStyle = '#F8FAFC'; x.textAlign = 'center'; x.font = `${R}px "Orbitron"`; x.fillText((o.user[0] ?? '?').toUpperCase(), AX, AY + R / 3); x.textAlign = 'left'; }
  x.restore();
  // text column
  const TX = 400, TW = W - TX - 60;
  x.fillStyle = t.accent; x.font = '700 34px "Rajdhani"'; x.fillText('WELCOME TO', TX, 110);
  x.fillStyle = '#F8FAFC'; x.font = `800 60px "Orbitron"`; x.fillText(fit(x, o.server, '800', 60, 'Orbitron', TW), TX, 185);
  x.fillStyle = '#F8FAFC'; x.font = '400 40px "Inter"'; x.fillText(fit(x, o.user, '400', 40, 'Inter', TW), TX, 250);
  x.fillStyle = '#94A3B8'; x.font = '400 26px "Inter"'; x.fillText(fit(x, o.message, '400', 26, 'Inter', TW), TX, 300);
  x.fillStyle = t.accent; x.font = '700 32px "Rajdhani"'; x.fillText(`MEMBER #${o.count}`, TX, 360);
  return c.encode('png');
}

async function avatarOf(u: User): Promise<Buffer | null> {
  try { const r = await fetch(u.displayAvatarURL({ extension: 'png', size: 256 }), { signal: AbortSignal.timeout(5000) }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; } catch { return null; }
}
const fill = (text: string, u: User, server: string, count: number) => text.replace(/\{user\}/gi, `<@${u.id}>`).replace(/\{server\}/gi, server).replace(/\{count\}/gi, String(count)).slice(0, 500);

export const H: Record<string, Handler> = {
  async banner(c: HCtx) {
    const action = String(c.a.action ?? 'preview'), gid = c.guild.id, cfg = cfgOf(c.store, gid);
    const save = (next: Partial<BannerCfg>) => c.store.set('cfg:banner', gid, { ...cfg, ...next });
    if (action === 'setup') {
      const ch: any = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
      save({ on: true, channel: ch.id, template: (c.a.template ?? cfg.template) as Template, message: c.a.message ? String(c.a.message) : cfg.message });
      return `✅ Welcome banners will post in <#${ch.id}> with the **${c.a.template ?? cfg.template}** template.`;
    }
    if (action === 'on' || action === 'off') { if (action === 'on' && !cfg.channel) return 'Run `banner action:setup` with a channel first.'; save({ on: action === 'on' }); return action === 'on' ? '✅ Welcome banners are **on**.' : '⏸️ Welcome banners are **off**.'; }
    if (action === 'template') { save({ template: c.a.template as Template }); return `🎨 Template set to **${c.a.template}**.`; }
    const u = c.actor.user, buf = await renderBanner({ template: (c.a.template ?? cfg.template) as Template, server: c.guild.name, user: u.username, count: c.guild.memberCount, message: fill(cfg.message, u, c.guild.name, c.guild.memberCount).replace(/<@\d+>/g, u.username), avatar: await avatarOf(u) });
    return { content: `🖼️ Preview with your avatar. Posts go to ${cfg.channel ? `<#${cfg.channel}>` : 'no channel yet'}.`, files: [new AttachmentBuilder(buf, { name: 'banner.png' })] };
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('guildMemberAdd', async (m: GuildMember) => {
    const cfg = cfgOf(d.store, m.guild.id); if (!cfg.on || !cfg.channel) return;
    const ch: any = m.guild.channels.cache.get(cfg.channel); if (!ch?.isSendable?.()) return;
    try {
      const buf = await renderBanner({ template: cfg.template, server: m.guild.name, user: m.user.username, count: m.guild.memberCount, message: fill(cfg.message, m.user, m.guild.name, m.guild.memberCount), avatar: await avatarOf(m.user) });
      await ch.send({ content: `<@${m.id}>`, files: [new AttachmentBuilder(buf, { name: 'welcome.png' })], allowedMentions: { users: [m.id] } });
    } catch (e) { console.warn(`[welcomebanner] could not post for ${m.id}: ${(e as Error).message}`); }
  });
};
