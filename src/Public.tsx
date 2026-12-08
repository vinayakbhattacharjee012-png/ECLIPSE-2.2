import { useEffect, type ReactNode } from 'react';
import './site/site.css';
import { Privacy, Terms } from './site/Legal';
import { Commands, Dashboard, Docs, Features, Home, NotFound, Security, Status, Support } from './site/pages';
import { scrollToHash, useSeo } from './site/router';
import { ErrorBoundary, Footer, Navbar } from './site/ui';

interface Route { el: () => ReactNode; title: string; desc: string }
export const ROUTES: Record<string, Route> = {
  '/': { el: Home, title: 'ECLIPSE', desc: 'ECLIPSE is a Discord moderation, security and community management platform: anti-nuke, anti-raid, auto moderation, verification, tickets, giveaways and a web dashboard.' },
  '/features': { el: Features, title: 'Features', desc: 'Advanced moderation, auto moderation, anti-nuke, anti-raid, verification, tickets, leveling, giveaways, polls, logging and invite tracking.' },
  '/commands': { el: Commands, title: 'Commands', desc: 'Search every ECLIPSE command with descriptions, usage, arguments and required permissions.' },
  '/security': { el: Security, title: 'Security', desc: 'How ECLIPSE protects a Discord server: anti-nuke architecture, anti-raid, permission controls, moderation safeguards and security logging.' },
  '/dashboard': { el: Dashboard, title: 'Dashboard', desc: 'Sign in with Discord to manage ECLIPSE for your server from the web dashboard.' },
  '/docs': { el: Docs, title: 'Documentation', desc: 'Getting started, installation, configuration, moderation, security, tickets, leveling and troubleshooting guides for ECLIPSE.' },
  '/status': { el: Status, title: 'Status', desc: 'Live service status for the ECLIPSE bot, API, dashboard and database.' },
  '/support': { el: Support, title: 'Support', desc: 'Get help with ECLIPSE: support server, bug reports, documentation and frequently asked questions.' },
  '/terms': { el: Terms, title: 'Terms of Service', desc: 'The terms that apply when you add ECLIPSE to a Discord server or use its website.' },
  '/privacy': { el: Privacy, title: 'Privacy Policy', desc: 'What ECLIPSE stores, what it does not, and how to have your data removed.' },
};

export function PublicSite({ path }: { path: string }) {
  // the dashboard still relies on the console's global <main> styling; every other page is styled by its own classes
  const r = ROUTES[path]; const Page = r?.el ?? NotFound;
  useSeo(r?.title ?? 'Page not found', r?.desc ?? 'This page does not exist.', path, {
    noindex: !r,
    jsonLd: path === '/' ? { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'ECLIPSE', applicationCategory: 'CommunicationApplication', operatingSystem: 'Discord', description: r.desc } : undefined,
  });
  useEffect(() => { if (window.location.hash) scrollToHash(window.location.hash.slice(1)); }, []);
  return (
    <div className="min-h-screen text-white">
      <Navbar />
      <ErrorBoundary key={path}>{path === '/dashboard' ? <main id="content" className="site-page"><Page /></main> : <div id="content" role="main" className="site-page"><Page /></div>}</ErrorBoundary>
      <Footer />
    </div>
  );
}
