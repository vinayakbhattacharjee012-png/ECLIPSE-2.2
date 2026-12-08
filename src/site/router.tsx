import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes } from 'react';

const sub = (cb: () => void) => { window.addEventListener('popstate', cb); return () => window.removeEventListener('popstate', cb); };
export const usePath = () => useSyncExternalStore(sub, () => window.location.pathname.replace(/\/+$/, '') || '/', () => '/');

/** Scroll to #id once the new page has rendered, or to the top when there is none. */
export function scrollToHash(id?: string) {
  setTimeout(() => { const el = id ? document.getElementById(id) : null; if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo(0, 0); }, 60);
}

export function navigate(to: string) {
  if (to === window.location.pathname + window.location.search + window.location.hash) return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  scrollToHash(to.split('#')[1]);
}

/** Client-side link. Modified clicks, new-tab targets and external URLs fall through to the browser. */
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a href={to} {...rest} onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === '_blank' || /^(https?:)?\/\//.test(to)) return;
      e.preventDefault(); navigate(to);
    }} />
  );
}

const upsert = (sel: string, make: () => HTMLElement, attr: string, val: string) => {
  let el = document.head.querySelector<HTMLElement>(sel); if (!el) { el = make(); document.head.appendChild(el); } el.setAttribute(attr, val);
};
const meta = (key: 'name' | 'property', name: string, content: string) =>
  upsert(`meta[${key}="${name}"]`, () => { const m = document.createElement('meta'); m.setAttribute(key, name); return m; }, 'content', content);

export const SITE = 'ECLIPSE';
export const ORIGIN = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/+$/, '') || window.location.origin;

/** Per-page title, description, canonical, Open Graph and optional JSON-LD. */
export function useSeo(title: string, description: string, path: string, opts: { noindex?: boolean; jsonLd?: object } = {}) {
  useEffect(() => {
    const full = title === SITE ? `${SITE} — Discord Moderation & Security Platform` : `${title} · ${SITE}`;
    const url = ORIGIN + (path === '/' ? '/' : path);
    document.title = full;
    meta('name', 'description', description); meta('property', 'og:title', full); meta('property', 'og:description', description);
    meta('property', 'og:url', url); meta('property', 'og:type', 'website'); meta('property', 'og:site_name', SITE);
    meta('property', 'og:image', `${ORIGIN}/og.png`); meta('name', 'twitter:card', 'summary_large_image'); meta('name', 'twitter:image', `${ORIGIN}/og.png`);
    meta('name', 'robots', opts.noindex ? 'noindex, nofollow' : 'index, follow');
    upsert('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }), 'href', url);
    const ld = document.getElementById('ld-json');
    if (opts.jsonLd) { const s = ld ?? Object.assign(document.createElement('script'), { id: 'ld-json', type: 'application/ld+json' }); s.textContent = JSON.stringify(opts.jsonLd); if (!ld) document.head.appendChild(s); } else ld?.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, description, path, opts.noindex]);
}
