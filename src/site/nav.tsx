import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, Search, X } from 'lucide-react';
import { NotificationBell, SearchButton, SearchDialog, SettingsMenu, useSearchShortcut } from './extras';
import { Link, usePath } from './router';
import { AddToDiscord, btnGhost, btnPrimary, Container, cx, Logo, OpenDashboard } from './ui';

export const FEATURE_PAGES: [string, string][] = [['/features', 'All features'], ['/moderation', 'Moderation'], ['/automod', 'AutoMod'], ['/leveling', 'Leveling'], ['/tickets', 'Tickets'], ['/antinuke', 'Anti-Nuke'], ['/antiraid', 'Anti-Raid'], ['/verification', 'Verification'], ['/giveaways', 'Giveaways'], ['/polls', 'Polls'], ['/logging', 'Logging'], ['/invites', 'Invite tracking']];
const NAV: [string, string][] = [['/walkthrough', 'Walkthrough'], ['/protection', 'Protection'], ['/commands', 'Commands'], ['/docs', 'Docs'], ['/community', 'Community'], ['/status', 'Status'], ['/support', 'Support']];
const link = (on: boolean) => cx('rounded-lg px-3 py-2 text-sm font-medium transition-colors', on ? 'bg-white/[0.07] text-white' : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-white');

function FeaturesMenu({ path }: { path: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), close = useCallback(() => setOpen(false), []);
  useEffect(() => close(), [path, close]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close(), c = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('keydown', k); document.addEventListener('mousedown', c); return () => { document.removeEventListener('keydown', k); document.removeEventListener('mousedown', c); };
  }, [open, close]);
  const active = FEATURE_PAGES.some(([to]) => to === path);
  return (
    <div ref={ref} className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} className={cx(link(active), 'inline-flex items-center gap-1')}>Features <ChevronDown size={14} aria-hidden className={cx('transition-transform duration-200', open && 'rotate-180')} /></button>
      {open && <div role="menu" className="pop-in absolute left-0 top-full z-50 w-48 pt-2"><div className="rounded-xl border border-[#272333] bg-[#111114] p-1.5 shadow-2xl">{FEATURE_PAGES.map(([to, l]) => <Link key={to} to={to} role="menuitem" className={cx('block rounded-lg px-3 py-2 text-sm', path === to ? 'bg-[#8B5CF6]/15 text-white' : 'text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white')}>{l}</Link>)}</div></div>}
    </div>
  );
}

function MobileNavigation({ open, onClose, onSearch }: { open: boolean; onClose: () => void; onSearch: () => void }) {
  const ref = useRef<HTMLDivElement>(null), path = usePath();
  useEffect(() => { onClose(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'Tab' || !ref.current) return;
      const f = ref.current.querySelectorAll<HTMLElement>('a,button'); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key); ref.current?.querySelector<HTMLElement>('a,button')?.focus();
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', key); };
  }, [open, onClose]);
  if (!open) return null;
  const item = (to: string, l: string, sub = false) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined} className={cx('rounded-xl px-4 py-2.5 font-medium', sub ? 'ml-3 text-sm' : 'text-base', path === to ? 'bg-[#8B5CF6]/15 text-white' : 'text-[#A1A1AA] hover:bg-white/5 hover:text-white')}>{l}</Link>;
  return (
    <div className="fixed inset-0 z-50 min-[1360px]:hidden" role="dialog" aria-modal="true" aria-label="Site navigation">
      <button type="button" aria-label="Close menu" tabIndex={-1} onClick={onClose} className="fade-in absolute inset-0 bg-black/70" />
      <div ref={ref} className="absolute right-0 top-0 flex h-full w-[min(20rem,85vw)] animate-[slidein_.22s_ease-out] flex-col overflow-y-auto border-l border-[#272333] bg-[#111114] p-6">
        <div className="mb-6 flex items-center justify-between"><Logo /><button type="button" onClick={onClose} aria-label="Close menu" className="rounded-lg p-2 text-[#A1A1AA] hover:bg-white/10 hover:text-white"><X size={20} /></button></div>
        <button type="button" onClick={() => { onClose(); onSearch(); }} className="mb-4 flex items-center gap-2 rounded-xl border border-[#272333] px-4 py-2.5 text-sm text-[#A1A1AA]"><Search size={15} aria-hidden /> Search…</button>
        <nav className="flex flex-col gap-0.5" aria-label="Mobile">{FEATURE_PAGES.map(([to, l], i) => item(to, l, i > 0))}{[['/getting-started', 'Getting started'], ['/faq', 'FAQ'], ['/about', 'About'], ['/changelog', 'Changelog'], ['/assistant', 'Assistant'], ...NAV].map(([to, l]) => item(to, l))}</nav>
        <div className="mt-auto flex flex-col gap-3 pt-6"><AddToDiscord className={cx(btnPrimary, 'w-full')} /><OpenDashboard className={cx(btnGhost, 'w-full')} /></div>
      </div>
    </div>
  );
}

function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return scrolled;
}

export function Navbar() {
  const path = usePath(), [menu, setMenu] = useState(false), [search, setSearch] = useState(false), openSearch = useCallback(() => setSearch(true), []), closeSearch = useCallback(() => setSearch(false), []);
  const scrolled = useScrolled();
  useSearchShortcut(openSearch);
  return (
    <>
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-[#8B5CF6] focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
      <header data-site-nav className={cx('sticky top-0 z-40 border-b transition-[background-color,border-color,backdrop-filter] duration-300', scrolled ? 'border-[#272333] bg-[#09090B]/80 backdrop-blur-md' : 'border-transparent bg-transparent')}>
        <Container className="flex h-16 items-center justify-between gap-4">
          <Logo />
          <nav className="hidden items-center gap-0.5 min-[1360px]:flex" aria-label="Main"><FeaturesMenu path={path} />{NAV.map(([to, l]) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined} className={link(path === to)}>{l}</Link>)}</nav>
          <div className="flex items-center gap-1.5">
            <SearchButton onOpen={openSearch} />
            <button type="button" onClick={openSearch} aria-label="Search" className="grid h-9 w-9 place-items-center rounded-lg text-[#A1A1AA] hover:bg-white/[0.07] hover:text-white md:hidden min-[1360px]:grid 2xl:hidden"><Search size={17} /></button>
            <NotificationBell /><SettingsMenu />
            <div className="ml-2 hidden items-center gap-2 min-[1360px]:flex"><OpenDashboard className={cx(btnGhost, '!py-2 max-2xl:hidden')} /><AddToDiscord className={cx(btnPrimary, '!py-2')} /></div>
            <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu} className="grid h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10 min-[1360px]:hidden"><Menu size={22} /></button>
          </div>
        </Container>
      </header>
      <MobileNavigation open={menu} onClose={useCallback(() => setMenu(false), [])} onSearch={openSearch} />
      <SearchDialog open={search} onClose={closeSearch} />
    </>
  );
}
