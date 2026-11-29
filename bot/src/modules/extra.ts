import type { Handler } from '../core/types.ts';
import { pick } from './util.ts';

const EIGHTBALL_ANSWERS = [
  'It is certain.',
  'Without a doubt.',
  'Yes — definitely.',
  'You may rely on it.',
  'Most likely.',
  'Outlook good.',
  'Reply hazy, try again.',
  'Ask again later.',
  'Better not tell you now.',
  'Cannot predict now.',
  'Concentrate and ask again.',
  "Don't count on it.",
  'My reply is no.',
  'My sources say no.',
  'Outlook not so good.',
  'Very doubtful.',
] as const;

export const H: Record<string, Handler> = {
  async 'fun.eightball'(c) {
    const q = c.a.input ? `**Q:** ${String(c.a.input).slice(0, 200)}\n` : '';
    return `${q}🎱 **${pick(EIGHTBALL_ANSWERS)}**`;
  },
};
