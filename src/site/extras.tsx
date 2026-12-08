import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bell, Check, Search, SlidersHorizontal, WifiOff, X } from 'lucide-react';
import { api } from './api';
import { CHANGELOG } from './changelog';
import { DOCS, FAQ, FEATURES } from './data';
import { list, saveList, setPrefs, usePrefs, type Prefs } from './prefs';
import { Link, navigate } from './router';
import { cx, Emoji, useCommands, type Overview } from './ui';

/* ───────── popover / modal primitives ───────── */
function useDismiss(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const click = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    document.addEventListener('keydown', key); document.addEventListener('mousedown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', click); };
  }, [open, onClose, ref]);
}

const iconBtn = 'relative grid h-9 w-9 place-items-center rounded-lg text-[#A1A1AA] transition-colors hover:bg-white/[0.07] hover:text-white';

/* ───────── offline banner ───────── */
export function OfflineBanner() {
  const [off, setOff] = useState(() => !navigator.onLine);
  useEffect(() => { const a = () => setOff(true), b = () => setOff(false); window.addEventListener('offline', a); window.addEventListener('online', b); return () => { window.removeEventListener('offline', a); window.removeEventListener('online', b); }; }, []);
  if (!off) return null;
  return <div role="status" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-center text-xs text-amber-200"><WifiOff size={14} aria-hidden /> You are offline. Pages you have already opened still work; live data will return when you reconnect.</div>;
}

/* ───────── settings ───────── */
function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="grid grid-flow-col gap-1 rounded-lg border border-[#272333] bg-black/30 p-1">{options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={cx('rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors', value === v ? 'bg-[#8B5CF6] text-white' : 'text-[#A1A1AA] hover:text-white')}>{l}</button>)}</div>;
}
export function SettingsMenu() {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), p = usePrefs(), close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="Appearance settings" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)} className={iconBtn}><SlidersHorizontal size={17} /></button>
      {open && (
        <div role="dialog" aria-label="Appearance" className="pop-in absolute right-0 top-11 z-50 w-72 space-y-4 rounded-2xl border border-[#272333] bg-[#111114] p-4 shadow-2xl">
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">Theme</p><Seg label="Theme" value={p.theme} onChange={(theme) => setPrefs({ theme })} options={[['obsidian', 'Obsidian'], ['midnight', 'Midnight'], ['plum', 'Plum']]} /></div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">Density</p><Seg label="Density" value={p.density} onChange={(density) => setPrefs({ density })} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} /></div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">Motion</p><Seg label="Motion" value={p.motion} onChange={(motion) => setPrefs({ motion })} options={[['auto', 'Animations'], ['reduced', 'Reduced']]} /></div>
          <p className="text-[11px] leading-relaxed text-[#71717A]">Saved in this browser only. Your system’s reduced-motion setting is always respected.</p>
        </div>
      )}
    </div>
  );
}

/* ───────── notifications ───────── */
interface Ann { id: string; kind: 'announcement' | 'maintenance' | 'incident'; title: string; body: string; ts: number; resolvedAt?: number }
const READ_KEY = 'eclipse.read.v1';
export interface Note { id: string; kind: 'announcement' | 'maintenance' | 'incident' | 'changelog'; title: string; body: string; ts: number; to?: string }

export function useNotes() {
  const [anns, setAnns] = useState<Ann[]>([]); const [read, setRead] = useState<string[]>(() => list(READ_KEY)); const p = usePrefs();
  useEffect(() => { const c = new AbortController(); api<{ items: Ann[] }>('/api/public/announcements', { signal: c.signal, retries: 1 }).then((d) => setAnns(d.items)).catch(() => {}); return () => c.abort(); }, []);
  const notes = useMemo<Note[]>(() => [
    ...anns.map((a): Note => ({ id: `a:${a.id}${a.resolvedAt ? ':r' : ''}`, kind: a.kind, title: a.resolvedAt ? `Resolved: ${a.title}` : a.title, body: a.body, ts: a.resolvedAt ?? a.ts, to: '/status' })),
    ...CHANGELOG.slice(0, 2).map((c): Note => ({ id: `c:${c.date}`, kind: 'changelog', title: c.title, body: `${c.items.length} updates`, ts: Date.parse(c.date), to: '/changelog' })),
  ].filter((n) => p.notifyTypes[n.kind]).sort((a, b) => b.ts - a.ts), [anns, p.notifyTypes]);
  const mark = useCallback((ids: string[]) => setRead((r) => { const n = [...new Set([...r, ...ids])].slice(-200); saveList(READ_KEY, n); return n; }), []);
  return { notes, read, mark, unread: notes.filter((n) => !read.includes(n.id)).length };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), { notes, read, mark, unread } = useNotes(), p = usePrefs(), close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref);
  const tone = { incident: 'bg-rose-400', maintenance: 'bg-amber-400', announcement: 'bg-[#A78BFA]', changelog: 'bg-[#D946EF]' } as const;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)} className={iconBtn}>
        <Bell size={17} />{unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#D946EF] ring-2 ring-[#09090B]" />}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="pop-in absolute right-0 top-11 z-50 w-80 rounded-2xl border border-[#272333] bg-[#111114] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#272333] px-4 py-3"><h2 className="text-sm font-semibold text-white">Notifications</h2>{unread > 0 && <button type="button" onClick={() => mark(notes.map((n) => n.id))} className="inline-flex items-center gap-1 text-xs text-[#A78BFA] hover:text-white"><Check size={12} /> Mark all read</button>}</div>
          <ul className="max-h-80 divide-y divide-[#272333] overflow-y-auto">
            {notes.length === 0 && <li className="px-4 py-8 text-center text-sm text-[#71717A]">Nothing new. Announcements and updates will appear here.</li>}
            {notes.map((n) => (
              <li key={n.id}><Link to={n.to ?? '/'} onClick={() => { mark([n.id]); setOpen(false); }} className="flex gap-3 px-4 py-3 hover:bg-white/[0.04]">
                <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', read.includes(n.id) ? 'bg-zinc-600' : tone[n.kind])} />
                <span className="min-w-0"><span className={cx('block text-sm', read.includes(n.id) ? 'text-[#A1A1AA]' : 'font-medium text-white')}>{n.title}</span>{n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-[#71717A]">{n.body}</span>}<span className="mt-1 block text-[11px] uppercase tracking-wider text-[#71717A]">{n.kind} · {new Date(n.ts).toLocaleDateString()}</span></span>
              </Link></li>
            ))}
          </ul>
          <div className="space-y-2 border-t border-[#272333] px-4 py-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-[#A78BFA]">Show me</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">{(['announcement', 'maintenance', 'incident', 'changelog'] as const).map((k) => <label key={k} className="flex items-center gap-1.5 text-xs text-[#A1A1AA]"><input type="checkbox" checked={p.notifyTypes[k]} onChange={(e) => setPrefs({ notifyTypes: { ...p.notifyTypes, [k]: e.target.checked } as Prefs['notifyTypes'] })} className="accent-[#8B5CF6]" />{k}</label>)}</div></div>
        </div>
      )}
    </div>
  );
}

/* ───────── global search (Ctrl/Cmd+K or /) ───────── */
export interface Hit { id: string; cat: 'Docs' | 'Commands' | 'Features' | 'Changelog' | 'FAQ' | 'Support'; title: string; sub: string; to: string; copy?: string }
const CATS = ['All', 'Docs', 'Commands', 'Features', 'Changelog', 'FAQ', 'Support'] as const;
const RECENT_KEY = 'eclipse.recent.v1';

export function buildIndex(cmds: Overview | null): Hit[] {
  const h: Hit[] = [];
  for (const d of DOCS) { h.push({ id: `d:${d.id}`, cat: d.id === 'troubleshooting' ? 'Support' : 'Docs', title: d.title, sub: d.intro, to: `/docs#${d.id}` }); }
  for (const f of FEATURES) h.push({ id: `f:${f.id}`, cat: 'Features', title: f.title, sub: f.tagline, to: `/features#${f.id}` });
  for (const [i, [q, a]] of FAQ.entries()) h.push({ id: `q:${i}`, cat: 'FAQ', title: q, sub: a, to: '/support' });
  for (const c of CHANGELOG) h.push({ id: `c:${c.date}`, cat: 'Changelog', title: c.title, sub: c.items.join(' '), to: '/changelog' });
  for (const c of cmds?.categories ?? []) for (const g of c.groups) for (const x of g.cmds) h.push({ id: `m:${x.name}`, cat: 'Commands', title: x.name, sub: x.desc, to: `/commands?q=${encodeURIComponent(x.name.slice(1))}`, copy: `${x.name}${x.args ? ' ' + x.args : ''}` });
  return h;
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useCommands(); const [q, setQ] = useState(''), [cat, setCat] = useState<(typeof CATS)[number]>('All'), [sel, setSel] = useState(0), [recent, setRecent] = useState(() => list(RECENT_KEY));
  const input = useRef<HTMLInputElement>(null), index = useMemo(() => buildIndex(data), [data]);
  const results = useMemo(() => {
    const n = q.trim().toLowerCase(); if (!n) return [];
    const words = n.split(/\s+/);
    return index.filter((x) => (cat === 'All' || x.cat === cat) && words.every((w) => `${x.title} ${x.sub}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.title.toLowerCase().includes(n)) - Number(a.title.toLowerCase().includes(n))).slice(0, 30);
  }, [q, cat, index]);
  useEffect(() => { if (open) { setQ(''); setCat('All'); setSel(0); setRecent(list(RECENT_KEY)); setTimeout(() => input.current?.focus(), 30); } }, [open]);
  useEffect(() => setSel(0), [q, cat]);
  const go = (h: Hit) => { const r = [q.trim(), ...recent.filter((x) => x !== q.trim())].filter(Boolean).slice(0, 6); saveList(RECENT_KEY, r); onClose(); navigate(h.to); };
  if (!open) return null;
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') { if (results[sel]) go(results[sel]); else if (q.trim()) { onClose(); navigate(`/search?q=${encodeURIComponent(q.trim())}`); } }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={key}>
      <button type="button" aria-label="Close search" tabIndex={-1} onClick={onClose} className="fade-in absolute inset-0 bg-black/70" />
      <div className="pop-in relative w-full max-w-xl overflow-hidden rounded-2xl border border-[#272333] bg-[#111114] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#272333] px-4"><Search size={17} className="text-[#71717A]" aria-hidden />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search docs, commands, features, FAQ…" aria-label="Search" role="combobox" aria-expanded aria-controls="search-results" className="h-14 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[#71717A]" />
          <kbd className="rounded border border-[#272333] px-1.5 py-0.5 text-[10px] text-[#71717A]">Esc</kbd></div>
        <div className="flex gap-1.5 overflow-x-auto border-b border-[#272333] px-3 py-2">{CATS.map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cx('shrink-0 rounded-full px-3 py-1 text-xs', cat === c ? 'bg-[#8B5CF6] text-white' : 'text-[#A1A1AA] hover:bg-white/[0.06]')}>{c}</button>)}</div>
        <ul id="search-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {!q.trim() && (recent.length ? <><li className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Recent searches</li>{recent.map((r) => <li key={r}><button type="button" onClick={() => setQ(r)} className="w-full rounded-lg px-3 py-2 text-left text-sm text-[#D4D4D8] hover:bg-white/[0.06]">{r}</button></li>)}</> : <li className="px-3 py-8 text-center text-sm text-[#71717A]">Try “ban”, “anti-nuke”, “tickets” or “backup”.</li>)}
          {q.trim() && !results.length && <li className="px-3 py-8 text-center text-sm text-[#A1A1AA]">No results for “{q}”. Try fewer words, or <Link to="/support" onClick={onClose} className="text-[#A78BFA] underline">ask in support</Link>.</li>}
          {results.map((r, i) => (
            <li key={r.id} role="option" aria-selected={i === sel}><button type="button" onMouseMove={() => setSel(i)} onClick={() => go(r)} className={cx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left', i === sel ? 'bg-[#8B5CF6]/15' : '')}>
              <span className="w-[4.5rem] shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[#A78BFA]">{r.cat}</span>
              <span className="min-w-0"><span className={cx('block truncate text-sm text-white', r.cat === 'Commands' && 'font-mono')}>{r.title}</span><span className="block truncate text-xs text-[#71717A]">{r.sub}</span></span>
            </button></li>
          ))}
        </ul>
        <div className="flex items-center gap-4 border-t border-[#272333] px-4 py-2 text-[11px] text-[#71717A]"><span>↑↓ navigate</span><span>↵ open</span><span className="ml-auto">Ctrl K</span></div>
      </div>
    </div>
  );
}

export function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label="Search (Ctrl K)" className="hidden w-52 items-center gap-2 rounded-lg border border-[#272333] bg-white/[0.03] px-3 py-1.5 text-sm text-[#71717A] transition-colors hover:border-[#8B5CF6]/50 hover:text-white md:flex min-[1360px]:hidden 2xl:flex"><Search size={14} aria-hidden /> <span className="flex-1 text-left">Search…</span> <kbd className="rounded border border-[#272333] px-1.5 text-[10px]">Ctrl K</kbd></button>
  );
}
export function useSearchShortcut(onOpen: () => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); onOpen(); }
    };
    document.addEventListener('keydown', f); return () => document.removeEventListener('keydown', f);
  }, [onOpen]);
}
export const Mobile = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-1">{children}</div>;
export { Emoji, X };
