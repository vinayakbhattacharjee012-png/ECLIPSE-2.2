import { useEffect, useMemo, useRef, useState } from 'react';

export type PItem = { id: string; label: string; hint: string; run: () => void };

/** Ctrl/⌘+K command palette: jump to any page or run a shell action. */
export function Palette({ items, open, onClose }: { items: PItem[]; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState(''), [i, setI] = useState(0), ref = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => { const k = q.trim().toLowerCase(); return k ? items.filter((x) => `${x.label} ${x.hint}`.toLowerCase().includes(k)) : items; }, [q, items]);
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => ref.current?.focus(), 0); } }, [open]);
  useEffect(() => setI(0), [q]);
  if (!open) return null;
  const go = (x?: PItem) => { if (x) { onClose(); x.run(); } };
  return (
    <div className="fixed inset-0 z-50 grid place-items-start justify-center bg-black/60 px-4 pt-[15vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-[#0f1220] shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a page or run an action…" aria-label="Command search"
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(hits.length - 1, n + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(0, n - 1)); } else if (e.key === 'Enter') go(hits[i]); else if (e.key === 'Escape') onClose(); }}
          className="w-full border-b border-white/10 bg-transparent px-4 py-3.5 text-sm text-white outline-none placeholder:text-slate-500" />
        <ul role="listbox" className="max-h-80 overflow-y-auto p-2">
          {hits.length ? hits.map((x, n) => (
            <li key={x.id} role="option" aria-selected={n === i}>
              <button onMouseEnter={() => setI(n)} onClick={() => go(x)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${n === i ? 'bg-[#8B5CF6]/20 text-white' : 'text-slate-300'}`}><span>{x.label}</span><span className="text-xs text-slate-500">{x.hint}</span></button>
            </li>
          )) : <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
