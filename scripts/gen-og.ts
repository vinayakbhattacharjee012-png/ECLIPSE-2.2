// One-off: renders public/og.png (1200x630 social card). Run: node scripts/gen-og.ts
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const c = createCanvas(1200, 630), g = c.getContext('2d');
g.fillStyle = '#09090B'; g.fillRect(0, 0, 1200, 630);
const glow = g.createRadialGradient(600, 0, 0, 600, 0, 560); glow.addColorStop(0, 'rgba(139,92,246,.45)'); glow.addColorStop(1, 'rgba(139,92,246,0)'); g.fillStyle = glow; g.fillRect(0, 0, 1200, 630);
// crescent logo mark (same geometry as public/brand/eclipse-mark.svg): outer disc minus an offset disc
g.save(); g.translate(70, 78); g.scale(1.3, 1.3);
const grad = g.createLinearGradient(0, 0, 100, 100); grad.addColorStop(0, '#A78BFA'); grad.addColorStop(.55, '#8B5CF6'); grad.addColorStop(1, '#D946EF');
g.beginPath(); g.arc(48, 52, 42, 0, Math.PI * 2); g.clip();
g.beginPath(); g.rect(0, 0, 100, 100); g.arc(64, 38, 36, 0, Math.PI * 2, true); g.fillStyle = grad; g.fill('evenodd'); g.restore();
g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.fillText('ECLIPSE', 220, 150);
g.font = 'bold 76px sans-serif'; g.fillText('THE POWER BEHIND YOUR', 80, 330); g.fillStyle = '#A78BFA'; g.fillText('DISCORD COMMUNITY.', 80, 420);
g.fillStyle = '#A1A1AA'; g.font = '32px sans-serif'; g.fillText('Moderation · Security · Community management', 80, 510);
writeFileSync(new URL('../public/og.png', import.meta.url), c.toBuffer('image/png'));
