// Leveling helpers: weekly/monthly XP totals (split text/voice), leaderboards, progress, and the rank card image.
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
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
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

const hexOr = (c: string | undefined, fallback: string) => (c && /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : fallback);
export async function renderRankCard(o: { user: User; xp: number; rank: number; color?: string }): Promise<Buffer> {
  const W = 900, H = 300, p = progress(o.xp), accent = hexOr(o.color, '#8B5CF6'), c = createCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#080B14'); bg.addColorStop(1, '#151D30'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = accent; x.fillRect(0, H - 6, W, 6);
  const AX = 140, AY = 150, R = 82;
  x.fillStyle = accent; x.beginPath(); x.arc(AX, AY, R + 6, 0, Math.PI * 2); x.fill();
  x.save(); x.beginPath(); x.arc(AX, AY, R, 0, Math.PI * 2); x.closePath(); x.clip();
  const av = await avatarOf(o.user);
  if (av) x.drawImage(await loadImage(av), AX - R, AY - R, R * 2, R * 2);
  else { x.fillStyle = '#151D30'; x.fillRect(AX - R, AY - R, R * 2, R * 2); x.fillStyle = '#F8FAFC'; x.textAlign = 'center'; x.font = `${R}px "Orbitron"`; x.fillText((o.user.username[0] ?? '?').toUpperCase(), AX, AY + R / 3); x.textAlign = 'left'; }
  x.restore();
  const TX = 270, TW = 580;
  x.fillStyle = '#F8FAFC'; x.fillText(fit(x, o.user.username, '400', 44, 'Inter', TW), TX, 110);
  x.fillStyle = accent; x.font = '800 36px "Orbitron"'; x.fillText(`LEVEL ${p.level}`, TX, 170);
  x.fillStyle = '#94A3B8'; x.font = '700 32px "Rajdhani"'; x.textAlign = 'right'; x.fillText(`RANK #${o.rank}`, W - 50, 110); x.textAlign = 'left';
  x.fillText(`${o.xp.toLocaleString('en-US')} / ${p.next.toLocaleString('en-US')} XP`, TX, 230);
  x.fillStyle = '#1E293B'; x.fillRect(TX, 245, TW, 22); x.fillStyle = accent; x.fillRect(TX, 245, Math.round(TW * p.pct), 22);
  return c.encode('png');
}
