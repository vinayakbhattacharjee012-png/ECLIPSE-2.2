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
