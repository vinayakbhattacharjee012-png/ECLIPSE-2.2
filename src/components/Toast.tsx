import { useEffect, useState } from 'react';

type T = { id: number; kind: 'ok' | 'err'; msg: string };
const subs = new Set<(t: T) => void>();
let seq = 0;
/** Fire-and-forget feedback from anywhere; <ToastHost/> renders it. */
export const toast = (kind: 'ok' | 'err', msg: string) => subs.forEach((f) => f({ id: ++seq, kind, msg }));

export function ToastHost() {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    const f = (t: T) => { setList((l) => [...l.slice(-3), t]); setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 5000); };
    subs.add(f); return () => { subs.delete(f); };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(92vw,22rem)] flex-col gap-2" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} role={t.kind === 'err' ? 'alert' : 'status'} className={`pointer-events-auto flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${t.kind === 'err' ? 'border-rose-500/30 bg-[#2a1118]/95 text-rose-200' : 'border-emerald-500/30 bg-[#0f2219]/95 text-emerald-200'}`}>
          <span>{t.msg}</span>
          <button aria-label="Dismiss" className="text-slate-400 hover:text-white" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}>✕</button>
        </div>
      ))}
    </div>
  );
}
