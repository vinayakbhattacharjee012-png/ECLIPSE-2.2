// Generates the dashboard thumbnails (no image deps: raw PNG via node:zlib). Run: npx tsx scripts/make-icons.ts
import { crc32, deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

type Px = [number, number, number, number];
function png(n: number, f: (x: number, y: number) => Px): Buffer {
  const raw = Buffer.alloc((n * 4 + 1) * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = y * (n * 4 + 1) + 1 + x * 4; f(x / n, y / n).forEach((v, k) => (raw[o + k] = v)); }
  const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const shield = (x: number, y: number, k = 1) => { const hw = y < 0.5 ? 0.34 * k : 0.34 * k * (1 - (y - 0.5) / (0.45 * k)); return y > 0.08 && y < 0.5 + 0.45 * k && Math.abs(x - 0.5) < Math.max(0, hw); };
const none: Px = [0, 0, 0, 0];
mkdirSync('assets', { recursive: true });
writeFileSync('assets/shield.png', png(128, (x, y) => (shield(x, y, 0.55) && !shield(x, y, 0.4) ? [255, 255, 255, 255] : shield(x, y) ? [88, 101, 242, 255] : none)));
writeFileSync('assets/radar.png', png(128, (x, y) => {
  const r = Math.hypot(x - 0.5, y - 0.5), a = Math.atan2(y - 0.5, x - 0.5);
  if (r > 0.45) return none; if ([0.15, 0.3, 0.44].some((q) => Math.abs(r - q) < 0.012)) return [87, 242, 135, 255];
  if (Math.abs(a + Math.PI / 4) < 0.05 && r < 0.44) return [87, 242, 135, 255]; if (r < 0.025) return [255, 255, 255, 255]; return [20, 40, 30, 255];
}));
console.log('wrote assets/shield.png, assets/radar.png');
