import { useEffect, useState } from 'react';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Card = { id: string; title: string; value: string; detail: string; tone: 'ok' | 'warn' | 'idle'; tab?: string };
const TONE: Record<Card['tone'], string> = { ok: 'text-emerald-300', warn: 'text-amber-300', idle: 'text-slate-400' };

/** Command OS: what needs attention on this server. Every number comes from recorded data; each card opens the page that handles it. */
export default function CommandOS({ gid, api, onError, onOpen }: { gid: string; api: Api; onError: (m: string) => void; onOpen: (tab: string) => void }) {
  const [cards, setCards] = useState<Card[] | null>(null), [denied, setDenied] = useState('');
  const load = () => api(`/api/dash/guild/${gid}/command-os`).then((r) => setCards(r.cards)).catch((e) => { setDenied(e.message); onError(e.message); });
  useEffect(() => { setCards(null); setDenied(''); load(); }, [gid]);
  if (denied) return <div className="space-y-6"><Head t="Command OS" s="What needs attention." /><Notice kind="err">{denied}</Notice></div>;
  if (!cards) return <div className="space-y-6"><Head t="Command OS" s="What needs attention." /><Skeleton /></div>;
  return (
    <div className="space-y-6">
      <Head t="Command OS" s="What needs attention on this server. Numbers come from recorded data; nothing is estimated." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <section key={c.id} aria-label={c.title} className={`${box} flex flex-col gap-2 p-5`}>
            <div className="text-xs uppercase tracking-wide text-slate-500">{c.title}</div>
            <div className={`text-2xl font-semibold ${TONE[c.tone]}`}>{c.value}</div>
            <div className="text-sm text-slate-400">{c.detail}</div>
            {c.tab && <button className={`${btn} mt-auto self-start`} onClick={() => onOpen(c.tab!)}>Open</button>}
          </section>
        ))}
      </div>
    </div>
  );
}
