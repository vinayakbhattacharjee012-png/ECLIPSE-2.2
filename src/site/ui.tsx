import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ArrowUp, Check, ChevronDown, Copy, ExternalLink, Menu, RefreshCw, Search, X } from 'lucide-react';
import { api, ApiError, clearApiCache } from './api';
import { Link, usePath } from './router';
import { FAQ, FEATURES, SECURITY_LAYERS, type Feature } from './data';
import { EclipseLogo, EclipseMark } from './brand';

/* ───────── data hooks ───────── */
export interface SiteInfo { inviteUrl: string | null; supportUrl: string | null; dashboardConfigured: boolean; botState: string; guilds: number | null }
export interface Cmd { name: string; desc: string; args: string; who: string }
export interface Group { root: string; desc: string; cmds: Cmd[] }
export interface Category { id: string; label: string; emoji: string; blurb: string; groups: Group[] }
export interface Overview { total: number; categories: Category[] }

const getJson = <T,>(url: string, signal?: AbortSignal): Promise<T> => api<T>(url, { signal });
export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[] = []) {
  const [s, set] = useState<{ data: T | null; error: ApiError | Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController(); set((p) => ({ ...p, loading: true, error: null }));
    load(ctl.signal).then((data) => !ctl.signal.aborted && set({ data, error: null, loading: false })).catch((e) => !ctl.signal.aborted && set({ data: null, error: e, loading: false }));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...s, retry: () => { clearApiCache(); setN((x) => x + 1); } };
}
export const useSiteInfo = () => useAsync((signal) => getJson<SiteInfo>('/api/public/info', signal));
export const useCommands = () => useAsync((signal) => getJson<Overview>('/api/bot/commands', signal).catch((e) => (signal.aborted ? Promise.reject(e) : getJson<Overview>('/commands.json', signal))));

/* ───────── small primitives ───────── */
/** Fades and lifts its children into view once, when scrolled to. Static for reduced-motion users or without IntersectionObserver. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null); const [on, setOn] = useState(() => typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const el = ref.current; if (on || !el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(el); return () => io.disconnect();
  }, [on]);
  return <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={cx('reveal', on && 'reveal-in', className)}>{children}</div>;
}

export const cx = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(' ');
export const Container = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('mx-auto w-full max-w-6xl px-5 sm:px-8', className)}>{children}</div>;

export function Emoji({ value }: { value: string }) {
  const m = /^<a?:\w+:(\d+)>$/.exec(value);
  return m ? <img src={`https://cdn.discordapp.com/emojis/${m[1]}.png?size=32`} alt="" width={20} height={20} loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="inline-block h-5 w-5 align-[-4px]" /> : <span aria-hidden>{value}</span>;
}

const BTN = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm font-semibold transition-all duration-200 focus-visible:outline-2';
export const btnPrimary = `${BTN} bg-gradient-to-r from-[#8B5CF6] to-[#D946EF] text-white shadow-[0_8px_30px_-8px_rgba(139,92,246,.7)] hover:-translate-y-0.5 hover:shadow-[0_12px_36px_-8px_rgba(217,70,239,.7)]`;
export const btnGhost = `${BTN} border border-[#272333] bg-white/[0.03] text-white hover:border-[#8B5CF6]/60 hover:bg-white/[0.07]`;

/** Add to Discord: a real invite link when CLIENT_ID is configured; otherwise an honest disabled state. */
export function AddToDiscord({ className = btnPrimary }: { className?: string }) {
  const { data, loading } = useSiteInfo();
  if (data?.inviteUrl) return <a href={data.inviteUrl} target="_blank" rel="noreferrer noopener" className={className}>Add to Discord <ExternalLink size={15} aria-hidden /></a>;
  return <button type="button" disabled aria-disabled title="The invite link is not configured on this deployment (CLIENT_ID)." className={cx(className, 'cursor-not-allowed opacity-50 !shadow-none hover:!translate-y-0')}>{loading ? 'Add to Discord' : 'Invite unavailable'}</button>;
}
export const OpenDashboard = ({ className = btnGhost }: { className?: string }) => <Link to="/dashboard" className={className}>Open Dashboard</Link>;

export function SectionHead({ eyebrow, title, text }: { eyebrow?: string; title: string; text?: string }) {
  return (
    <Reveal className="mx-auto mb-10 max-w-2xl text-center">
      {eyebrow && <p className="mb-3 text-xs font-semibold uppercase tracking-[.2em] text-[#A78BFA]">{eyebrow}</p>}
      <h2 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h2>
      {text && <p className="mt-4 text-base text-[#A1A1AA]">{text}</p>}
    </Reveal>
  );
}

export function PageHeader({ eyebrow, title, text, children }: { eyebrow: string; title: string; text: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden border-b border-[#272333]/70">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[44rem] -translate-x-1/2 rounded-full bg-[#8B5CF6]/20 blur-[110px]" />
      <Container className="relative py-16 sm:py-24">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[.2em] text-[#A78BFA]">{eyebrow}</p>
        <h1 className="font-display max-w-3xl text-4xl font-bold tracking-tight text-white sm:text-5xl">{title}</h1>
        <p className="mt-5 max-w-2xl text-lg text-[#A1A1AA]">{text}</p>
        {children && <div className="mt-8 flex flex-wrap gap-3">{children}</div>}
      </Container>
    </section>
  );
}

/* ───────── states ───────── */
export const LoadingSkeleton = ({ rows = 3, className }: { rows?: number; className?: string }) => (
  <div role="status" aria-label="Loading" className={cx('space-y-3', className)}>
    {Array.from({ length: rows }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-xl border border-[#272333] bg-white/[0.03]" />)}
    <span className="sr-only">Loading…</span>
  </div>
);

export function ErrorState({ title = 'Something went wrong', text = 'This content could not be loaded.', onRetry }: { title?: string; text?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/[0.06] p-8 text-center">
      <AlertTriangle className="mx-auto mb-3 text-rose-400" aria-hidden />
      <h3 className="font-semibold text-white">{title}</h3>
      <p className="mt-1 text-sm text-[#A1A1AA]">{text}</p>
      {onRetry && <button type="button" onClick={onRetry} className={cx(btnGhost, 'mt-5')}><RefreshCw size={14} aria-hidden /> Try again</button>}
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error, i: ErrorInfo) {
    console.error('Site render error', e, i.componentStack);
    // Only a short message and the route leave the browser: no stack, no user data.
    navigator.sendBeacon?.('/api/public/client-error', new Blob([JSON.stringify({ route: location.pathname, message: String(e.message).slice(0, 200) })], { type: 'application/json' }));
  }
  render() {
    return this.state.failed ? (
      <Container className="py-28 text-center"><p className="font-display text-7xl font-bold text-[#8B5CF6]">500</p><h1 className="mt-4 font-display text-3xl font-bold text-white">Something broke on our side</h1>
        <p className="mx-auto mt-3 max-w-md text-[#A1A1AA]">This page failed to display. Nothing you did caused it, and no data was lost. Reloading usually fixes it.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3"><button type="button" onClick={() => location.reload()} className={btnPrimary}>Reload page</button><a href="/" className={btnGhost}>Back home</a><a href="/support" className={btnGhost}>Get support</a></div></Container>
    ) : this.props.children;
  }
}

export type Tone = 'ok' | 'warn' | 'bad' | 'unknown';
const TONE: Record<Tone, [string, string]> = { ok: ['bg-emerald-400', 'text-emerald-300'], warn: ['bg-amber-400', 'text-amber-300'], bad: ['bg-rose-400', 'text-rose-300'], unknown: ['bg-zinc-500', 'text-zinc-400'] };
export const StatusIndicator = ({ tone, label }: { tone: Tone; label: string }) => (
  <span className={cx('inline-flex items-center gap-2 text-sm font-medium', TONE[tone][1])}>
    <span aria-hidden className={cx('h-2.5 w-2.5 rounded-full', TONE[tone][0], tone === 'ok' && 'shadow-[0_0_10px_2px_rgba(52,211,153,.5)]')} />{label}
  </span>
);

/* ───────── navigation ───────── */
export const Logo = ({ className }: { className?: string }) => (
  <Link to="/" aria-label="ECLIPSE home" className={cx('mr-2 flex shrink-0 items-center gap-2.5 font-display text-lg font-bold tracking-[.14em] text-white', className)}>
    <EclipseMark size={30} /> ECLIPSE
  </Link>
);

export function Footer() {
  const { data } = useSiteInfo();
  const col = (title: string, links: [string, string][]) => (
    <div><h3 className="mb-4 text-xs font-semibold uppercase tracking-[.18em] text-white">{title}</h3><ul className="space-y-2.5 text-sm">{links.map(([to, l]) => <li key={to}><Link to={to} className="text-[#A1A1AA] transition-colors hover:text-white">{l}</Link></li>)}</ul></div>
  );
  return (
    <footer className="mt-24 border-t border-[#272333] bg-[#09090B]">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2"><Logo /><p className="mt-4 max-w-xs text-sm leading-relaxed text-[#A1A1AA]">Moderation, security and community management for Discord, in one platform.</p>
          {data?.supportUrl && <a href={data.supportUrl} target="_blank" rel="noreferrer noopener" className="mt-5 inline-flex items-center gap-1.5 text-sm text-[#A78BFA] hover:text-white">Join the support server <ExternalLink size={13} aria-hidden /></a>}</div>
        {col('Product', [['/features', 'Features'], ['/commands', 'Commands'], ['/protection', 'Protection'], ['/security', 'Security disclosure'], ['/dashboard', 'Dashboard'], ['/assistant', 'Assistant']])}
        {col('Resources', [['/docs', 'Documentation'], ['/getting-started', 'Getting started'], ['/faq', 'FAQ'], ['/about', 'About'], ['/changelog', 'Changelog'], ['/community', 'Community'], ['/status', 'Status'], ['/support', 'Support']])}
        {col('Legal', [['/terms', 'Terms of Service'], ['/privacy', 'Privacy Policy']])}
      </Container>
      <div className="border-t border-[#272333] py-6 text-center text-xs text-[#71717A]">© {new Date().getFullYear()} ECLIPSE · Not affiliated with or endorsed by Discord Inc.</div>
    </footer>
  );
}

/* ───────── marketing sections ───────── */
export function Hero() {
  return (
    <section className="group/hero relative overflow-hidden" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`); e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`); }}>
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden opacity-0 transition-opacity duration-500 group-hover/hero:opacity-100 md:block" style={{ background: 'radial-gradient(420px circle at var(--mx,50%) var(--my,30%), rgba(139,92,246,.16), transparent 65%)' }} />
      <div aria-hidden className="float-slow pointer-events-none absolute -top-48 left-1/2 h-[30rem] w-[60rem] -translate-x-1/2 rounded-full bg-[#8B5CF6]/25 blur-[130px]" />
      <div aria-hidden className="float-slow pointer-events-none absolute right-[-10rem] top-40 h-72 w-72 rounded-full bg-[#D946EF]/15 blur-[110px] [animation-delay:-6s]" />
      <div aria-hidden className="eclipse-ring pointer-events-none absolute left-1/2 top-24 hidden h-[26rem] w-[26rem] -translate-x-1/2 rounded-full sm:block" />
      <Container className="relative flex flex-col items-center pb-20 pt-16 text-center sm:pt-24">
        <EclipseLogo size={112} animate className="mb-8" />
        <span style={{ animationDelay: '60ms' }} className="hero-in mb-7 inline-flex items-center gap-2 rounded-full border border-[#272333] bg-white/[0.03] px-4 py-1.5 text-xs font-medium text-[#C4B5FD]"><span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" /> Discord moderation, security &amp; community platform</span>
        <h1 style={{ animationDelay: '160ms' }} className="hero-in font-display max-w-4xl text-balance text-5xl font-bold uppercase leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl">Beyond <span className="grad-shift bg-gradient-to-r from-[#A78BFA] via-[#D946EF] to-[#A78BFA] bg-clip-text text-transparent">ordinary.</span></h1>
        <p style={{ animationDelay: '300ms' }} className="hero-in mt-7 max-w-2xl text-balance text-lg leading-relaxed text-[#A1A1AA]">One platform. Complete protection. Smarter community management. ECLIPSE brings advanced security, moderation and powerful community tools together.</p>
        <div style={{ animationDelay: '440ms' }} className="hero-in mt-10 flex flex-wrap justify-center gap-3"><AddToDiscord /><OpenDashboard /></div>
      </Container>
    </section>
  );
}

export function FeatureCard({ f, className }: { f: Feature; className?: string }) {
  const Icon = f.icon;
  return (
    <Link to={`/features#${f.id}`} className={cx('group relative flex flex-col overflow-hidden rounded-2xl border border-[#272333] bg-[#17171D] p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[#8B5CF6]/50 hover:shadow-[0_20px_50px_-20px_rgba(139,92,246,.5)]', className)}>
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#8B5CF6]/0 blur-3xl transition-colors duration-300 group-hover:bg-[#8B5CF6]/25" />
      <span className="mb-5 grid h-11 w-11 place-items-center rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#A78BFA] transition-colors group-hover:bg-[#8B5CF6]/20"><Icon size={20} aria-hidden /></span>
      <h3 className="font-display text-lg font-semibold text-white">{f.title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">{f.tagline}</p>
    </Link>
  );
}
export const FeatureGrid = ({ items = FEATURES }: { items?: Feature[] }) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((f, i) => <Reveal key={f.id} delay={(i % 3) * 80} className="h-full"><FeatureCard f={f} className="h-full" /></Reveal>)}</div>;

function Counter({ to }: { to: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to);
    let raf = 0; const t0 = performance.now();
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / 1100); setV(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{v.toLocaleString()}</>;
}

/** Counters use live numbers only: the guild count appears when the bot is online, command numbers come from the bot's own definitions. */
export function StatisticsSection() {
  const { data: info } = useSiteInfo(); const { data: cmds } = useCommands();
  const stats = [
    info?.guilds != null && { label: 'Servers protected right now', value: info.guilds },
    cmds && { label: 'Commands', value: cmds.total },
    cmds && { label: 'Command groups', value: cmds.categories.reduce((n, c) => n + c.groups.length, 0) },
    cmds && { label: 'Feature categories', value: cmds.categories.length },
  ].filter(Boolean) as { label: string; value: number }[];
  if (!stats.length) return null;
  return (
    <section aria-label="Statistics" className="py-6"><Container>
      <dl className={cx('grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[#272333] bg-[#272333]', stats.length % 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
        {stats.map((s) => <div key={s.label} className="bg-[#111114] px-6 py-8 text-center"><dd className="font-display text-4xl font-bold text-white"><Counter to={s.value} /></dd><dt className="mt-2 text-xs uppercase tracking-wider text-[#A1A1AA]">{s.label}</dt></div>)}
      </dl>
    </Container></section>
  );
}

/** A live view of the product: the real module categories and commands, straight from the bot's definitions. */
export function ProductPreview() {
  const { data, error, loading, retry } = useCommands(); const [id, setId] = useState('sec');
  if (loading) return <LoadingSkeleton rows={2} />; if (error || !data) return <ErrorState onRetry={retry} text="The command catalogue could not be loaded." />;
  const cat = data.categories.find((c) => c.id === id) ?? data.categories[0];
  return (
    <div className="overflow-hidden rounded-3xl border border-[#272333] bg-[#111114] shadow-[0_40px_100px_-40px_rgba(139,92,246,.45)]">
      <div className="flex items-center gap-2 border-b border-[#272333] bg-[#0D0D12] px-4 py-3"><span className="h-2.5 w-2.5 rounded-full bg-[#272333]" /><span className="h-2.5 w-2.5 rounded-full bg-[#272333]" /><span className="h-2.5 w-2.5 rounded-full bg-[#272333]" /><span className="ml-3 text-xs text-[#71717A]">Live from the bot’s command registry</span></div>
      <div className="grid md:grid-cols-[14rem_1fr]">
        <div role="tablist" aria-label="Modules" className="flex gap-1 overflow-x-auto border-b border-[#272333] p-3 md:flex-col md:border-b-0 md:border-r">
          {data.categories.map((c) => <button key={c.id} role="tab" type="button" aria-selected={c.id === cat.id} onClick={() => setId(c.id)} className={cx('flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors', c.id === cat.id ? 'bg-[#8B5CF6]/15 text-white' : 'text-[#A1A1AA] hover:bg-white/5 hover:text-white')}><Emoji value={c.emoji} /> {c.label}</button>)}
        </div>
        <div role="tabpanel" className="p-6">
          <h3 className="font-display text-xl font-semibold text-white">{cat.label}</h3><p className="mt-1 text-sm text-[#A1A1AA]">{cat.blurb}</p>
          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {cat.groups.slice(0, 8).map((g) => <li key={g.root} className="rounded-xl border border-[#272333] bg-[#17171D] px-4 py-3"><code className="font-mono text-sm font-semibold text-[#A78BFA]">/{g.root}</code><span className="ml-2 text-xs text-[#71717A]">{g.cmds.length} {g.cmds.length === 1 ? 'command' : 'commands'}</span><p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">{g.desc}</p></li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function SecurityShowcase({ limit }: { limit?: number }) {
  const items = SECURITY_LAYERS.slice(0, limit);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {items.map(({ icon: Icon, title, text, commands }, i) => (
        <Reveal key={title} delay={(i % 2) * 90}><article className="h-full rounded-2xl border border-[#272333] bg-[#17171D] p-6 transition-all duration-300 hover:border-[#8B5CF6]/40 hover:shadow-[0_20px_50px_-24px_rgba(139,92,246,.5)]">
          <div className="mb-4 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#8B5CF6]/12 text-[#A78BFA]"><Icon size={19} aria-hidden /></span><h3 className="font-display text-lg font-semibold text-white">{title}</h3></div>
          <p className="text-sm leading-relaxed text-[#A1A1AA]">{text}</p>
          <div className="mt-4 flex flex-wrap gap-1.5">{commands.map((c) => <code key={c} className="rounded-md border border-[#272333] bg-black/30 px-2 py-1 font-mono text-[11px] text-[#C4B5FD]">{c}</code>)}</div>
        </article></Reveal>
      ))}
    </div>
  );
}

export function CTASection({ title = 'Put ECLIPSE in front of your community.', text = 'Invite the bot, run /setup start and have a protected server in minutes.' }: { title?: string; text?: string }) {
  return (
    <section className="py-10"><Container><Reveal>
      <div className="relative overflow-hidden rounded-3xl border border-[#8B5CF6]/30 bg-gradient-to-br from-[#8B5CF6]/20 via-[#17171D] to-[#D946EF]/10 px-6 py-14 text-center sm:px-12">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-40 w-96 -translate-x-1/2 rounded-full bg-[#8B5CF6]/30 blur-[90px]" />
        <h2 className="font-display relative mx-auto max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h2>
        <p className="relative mx-auto mt-4 max-w-xl text-[#C4C4CC]">{text}</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3"><AddToDiscord /><OpenDashboard /></div>
      </div>
    </Reveal></Container></section>
  );
}

export function FAQAccordion({ items = FAQ }: { items?: [string, string][] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-[#272333] overflow-hidden rounded-2xl border border-[#272333] bg-[#111114]">
      {items.map(([q, a], i) => (
        <div key={q}>
          <h3><button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left text-base font-medium text-white hover:bg-white/[0.03]">{q}<ChevronDown size={18} aria-hidden className={cx('shrink-0 text-[#A78BFA] transition-transform duration-200', open === i && 'rotate-180')} /></button></h3>
          <div id={`faq-${i}`} role="region" hidden={open !== i} className="px-6 pb-5 text-sm leading-relaxed text-[#A1A1AA]">{a}</div>
        </div>
      ))}
    </div>
  );
}

/* ───────── command explorer ───────── */
const parseArgs = (s: string) => [...s.matchAll(/([<[])([^>\]]+)[>\]]/g)].map((m) => ({ name: m[2], required: m[1] === '<' }));

export function CommandRow({ c }: { c: Cmd }) {
  const [copied, setCopied] = useState(false); const usage = `${c.name}${c.args ? ' ' + c.args : ''}`; const args = parseArgs(c.args);
  return (
    <li className="px-4 py-3.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <code className="font-mono font-semibold text-white">{c.name}</code>
        <span className="ml-auto rounded-full border border-[#272333] bg-white/[0.03] px-2.5 py-0.5 text-[11px] text-[#C4B5FD]" title="Required permission">{c.who}</span>
      </div>
      <p className="mt-1 text-[#A1A1AA]">{c.desc}</p>
      <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-[#272333] bg-black/30 px-3 py-2">
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-[#C4B5FD]">{usage}</code>
        <button type="button" aria-label={`Copy usage for ${c.name}`} onClick={() => navigator.clipboard?.writeText(usage).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {})} className="shrink-0 rounded-md p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white">{copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}</button>
      </div>
      {args.length > 0 && <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">{args.map((a) => <div key={a.name} className="flex gap-1.5"><dt className="font-mono text-[#A78BFA]">{a.name}</dt><dd className="text-[#71717A]">{a.required ? 'required' : 'optional'}</dd></div>)}</dl>}
    </li>
  );
}

export function CommandExplorer() {
  const { data, error, loading, retry } = useCommands(); const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? ''); const [cat, setCat] = useState('all');
  const shown = useMemo(() => {
    if (!data) return []; const n = q.trim().toLowerCase();
    return data.categories.filter((c) => cat === 'all' || c.id === cat).map((c) => ({ ...c, groups: c.groups.map((g) => ({ ...g, cmds: g.cmds.filter((x) => !n || `${x.name} ${x.desc} ${x.who} ${g.desc}`.toLowerCase().includes(n)) })).filter((g) => g.cmds.length) })).filter((c) => c.groups.length);
  }, [data, q, cat]);
  const count = shown.reduce((n, c) => n + c.groups.reduce((m, g) => m + g.cmds.length, 0), 0);
  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !data) return <ErrorState onRetry={retry} text="The command list could not be loaded." />;
  return (
    <div className="space-y-6">
      <div className="relative"><Search size={17} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#71717A]" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands, e.g. ban, ticket, backup…" aria-label="Search commands" className="w-full rounded-xl border border-[#272333] bg-[#111114] py-3 pl-11 pr-4 text-sm text-white placeholder:text-[#71717A]" /></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {[{ id: 'all', label: 'All', emoji: '📖' }, ...data.categories].map((c) => <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors', cat === c.id ? 'border-[#8B5CF6] bg-[#8B5CF6] text-white' : 'border-[#272333] bg-white/[0.03] text-[#C4C4CC] hover:bg-white/[0.08]')}><Emoji value={c.emoji} /> {c.label}</button>)}
      </div>
      <p className="text-sm text-[#A1A1AA]" aria-live="polite">{count} of {data.total} commands · every command works as a slash command and with your server’s prefix (default <code className="font-mono">e.</code>)</p>
      {shown.map((c) => (
        <section key={c.id} className="space-y-3">
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-white"><Emoji value={c.emoji} /> {c.label}<span className="text-sm font-normal text-[#71717A]">{c.blurb}</span></h2>
          {c.groups.map((g) => (
            <details key={g.root} open={!!q.trim()} className="group rounded-xl border border-[#272333] bg-[#111114] open:bg-[#17171D]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
                <span><code className="font-mono text-sm font-semibold text-[#A78BFA]">/{g.root}</code> <span className="text-sm text-[#A1A1AA]">{g.desc}</span></span>
                <span className="flex shrink-0 items-center gap-2"><span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-[#A1A1AA]">{g.cmds.length}</span><ChevronDown size={16} aria-hidden className="text-[#71717A] transition-transform group-open:rotate-180" /></span>
              </summary>
              <ul className="divide-y divide-[#272333] border-t border-[#272333]">{g.cmds.map((x) => <CommandRow key={x.name} c={x} />)}</ul>
            </details>
          ))}
        </section>
      ))}
      {!count && <p className="py-10 text-center text-[#A1A1AA]">No commands match “{q}”.</p>}
    </div>
  );
}

/** Thin scroll-progress bar plus a back-to-top button, shown on every page. Transform/opacity only. */
export function PageChrome() {
  const bar = useRef<HTMLDivElement>(null), [top, setTop] = useState(false);
  useEffect(() => {
    let raf = 0; const f = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const h = document.documentElement.scrollHeight - innerHeight; bar.current?.style.setProperty('transform', `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`); setTop(scrollY > 600); }); };
    f(); addEventListener('scroll', f, { passive: true }); addEventListener('resize', f); return () => { removeEventListener('scroll', f); removeEventListener('resize', f); cancelAnimationFrame(raf); };
  }, []);
  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[45] h-0.5"><div ref={bar} className="h-full origin-left bg-gradient-to-r from-[#8B5CF6] to-[#D946EF]" style={{ transform: 'scaleX(0)' }} /></div>
      <button type="button" aria-label="Back to top" tabIndex={top ? 0 : -1} onClick={() => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        className={cx('fixed bottom-5 right-5 z-40 grid h-11 w-11 place-items-center rounded-full border border-[#8B5CF6]/40 bg-[#111114]/90 text-[#C4B5FD] shadow-lg backdrop-blur transition-all duration-300 hover:bg-[#8B5CF6]/20 hover:text-white', top ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0')}><ArrowUp size={18} aria-hidden /></button>
    </>
  );
}
