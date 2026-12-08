import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Bug, ExternalLink, LifeBuoy, Search } from 'lucide-react';
import { toast } from '../components/Toast';
import { list, saveList } from './prefs';
import { SecurityViz } from './pages2';
import { DOCS, DOC_GROUPS, FAQ, FEATURES, guideCommands, type Feature } from './data';
import { Link } from './router';
import {
  AddToDiscord, btnGhost, btnPrimary, Container, CommandExplorer, CTASection, cx, FAQAccordion, FeatureGrid, Hero, LoadingSkeleton,
  OpenDashboard, PageHeader, ProductPreview, Reveal, SectionHead, SecurityShowcase, StatisticsSection, useCommands, useSiteInfo,
} from './ui';

export const DashboardPage = lazy(() => import('../Dashboard').then((m) => ({ default: m.Dashboard })));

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
        <section><SectionHead eyebrow="Interactive map" title="How the layers fit together" text="Select a layer to see what it does, what it reports to, and the commands that configure it." /><SecurityViz /></section>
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

const CMD_RE = /\/[a-z][a-z-]*(?: [a-z][a-z-]*)?/g;
/** Turns real command names inside prose into copy chips; anything not in the live registry stays plain text. */
function Rich({ text, valid, onCopy }: { text: string; valid: Set<string>; onCopy: (c: string) => void }) {
  const out: ReactNode[] = []; let last = 0;
  for (const m of text.matchAll(CMD_RE)) {
    let c = m[0]; if (!valid.has(c)) { c = c.split(' ')[0]; if (!valid.has(c)) continue; }
    out.push(text.slice(last, m.index), <button key={m.index} type="button" onClick={() => onCopy(c)} title="Click to copy" className="mx-0.5 rounded-md border border-[#272333] bg-black/40 px-1.5 py-0.5 font-mono text-[12px] text-[#C4B5FD] transition-colors hover:border-[#8B5CF6]/60 hover:text-white">{c}</button>);
    last = m.index! + c.length;
  }
  out.push(text.slice(last)); return <>{out}</>;
}
const DOC_RECENT = 'eclipse.docs.recent.v1';

export function Docs() {
  const { data } = useCommands(), [q, setQ] = useState(''), [recent, setRecent] = useState(() => list(DOC_RECENT));
  const valid = useMemo(() => { const s = new Set<string>(); for (const c of data?.categories ?? []) for (const g of c.groups) { s.add(`/${g.root}`); for (const x of g.cmds) s.add(x.name); } return s; }, [data]);
  const who = useMemo(() => { const m = new Map<string, string>(); for (const c of data?.categories ?? []) for (const g of c.groups) for (const x of g.cmds) m.set(x.name, x.who); return m; }, [data]);
  const copy = useCallback((c: string) => { navigator.clipboard?.writeText(c).then(() => toast('ok', `Copied ${c}`)).catch(() => toast('err', 'Copy is blocked by your browser.')); }, []);
  const all = useMemo(() => [...DOCS, { id: 'faq', title: 'FAQ', intro: 'Quick answers.', steps: FAQ.map(([a, b]) => `${a} ${b}`) }], []);
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return n ? DOCS.filter((d) => `${d.title} ${d.intro} ${d.steps.join(' ')}`.toLowerCase().includes(n)) : DOCS; }, [q]);
  useEffect(() => {
    const note = () => { const id = window.location.hash.slice(1); if (all.some((d) => d.id === id)) setRecent((r) => { const n = [id, ...r.filter((x) => x !== id)].slice(0, 4); saveList(DOC_RECENT, n); return n; }); };
    note(); window.addEventListener('popstate', note); return () => window.removeEventListener('popstate', note);
  }, [all]);
  const [active, setActive] = useState('');
  useEffect(() => { // highlight the guide being read
    const io = new IntersectionObserver((es) => { const e = es.find((x) => x.isIntersecting); if (e) setActive(e.target.id); }, { rootMargin: '-20% 0px -70% 0px' });
    document.querySelectorAll('main section[id], [role=main] section[id]').forEach((el) => io.observe(el)); return () => io.disconnect();
  }, [shown]);
  return (
    <>
      <PageHeader eyebrow="Documentation" title="From invite to protected server." text="Step-by-step guides that use the bot’s real commands. Click any command to copy it." />
      <Container className="grid gap-12 py-14 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Documentation sections" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="flex gap-6 overflow-x-auto lg:flex-col lg:gap-5">{DOC_GROUPS.map((g) => <div key={g.label} className="shrink-0"><p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[.16em] text-[#A78BFA]">{g.label}</p><ul className="flex gap-2 lg:flex-col lg:gap-0.5">{g.ids.map((id) => all.find((x) => x.id === id)).filter((d): d is (typeof all)[number] => !!d).map((d) => <li key={d.id} className="shrink-0"><Link to={`/docs#${d.id}`} aria-current={active === d.id ? 'location' : undefined} className={cx('block rounded-lg px-3 py-1.5 text-sm transition-colors', active === d.id ? 'bg-[#8B5CF6]/15 text-white' : 'text-[#A1A1AA] hover:bg-white/5 hover:text-white')}>{d.title}</Link></li>)}</ul></div>)}<div className="shrink-0"><p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[.16em] text-[#A78BFA]">Reference</p><ul><li><Link to="/docs#faq" className="block rounded-lg px-3 py-1.5 text-sm text-[#A1A1AA] hover:bg-white/5 hover:text-white">FAQ</Link></li><li><Link to="/commands" className="block rounded-lg px-3 py-1.5 text-sm text-[#A1A1AA] hover:bg-white/5 hover:text-white">All commands</Link></li></ul></div></div>
        </nav>
        <div className="min-w-0 space-y-10">
          <div className="space-y-3">
            <div className="relative"><Search size={16} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#71717A]" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the documentation" placeholder="Filter guides, e.g. backup, ticket, raid…" className="w-full rounded-xl border border-[#272333] bg-[#111114] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-[#71717A]" /></div>
            {recent.length > 0 && !q && <p className="flex flex-wrap items-center gap-2 text-xs text-[#71717A]">Recently viewed {recent.map((id) => { const d = all.find((x) => x.id === id); return d && <Link key={id} to={`/docs#${id}`} className="rounded-full border border-[#272333] px-2.5 py-1 text-[#C4B5FD] hover:bg-white/[0.05]">{d.title}</Link>; })}</p>}
            {q && <p className="text-xs text-[#71717A]" aria-live="polite">{shown.length} {shown.length === 1 ? 'guide' : 'guides'} match “{q}”</p>}
          </div>
          {!shown.length && <p className="rounded-2xl border border-dashed border-[#272333] p-10 text-center text-sm text-[#A1A1AA]">No guides match “{q}”. Try the <Link to="/commands" className="text-[#A78BFA] underline">command directory</Link> or <Link to="/assistant" className="text-[#A78BFA] underline">ask the assistant</Link>.</p>}
          {shown.map((d, di) => (
            <section key={d.id} id={d.id} className="scroll-mt-24">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.16em] text-[#A78BFA]">{DOC_GROUPS.find((g) => g.ids.includes(d.id))?.label} · Guide {DOCS.indexOf(d) + 1} of {DOCS.length}</p><h2 className="font-display text-2xl font-bold text-white">{d.title}</h2><p className="mt-2 text-[#A1A1AA]">{d.intro}</p>{(() => { const gc = guideCommands(d.steps, who); return gc.summary && <p className="mt-2 text-xs text-[#71717A]">{d.steps.length} steps · Access: {gc.summary}</p>; })()}
              <ol className="mt-5 space-y-3">{d.steps.map((s, i) => <li key={s}><Reveal delay={Math.min(i, 5) * 60}><div className="doc-step flex gap-4 rounded-xl border border-[#272333] bg-[#17171D] p-4 text-sm leading-[1.9] text-[#D4D4D8]"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#8B5CF6]/20 text-xs font-bold text-[#C4B5FD]">{i + 1}</span><span><Rich text={s} valid={valid} onCopy={copy} /></span></div></Reveal></li>)}</ol>
              {(() => { const gc = guideCommands(d.steps, who); return gc.cmds.length > 0 && <details className="mt-4 rounded-xl border border-[#272333] bg-[#111114] px-4 py-3 text-sm"><summary className="cursor-pointer text-[#C4B5FD]">Commands in this guide ({gc.cmds.length})</summary><ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">{gc.cmds.map((c) => <li key={c.name} className="flex items-center justify-between gap-3"><button type="button" onClick={() => copy(c.name)} title="Click to copy" className="font-mono text-xs text-[#D4D4D8] hover:text-white">{c.name}</button><span className="text-[11px] text-[#71717A]">{c.who}</span></li>)}</ul></details>; })()}
              {!q && <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#71717A]">{DOCS[di - 1] && <Link to={`/docs#${DOCS[di - 1].id}`} className="hover:text-white">← {DOCS[di - 1].title}</Link>}{DOCS[di + 1] && <Link to={`/docs#${DOCS[di + 1].id}`} className="hover:text-white">{DOCS[di + 1].title} →</Link>}<Link to="/commands" className="text-[#A78BFA] hover:text-white">Command reference</Link></p>}
            </section>
          ))}
          {!q && <section id="faq" className="scroll-mt-24"><h2 className="mb-5 font-display text-2xl font-bold text-white">Frequently asked questions</h2><FAQAccordion /></section>}
        </div>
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
