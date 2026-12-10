// One-off: set the bot's profile banner from bot/assets/eclipse-banner.png.
// Run once with: DISCORD_TOKEN=<bot token> node scripts/set-bot-banner.ts
// Discord limits profile edits, so re-run only when the artwork changes.
import { readFileSync } from 'node:fs';

const token = process.env.DISCORD_TOKEN;
if (!token) { console.error('Set DISCORD_TOKEN first.'); process.exit(1); }

const png = readFileSync(new URL('../bot/assets/eclipse-banner.png', import.meta.url));
const res = await fetch('https://discord.com/api/v10/users/@me', {
  method: 'PATCH',
  headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ banner: `data:image/png;base64,${png.toString('base64')}` }),
});
console.log(res.ok ? 'Banner set. It may take a minute to show in Discord.' : `Failed: HTTP ${res.status} ${await res.text()}`);
