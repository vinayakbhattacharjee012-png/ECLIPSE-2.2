import { Terms as TermsPage, Privacy as PrivacyPage } from './site/Legal';
import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { toast } from './components/Toast';
import './site/site.css';
import { Home } from './site/home';
import { Navbar } from './site/nav';
import { OfflineBanner } from './site/extras';
import { ToastHost } from './components/Toast';
import { scrollToHash, useSeo } from './site/router';
import { ErrorBoundary, Footer, LoadingSkeleton, PageChrome } from './site/ui';

// Every page except Home is its own chunk, fetched when first visited.
const pg = (f: () => Promise<Record<string, any>>, name: string): ComponentType<any> => lazy(() => f().then((m) => ({ default: m[name] })));
const P1 = (n: string) => pg(() => import('./site/pages'), n), P2 = (n: string) => pg(() => import('./site/pages2'), n);
const Features = P1('Features'), Commands = P1('Commands'), Security = P1('Security'), DashboardApp = lazy(() => import('./Dashboard').then((m) => ({ default: m.Dashboard }))), Docs = P1('Docs'), Support = P1('Support'), NotFound = P1('NotFound');
const Status = P2('Status'), Changelog = P2('Changelog'), Community = P2('Community'), Assistant = P2('Assistant'), Detail = P2('FeatureDetail');
const P3 = (n: string) => pg(() => import('./site/pages3'), n), SearchPage = P3('SearchPage'), FaqPage = P3('FaqPage'), GettingStarted = P3('GettingStarted'), About = P3('About');
// legal pages are small and load with the shell, so the footer never jumps while a lazy chunk arrives
const SecurityDisclosure = P3('SecurityDisclosure');
const Terms = TermsPage, Privacy = PrivacyPage;

function Walkthrough() {
  return (
    <div className="mx-auto max-w-5xl space-y-7 px-4 py-10 sm:px-6">
      <section className="relative overflow-hidden rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950/70 via-[#111322] to-[#090B14] p-6 sm:p-9">
        <span className="inline-flex rounded-full border border-violet-300/20 bg-violet-400/10 px-3 py-1 text-xs font-semibold tracking-wide text-violet-200">ECLIPSE · OFFICIAL SHOWCASE</span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">See ECLIPSE in action.</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">Explore server protection, moderation, tickets and member verification in this product walkthrough.</p>
      </section>
      <section aria-label="ECLIPSE video walkthrough" className="overflow-hidden rounded-2xl border border-violet-400/20 bg-[#0B0D17] shadow-2xl">
        <div className="border-b border-white/[0.08] px-4 py-3">
          <p className="text-sm font-semibold text-slate-100">ECLIPSE — Product walkthrough</p>
          <p className="mt-0.5 text-xs text-slate-500">Video hosted on YouTube</p>
        </div>
        <div className="aspect-video w-full bg-black">
          <iframe className="h-full w-full" src="https://www.youtube-nocookie.com/embed/XMLfdAw5sgk?rel=0" title="ECLIPSE official video walkthrough" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
        </div>
        <div className="border-t border-white/[0.08] p-4">
          <a href="https://youtu.be/XMLfdAw5sgk" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-xl bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400">Watch on YouTube ↗</a>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2">
        {[
          ['01', 'Protect', 'Explore ECLIPSE Anti-Nuke and server safety.'],
          ['02', 'Moderate', 'See tools that help staff manage a community.'],
          ['03', 'Support', 'Take a look at the member ticket workflow.'],
          ['04', 'Verify', 'See how verification organizes new members.'],
        ].map(([n, title, desc]) => <div key={n} className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4"><span className="font-mono text-xs font-semibold text-violet-300">{n} / ECLIPSE</span><h2 className="mt-2 text-base font-semibold text-slate-100">{title}</h2><p className="mt-1 text-sm leading-5 text-slate-400">{desc}</p></div>)}
      </section>
    </div>
  );
}

interface Route { el: ComponentType<any>; title: string; desc: string }
export const ROUTES: Record<string, Route> = {
  '/': { el: Home, title: 'ECLIPSE', desc: 'ECLIPSE is a Discord moderation, security and community management platform: anti-nuke, anti-raid, auto moderation, verification, tickets, giveaways and a web dashboard.' },
  '/features': { el: Features, title: 'Features', desc: 'Advanced moderation, auto moderation, anti-nuke, anti-raid, verification, tickets, leveling, giveaways, polls, logging and invite tracking.' },
  '/walkthrough': { el: Walkthrough, title: 'Video walkthrough', desc: 'Watch the official ECLIPSE product walkthrough covering protection, moderation, tickets and verification.' },
  '/moderation': { el: () => <Detail id="moderation" />, title: 'Moderation', desc: 'ECLIPSE moderation: bans, timeouts, warnings, case history, jail and an approval queue, with the full command reference.' },
  '/automod': { el: () => <Detail id="automod" />, title: 'AutoMod', desc: 'Rule-based auto moderation with strikes, scam and link filtering and honeypot channels.' },
  '/leveling': { el: () => <Detail id="leveling" />, title: 'Leveling system', desc: 'XP, rank cards, leaderboards and role rewards for your Discord community.' },
  '/tickets': { el: () => <Detail id="tickets" />, title: 'Ticket system', desc: 'Ticket panels, claiming, priorities, stages, transcripts and staff notes.' },
  '/antinuke': { el: () => <Detail id="antinuke" />, title: 'Anti-Nuke protection', desc: 'Anti-nuke thresholds, punishments, whitelist, quarantine, lockdown and recovery.' },
  '/antiraid': { el: () => <Detail id="antiraid" />, title: 'Anti-Raid protection', desc: 'Join gate, panic mode and recovery against raids.' },
  '/verification': { el: () => <Detail id="verification" />, title: 'Verification system', desc: 'Verification gate, builder, overrides and onboarding.' },
  '/giveaways': { el: () => <Detail id="giveaways" />, title: 'Giveaways', desc: 'Giveaways with requirements, bonus entries, scheduling and rerolls.' },
  '/polls': { el: () => <Detail id="polls" />, title: 'Polls and suggestions', desc: 'Button polls, suggestions and a starboard.' },
  '/logging': { el: () => <Detail id="logging" />, title: 'Logging system', desc: 'Segregated log categories with per-channel routing.' },
  '/invites': { el: () => <Detail id="invites" />, title: 'Invite tracking', desc: 'Join and leave log with inviter, stats and leaderboard.' },
  '/search': { el: SearchPage, title: 'Search', desc: 'Search ECLIPSE docs, commands, features, FAQ and changelog.' },
  '/faq': { el: FaqPage, title: 'FAQ', desc: 'Frequently asked questions about ECLIPSE setup, permissions, security and data.' },
  '/getting-started': { el: GettingStarted, title: 'Getting started', desc: 'Step-by-step setup from inviting ECLIPSE to a protected Discord server.' },
  '/about': { el: About, title: 'About', desc: 'What ECLIPSE is, what it does and how it protects a Discord server.' },
  '/changelog': { el: Changelog, title: 'Changelog', desc: 'What changed in ECLIPSE, summarised from the real commit history.' },
  '/community': { el: Community, title: 'Community', desc: 'Announcements, the public roadmap, feature requests and voting for ECLIPSE.' },
  '/assistant': { el: Assistant, title: 'Assistant', desc: 'Ask the ECLIPSE assistant about setup, commands and security settings.' },
  '/commands': { el: Commands, title: 'Commands', desc: 'Search every ECLIPSE command with descriptions, usage, arguments and required permissions.' },
  '/protection': { el: Security, title: 'Protection', desc: 'How ECLIPSE protects a Discord server: anti-nuke architecture, anti-raid, permission controls, moderation safeguards and security logging.' },
  '/security': { el: SecurityDisclosure, title: 'Security disclosure', desc: 'Report a vulnerability in ECLIPSE responsibly: how to report, what to expect and how we classify severity.' },
  '/dashboard': { el: DashboardApp, title: 'Dashboard', desc: 'Sign in with Discord to manage ECLIPSE for your server from the web dashboard.' },
  '/docs': { el: Docs, title: 'Documentation', desc: 'Getting started, installation, configuration, moderation, security, tickets, leveling and troubleshooting guides for ECLIPSE.' },
  '/status': { el: Status, title: 'Status', desc: 'Live service status for the ECLIPSE bot, API, dashboard and database.' },
  '/support': { el: Support, title: 'Support', desc: 'Get help with ECLIPSE: support server, bug reports, documentation and frequently asked questions.' },
  '/terms': { el: Terms, title: 'Terms of Service', desc: 'The terms that apply when you add ECLIPSE to a Discord server or use its website.' },
  '/privacy': { el: Privacy, title: 'Privacy Policy', desc: 'What ECLIPSE processes, why, where it is kept, and how to request access, correction or deletion.' },
};

const Fallback = () => <div className="mx-auto max-w-6xl px-8 py-24"><LoadingSkeleton rows={4} /></div>;

export function PublicSite({ path }: { path: string }) {
  // the dashboard still relies on the console's global <main> styling; every other page is styled by its own classes
  const r = ROUTES[path]; const Page = r?.el ?? NotFound;
  useSeo(r?.title ?? 'Page not found', r?.desc ?? 'This page does not exist.', path, {
    noindex: !r,
    jsonLd: path === '/' ? { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'ECLIPSE', applicationCategory: 'CommunicationApplication', operatingSystem: 'Discord', description: r.desc } : undefined,
  });
  useEffect(() => { const f = () => toast('err', 'Your session expired. Sign in again to continue.'); window.addEventListener('eclipse:auth-expired', f); return () => window.removeEventListener('eclipse:auth-expired', f); }, []);
  useEffect(() => { if (window.location.hash) scrollToHash(window.location.hash.slice(1)); }, []);
  // The dashboard is a full-screen app with its own header and sidebar, so it is shown without the public navbar, footer or heading.
  if (path === '/dashboard') return (
    <div className="min-h-screen text-white">
      <OfflineBanner />
      <ErrorBoundary key={path}><Suspense fallback={<Fallback />}><Page /></Suspense></ErrorBoundary>
      <ToastHost />
    </div>
  );
  return (
    <div className="min-h-screen text-white">
      <OfflineBanner /><PageChrome /><Navbar />
      <ErrorBoundary key={path}><div id="content" role="main" className="site-page"><Suspense fallback={<Fallback />}><Page /></Suspense></div></ErrorBoundary>
      <Footer /><ToastHost />
    </div>
  );
}
