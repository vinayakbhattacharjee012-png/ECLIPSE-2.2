import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { btn } from './AdminPanels';

/** Shared confirmation dialog: focus moves into it, Escape cancels, and the dangerous choice is never the default. */
export function Confirm({ title, children, confirm, danger, busy, onCancel, onConfirm }: { title: string; children: ReactNode; confirm: string; danger?: boolean; busy?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [busy]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onMouseDown={() => !busy && onCancel()}>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-md space-y-4 rounded-xl border border-white/[0.075] bg-[#15151f] p-6" onMouseDown={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <div className="text-sm text-slate-300">{children}</div>
        <div className="flex justify-end gap-2">
          <button ref={ref} className={btn} disabled={busy} onClick={onCancel}>Cancel</button>
          <button className={`${btn} ${danger ? 'border-rose-500/50 text-rose-300' : 'border-violet-400/50 text-violet-200'}`} disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirm}</button>
        </div>
      </div>
    </div>
  );
}
