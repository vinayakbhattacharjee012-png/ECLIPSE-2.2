// Welcome Banner 2.0: customisable 1024x420 PNG welcome banners, rejoin detection, welcome DM/role, and join logs.
import { AttachmentBuilder, type GuildMember, type User } from 'discord.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { avatarOf, fit } from '../../ui/card.ts';
import type { Deps, HCtx, Handler, Module } from '../../core/types.ts';
import type { Store } from '../../storage/store.ts';
import { safeHttpUrl } from '../progression2/index.ts';

export const TEMPLATES = {
  midnight: { label: 'Midnight Violet', bg: '#080B14', glow: '#8B5CF6', from: '#080B14', to: '#151D30', accent: '#8B5CF6' },
  aurora: { label: 'Aurora Cyan', bg: '#080B14', glow: '#38BDF8', from: '#080B14', to: '#0E3A4A', accent: '#38BDF8' },
  neon: { label: 'Neon Pulse', bg: '#101525', glow: '#D946EF', from: '#101525', to: '#3B1257', accent: '#D946EF' },
  minimal: { label: 'Minimal Slate', bg: '#0B0F1A', glow: '#F8FAFC', from: '#0B0F1A', to: '#101525', accent: '#F8FAFC' },
  cosmic: { label: 'Cosmic Indigo', bg: '#06040F', glow: '#A78BFA', from: '#06040F', to: '#2A1458', accent: '#A78BFA' },
  glass: { label: 'Obsidian Glass', bg: '#151D30', glow: '#22D3EE', from: '#151D30', to: '#24314F', accent: '#38BDF8' },
  eclipse: { label: 'Eclipse Elite', bg: '#080B14', glow: '#8B5CF6', from: '#080B14', to: '#151D30', accent: '#8B5CF6' },
  cyberpunk: { label: 'Cyberpunk Red', bg: '#12050A', glow: '#F43F5E', from: '#12050A', to: '#3F0D1B', accent: '#F43F5E' },
  emerald: { label: 'Emerald Matrix', bg: '#02120B', glow: '#10B981', from: '#02120B', to: '#063B25', accent: '#101B81' },
  sunset: { label: 'Sunset Amber', bg: '#160904', glow: '#F59E0B', from: '#160904', to: '#431D08', accent: '#F59E0B' },
  royal: { label: 'Royal Gold', bg: '#0F0818', glow: '#EAB308', from: '#0F0818', to: '#321D4F', accent: '#EAB308' },
  arctic: { label: 'Arctic Frost', bg: '#04101A', glow: '#67E8F9', from: '#04101A', to: '#0E314D', accent: '#67E8F9' },
  plasma: { label: 'Plasma Violet', bg: '#13041A', glow: '#C084FC', from: '#13041A', to: '#3B0764', accent: '#C084FC' },
  matrix: { label: 'Matrix Hacker', bg: '#021008', glow: '#4ADE80', from: '#021008', to: '#064E3B', accent: '#4ADE80' },
  inferno: { label: 'Inferno Blaze', bg: '#1A0604', glow: '#FB923C', from: '#1A0604', to: '#5C1D06', accent: '#FB923C' },
  zenith: { label: 'Zenith Crimson', bg: '#1A0404', glow: '#EF4444', from: '#1A0404', to: '#5C0606', accent: '#EF4444' },
  neptune: { label: 'Neptune Abyss', bg: '#030C1B', glow: '#3B82F6', from: '#030C1B', to: '#1E3A8A', accent: '#3B82F6' },
  amethyst: { label: 'Amethyst Haze', bg: '#0D0614', glow: '#9333EA', from: '#0D0614', to: '#4C1D95', accent: '#9333EA' },
  starlight: { label: 'Starlight Silver', bg: '#0B0D13', glow: '#E2E8F0', from: '#0B0D13', to: '#1E293B', accent: '#E2E8F0' },
  supernova: { label: 'Supernova Gold', bg: '#140E04', glow: '#FACC15', from: '#140E04', to: '#713F12', accent: '#FACC15' },
  phantom: { label: 'Phantom Shadow', bg: '#050505', glow: '#A1AABD', from: '#050505', to: '#171717', accent: '#A1AABD' },
  valkyrie: { label: 'Valkyrie Steel', bg: '#080E14', glow: '#38BDF8', from: '#080E14', to: '#1E293B', accent: '#38BDF8' },
} as const;

export type Template = keyof typeof TEMPLATES;
export type BannerLayout = 'classic' | 'centered' | 'split' | 'compact';
export type BannerBorder = 'none' | 'solid' | 'glow' | 'corner';

export interface BannerCfg {
  on: boolean;
  channel?: string;
  template: Template;
  fallbackTemplate: Template;
  message: string;
  subtitle: string;
  rejoinMessage: string;
  layout: BannerLayout;
  borderStyle: BannerBorder;
  accentColor?: string;
  bgFrom?: string;
  bgTo?: string;
  backgroundUrl?: string;
  showMemberCount: boolean;
  showServerName: boolean;
  welcomeRoleId?: string;
  dmWelcome: boolean;
  dmMessage: string;
  pingUser: boolean;
}

export interface WelcomeLogEntry {
  userId: string;
  username: string;
  rejoin: boolean;
  delivered: boolean;
  fallbackUsed: boolean;
  roleAssigned: boolean;
  dmSent: boolean;
  at: number;
}

export const DEFAULT_MESSAGE = 'Glad to have you here. Read the rules and say hi!';

export const DEFAULT_BANNER_CFG: BannerCfg = {
  on: false,
  channel: undefined,
  template: 'midnight',
  fallbackTemplate: 'midnight',
  message: DEFAULT_MESSAGE,
  subtitle: 'Explore channels, check rules, and start earning XP!',
  rejoinMessage: 'Welcome back to {server}, {user}!',
  layout: 'classic',
  borderStyle: 'glow',
  accentColor: undefined,
  bgFrom: undefined,
  bgTo: undefined,
  backgroundUrl: undefined,
  showMemberCount: true,
  showServerName: true,
  welcomeRoleId: undefined,
  dmWelcome: false,
  dmMessage: 'Welcome to {server}, {user}! We are glad to have you with us.',
  pingUser: true,
};

function cleanHex(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(s) ? `#${s.toUpperCase()}` : undefined;
}

export function getBannerCfg(store: Store, gid: string): BannerCfg {
  const saved = store.get<Partial<BannerCfg>>('cfg:banner', gid) ?? {};
  const tpl: Template = saved.template && saved.template in TEMPLATES ? saved.template : 'midnight';
  const fb: Template = saved.fallbackTemplate && saved.fallbackTemplate in TEMPLATES ? saved.fallbackTemplate : 'midnight';
  return {
    ...DEFAULT_BANNER_CFG,
    ...saved,
    template: tpl,
    fallbackTemplate: fb,
    layout: (['classic', 'centered', 'split', 'compact'] as const).includes(saved.layout as any) ? (saved.layout as BannerLayout) : 'classic',
    borderStyle: (['none', 'solid', 'glow', 'corner'] as const).includes(saved.borderStyle as any) ? (saved.borderStyle as BannerBorder) : 'glow',
    accentColor: cleanHex(saved.accentColor),
    bgFrom: cleanHex(saved.bgFrom),
    bgTo: cleanHex(saved.bgTo),
    backgroundUrl: safeHttpUrl(saved.backgroundUrl) ?? undefined,
    showMemberCount: saved.showMemberCount !== false,
    showServerName: saved.showServerName !== false,
    pingUser: saved.pingUser !== false,
  };
}

export function saveBannerCfg(
  store: Store,
  gid: string,
  patch: Partial<BannerCfg>
): { ok: true; config: BannerCfg } | { ok: false; error: string } {
  const cur = getBannerCfg(store, gid);
  if (patch.backgroundUrl !== undefined && patch.backgroundUrl !== '' && !safeHttpUrl(patch.backgroundUrl)) {
    return { ok: false, error: 'Background URL must be a valid http:// or https:// image URL.' };
  }
  const next: BannerCfg = {
    ...cur,
    on: patch.on !== undefined ? !!patch.on : cur.on,
    channel: patch.channel !== undefined ? (patch.channel ? String(patch.channel).trim() : undefined) : cur.channel,
    template: patch.template && patch.template in TEMPLATES ? patch.template : cur.template,
    fallbackTemplate: patch.fallbackTemplate && patch.fallbackTemplate in TEMPLATES ? patch.fallbackTemplate : cur.fallbackTemplate,
    message: patch.message !== undefined ? String(patch.message).slice(0, 300) : cur.message,
    subtitle: patch.subtitle !== undefined ? String(patch.subtitle).slice(0, 200) : cur.subtitle,
    rejoinMessage: patch.rejoinMessage !== undefined ? String(patch.rejoinMessage).slice(0, 300) : cur.rejoinMessage,
    layout: (['classic', 'centered', 'split', 'compact'] as const).includes(patch.layout as any) ? (patch.layout as BannerLayout) : cur.layout,
    borderStyle: (['none', 'solid', 'glow', 'corner'] as const).includes(patch.borderStyle as any) ? (patch.borderStyle as BannerBorder) : cur.borderStyle,
    accentColor: patch.accentColor !== undefined ? cleanHex(patch.accentColor) : cur.accentColor,
    bgFrom: patch.bgFrom !== undefined ? cleanHex(patch.bgFrom) : cur.bgFrom,
    bgTo: patch.bgTo !== undefined ? cleanHex(patch.bgTo) : cur.bgTo,
    backgroundUrl: patch.backgroundUrl !== undefined ? (patch.backgroundUrl ? safeHttpUrl(patch.backgroundUrl) ?? undefined : undefined) : cur.backgroundUrl,
    showMemberCount: patch.showMemberCount !== undefined ? !!patch.showMemberCount : cur.showMemberCount,
    showServerName: patch.showServerName !== undefined ? !!patch.showServerName : cur.showServerName,
    welcomeRoleId: patch.welcomeRoleId !== undefined ? (patch.welcomeRoleId ? String(patch.welcomeRoleId).trim() : undefined) : cur.welcomeRoleId,
    dmWelcome: patch.dmWelcome !== undefined ? !!patch.dmWelcome : cur.dmWelcome,
    dmMessage: patch.dmMessage !== undefined ? String(patch.dmMessage).slice(0, 500) : cur.dmMessage,
    pingUser: patch.pingUser !== undefined ? !!patch.pingUser : cur.pingUser,
  };
  store.set('cfg:banner', gid, next);
  return { ok: true, config: next };
}

export function listWelcomeLogs(store: Store, gid: string, limit = 40): WelcomeLogEntry[] {
  return (store.get<WelcomeLogEntry[]>('welcome:logs', gid) ?? []).slice(0, Math.max(1, Math.min(100, limit)));
}

function recordWelcomeLog(store: Store, gid: string, entry: WelcomeLogEntry) {
  store.upd<WelcomeLogEntry[]>('welcome:logs', gid, () => [], (arr) => {
    arr.unshift(entry);
    if (arr.length > 100) arr.length = 100;
  });
}

export interface RenderBannerOptions {
  template: Template;
  server: string;
  user: string;
  count: number;
  message: string;
  subtitle?: string;
  avatar?: Buffer | null;
  layout?: BannerLayout;
  borderStyle?: BannerBorder;
  accentColor?: string;
  bgFrom?: string;
  bgTo?: string;
  backgroundUrl?: string;
  showMemberCount?: boolean;
  showServerName?: boolean;
  rejoin?: boolean;
}

export async function renderBanner(o: RenderBannerOptions): Promise<Buffer> {
  const W = 1024, H = 420;
  const t = TEMPLATES[o.template] ?? TEMPLATES.midnight;
  const from = cleanHex(o.bgFrom) ?? t.from;
  const to = cleanHex(o.bgTo) ?? t.to;
  const accent = cleanHex(o.accentColor) ?? t.accent;
  const layout: BannerLayout = o.layout ?? 'classic';
  const border: BannerBorder = o.borderStyle ?? 'glow';

  const c = createCanvas(W, H);
  const x = c.getContext('2d');

  // Background
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, from);
  bg.addColorStop(1, to);
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  // Optional custom remote background image (safe http/https only, with dark scrim)
  const bgUrl = safeHttpUrl(o.backgroundUrl);
  if (bgUrl) {
    try {
      const res = await fetch(bgUrl, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > 0 && ab.byteLength <= 4_000_000) {
          const img = await loadImage(Buffer.from(ab));
          x.drawImage(img, 0, 0, W, H);
          x.fillStyle = 'rgba(8, 10, 18, 0.68)';
          x.fillRect(0, 0, W, H);
        }
      }
    } catch {
      // Fall back cleanly to gradient background
    }
  }

  // Ambient glow
  x.save();
  x.fillStyle = accent;
  x.globalAlpha = 0.13;
  x.beginPath();
  x.arc(W - 120, 60, 220, 0, Math.PI * 2);
  x.fill();
  x.restore();

  // Border decoration
  if (border === 'solid' || border === 'glow') {
    x.strokeStyle = border === 'glow' ? `${accent}88` : accent;
    x.lineWidth = border === 'glow' ? 3 : 2;
    x.beginPath();
    x.roundRect(14, 14, W - 28, H - 28, 22);
    x.stroke();
  } else if (border === 'corner') {
    x.strokeStyle = accent;
    x.lineWidth = 4;
    const L = 42;
    x.beginPath();
    x.moveTo(20, 20 + L); x.lineTo(20, 20); x.lineTo(20 + L, 20);
    x.moveTo(W - 20 - L, 20); x.lineTo(W - 20, 20); x.lineTo(W - 20, 20 + L);
    x.moveTo(20, H - 20 - L); x.lineTo(20, H - 20); x.lineTo(20 + L, H - 20);
    x.moveTo(W - 20 - L, H - 20); x.lineTo(W - 20, H - 20); x.lineTo(W - 20, H - 20 - L);
    x.stroke();
  }

  x.fillStyle = accent;
  x.fillRect(0, H - 8, W, 8);

  const drawAvatar = async (ax: number, ay: number, r: number) => {
    x.save();
    x.beginPath();
    x.arc(ax, ay, r + 7, 0, Math.PI * 2);
    x.fillStyle = accent;
    x.fill();
    x.restore();

    x.save();
    x.beginPath();
    x.arc(ax, ay, r, 0, Math.PI * 2);
    x.closePath();
    x.clip();
    if (o.avatar) {
      const img = await loadImage(o.avatar);
      x.drawImage(img, ax - r, ay - r, r * 2, r * 2);
    } else {
      x.fillStyle = '#151D30';
      x.fillRect(ax - r, ay - r, r * 2, r * 2);
      x.fillStyle = '#F8FAFC';
      x.textAlign = 'center';
      x.font = `700 ${Math.round(r * 0.9)}px "Orbitron", sans-serif`;
      x.fillText((o.user?.[0] ?? '?').toUpperCase(), ax, ay + r * 0.32);
      x.textAlign = 'left';
    }
    x.restore();
  };

  const eyebrow = o.rejoin ? 'WELCOME BACK TO' : 'WELCOME TO';

  if (layout === 'centered') {
    await drawAvatar(W / 2, 128, 76);
    x.textAlign = 'center';
    x.fillStyle = accent;
    x.font = '700 26px "Rajdhani", sans-serif';
    x.fillText(o.showServerName !== false ? `${eyebrow} ${o.server.toUpperCase()}` : eyebrow, W / 2, 244);
    x.fillStyle = '#F8FAFC';
    x.font = '800 44px "Orbitron", sans-serif';
    x.fillText(fit(x, o.user, '800', 44, 'Orbitron', W - 140), W / 2, 298);
    x.fillStyle = '#CBD5E1';
    x.font = '400 24px "Inter", sans-serif';
    x.fillText(fit(x, o.message, '400', 24, 'Inter', W - 160), W / 2, 340);
    if (o.showMemberCount !== false) {
      x.fillStyle = accent;
      x.font = '700 26px "Rajdhani", sans-serif';
      x.fillText(`MEMBER #${o.count}`, W / 2, 382);
    }
    x.textAlign = 'left';
  } else {
    if (layout === 'split') {
      x.fillStyle = 'rgba(16, 20, 33, 0.65)';
      x.fillRect(0, 0, 355, H - 8);
    }
    const r = layout === 'compact' ? 92 : 116;
    const ax = layout === 'compact' ? 165 : 196;
    await drawAvatar(ax, 205, r);

    const TX = layout === 'compact' ? 310 : 380;
    const TW = W - TX - 56;
    x.fillStyle = accent;
    x.font = '700 30px "Rajdhani", sans-serif';
    x.fillText(eyebrow, TX, 102);

    if (o.showServerName !== false) {
      x.fillStyle = '#F8FAFC';
      x.font = '800 54px "Orbitron", sans-serif';
      x.fillText(fit(x, o.server, '800', 54, 'Orbitron', TW), TX, 170);
    }

    x.fillStyle = '#F8FAFC';
    x.font = '600 38px "Inter", sans-serif';
    x.fillText(fit(x, o.user, '600', 38, 'Inter', TW), TX, 232);

    x.fillStyle = '#CBD5E1';
    x.font = '400 24px "Inter", sans-serif';
    x.fillText(fit(x, o.message, '400', 24, 'Inter', TW), TX, 278);

    if (o.subtitle) {
      x.fillStyle = '#94A3B8';
      x.font = '400 20px "Inter", sans-serif';
      x.fillText(fit(x, o.subtitle, '400', 20, 'Inter', TW), TX, 314);
    }

    if (o.showMemberCount !== false) {
      x.fillStyle = accent;
      x.font = '700 30px "Rajdhani", sans-serif';
      x.fillText(`MEMBER #${o.count}`, TX, 366);
    }
  }

  return c.encode('png');
}

export async function renderBannerSafe(
  o: RenderBannerOptions,
  fallbackTemplate: Template = 'midnight'
): Promise<{ buffer: Buffer; fallbackUsed: boolean }> {
  try {
    const buffer = await renderBanner(o);
    return { buffer, fallbackUsed: false };
  } catch {
    const buffer = await renderBanner({
      template: fallbackTemplate in TEMPLATES ? fallbackTemplate : 'midnight',
      server: o.server,
      user: o.user,
      count: o.count,
      message: o.message,
      avatar: null,
      layout: 'classic',
      borderStyle: 'solid',
    });
    return { buffer, fallbackUsed: true };
  }
}

const fill = (text: string, u: User, server: string, count: number) =>
  text
    .replace(/\{user\}/gi, `<@${u.id}>`)
    .replace(/\{username\}/gi, u.username)
    .replace(/\{server\}/gi, server)
    .replace(/\{count\}/gi, String(count))
    .slice(0, 500);

export const H: Record<string, Handler> = {
  async banner(c: HCtx) {
    const action = String(c.a.action ?? 'preview'), gid = c.guild.id, cfg = getBannerCfg(c.store, gid);
    const rawSaved = c.store.get<Partial<BannerCfg>>('cfg:banner', gid) ?? { on: false, template: 'midnight' as Template, message: DEFAULT_MESSAGE };
    const save = (next: Partial<BannerCfg>) => c.store.set('cfg:banner', gid, { ...rawSaved, ...next });
    if (action === 'setup') {
      const ch: any = c.a.channel;
      if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
      save({
        on: true,
        channel: ch.id,
        template: (c.a.template ?? cfg.template) as Template,
        message: c.a.message ? String(c.a.message) : cfg.message,
      });
      return `✅ Welcome banners will post in <#${ch.id}> with the **${c.a.template ?? cfg.template}** template.`;
    }
    if (action === 'on' || action === 'off') {
      if (action === 'on' && !cfg.channel) return 'Run `banner action:setup` with a channel first.';
      save({ on: action === 'on' });
      return action === 'on' ? '✅ Welcome banners are **on**.' : '⏸️ Welcome banners are **off**.';
    }
    if (action === 'template') {
      save({ template: c.a.template as Template });
      return `🎨 Template set to **${c.a.template}**.`;
    }
    const u = c.actor.user;
    const { buffer } = await renderBannerSafe(
      {
        template: (c.a.template ?? cfg.template) as Template,
        server: c.guild.name,
        user: u.username,
        count: c.guild.memberCount,
        message: fill(cfg.message, u, c.guild.name, c.guild.memberCount).replace(/<@\d+>/g, u.username),
        subtitle: cfg.subtitle,
        avatar: await avatarOf(u),
        layout: cfg.layout,
        borderStyle: cfg.borderStyle,
        accentColor: cfg.accentColor,
        bgFrom: cfg.bgFrom,
        bgTo: cfg.bgTo,
        backgroundUrl: cfg.backgroundUrl,
        showMemberCount: cfg.showMemberCount,
        showServerName: cfg.showServerName,
      },
      cfg.fallbackTemplate
    );
    return {
      content: `🖼️ Preview with your avatar. Posts go to ${cfg.channel ? `<#${cfg.channel}>` : 'no channel yet'}.`,
      files: [new AttachmentBuilder(buffer, { name: 'banner.png' })],
    };
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('guildMemberAdd', async (m: GuildMember) => {
    const cfg = getBannerCfg(d.store, m.guild.id);
    if (!cfg.on || !cfg.channel) return;
    const ch: any = m.guild.channels.cache.get(cfg.channel);
    if (!ch?.isSendable?.()) return;

    const seenKey = `${m.guild.id}:${m.id}`;
    const rejoin = !!d.store.get<boolean>('welcome:seen', seenKey);
    d.store.set('welcome:seen', seenKey, true);

    let roleAssigned = false;
    if (cfg.welcomeRoleId) {
      const role = m.guild.roles.cache.get(cfg.welcomeRoleId);
      const me = m.guild.members.me;
      if (role && me && me.roles.highest.position > role.position) {
        await m.roles.add(role, 'NEBULA welcome role').then(() => { roleAssigned = true; }).catch(() => {});
      }
    }

    let dmSent = false;
    if (cfg.dmWelcome) {
      await m.user
        .send({ content: fill(cfg.dmMessage || cfg.message, m.user, m.guild.name, m.guild.memberCount), allowedMentions: { parse: [] } })
        .then(() => { dmSent = true; })
        .catch(() => {});
    }

    try {
      const msgTpl = rejoin && cfg.rejoinMessage ? cfg.rejoinMessage : cfg.message;
      const { buffer, fallbackUsed } = await renderBannerSafe(
        {
          template: cfg.template,
          server: m.guild.name,
          user: m.user.username,
          count: m.guild.memberCount,
          message: fill(msgTpl, m.user, m.guild.name, m.guild.memberCount).replace(/<@\d+>/g, m.user.username),
          subtitle: cfg.subtitle,
          avatar: await avatarOf(m.user),
          layout: cfg.layout,
          borderStyle: cfg.borderStyle,
          accentColor: cfg.accentColor,
          bgFrom: cfg.bgFrom,
          bgTo: cfg.bgTo,
          backgroundUrl: cfg.backgroundUrl,
          showMemberCount: cfg.showMemberCount,
          showServerName: cfg.showServerName,
          rejoin,
        },
        cfg.fallbackTemplate
      );
      await ch.send({
        content: cfg.pingUser ? `<@${m.id}>` : undefined,
        files: [new AttachmentBuilder(buffer, { name: 'welcome.png' })],
        allowedMentions: { users: cfg.pingUser ? [m.id] : [] },
      });
      recordWelcomeLog(d.store, m.guild.id, {
        userId: m.id,
        username: m.user.username,
        rejoin,
        delivered: true,
        fallbackUsed,
        roleAssigned,
        dmSent,
        at: Date.now(),
      });
    } catch (e) {
      recordWelcomeLog(d.store, m.guild.id, {
        userId: m.id,
        username: m.user.username,
        rejoin,
        delivered: false,
        fallbackUsed: false,
        roleAssigned,
        dmSent,
        at: Date.now(),
      });
      console.warn(`[welcomebanner] could not post for ${m.id}: ${(e as Error).message}`);
    }
  });
};
