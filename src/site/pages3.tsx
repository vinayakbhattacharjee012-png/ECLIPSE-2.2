import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { DOCS, FAQ, FEATURES, SECURITY_LAYERS } from './data';
import { buildIndex } from './extras';
import { Link, navigate, usePath } from './router';
import { AddToDiscord, btnGhost, btnPrimary, Container, CTASection, cx, FAQAccordion, PageHeader, Reveal, SectionHead, useCommands } from './ui';

/* ───────── /search?q= ───────── */
export function SearchPage() {
  usePath(); // re-render when the query string changes
  const q = new URLSearchParams(window.location.search).get('q') ?? '', [text, setText] = useState(q), { data } = useCommands(), index = useMemo(() => buildIndex(data), [data]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = useMemo(() => (words.length ? index.filter((x) => words.every((w) => `${x.title} ${x.sub}`.toLowerCase().includes(w))) : []), [index, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => { const m = new Map<string, typeof hits>(); for (const h of hits) m.set(h.cat, [...(m.get(h.cat) ?? []), h]); return [...m]; }, [hits]);
  return (
    <>
      <PageHeader eyebrow="Search" title={q ? `Results for “${q}”` : 'Search ECLIPSE'} text="Docs, commands, features, FAQ and changelog in one place.">
        <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(text.trim())}`); }} className="flex w-full max-w-xl gap-2">
          <label className="relative flex-1"><span className="sr-only">Search</span><Search size={16} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-[#71717A]" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Try “ban”, “anti-nuke”, “tickets”…" className="h-11 w-full rounded-xl border border-[#272333] bg-[#111114] pl-9 pr-3 text-sm text-white outline-none placeholder:text-[#71717A] focus:border-[#8B5CF6]" /></label>
          <button type="submit" className={btnGhost}>Search</button>
        </form>
      </PageHeader>
      <Container className="space-y-10 py-12">
        {q && !hits.length && <p className="text-center text-sm text-[#A1A1AA]">Nothing matched “{q}”. Try fewer words, or <Link to="/support" className="text-[#A78BFA] underline">ask in support</Link>.</p>}
        {groups.map(([cat, items]) => (
          <section key={cat}><h2 className="mb-3 text-xs font-semibold uppercase tracking-[.18em] text-[#A78BFA]">{cat} · {items.length}</h2>
            <ul className="grid gap-2 md:grid-cols-2">{items.slice(0, 40).map((h) => <li key={h.id}><Link to={h.to} className="block h-full rounded-xl border border-[#272333] bg-[#17171D] p-4 transition-colors hover:border-[#8B5CF6]/50"><span className={cx('block text-sm font-medium text-white', cat === 'Commands' && 'font-mono')}>{h.title}</span><span className="mt-1 line-clamp-2 block text-xs text-[#A1A1AA]">{h.sub}</span></Link></li>)}</ul></section>
        ))}
      </Container>
    </>
  );
}

/* ───────── /faq ───────── */
export const FaqPage = () => (
  <>
    <PageHeader eyebrow="FAQ" title="Frequently asked questions." text="Quick answers about setup, permissions, security and data."><Link to="/support" className={btnGhost}>Still stuck? Ask support</Link></PageHeader>
    <Container className="py-14"><div className="mx-auto max-w-3xl"><FAQAccordion items={FAQ} /></div></Container>
  </>
);

/* ───────── /getting-started ───────── */
export function GettingStarted() {
  const order = ['getting-started', 'installation', 'configuration', 'moderation', 'security', 'tickets', 'leveling'].map((id) => DOCS.find((d) => d.id === id)).filter((d): d is (typeof DOCS)[number] => !!d);
  return (
    <>
      <PageHeader eyebrow="Getting started" title="From invite to protected server." text="Follow these steps in order. Each links to the full guide."><AddToDiscord /><Link to="/docs" className={btnGhost}>All docs</Link></PageHeader>
      <Container className="space-y-6 py-14">
        {order.map((d, i) => (
          <Reveal key={d.id}><section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6">
            <div className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-full bg-[#8B5CF6]/20 text-sm font-bold text-[#C4B5FD]">{i + 1}</span><h2 className="font-display text-lg font-semibold text-white">{d.title}</h2></div>
            <p className="mt-2 text-sm text-[#A1A1AA]">{d.intro}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-[#D4D4D8]">{d.steps.slice(0, 2).map((s) => <li key={s}>{s}</li>)}</ul>
            <Link to={`/docs#${d.id}`} className="mt-4 inline-block text-sm text-[#A78BFA] hover:text-white">Full guide →</Link>
          </section></Reveal>
        ))}
      </Container>
      <CTASection />
    </>
  );
}

/* ───────── /about ───────── */
export function About() {
  const { data } = useCommands();
  return (
    <>
      <PageHeader eyebrow="About" title="Moderation and security, built for Discord." text="ECLIPSE protects servers with anti-nuke, anti-raid, auto moderation and verification, and runs the community tools around them: tickets, leveling, giveaways and logging."><AddToDiscord /></PageHeader>
      <Container className="space-y-16 py-14">
        <section><SectionHead title="What it does" text={`${FEATURES.length} feature areas${data ? ` and ${data.total} documented commands` : ''}, manageable from Discord or the web dashboard.`} />
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{FEATURES.map((f) => <Link key={f.id} to={`/${f.id}`} className="rounded-xl border border-[#272333] bg-[#17171D] p-4 transition-colors hover:border-[#8B5CF6]/50"><span className="block text-sm font-medium text-white">{f.title}</span><span className="mt-1 block text-xs text-[#A1A1AA]">{f.tagline}</span></Link>)}</div></section>
        <section><SectionHead title="How it protects a server" />
          <ul className="grid gap-3 md:grid-cols-2">{SECURITY_LAYERS.map((l) => <li key={l.title} className="rounded-xl border border-[#272333] bg-[#17171D] p-4"><span className="block text-sm font-medium text-white">{l.title}</span><span className="mt-1 block text-xs leading-relaxed text-[#A1A1AA]">{l.text}</span></li>)}</ul></section>
        <section className="mx-auto max-w-3xl rounded-2xl border border-[#272333] bg-[#111114] p-8 text-center text-sm leading-relaxed text-[#A1A1AA]">See <Link to="/privacy" className="text-[#A78BFA] underline">what we store</Link>, check <Link to="/status" className="text-[#A78BFA] underline">live status</Link>, or read the <Link to="/changelog" className="text-[#A78BFA] underline">changelog</Link>.</section>
      </Container>
    </>
  );
}

/* ───────── /security: vulnerability disclosure ───────── */
const SEVERITY: [string, string][] = [
  ['Critical', 'Remote code execution, token or secret exposure, or a flaw that lets someone take over servers or accounts at scale.'],
  ['High', 'Bypass of anti-nuke, anti-raid or permission controls, or unauthorised access to another server’s data.'],
  ['Medium', 'Limited data exposure, or an abuse path that needs unusual conditions or staff access.'],
  ['Low', 'Hardening issues and minor information leaks with little practical impact.'],
];
export function SecurityDisclosure() {
  return (
    <>
      <PageHeader eyebrow="Security" title="Report a vulnerability." text="If you have found a security problem in ECLIPSE, tell us privately first. We would rather fix it before anyone else is affected.">
        <Link to="/support" className={btnPrimary}>Open the support server</Link>
      </PageHeader>
      <Container className="grid gap-6 py-14 md:grid-cols-2">
        <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><SectionHead title="How to report" /><ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#A1A1AA]"><li>Do not post the details publicly, in the support server or anywhere else.</li><li>Ask in the support server for a private channel for security reports, or send a short message there that asks for one.</li><li>Include what you found, the steps to reproduce it, and the impact you expect. Never include another person’s token, password or personal data.</li></ol></section>
        <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><SectionHead title="What to expect" /><ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#A1A1AA]"><li>We aim to acknowledge your report within a few days.</li><li>We will confirm the severity, keep you informed, and credit you if you want.</li><li>Please give us a reasonable time to fix the issue before you disclose it publicly.</li></ul></section>
        <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6 md:col-span-2"><SectionHead title="Severity" /><dl className="grid gap-3 md:grid-cols-2">{SEVERITY.map(([k, v]) => <div key={k} className="rounded-xl border border-[#272333] p-4"><dt className="text-sm font-semibold text-white">{k}</dt><dd className="mt-1 text-sm text-[#A1A1AA]">{v}</dd></div>)}</dl></section>
        <section className="rounded-2xl border border-[#272333] bg-[#111114] p-6 md:col-span-2 text-sm leading-relaxed text-[#A1A1AA]"><p>Security reports are handled privately, and we do not publish vulnerability details or infrastructure configuration. The <Link to="/protection" className="text-[#A78BFA] underline">protection overview</Link> describes what ECLIPSE does; this page explains how to report a flaw in it.</p></section>
      </Container>
    </>
  );
}
