// Leveling helpers: weekly/monthly XP totals (split text/voice), leaderboards, progress, and the NEBULA 2.0 rank card renderer.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { User } from 'discord.js';
import type { Store } from '../storage/store.ts';
import { levelOf, type Wallet } from './util.ts';
import { avatarOf, fit } from '../ui/card.ts';

export type Period = 'week' | 'month';
export type Source = 'text' | 'voice';
export interface Bucket { text: number; voice: number }

/** Bucket name for now: the Monday of the UTC week, or the UTC month. */
export function bucket(p: Period, now = Date.now()): string {
  const d = new Date(now);
  if (p === 'month') return d.toISOString().slice(0, 7);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}
const prefixOf = (gid: string, p: Period, now: number) => `${gid}:${p}:${bucket(p, now)}:`;

/** Adds XP to this member's week and month totals. One key per member and period, so instances merge without losing each other's XP. */
export function recordXp(s: Store, gid: string, uid: string, amount: number, src: Source, now = Date.now()) {
  if (amount <= 0) return;
  for (const p of ['week', 'month'] as const) {
    s.upd<Bucket>('xpbucket', prefixOf(gid, p, now) + uid, () => ({ text: 0, voice: 0 }), (v) => { v[src] += amount; });
  }
}

/** Current week or month ranking. `src` picks text or voice XP, or 'all' for both. */
export function board(s: Store, gid: string, p: Period, src: Source | 'all', now = Date.now()): [string, number][] {
  const pre = prefixOf(gid, p, now);
  return s.entries<Bucket>('xpbucket', pre)
    .map(([k, v]): [string, number] => [k.slice(pre.length), src === 'all' ? v.text + v.voice : v[src]])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
}

/** Server rank of a member by total XP (1 = top). */
export function rankOf(s: Store, gid: string, uid: string): number {
  const mine = s.get<Wallet>('wallet', `${gid}:${uid}`)?.xp ?? 0;
  return 1 + s.entries<Wallet>('wallet', `${gid}:`).filter(([k, w]) => k !== `${gid}:${uid}` && w.xp > mine).length;
}

/** XP needed for a level follows the same curve as levelOf: level L starts at 50·L². */
export function progress(xp: number) {
  const level = levelOf(xp), start = 50 * level * level, next = 50 * (level + 1) ** 2;
  return { level, start, next, pct: Math.min(1, (xp - start) / (next - start)) };
}

const RANK_THEMES: Record<string, { from: string; to: string; panel: string; accent: string }> = {
  nebula: { from: '#080A12', to: '#171332', panel: '#101421', accent: '#8B5CF6' },
  midnight: { from: '#060913', to: '#151D30', panel: '#0E1525', accent: '#6366F1' },
  aurora: { from: '#07131A', to: '#0E3A4A', panel: '#0B1E28', accent: '#22D3EE' },
  cyber: { from: '#0D0819', to: '#2D1047', panel: '#160E27', accent: '#D946EF' },
  obsidian: { from: '#090B10', to: '#181C26', panel: '#11141C', accent: '#94A3B8' },
  minimal: { from: '#0B0F1A', to: '#111827', panel: '#131A2A', accent: '#E2E8F0' },
};

const FRAME_COLORS: Record<string, string | null> = {
  none: null,
  violet: '#8B5CF6',
  cyan: '#22D3EE',
  gold: '#F59E0B',
  emerald: '#22C55E',
};

const hexOr = (c: string | undefined, fallback: string) => {
  if (!c) return fallback;
  const clean = c.replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(clean) ? `#${clean}` : fallback;
};

export interface RankCardOptions {
  user: Pick<User, 'username'> & { id?: string; displayAvatarURL?: (...args: any[]) => string };
  xp: number;
  rank: number;
  color?: string;
  theme?: string;
  progressStyle?: 'gradient' | 'solid' | 'segmented';
  frame?: string;
  prestige?: number;
  coins?: number;
  currencySymbol?: string;
  bio?: string;
  customProgress?: { level: number; start: number; next: number; pct: number };
  showCoins?: boolean;
  showPrestige?: boolean;
  showBio?: boolean;
}

export async function renderRankCard(o: RankCardOptions): Promise<Buffer> {
  const W = 900, H = 300;
  const p = o.customProgress ?? progress(o.xp);
  const theme = RANK_THEMES[o.theme ?? 'nebula'] ?? RANK_THEMES.nebula;
  const accent = hexOr(o.color, theme.accent);
  const c = createCanvas(W, H);
  const x = c.getContext('2d');

  // Background gradient
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, theme.from);
  bg.addColorStop(1, theme.to);
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  // Subtle geometric glow accents
  x.save();
  x.fillStyle = accent;
  x.globalAlpha = 0.12;
  x.beginPath();
  x.arc(W - 80, 40, 180, 0, Math.PI * 2);
  x.fill();
  x.restore();

  // Inner glass container
  x.fillStyle = 'rgba(16, 20, 33, 0.72)';
  x.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  x.lineWidth = 1.5;
  x.beginPath();
  x.roundRect(22, 22, W - 44, H - 44, 20);
  x.fill();
  x.stroke();

  // Bottom accent rail
  x.fillStyle = accent;
  x.fillRect(0, H - 6, W, 6);

  // Avatar & frame
  const AX = 140, AY = 150, R = 78;
  const frameColor = o.frame && o.frame in FRAME_COLORS ? FRAME_COLORS[o.frame] : accent;
  if (frameColor) {
    x.fillStyle = frameColor;
    x.beginPath();
    x.arc(AX, AY, R + 6, 0, Math.PI * 2);
    x.fill();
  }
  x.save();
  x.beginPath();
  x.arc(AX, AY, R, 0, Math.PI * 2);
  x.closePath();
  x.clip();

  let drewAvatar = false;
  try {
    if (typeof o.user.displayAvatarURL === 'function') {
      const av = await avatarOf(o.user as User);
      if (av) {
        x.drawImage(await loadImage(av), AX - R, AY - R, R * 2, R * 2);
        drewAvatar = true;
      }
    }
  } catch {
    drewAvatar = false;
  }
  if (!drewAvatar) {
    x.fillStyle = '#151D30';
    x.fillRect(AX - R, AY - R, R * 2, R * 2);
    x.fillStyle = '#F8FAFC';
    x.textAlign = 'center';
    x.font = `700 ${Math.round(R * 0.9)}px "Orbitron", sans-serif`;
    x.fillText((o.user.username?.[0] ?? '?').toUpperCase(), AX, AY + R * 0.32);
    x.textAlign = 'left';
  }
  x.restore();

  // Header row: Username + Rank
  const TX = 256, TW = 594;
  x.fillStyle = '#F8FAFC';
  x.font = '700 38px "Inter", sans-serif';
  x.fillText(fit(x, o.user.username || 'Member', '700', 38, 'Inter', TW - 180), TX, 92);

  x.fillStyle = '#94A3B8';
  x.font = '700 28px "Rajdhani", sans-serif';
  x.textAlign = 'right';
  x.fillText(`RANK #${o.rank}`, W - 50, 92);
  x.textAlign = 'left';

  // Level + Prestige + Coins metadata row
  x.fillStyle = accent;
  x.font = '800 30px "Orbitron", sans-serif';
  x.fillText(`LEVEL ${p.level}`, TX, 140);

  let badgeX = TX + 215;
  if (o.showPrestige !== false && (o.prestige ?? 0) > 0) {
    x.fillStyle = '#F59E0B';
    x.font = '700 22px "Rajdhani", sans-serif';
    x.fillText(`★ PRESTIGE ${o.prestige}`, badgeX, 138);
    badgeX += 165;
  }
  if (o.showCoins !== false && o.coins !== undefined) {
    x.fillStyle = '#22D3EE';
    x.font = '700 22px "Rajdhani", sans-serif';
    x.textAlign = 'right';
    x.fillText(`${o.coins.toLocaleString('en-US')} ${o.currencySymbol ?? 'NC'}`, W - 50, 138);
    x.textAlign = 'left';
  }

  // Optional bio line
  if (o.showBio !== false && o.bio) {
    x.fillStyle = '#A1AABD';
    x.font = '400 20px "Inter", sans-serif';
    x.fillText(fit(x, o.bio, '400', 20, 'Inter', TW), TX, 178);
  }

  // XP progress label
  x.fillStyle = '#CBD5E1';
  x.font = '600 22px "Rajdhani", sans-serif';
  x.fillText(`${o.xp.toLocaleString('en-US')} / ${p.next.toLocaleString('en-US')} XP`, TX, 218);
  x.textAlign = 'right';
  x.fillStyle = '#94A3B8';
  x.fillText(`${Math.round(p.pct * 100)}%`, W - 50, 218);
  x.textAlign = 'left';

  // Progress bar
  const BY = 232, BH = 22;
  x.fillStyle = '#1E293B';
  x.beginPath();
  x.roundRect(TX, BY, TW, BH, 11);
  x.fill();

  const fillW = Math.max(0, Math.round(TW * p.pct));
  if (fillW > 0) {
    if (o.progressStyle === 'segmented') {
      const segs = 20;
      const gap = 4;
      const sw = (TW - gap * (segs - 1)) / segs;
      const lit = Math.round(p.pct * segs);
      x.fillStyle = accent;
      for (let i = 0; i < lit; i++) {
        x.beginPath();
        x.roundRect(TX + i * (sw + gap), BY, sw, BH, 5);
        x.fill();
      }
    } else if (o.progressStyle === 'solid') {
      x.fillStyle = accent;
      x.beginPath();
      x.roundRect(TX, BY, fillW, BH, 11);
      x.fill();
    } else {
      const grad = x.createLinearGradient(TX, BY, TX + TW, BY);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, '#22D3EE');
      x.fillStyle = grad;
      x.beginPath();
      x.roundRect(TX, BY, fillW, BH, 11);
      x.fill();
    }
  }

  return c.encode('png');
}
