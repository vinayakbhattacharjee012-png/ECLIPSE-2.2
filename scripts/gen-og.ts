// One-off: renders public/og.png (1200x630 social card). Run: node scripts/gen-og.ts
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const c = createCanvas(1200, 630), g = c.getContext('2d');
g.fillStyle = '#09090B'; g.fillRect(0, 0, 1200, 630);
const glow = g.createRadialGradient(600, 0, 0, 600, 0, 560); glow.addColorStop(0, 'rgba(139,92,246,.45)'); glow.addColorStop(1, 'rgba(139,92,246,0)'); g.fillStyle = glow; g.fillRect(0, 0, 1200, 630);
const grad = g.createLinearGradient(80, 80, 200, 200); grad.addColorStop(0, '#A78BFA'); grad.addColorStop(1, '#D946EF');
g.fillStyle = grad; g.beginPath(); g.arc(130, 130, 50, 0, Math.PI * 2); g.fill(); g.fillStyle = '#09090B'; g.beginPath(); g.arc(150, 118, 43, 0, Math.PI * 2); g.fill();
g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.fillText('ECLIPSE', 205, 146);
g.font = 'bold 76px sans-serif'; g.fillText('THE POWER BEHIND YOUR', 80, 330); g.fillStyle = '#A78BFA'; g.fillText('DISCORD COMMUNITY.', 80, 420);
g.fillStyle = '#A1A1AA'; g.font = '32px sans-serif'; g.fillText('Moderation · Security · Community management', 80, 510);
writeFileSync(new URL('../public/og.png', import.meta.url), c.toBuffer('image/png'));
