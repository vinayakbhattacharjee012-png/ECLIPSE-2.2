import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PUBLIC_ROUTES, PublicSite } from './Public';
import { ChristmasMode } from './components/ChristmasMode';
import './index.css';

/** Public pages (#/dashboard, #/commands, #/terms, …) live here so changes to the operator console in App.tsx can't unhook them. */
function Root() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => { const f = () => setHash(window.location.hash); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const route = hash.split('?')[0];
  return (PUBLIC_ROUTES as readonly string[]).includes(route) ? <ChristmasMode><PublicSite route={route} /></ChristmasMode> : <App />;
}

createRoot(document.getElementById('root')!).render(<Root />);
