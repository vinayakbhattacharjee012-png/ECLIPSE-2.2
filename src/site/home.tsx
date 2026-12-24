import { ArrowRight, ShieldCheck, SlidersHorizontal, UsersRound } from 'lucide-react';
import { Link } from './router';
import { HeroDemo } from './hero-demo';
import { Journey } from './journey';
import { ShowcaseMarquee } from './showcase';
import { btnGhost, Container, CTASection, FeatureGrid, Hero, ProductPreview, Reveal, SectionHead, SecurityShowcase, StatisticsSection } from './ui';

const PILLARS = [
  {
    icon: ShieldCheck,
    number: '01',
    title: 'Protect your community',
    text: 'Layered anti-nuke, anti-raid, verification and moderation safeguards help keep your server under control.',
    href: '/protection',
    link: 'Explore protection',
  },
  {
    icon: SlidersHorizontal,
    number: '02',
    title: 'Make it yours',
    text: 'Configure the tools your moderators need, from automod rules and logging to tickets and server workflows.',
    href: '/features',
    link: 'Explore features',
  },
  {
    icon: UsersRound,
    number: '03',
    title: 'Build an active community',
    text: 'Give members reasons to participate with leveling, giveaways, polls, suggestions and useful server tools.',
    href: '/community',
    link: 'Explore community',
  },
];

function PlatformPillars() {
  return (
    <section className="platform-pillars py-20 sm:py-24">
      <Container>
        <SectionHead
          eyebrow="One platform. Three outcomes."
          title="The tools your community needs, working together."
          text="ECLIPSE brings protection, day-to-day moderation and community engagement into one coherent toolkit."
        />
        <div className="grid gap-4 md:grid-cols-3">
          {PILLARS.map(({ icon: Icon, number, title, text, href, link }, i) => (
            <Reveal key={number} delay={i * 90} className="h-full">
              <article className="pillar-card group relative flex h-full min-h-64 flex-col overflow-hidden rounded-2xl border border-[#272333] bg-[#111114] p-6 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#C4B5FD]">
                    <Icon size={21} aria-hidden />
                  </span>
                  <span className="font-mono text-xs tracking-widest text-[#686477]">{number}</span>
                </div>
                <h3 className="mt-7 font-display text-xl font-semibold tracking-tight text-white">{title}</h3>
                <p className="mt-3 text-sm leading-7 text-[#A1A1AA]">{text}</p>
                <Link to={href} className="mt-auto inline-flex items-center gap-2 pt-6 text-sm font-semibold text-[#C4B5FD] transition-colors group-hover:text-white">
                  {link}<ArrowRight size={15} aria-hidden />
                </Link>
              </article>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function Home() {
  return (
    <>
      <Hero />
      <HeroDemo />
      <PlatformPillars />
      <ShowcaseMarquee />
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
        <div className="mt-8 text-center"><Link to="/protection" className={btnGhost}>How protection works <ArrowRight size={15} aria-hidden /></Link></div>
      </Container></section>
      <Journey />
      <CTASection />
    </>
  );
}
