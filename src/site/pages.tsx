import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ArrowRight, Bug, ExternalLink, LifeBuoy, RefreshCw } from 'lucide-react';
import { DOCS, FAQ, FEATURES, type Feature } from './data';
import { Link } from './router';
import {
  AddToDiscord, btnGhost, btnPrimary, Container, CommandExplorer, CTASection, cx, ErrorState, FAQAccordion, FeatureGrid, Hero, LoadingSkeleton,
  OpenDashboard, PageHeader, ProductPreview, SectionHead, SecurityShowcase, StatisticsSection, StatusIndicator, useAsync, useSiteInfo, type Tone,
} from './ui';

export const DashboardPage = lazy(() => import('../Dashboard').then((m) => ({ default: m.Dashboard })));

export function Home() {
  return (
    <>
      <Hero />
      <StatisticsSection />
      <section className="py-20"><Container>
        <SectionHead eyebrow="The product" title="Everything in one place" text="Browse the modules and commands ECLIPSE ships with. This view is read from the bot’s own command registry." />
        <ProductPreview />
      </Container></section>
      <section className="py-10"><Container>
        <SectionHead eyebrow="Features" title="Built for communities that take safety seriously" text="Twelve areas, one consistent system." />
        <FeatureGrid />
      </Container></section>
      <section className="py-20"><Container>
        <SectionHead eyebrow="Security" title="Defence in layers" text="Anti-nuke, anti-raid, permission controls and recovery tools that work together." />
        <SecurityShowcase limit={4} />
        <div className="mt-8 text-center"><Link to="/security" className={btnGhost}>How protection works <ArrowRight size={15} aria-hidden /></Link></div>
      </Container></section>
      <CTASection />
    </>
  );
}

function FeatureVisual({ f, i }: { f: Feature; i: number }) {
  const Icon = f.icon; const hue = ['from-[#8B5CF6]/25', 'from-[#D946EF]/20', 'from-[#A78BFA]/25'][i % 3];
  return (
    <div className={cx('relative overflow-hidden rounded-2xl border border-[#272333] bg-gradient-to-br to-[#111114] p-6', hue)}>
      <div aria-hidden className="absolute -right-8 -top-8 opacity-[.07]"><Icon size={170} /></div>
      <p className="relative mb-4 text-[11px] font-semibold uppercase tracking-[.18em] text-[#A78BFA]">Commands</p>
      <ul className="relative space-y-2">{f.commands.map((c) => <li key={c} className="flex items-center gap-3 rounded-lg border border-[#272333] bg-black/40 px-3.5 py-2.5 transition-colors hover:border-[#8B5CF6]/50"><span aria-hidden className="text-[#8B5CF6]">›</span><code className="font-mono text-sm text-white">{c}</code></li>)}</ul>
    </div>
  );
}

export function Features() {
  return (
    <>
      <PageHeader eyebrow="Features" title="Everything your server needs, nothing it doesn’t." text="Twelve feature areas covering protection, moderation and community. Every command shown is a real ECLIPSE command."><AddToDiscord /><Link to="/commands" className={btnGhost}>Browse commands</Link></PageHeader>
      <Container className="space-y-24 py-20">
        {FEATURES.map((f, i) => {
          const Icon = f.icon;
          return (
            <section key={f.id} id={f.id} className="grid scroll-mt-24 items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <div className={i % 2 ? 'lg:order-2' : ''}>
                <span className="mb-5 grid h-12 w-12 place-items-center rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#A78BFA]"><Icon size={22} aria-hidden /></span>
                <h2 className="font-display text-3xl font-bold tracking-tight text-white">{f.title}</h2>
                <p className="mt-2 text-lg text-[#C4B5FD]">{f.tagline}</p>
                <p className="mt-4 leading-relaxed text-[#A1A1AA]">{f.body}</p>
                <ul className="mt-6 space-y-2.5">{f.points.map((p) => <li key={p} className="flex gap-3 text-sm text-[#D4D4D8]"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D946EF]" />{p}</li>)}</ul>
              </div>
              <FeatureVisual f={f} i={i} />
            </section>
          );
        })}
      </Container>
      <CTASection />
    </>
  );
}

export const Commands = () => (
  <><PageHeader eyebrow="Commands" title="The full command directory." text="Searchable, filterable and read from the bot’s real command definitions, so it never drifts from what the bot can do." /><Container className="py-12"><CommandExplorer /></Container></>
);

const STAGES: [string, string][] = [
  ['Detect', 'Each destructive action (channel, role, ban, webhook changes) is counted against a configurable threshold.'],
  ['Decide', 'Whitelisted actors and the server owner are skipped. Everyone else is judged against the active protection profile.'],
  ['Contain', 'The configured punishment applies, the actor can be quarantined and the server can lock down automatically.'],
  ['Recover', 'Auto-restore and /antinuke recover rebuild what was deleted from the latest server snapshot.'],
];

export function Security() {
  return (
    <>
      <PageHeader eyebrow="Security" title="Protection you can configure and inspect." text="How ECLIPSE defends a server, and the controls you have over it."><AddToDiscord /><Link to="/docs#security" className={btnGhost}>Security setup guide</Link></PageHeader>
      <Container className="space-y-24 py-20">
        <section>
          <SectionHead eyebrow="Anti-Nuke architecture" title="Detect, decide, contain, recover" />
          <ol className="grid gap-4 md:grid-cols-4">{STAGES.map(([t, d], i) => <li key={t} className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><span className="font-display text-sm font-bold text-[#D946EF]">0{i + 1}</span><h3 className="mt-2 font-display text-lg font-semibold text-white">{t}</h3><p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">{d}</p></li>)}</ol>
        </section>
        <section><SectionHead eyebrow="Layers" title="Controls at every level" /><SecurityShowcase /></section>
        <section className="rounded-2xl border border-[#272333] bg-[#111114] p-8">
          <h2 className="font-display text-2xl font-bold text-white">What we don’t claim</h2>
          <p className="mt-3 max-w-3xl leading-relaxed text-[#A1A1AA]">ECLIPSE holds no security certifications and we make no guarantee that it will stop every attack. Protection depends on your configuration: the bot’s role must sit high in the role hierarchy, trusted staff should be whitelisted, and you should keep a recent backup. The server owner can never be overridden. Review the <Link to="/privacy" className="text-[#A78BFA] underline">Privacy Policy</Link> for exactly what data is stored.</p>
        </section>
      </Container>
      <CTASection title="Turn protection on in minutes." />
    </>
  );
}

export function Dashboard() {
  const { data } = useSiteInfo();
  return (
    <>
      <PageHeader eyebrow="Dashboard" title="Manage your server from the web." text="Sign in with Discord, choose a server you manage and configure ECLIPSE without typing commands. The dashboard is the real control panel and shows your live server data once you sign in." />
      {data && !data.dashboardConfigured && <Container className="pt-8"><div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-5 py-4 text-sm text-amber-200">Dashboard login is not configured on this deployment yet (it needs CLIENT_ID and DISCORD_CLIENT_SECRET).</div></Container>}
      <Container className="py-12"><Suspense fallback={<LoadingSkeleton rows={4} />}><DashboardPage /></Suspense></Container>
    </>
  );
}

export function Docs() {
  return (
    <>
      <PageHeader eyebrow="Documentation" title="From invite to protected server." text="Step-by-step guides that use the bot’s real commands." />
      <Container className="grid gap-12 py-14 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Documentation sections" className="min-w-0 lg:sticky lg:top-24 lg:self-start"><ul className="flex gap-2 overflow-x-auto lg:flex-col lg:gap-1">{[...DOCS, { id: 'faq', title: 'FAQ' }].map((d) => <li key={d.id} className="shrink-0"><Link to={`/docs#${d.id}`} className="block rounded-lg px-3 py-2 text-sm text-[#A1A1AA] hover:bg-white/5 hover:text-white">{d.title}</Link></li>)}</ul></nav>
        <div className="min-w-0 space-y-14">
          {DOCS.map((d) => (
            <section key={d.id} id={d.id} className="scroll-mt-24">
              <h2 className="font-display text-2xl font-bold text-white">{d.title}</h2><p className="mt-2 text-[#A1A1AA]">{d.intro}</p>
              <ol className="mt-5 space-y-3">{d.steps.map((s, i) => <li key={s} className="flex gap-4 rounded-xl border border-[#272333] bg-[#17171D] p-4 text-sm leading-relaxed text-[#D4D4D8]"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#8B5CF6]/20 text-xs font-bold text-[#C4B5FD]">{i + 1}</span><span>{s}</span></li>)}</ol>
            </section>
          ))}
          <section id="faq" className="scroll-mt-24"><h2 className="mb-5 font-display text-2xl font-bold text-white">Frequently asked questions</h2><FAQAccordion /></section>
        </div>
      </Container>
    </>
  );
}

interface Health { ok: boolean; botState: string; uptimeSec: number; guilds: number | null; pingMs: number | null; storage: string; dbConnected: boolean }
const fmtUp = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };

export function Status() {
  const load = useCallback(async () => {
    const t0 = performance.now(); const r = await fetch('/api/health', { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status));
    return { h: (await r.json()) as Health, ms: Math.round(performance.now() - t0), at: Date.now(), info: await fetch('/api/public/info').then((x) => x.json()).catch(() => null) as { dashboardConfigured: boolean } | null };
  }, []);
  const { data, error, loading, retry } = useAsync(load, []);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => { if (!document.hidden) retry(); tick((x) => x + 1); }, 30_000); return () => clearInterval(id); }, [retry]);
  const h = data?.h;
  const bot: [Tone, string] = !h ? ['unknown', 'Unknown'] : h.botState === 'ready' ? ['ok', 'Operational'] : h.botState === 'connecting' ? ['warn', 'Connecting'] : h.botState === 'awaiting_token' ? ['warn', 'Awaiting setup'] : ['bad', h.botState === 'stopped' ? 'Stopped' : 'Error'];
  const rows: { name: string; tone: Tone; label: string; detail: string }[] = [
    { name: 'Discord bot', tone: bot[0], label: bot[1], detail: h ? (h.botState === 'ready' ? `Gateway ping ${h.pingMs ?? '—'} ms · ${h.guilds ?? 0} servers` : 'The bot is not connected to Discord.') : '' },
    { name: 'API', tone: error ? 'bad' : data ? 'ok' : 'unknown', label: error ? 'Unreachable' : data ? 'Operational' : 'Checking', detail: data ? `Responded in ${data.ms} ms` : '' },
    { name: 'Dashboard', tone: !data ? 'unknown' : data.info?.dashboardConfigured ? 'ok' : 'warn', label: !data ? 'Checking' : data.info?.dashboardConfigured ? 'Login configured' : 'Login not configured', detail: 'Reports whether Discord OAuth2 is set up, not a live login test.' },
    { name: 'Database', tone: !h ? 'unknown' : h.dbConnected ? 'ok' : 'warn', label: !h ? 'Checking' : h.dbConnected ? 'Connected' : 'Not connected', detail: h ? `Storage backend: ${h.storage}` : '' },
  ];
  const worst: Tone = rows.some((r) => r.tone === 'bad') ? 'bad' : rows.some((r) => r.tone === 'warn') ? 'warn' : rows.every((r) => r.tone === 'ok') ? 'ok' : 'unknown';
  return (
    <>
      <PageHeader eyebrow="Status" title="Service status." text="Live readings from this deployment’s own health endpoint, refreshed every 30 seconds. Nothing on this page is estimated." />
      <Container className="max-w-3xl space-y-8 py-12">
        {error && !data ? <ErrorState title="Status unavailable" text="The health endpoint did not respond. The service may be down or restarting." onRetry={retry} /> : loading && !data ? <LoadingSkeleton rows={4} /> : (
          <>
            <div className="flex items-center justify-between rounded-2xl border border-[#272333] bg-[#17171D] px-6 py-5">
              <StatusIndicator tone={worst} label={worst === 'ok' ? 'All systems operational' : worst === 'bad' ? 'Service disruption' : worst === 'warn' ? 'Partial or pending' : 'Checking'} />
              <button type="button" onClick={retry} aria-label="Refresh status" className="rounded-lg p-2 text-[#A1A1AA] hover:bg-white/10 hover:text-white"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>
            </div>
            <ul className="divide-y divide-[#272333] overflow-hidden rounded-2xl border border-[#272333] bg-[#111114]">
              {rows.map((r) => <li key={r.name} className="flex flex-wrap items-center justify-between gap-2 px-6 py-5"><div><p className="font-medium text-white">{r.name}</p>{r.detail && <p className="mt-0.5 text-xs text-[#71717A]">{r.detail}</p>}</div><StatusIndicator tone={r.tone} label={r.label} /></li>)}
            </ul>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><h2 className="text-xs font-semibold uppercase tracking-[.18em] text-[#A78BFA]">Uptime</h2><p className="mt-3 font-display text-2xl font-bold text-white">{h ? fmtUp(h.uptimeSec) : '—'}</p><p className="mt-2 text-xs leading-relaxed text-[#71717A]">Time since the service process last started. Historical uptime percentages are not published because this deployment does not record them.</p></div>
              <div className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><h2 className="text-xs font-semibold uppercase tracking-[.18em] text-[#A78BFA]">Incidents</h2><p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">No incident feed is connected to this page. Announcements and outage updates are posted in the support server.</p><Link to="/support" className="mt-3 inline-block text-sm text-[#A78BFA] hover:text-white">Support →</Link></div>
            </div>
            {data && <p className="text-center text-xs text-[#71717A]">Last checked {new Date(data.at).toLocaleTimeString()}</p>}
          </>
        )}
      </Container>
    </>
  );
}

export function Support() {
  const { data } = useSiteInfo(); const url = data?.supportUrl;
  const card = (Icon: typeof LifeBuoy, title: string, text: string, action: React.ReactNode) => <div className="flex flex-col rounded-2xl border border-[#272333] bg-[#17171D] p-6"><span className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-[#8B5CF6]/12 text-[#A78BFA]"><Icon size={20} aria-hidden /></span><h3 className="font-display text-lg font-semibold text-white">{title}</h3><p className="mt-2 flex-1 text-sm leading-relaxed text-[#A1A1AA]">{text}</p><div className="mt-5">{action}</div></div>;
  const server = url ? <a href={url} target="_blank" rel="noreferrer noopener" className={btnPrimary}>Join support server <ExternalLink size={14} aria-hidden /></a> : <span className="text-xs text-[#71717A]">The support server link has not been configured on this deployment (SUPPORT_URL).</span>;
  return (
    <>
      <PageHeader eyebrow="Support" title="Help when you need it." text="Guides, answers and a community of staff in the support server." />
      <Container className="space-y-16 py-14">
        <div className="grid gap-4 md:grid-cols-3">
          {card(LifeBuoy, 'Support server', 'Ask questions, get setup help and read outage announcements. Staff can also remove your data on request.', server)}
          {card(Bug, 'Report a bug', 'Post in the support server with what you ran, what you expected and what happened. Include the command and your server ID, never your bot token.', server)}
          {card(ArrowRight, 'Documentation', 'Installation, moderation, security, tickets and leveling guides, plus troubleshooting.', <Link to="/docs" className={btnGhost}>Read the docs</Link>)}
        </div>
        <section><SectionHead title="Frequently asked questions" /><div className="mx-auto max-w-3xl"><FAQAccordion items={FAQ} /></div></section>
        <section className="mx-auto max-w-3xl rounded-2xl border border-[#272333] bg-[#111114] p-8 text-center"><h2 className="font-display text-xl font-bold text-white">Contact</h2><p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">The support server is the official way to reach the team. For data removal include your server or user ID. Never share your bot token or any password with anyone, including staff.</p><div className="mt-5 flex justify-center gap-3"><OpenDashboard /></div></section>
      </Container>
    </>
  );
}

export const NotFound = () => (
  <Container className="py-32 text-center"><p className="font-display text-7xl font-bold text-[#8B5CF6]">404</p><h1 className="mt-4 font-display text-3xl font-bold text-white">Page not found</h1><p className="mt-3 text-[#A1A1AA]">That page doesn’t exist or has moved.</p><div className="mt-8 flex justify-center gap-3"><Link to="/" className={btnPrimary}>Back home</Link><Link to="/support" className={btnGhost}>Get help</Link></div></Container>
);
