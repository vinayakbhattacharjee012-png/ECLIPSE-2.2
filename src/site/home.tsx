import { ArrowRight } from 'lucide-react';
import { Link } from './router';
import { HeroDemo } from './hero-demo';
import { Journey } from './journey';
import { ShowcaseMarquee } from './showcase';
import { btnGhost, Container, CTASection, FeatureGrid, Hero, ProductPreview, SectionHead, SecurityShowcase, StatisticsSection } from './ui';

export function Home() {
  return (
    <>
      <Hero />
      <HeroDemo />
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
