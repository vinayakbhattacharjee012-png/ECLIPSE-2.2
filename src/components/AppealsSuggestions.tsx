import { useEffect, useState } from 'react';

type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; onError: (msg: string) => void; view: 'appeals' | 'suggestions' };
const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';
const pill: Record<string, string> = { open: 'text-amber-300', considering: 'text-sky-300', approved: 'text-emerald-400', denied: 'text-rose-400' };

/** Read-only queues. Decisions are made in Discord (appeal and suggestion buttons), so each change is recorded where staff work. */
export default function AppealsSuggestions({ gid, api, onError, view }: Props) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { setD(null); api(`/api/dash/guild/${gid}/${view}`).then(setD).catch((e) => onError(e.message)); }, [gid, view]);
  if (!d) return <div className={card}><p className="text-sm text-slate-400">Loading…</p></div>;

  const isAppeals = view === 'appeals';
  return (
    <div className="space-y-6">
      <header>
        <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">{isAppeals ? 'Moderation / Appeals' : 'Community / Suggestions'}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">{isAppeals ? 'Appeals' : 'Suggestions'}</h2>
        <p className="mt-1 text-sm text-slate-400">{isAppeals ? 'Members asking for a moderation action to be reviewed.' : 'Member ideas and their votes. Anonymous suggestions never show who sent them.'}</p>
      </header>

      {!d.configured && <p className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-slate-300">{isAppeals ? <>Appeals are not set up yet. Run <code className="text-violet-300">/appeal setup</code> in Discord.</> : <>Suggestions are not set up yet. Run <code className="text-violet-300">/suggest setup</code> in Discord.</>}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Object.entries(d.counts as Record<string, number>).map(([k, n]) => (
          <div key={k} className="rounded-xl border border-white/[0.07] p-4"><div className="text-xs capitalize text-slate-500">{k}</div><div className={`mt-2 text-2xl font-semibold ${pill[k] ?? 'text-white'}`}>{n}</div></div>
        ))}
      </div>

      <section className={card}>
        {!d.items.length ? <p className="text-sm text-slate-400">Nothing here yet.</p> : (
          <ul className="divide-y divide-white/[0.06]">
            {d.items.map((x: any) => (
              <li key={`${view}-${x.n}`} className="py-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-white">#{x.n}{isAppeals ? ` · ${x.type} appeal by ${x.user ?? x.userId}` : x.author ? ` · from ${x.author}` : ' · anonymous'}</span>
                  <span className={`text-xs font-semibold capitalize ${pill[x.status] ?? ''}`}>{x.status}</span>
                </div>
                <p className="mt-1.5 text-slate-300">{isAppeals ? x.reason : x.text}</p>
                <div className="mt-1.5 text-xs text-slate-500">
                  {new Date(x.ts).toLocaleDateString()}
                  {isAppeals ? (x.by ? ` · decided by ${x.by}` : '') : <> · {x.up} up · {x.down} down{x.by ? ` · decided by ${x.by}` : ''}</>}
                  {x.note || x.reason ? <> · “{x.note ?? x.reason}”</> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
