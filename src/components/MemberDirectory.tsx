import { useEffect, useState } from 'react';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const LEVEL: Record<string, string> = { low: 'text-emerald-300', medium: 'text-amber-300', high: 'text-orange-300', critical: 'text-rose-300' };
const when = (t: number | null) => (t ? new Date(t).toLocaleDateString() : '—');

/** Member directory: search and page through members. Case counts and risk come from recorded data; members are the ones the bot has loaded. */
export default function MemberDirectory({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const [q, setQ] = useState(''), [term, setTerm] = useState(''), [page, setPage] = useState(1), [data, setData] = useState<any>(null), [denied, setDenied] = useState('');
  useEffect(() => { setData(null); setDenied(''); api(`/api/dash/guild/${gid}/directory?q=${encodeURIComponent(term)}&page=${page}`).then(setData).catch((e) => { setDenied(e.message); onError(e.message); }); }, [gid, term, page]);
  const search = (e: React.FormEvent) => { e.preventDefault(); setPage(1); setTerm(q.trim()); };
  if (denied) return <div className="space-y-6"><Head t="Member Directory" s="Search and review members." /><Notice kind="err">{denied}</Notice></div>;
  return (
    <div className="space-y-6">
      <Head t="Member Directory" s="Search members. Case counts and risk come from recorded moderation data." />
      <form onSubmit={search} className="flex gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={64} aria-label="Search members" placeholder="Name, username or user ID" className="w-full max-w-sm rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" /><button className={btn}>Search</button></form>
      {!data ? <Skeleton /> : <>
        {data.cached && <Notice kind="err">The bot has loaded {data.total} of {data.cached} members, so the rest are not listed.</Notice>}
        <section aria-label="Members" className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Member</th><th className="px-4 py-2">Joined</th><th className="px-4 py-2">Cases</th><th className="px-4 py-2">Last case</th><th className="px-4 py-2">Staff tier</th><th className="px-4 py-2">Risk</th></tr></thead>
          <tbody className="divide-y divide-white/5">{data.rows.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-slate-500">{term ? 'No members match that search.' : 'No members loaded yet.'}</td></tr>}
            {data.rows.map((r: any) => <tr key={r.id}><td className="px-4 py-2 text-white">{r.name ?? r.tag}<div className="text-xs text-slate-500">{r.tag} · {r.id}</div></td><td className="px-4 py-2 text-slate-300">{when(r.joined)}</td><td className="px-4 py-2 text-slate-300">{r.cases}</td><td className="px-4 py-2 text-slate-300">{when(r.lastCase)}</td><td className="px-4 py-2 text-slate-300">{r.tier}</td><td className={`px-4 py-2 font-semibold ${LEVEL[r.risk.level]}`}>{r.risk.score} · {r.risk.level}</td></tr>)}</tbody></table></section>
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm text-slate-400"><button className={btn} disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button><span>Page {data.page} of {data.pages} · {data.total} members</span><button className={btn} disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>Next</button></nav>
      </>}
    </div>
  );
}
