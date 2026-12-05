// Shared image helpers for generated cards (welcome banner, rank card): bundled fonts, avatars, fitted text.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import type { User } from 'discord.js';

const FONTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');
GlobalFonts.registerFromPath(resolve(FONTS, 'Orbitron-ExtraBold.ttf'), 'Orbitron');
GlobalFonts.registerFromPath(resolve(FONTS, 'Inter-Regular.ttf'), 'Inter');
GlobalFonts.registerFromPath(resolve(FONTS, 'Rajdhani-Bold.ttf'), 'Rajdhani');

/** Shrinks the font until the text fits the width, so long names never spill out of the image. */
export function fit(ctx: SKRSContext2D, text: string, weight: string, size: number, family: string, maxW: number) {
  let px = size;
  do { ctx.font = `${weight} ${px}px "${family}"`; px -= 2; } while (ctx.measureText(text).width > maxW && px > 18);
  return text;
}

/** The member's avatar as PNG bytes, or null when it cannot be fetched (the image then shows an initial). */
export async function avatarOf(u: User): Promise<Buffer | null> {
  try { const r = await fetch(u.displayAvatarURL({ extension: 'png', size: 256 }), { signal: AbortSignal.timeout(5000) }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; } catch { return null; }
}
