import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from './router';
import { LEGAL_EFFECTIVE, LEGAL_UPDATED, PRIVACY, PRIVACY_INTRO, TERMS, TERMS_INTRO, type Block, type LegalSection } from './legal-content';
import { Container, cx, PageHeader, Reveal } from './ui';

const TARGETS: Record<string, string> = { support: '/support', terms: '/terms', privacy: '/privacy' };
/** Renders [[support]]-style tokens as links; everything else is plain text. */
function Inline({ text }: { text: string }) {
  return <>{text.split(/(\[\[\w+\]\])/).map((part, i) => {
    const m = /^\[\[(\w+)\]\]$/.exec(part);
    return m && TARGETS[m[1]] ? <Link key={i} to={TARGETS[m[1]]} className="text-[#A78BFA] underline underline-offset-2 hover:text-white">{m[1] === 'privacy' ? 'Privacy Policy' : m[1] === 'terms' ? 'Terms of Service' : 'Support page'}</Link> : <Fragment key={i}>{part}</Fragment>;
  })}</>;
}
const renderBlock = (b: Block, i: number): ReactNode => typeof b === 'string'
  ? <p key={i}><Inline text={b} /></p>
  : <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-[#8B5CF6]">{b.list.map((x) => <li key={x}><Inline text={x} /></li>)}</ul>;

function Doc({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  const [active, setActive] = useState(sections[0]?.id ?? '');
  useEffect(() => { // highlight the section being read
    const io = new IntersectionObserver((es) => { const e = es.find((x) => x.isIntersecting); if (e) setActive(e.target.id); }, { rootMargin: '-20% 0px -70% 0px' });
    sections.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el); }); return () => io.disconnect();
  }, [sections]);
  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault(); const el = document.getElementById(id); const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); history.replaceState(null, '', `#${id}`); el?.focus({ preventScroll: true });
  };
  return (
    <>
      <PageHeader eyebrow="Legal" title={title} text={intro}>
        <p className="text-xs text-[#71717A]"><span>Effective {LEGAL_EFFECTIVE}</span> · <span>Last updated {LEGAL_UPDATED}</span></p>
      </PageHeader>
      <Container className="grid gap-12 py-12 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm text-[#A1A1AA] hover:text-white"><ArrowLeft size={14} aria-hidden /> Back to home</Link>
          <nav aria-label="On this page" className="min-w-0">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[.18em] text-[#A78BFA]">On this page</p>
            <ol className="flex gap-1 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">{sections.map((s, i) => (
              <li key={s.id} className="shrink-0"><a href={`#${s.id}`} onClick={go(s.id)} aria-current={active === s.id ? 'location' : undefined} className={cx('block whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors', active === s.id ? 'bg-[#8B5CF6]/15 text-white' : 'text-[#A1A1AA] hover:bg-white/5 hover:text-white')}><span className="mr-2 text-[#71717A]">{i + 1}.</span>{s.title}</a></li>
            ))}</ol>
          </nav>
        </div>
        <div className="min-w-0 max-w-3xl space-y-5">
          {sections.map((s, i) => (
            <Reveal key={s.id}><section id={s.id} tabIndex={-1} aria-labelledby={`${s.id}-h`} className="scroll-mt-24 rounded-2xl border border-[#272333] bg-[#17171D] p-6 outline-none sm:p-7">
              <h2 id={`${s.id}-h`} className="font-display text-xl font-semibold text-white"><span className="mr-2 text-[#8B5CF6]">{i + 1}.</span>{s.title}</h2>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-[#B4B4BC]">{s.body.map(renderBlock)}</div>
            </section></Reveal>
          ))}
          <p className="pt-2 text-xs leading-relaxed text-[#71717A]">These pages describe how this deployment of ECLIPSE works. They are not legal advice. If you run ECLIPSE commercially or serve users in regulated regions, have them reviewed by a qualified lawyer.</p>
        </div>
      </Container>
    </>
  );
}

export function Terms() { return <Doc title="Terms of Service" intro={TERMS_INTRO} sections={TERMS} />; }
export function Privacy() { return <Doc title="Privacy Policy" intro={PRIVACY_INTRO} sections={PRIVACY} />; }
