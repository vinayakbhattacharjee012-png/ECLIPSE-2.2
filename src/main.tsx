import { lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { PublicSite } from './Public';
import { ChristmasMode } from './components/ChristmasMode';
import { usePath, useSeo } from './site/router';
import './index.css';

// The private operator console (bot token entry, behind the operator secret key) is code-split so public visitors never download it.
const App = lazy(() => import('./App.tsx'));

/** Old hash links (#/features, #/dashboard?error=login, …) become real paths. */
const legacy = window.location.hash.match(/^#(\/[a-z]+)(\?.*)?$/);
if (legacy) window.history.replaceState({}, '', legacy[1] + (legacy[2] ?? ''));

function Operator() {
  useSeo('Operator console', 'Private operator console.', '/operator', { noindex: true });
  useEffect(() => { document.documentElement.dataset.console = ''; }, []);
  return <Suspense fallback={<div className="p-8 text-sm text-slate-400">Loading console…</div>}><App /></Suspense>;
}

function Root() {
  const path = usePath();
  return path === '/operator' ? <Operator /> : <ChristmasMode><PublicSite path={path} /></ChristmasMode>;
}

createRoot(document.getElementById('root')!).render(<Root />);
