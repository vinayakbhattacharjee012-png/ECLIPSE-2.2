export type Difficulty = 'easy' | 'medium' | 'hard';
export type Failure = 'silent' | 'cooldown' | 'quarantine' | 'kick';
export type Mode = 'button' | 'captcha' | 'hybrid';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I ambiguity
const ri = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

/** Generate a human challenge. Answer is always a normalised string so comparison is trivial. */
export function makeChallenge(kind: 'math' | 'code', diff: Difficulty, r: () => number = Math.random): { prompt: string; answer: string } {
  if (kind === 'code') { const n = { easy: 4, medium: 5, hard: 6 }[diff], code = Array.from({ length: n }, () => ALPHA[ri(r, 0, ALPHA.length - 1)]).join(''); return { prompt: `Type this code: \`${code.split('').join(' ')}\``, answer: code }; }
  const a = ri(r, 2, diff === 'easy' ? 20 : 12), b = ri(r, 2, diff === 'easy' ? 20 : 12), c = ri(r, 1, diff === 'hard' ? 40 : 15);
  if (diff === 'easy') return { prompt: `What is ${a} + ${b}?`, answer: String(a + b) };
  if (diff === 'medium') return { prompt: `What is ${a} × ${b} + ${c}?`, answer: String(a * b + c) };
  return { prompt: `What is (${a} × ${b}) − ${c}?`, answer: String(a * b - c) };
}
export const check = (given: string, answer: string) => given.replace(/\s+/g, '').toUpperCase() === answer.toUpperCase();
/** Hybrid: old-enough accounts pass automatically; fresh ones must solve a challenge. */
export const needsChallenge = (mode: Mode, ageDays: number, minAgeDays: number) => mode === 'captcha' || (mode === 'hybrid' && ageDays < minAgeDays);
export const MAX_TRIES = 3, COOLDOWN_MS = 5 * 60_000, CHALLENGE_TTL = 5 * 60_000;

/** Three ready-made setups. An explicit option always wins over the level's default. */
export const LEVELS = {
  1: { name: 'Basic', mode: 'button', difficulty: 'easy', failure: 'silent', minAgeDays: 0, color: 0x10b981, blurb: 'One click. Stops drive-by joins.' },
  2: { name: 'Standard', mode: 'hybrid', difficulty: 'medium', failure: 'cooldown', minAgeDays: 7, color: 0xf59e0b, blurb: 'Older accounts pass; new accounts solve a puzzle.' },
  3: { name: 'Strict', mode: 'captcha', difficulty: 'hard', failure: 'quarantine', minAgeDays: 0, color: 0xef4444, blurb: 'Everyone solves a hard puzzle. Failures are quarantined.' },
} as const;
export type Level = keyof typeof LEVELS;
export const isLevel = (n: unknown): n is Level => n === 1 || n === 2 || n === 3;
export function resolveLevel(level: unknown, o: { mode?: string; difficulty?: string; failure?: string; minAge?: number }) {
  const lv = level === undefined || level === null ? 1 : Number(level);
  if (!isLevel(lv)) return undefined;
  const L = LEVELS[lv];
  return { level: lv as Level, mode: (o.mode ?? L.mode) as Mode, difficulty: (o.difficulty ?? L.difficulty) as Difficulty, failure: (o.failure ?? L.failure) as Failure, minAgeDays: o.minAge ?? L.minAgeDays };
}
