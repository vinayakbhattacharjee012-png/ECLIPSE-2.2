// Writes public/commands.json so static hosts (Netlify) can show the command list without the bot server.
import { writeFileSync } from 'node:fs';
import { commandsOverview } from '../bot/src/modules/help/index.ts';
writeFileSync(new URL('../public/commands.json', import.meta.url), JSON.stringify(commandsOverview()));
console.log('commands.json written');
