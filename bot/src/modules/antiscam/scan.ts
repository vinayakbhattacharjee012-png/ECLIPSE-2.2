import { domainToASCII, domainToUnicode } from 'node:url';

/** Pure scanners for scam links and dangerous attachments (unit-tested without Discord). */
const EXEC_EXT = new Set(['exe', 'scr', 'bat', 'cmd', 'vbs', 'vbe', 'msi', 'ps1', 'jar', 'lnk', 'com', 'hta', 'pif', 'dll', 'reg', 'iso', 'img', 'cab']);
const DECOY_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'gif', 'txt', 'mp3', 'mp4', 'zip', 'rar', '7z']);
export function attachmentFlag(name: string): string | null {
  const parts = name.toLowerCase().trim().split('.');
  if (parts.length < 2) return null;
  const ext = parts[parts.length - 1], prev = parts[parts.length - 2];
  if (!EXEC_EXT.has(ext)) return null;
  return parts.length > 2 && DECOY_EXT.has(prev) ? `disguised executable (.${prev}.${ext})` : `dangerous file type (.${ext})`;
}

const OFFICIAL = ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.gift', 'discordstatus.com', 'discord.new', 'discord.js', 'discord.js.org', 'discordjs.guide', 'discordjs.dev', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'roblox.com', 'rbxcdn.com', 'epicgames.com', 'paypal.com', 'paypal.me', 'binance.com'];
const BRANDS = ['discord', 'discordapp', 'steamcommunity', 'steampowered', 'epicgames', 'paypal', 'binance', 'roblox']; // ≥ 6 letters so 1-edit matches stay precise
const SUSPICIOUS_TLD = new Set(['gift', 'gifts', 'click', 'xyz', 'top', 'ru', 'tk', 'ml', 'ga', 'cf', 'gq', 'ws', 'cc', 'pw', 'icu', 'link', 'live', 'fun', 'club', 'site', 'online', 'shop', 'store', 'lol', 'support', 'help']);
const FILE_LIKE_TLD = new Set(['js', 'ts', 'py', 'rs', 'go', 'md', 'json', 'txt', 'png', 'jpg', 'gif', 'exe', 'zip', 'html', 'css']);
const PHISH_LABEL = /(?:discord|steam|nitro|roblox)[-_]?(?:gift|nitro|free|promo|giveaway|airdrop|verify|login|support|drop|claim)|(?:free|get|claim)[-_]?(?:discord|nitro)/;
const SCAM_PHRASE = /free\s+(?:discord\s+)?nitro|nitro\s+(?:gift|giveaway|for\s+free)|claim\s+your\s+(?:nitro|gift|reward|prize)|steam\s+(?:gift|giveaway)|you(?:'ve|\s+have)\s+been\s+gifted/i;

const URL_RE = /(?:https?:\/\/|www\.)([^\s/?#<>()"'`|\\]+)/gi;
const BARE_RE = /(?<![@\w.-])((?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,24})(?![\w-])/giu;
/** Hostnames mentioned in a message (explicit links plus bare domains). `https://discord.com@evil.ru` yields evil.ru. */
export function hostsOf(text: string): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    let h = raw.split('@').pop()!.replace(/:\d+$/, '').replace(/[.,;:!?]+$/, '').toLowerCase().replace(/^www\./, '');
    if (!h.includes('.')) return;
    if (FILE_LIKE_TLD.has(h.split('.').pop()!)) return;
    out.add(h);
  };
  for (const m of text.matchAll(URL_RE)) add(m[1]);
  for (const m of text.matchAll(BARE_RE)) add(m[1]);
  return [...out].slice(0, 10);
}

const fold = (s: string) => s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/cl/g, 'd')
  .replace(/[0]/g, 'o').replace(/[3]/g, 'e').replace(/[4@]/g, 'a').replace(/[5$]/g, 's').replace(/[7]/g, 't').replace(/[1|]/g, 'i').replace(/l/g, 'i').replace(/ı/g, 'i');
const dist = (a: string, b: string): number => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
};
const underDomain = (host: string, d: string) => host === d || host.endsWith('.' + d);

/** Why a hostname looks like a phishing/lookalike domain, or null. Official domains and the server's whitelist always pass. */
export function lookalike(rawHost: string, whitelist: string[] = []): string | null {
  const ascii = domainToASCII(rawHost.toLowerCase());
  if (!ascii) return null;
  if (whitelist.some((w) => underDomain(ascii, w.toLowerCase())) || OFFICIAL.some((o) => underDomain(ascii, o))) return null;
  const uni = domainToUnicode(ascii), labels = ascii.split('.');
  if (/[^\x00-\x7f]/.test(uni) || labels.some((l) => l.startsWith('xn--'))) return `Unicode lookalike domain (${uni})`;
  if (labels.length < 2) return null;
  const sld = labels[labels.length - 2], tld = labels[labels.length - 1];
  if (labels.slice(0, -2).some((l) => BRANDS.includes(l))) return 'a trusted brand name placed in front of someone else\'s domain';
  for (const b of BRANDS) {
    if (sld === b) { if (SUSPICIOUS_TLD.has(tld)) return `${b} name on an unofficial domain`; continue; }
    if (dist(fold(sld), fold(b)) <= 1) return `lookalike of ${b}`;
  }
  return PHISH_LABEL.test(sld) ? 'phishing-style domain' : null;
}

/** Reason a message should be blocked, or null. */
export function scamReason(content: string, whitelist: string[] = []): string | null {
  if (/https?:\/\/[^\s/?#]*@/i.test(content)) return 'link hides its real destination (user@host trick)';
  const hosts = hostsOf(content);
  for (const h of hosts) { const r = lookalike(h, whitelist); if (r) return `${r}: ${h}`; }
  return hosts.length && SCAM_PHRASE.test(content) ? 'free-Nitro style scam message' : null;
}

/** Accepts `example.com` or `https://example.com/path`; returns the bare hostname or null. */
export function normalizeDomain(raw: string): string | null {
  try {
    const h = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `http://${raw.trim()}`).hostname.toLowerCase();
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && !/^\d+(\.\d+){3}$/.test(h) && h.length <= 253 ? h : null;
  } catch { return null; }
}
