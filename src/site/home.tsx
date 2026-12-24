import { ArrowRight, ShieldCheck, SlidersHorizontal, UsersRound, Sparkles } from 'lucide-react';
import { Link } from './router';
import { HeroDemo } from './hero-demo';
import { Journey } from './journey';
import { ShowcaseMarquee } from './showcase';
import { btnGhost, Container, CTASection, FeatureGrid, Hero, ProductPreview, Reveal, SectionHead, SecurityShowcase, StatisticsSection } from './ui';

const PILLARS = [
  { icon: ShieldCheck, number: '01', title: 'Protect what matters', text: 'Layered anti-nuke, anti-raid, verification and moderation safeguards help keep your server safe and under control.', href: '/protection', link: 'Explore protection' },
  { icon: SlidersHorizontal, number: '02', title: 'Run your server smarter', text: 'Give moderators practical tools for automod, logging, tickets and everyday server workflows.', href: '/features', link: 'Explore features' },
  { icon: UsersRound, number: '03', title: 'Grow a real community', text: 'Build participation with leveling, giveaways, polls, suggestions and useful member utilities.', href: '/community', link: 'Explore community' },
];

function PlatformPillars() {
  return (
    <section className="platform-pillars py-20 sm:py-24">
      <Container>
        <SectionHead eyebrow="One platform. Three outcomes." title="Everything your community needs, in sync." text="Protection, moderation and engagement work better when they are part of one coherent toolkit." />
        <div className="grid gap-4 md:grid-cols-3">
          {PILLARS.map(({ icon: Icon, number, title, text, href, link }, i) => (
            <Reveal key={number} delay={i * 90} className="h-full">
              <article className="pillar-card group relative flex h-full min-h-64 flex-col overflow-hidden rounded-2xl border border-[#272333] bg-[#111114] p-6 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#C4B5FD]"><Icon size={21} aria-hidden /></span>
                  <span className="font-mono text-xs tracking-widest text-[#686477]">{number}</span>
                </div>
                <h3 className="mt-7 font-display text-xl font-semibold tracking-tight text-white">{title}</h3>
                <p className="mt-3 text-sm leading-7 text-[#A1A1AA]">{text}</p>
                <Link to={href} className="mt-auto inline-flex items-center gap-2 pt-6 text-sm font-semibold text-[#C4B5FD] transition-colors group-hover:text-white">{link}<ArrowRight size={15} aria-hidden /></Link>
              </article>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

function SectionDivider() {
  return <div aria-hidden className="mx-auto h-px w-[min(76rem,84%)] bg-gradient-to-r from-transparent via-[#8B5CF6]/30 to-transparent" />;
}

export function Home() {
  return (
    <>
      <Hero />
      <HeroDemo />
      <PlatformPillars />
      <ShowcaseMarquee />
      <StatisticsSection />
      <SectionDivider />
      <section className="py-20 sm:py-24">
        <Container>
          <SectionHead eyebrow="The product" title="A command centre for your community." text="Explore the real modules and commands available in ECLIPSE, loaded from the bot's command registry." />
          <ProductPreview />
        </Container>
      </section>
      <SectionDivider />
      <section className="py-20 sm:py-24">
        <Container>
          <SectionHead eyebrow="Built for the whole server" title="Powerful tools. One consistent experience." text="From first-time setup to day-to-day moderation, explore the systems that keep a community moving." />
          <FeatureGrid />
        </Container>
      </section>
      <section className="py-20 sm:py-24">
        <Container>
          <SectionHead eyebrow="Security architecture" title="Defence in layers, not a single switch." text="Combine proactive safeguards, permission controls and recovery workflows to reduce risk across your server." />
          <SecurityShowcase limit={4} />
          <div className="mt-8 text-center"><Link to="/protection" className={btnGhost}>Explore the protection stack <ArrowRight size={15} aria-hidden /></Link></div>
        </Container>
      </section>
      <Journey />
      <section className="py-16 sm:py-20">
        <Container>
          <div className="relative overflow-hidden rounded-3xl border border-[#8B5CF6]/25 bg-gradient-to-br from-[#17112A] via-[#111114] to-[#10101A] p-7 sm:p-10">
            <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#8B5CF6]/15 blur-3xl" />
            <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#C4B5FD]">See the platform</p>
                <h2 className="mt-3 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">Take the ECLIPSE walkthrough.</h2>
                <p className="mt-3 text-sm leading-7 text-[#A1A1AA]">Watch the product showcase and explore protection, moderation, tickets, verification and the dashboard — all in one place.</p>
              </div>
              <Link to="/walkthrough" className={btnGhost + ' shrink-0 border-[#8B5CF6]/40'}>Watch walkthrough <ArrowRight size={15} aria-hidden /></Link>
            </div>
          </div>
        </Container>
      </section>
      <section className="py-20 sm:py-24">
        <Container>
          <div className="mb-8 flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#C4B5FD]">Watch the platform</p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">See ECLIPSE in action.</h2>
              <p className="mt-3 text-sm leading-7 text-[#A1A1AA]">A guided look at the protection, moderation, tickets and verification workflows that bring the platform together.</p>
            </div>
            <Link to="/walkthrough" className={btnGhost + ' shrink-0'}>Full walkthrough <ArrowRight size={15} aria-hidden /></Link>
          </div>
          <div className="overflow-hidden rounded-3xl border border-[#8B5CF6]/30 bg-[#09090B] shadow-[0_30px_90px_-35px_rgba(139,92,246,.5)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272333] px-5 py-4">
              <div><p className="text-sm font-semibold text-white">ECLIPSE — Official product walkthrough</p><p className="mt-1 text-xs text-[#71717A]">Product overview · Hosted on YouTube</p></div>
              <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[11px] font-medium text-emerald-300">Available to watch</span>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe className="h-full w-full" src="https://www.youtube-nocookie.com/embed/XMLfdAw5sgk?rel=0" title="ECLIPSE official product walkthrough" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
            </div>
            <div className="flex flex-col gap-3 border-t border-[#272333] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="text-xs leading-5 text-[#A1A1AA]">Want the full tour? Explore the dedicated walkthrough page.</p>
              <a href="https://youtu.be/XMLfdAw5sgk" target="_blank" rel="noreferrer noopener" className={btnGhost}>Open on YouTube <ArrowRight size={14} aria-hidden /></a>
            </div>
          </div>
        </Container>
      </section>
      <CTASection title="Ready to bring order to your server?" text="Invite ECLIPSE, complete setup and give your moderators a toolkit built for the long run." />
    </>
  );
}
