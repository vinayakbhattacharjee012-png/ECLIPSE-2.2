import { useEffect, useMemo, useState } from 'react';

export const card = 'rounded-2xl border border-[#1E2433] bg-[#121620] p-5';
const input = 'w-full rounded-lg border border-[#1E2433] bg-[#0B0D12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#6366F1]';
const btn = 'rounded-lg bg-[#6366F1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#818CF8] disabled:opacity-40';
const ghost = 'rounded-lg border border-[#1E2433] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] disabled:opacity-40';
const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const td = 'px-3 py-2.5 text-sm text-slate-200';
export interface Meta { roles: { id: string; name: string; color: string; dangerous: boolean }[]; channels: { id: string; name: string }[] }
type Api = (url: string, init?: RequestInit) => Promise<any>;
interface P { gid: string; api: Api; meta: Meta | null; onError: (e: string) => void; me: string }

const left = (end: number, now: number) => { let s = Math.max(0, Math.floor((end - now) / 1000)); const d = Math.floor(s / 86400); s %= 86400; const h = Math.floor(s / 3600); s %= 3600; const m = Math.floor(s / 60); return end <= now ? 'ending…' : `${d ? `${d}d ` : ''}${h}h ${String(m).padStart(2, '0')}m ${String(s % 60).padStart(2, '0')}s`; };
function useNow() { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t); }, []); return n; }
const RoleSelect = ({ meta, value, onChange, label, empty = 'Choose a role' }: { meta: Meta | null; value: string; onChange: (v: string) => void; label: string; empty?: string }) => (
  <select aria-label={label} className={input} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{empty}</option>{meta?.roles.filter((r) => !r.dangerous).map((r) => <option key={r.id} value={r.id}>@{r.name}</option>)}</select>);
const ChannelSelect = ({ meta, value, onChange }: { meta: Meta | null; value: string; onChange: (v: string) => void }) => (
  <select aria-label="Channel" className={input} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose a channel</option>{meta?.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>);
const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (<label className="block"><span className="mb-1 block text-xs font-medium text-slate-400">{label}</span>{children}{hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}</label>);

// ── 🎁 Giveaways ──────────────────────────────────────────────────────────────
export const TEMPLATES = [
  { emoji: '💎', title: 'Nitro Classic', reward: 'Nitro Classic (1 month)' }, { emoji: '🚀', title: 'Nitro Boost', reward: 'Discord Nitro (1 month)' },
  { emoji: '🎮', title: 'Game Key', reward: 'Steam Game Key' }, { emoji: '🏷️', title: 'Custom Role', reward: 'Custom Role of your choice' },
  { emoji: '🪙', title: 'In-Game Currency', reward: '50M In-Game Currency' }, { emoji: '🎁', title: 'Gift Card', reward: '$10 Gift Card' },
  { emoji: '💜', title: 'Server Boost', reward: '2x Server Boosts' }, { emoji: '👕', title: 'Merch', reward: 'Eclipse Merch Pack' }, { emoji: '📦', title: 'Mystery Box', reward: 'Mystery Box' },
];
export function Giveaways({ gid, api, meta, onError, me }: P) {
  const now = useNow(), [list, setList] = useState<any[] | null>(null), [pick, setPick] = useState(''), [busy, setBusy] = useState(false), [ppl, setPpl] = useState<Record<string, any[]>>({});
  const [f, setF] = useState({ reward: '', days: 1, hours: 0, channelId: '', winners: 1, imageUrl: '' });
  const load = () => api(`/api/dash/guild/${gid}/giveaways`).then((j) => setList(j.giveaways)).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); onError('');
    try { await api(`/api/dash/guild/${gid}/giveaways`, { method: 'POST', body: JSON.stringify({ ...f, imageUrl: f.imageUrl.trim() || undefined }) }); setF({ ...f, reward: '', imageUrl: '' }); setPick(''); await load(); } catch (x) { onError((x as Error).message); } finally { setBusy(false); }
  };
  const end = async (id: string, reward: string) => { if (!confirm(`End "${reward}" now and draw the winners?`)) return; try { await api(`/api/dash/guild/${gid}/giveaways/${id}/end`, { method: 'POST' }); await load(); } catch (x) { onError((x as Error).message); } };
  const view = async (id: string) => { if (ppl[id]) return setPpl(({ [id]: _, ...rest }) => rest); try { setPpl({ ...ppl, [id]: await api(`/api/dash/guild/${gid}/giveaways/${id}/participants`) }); } catch (x) { onError((x as Error).message); } };
  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="mb-3 flex items-baseline justify-between"><h2 className="font-semibold text-slate-100">✨ Giveaway Templates</h2><span className="text-xs text-slate-500">Scroll → tap one to fill the reward</span></div>
        <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]" role="listbox" aria-label="Giveaway templates">
          {TEMPLATES.map((t) => (
            <button key={t.title} role="option" aria-selected={pick === t.title} onClick={() => { setPick(t.title); setF({ ...f, reward: t.reward }); }}
              className={`w-40 shrink-0 snap-start rounded-xl border p-4 text-left transition-colors ${pick === t.title ? 'border-[#6366F1] bg-[#6366F1]/15' : 'border-[#1E2433] bg-[#0B0D12] hover:border-[#6366F1]/60'}`}>
              <div className="text-2xl">{t.emoji}</div><div className="mt-2 text-sm font-semibold text-slate-100">{t.title}</div><div className="mt-0.5 truncate text-[11px] text-slate-500">{t.reward}</div>
            </button>))}
        </div>
      </section>
      <form onSubmit={submit} className={`${card} grid gap-4 sm:grid-cols-2`}>
        <h2 className="font-semibold text-slate-100 sm:col-span-2">🎁 Create a giveaway</h2>
        <Field label="Host"><input className={`${input} opacity-70`} value={me} readOnly aria-readonly /></Field>
        <Field label="Reward"><input className={input} required maxLength={200} placeholder="e.g. Nitro Classic, 50M Galaxy Credits" value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Days (0-99)"><input className={`${input} font-mono`} type="number" required min={0} max={99} value={f.days} onChange={(e) => setF({ ...f, days: Math.trunc(Number(e.target.value)) })} /></Field>
          <Field label="Hours (0-23)"><input className={`${input} font-mono`} type="number" required min={0} max={23} value={f.hours} onChange={(e) => setF({ ...f, hours: Math.trunc(Number(e.target.value)) })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3"><Field label="Channel"><ChannelSelect meta={meta} value={f.channelId} onChange={(v) => setF({ ...f, channelId: v })} /></Field>
          <Field label="Winners"><input className={`${input} font-mono`} type="number" min={1} max={20} value={f.winners} onChange={(e) => setF({ ...f, winners: Math.trunc(Number(e.target.value)) })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Image URL (optional)" hint="A direct https:// link to a png, jpg, gif or webp."><input className={input} type="url" placeholder="https://…" value={f.imageUrl} onChange={(e) => setF({ ...f, imageUrl: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><button className={`${btn} w-full sm:w-auto`} disabled={busy || !f.channelId}>{busy ? 'Creating…' : 'Create Eclipse Giveaway'}</button></div>
      </form>
      <section className={card}>
        <h2 className="mb-3 font-semibold text-slate-100">⏳ Active giveaways</h2>
        {!list ? <p className="text-sm text-slate-500">Loading…</p> : !list.length ? <p className="text-sm text-slate-500">No active giveaways.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[560px]"><thead className="border-b border-[#1E2433]"><tr><th className={th}>Reward</th><th className={th}>Host</th><th className={th}>Time remaining</th><th className={th}>Entries</th><th className={th}>Actions</th></tr></thead>
            <tbody>{list.map((x) => (<>
              <tr key={x.id} className="border-b border-[#1E2433]/60"><td className={td}>{x.reward}</td><td className={td}>{x.host}</td><td className={`${td} font-mono`}>{x.paused ? 'paused' : left(x.end, now)}</td><td className={`${td} font-mono`}>{x.entries}</td>
                <td className={`${td} whitespace-nowrap`}><button className={ghost} onClick={() => view(x.id)}>{ppl[x.id] ? 'Hide' : 'View Participants'}</button> <button className={`${ghost} border-red-500/40 text-red-300`} onClick={() => end(x.id, x.reward)}>End Early</button></td></tr>
              {ppl[x.id] && <tr key={`${x.id}-p`}><td colSpan={5} className="px-3 pb-3 text-xs text-slate-400">{ppl[x.id].length ? ppl[x.id].map((p) => `${p.name}${p.entries > 1 ? ` ×${p.entries}` : ''}`).join(' · ') : 'No entries yet.'}</td></tr>}
            </>))}</tbody></table></div>)}
      </section>
    </div>
  );
}

// ── 📈 Leveling ───────────────────────────────────────────────────────────────
export function Leveling({ gid, api, meta, onError }: P) {
  const [data, setData] = useState<any>(null), [q, setQ] = useState(''), [sort, setSort] = useState<'xp' | 'name'>('xp'), [s, setS] = useState<any>(null), [nr, setNr] = useState({ level: 10, roleId: '' });
  const load = () => api(`/api/dash/guild/${gid}/levels`).then((j) => { setData(j); setS(j.settings); }).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);
  const rows = useMemo(() => (data?.rows ?? []).filter((r: any) => r.name.toLowerCase().includes(q.toLowerCase())).sort((a: any, b: any) => (sort === 'xp' ? b.xp - a.xp : a.name.localeCompare(b.name))), [data, q, sort]);
  const save = async (path: string, body: any) => { onError(''); try { await api(`/api/dash/guild/${gid}/levels${path}`, { method: 'PUT', body: JSON.stringify(body) }); await load(); } catch (x) { onError((x as Error).message); } };
  if (!data || !s) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <section className={`${card} lg:col-span-3`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-slate-100">🏆 Top members</h2>
          <div className="flex gap-2"><input className={`${input} w-40`} placeholder="Search…" aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className={`${input} w-28`} aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="xp">By XP</option><option value="name">By name</option></select></div></div>
        {!rows.length ? <p className="text-sm text-slate-500">Nobody has XP yet.</p> : (
          <div className="max-h-[520px] overflow-auto"><table className="w-full"><thead className="sticky top-0 bg-[#121620]"><tr><th className={th}>#</th><th className={th}>Member</th><th className={th}>Level</th><th className={th}>XP</th></tr></thead>
            <tbody>{rows.map((r: any) => <tr key={r.id} className="border-t border-[#1E2433]/60"><td className={`${td} font-mono text-slate-500`}>{r.rank}</td><td className={td}>{r.name}</td><td className={`${td} font-mono text-[#A5B4FC]`}>{r.level}</td><td className={`${td} font-mono`}>{r.xp.toLocaleString()}</td></tr>)}</tbody></table></div>)}
      </section>
      <div className="space-y-5 lg:col-span-2">
        <form className={`${card} space-y-3`} onSubmit={(e) => { e.preventDefault(); void save('', s); }}>
          <h2 className="font-semibold text-slate-100">⚙️ Level settings</h2>
          <div className="grid grid-cols-2 gap-3"><Field label="XP per message: min"><input className={`${input} font-mono`} type="number" min={0} max={1000} value={s.min} onChange={(e) => setS({ ...s, min: Math.trunc(Number(e.target.value)) })} /></Field>
            <Field label="XP per message: max"><input className={`${input} font-mono`} type="number" min={0} max={1000} value={s.max} onChange={(e) => setS({ ...s, max: Math.trunc(Number(e.target.value)) })} /></Field>
            <Field label="XP per voice minute"><input className={`${input} font-mono`} type="number" min={0} max={100} value={s.voice} onChange={(e) => setS({ ...s, voice: Math.trunc(Number(e.target.value)) })} /></Field>
            <Field label="Cooldown (seconds)"><input className={`${input} font-mono`} type="number" min={0} max={3600} value={s.cooldownSec} onChange={(e) => setS({ ...s, cooldownSec: Math.trunc(Number(e.target.value)) })} /></Field></div>
          <Field label="Level-up message" hint="Placeholders: {user} {level} {server}"><textarea className={input} rows={2} maxLength={300} value={s.msg} onChange={(e) => setS({ ...s, msg: e.target.value })} /></Field>
          <button className={btn}>Save settings</button>
        </form>
        <section className={card}>
          <h2 className="mb-3 font-semibold text-slate-100">🏷️ Level roles</h2>
          <table className="w-full"><tbody>{data.roles.map((r: any) => <tr key={r.level} className="border-b border-[#1E2433]/60"><td className={`${td} font-mono`}>Lv {r.level}</td><td className={td}>@{r.role}</td><td className="text-right"><button className={ghost} onClick={() => save('/roles', { level: r.level, roleId: null })}>Remove</button></td></tr>)}</tbody></table>
          {!data.roles.length && <p className="mb-2 text-sm text-slate-500">No level roles yet.</p>}
          <div className="mt-3 flex gap-2"><input className={`${input} w-20 font-mono`} type="number" min={1} max={1000} aria-label="Level" value={nr.level} onChange={(e) => setNr({ ...nr, level: Math.trunc(Number(e.target.value)) })} />
            <RoleSelect meta={meta} label="Role" value={nr.roleId} onChange={(v) => setNr({ ...nr, roleId: v })} /><button className={btn} disabled={!nr.roleId} onClick={() => save('/roles', nr)}>Add</button></div>
        </section>
      </div>
    </div>
  );
}

// ── ⛓️ Jail ───────────────────────────────────────────────────────────────────
export function Jail({ gid, api, onError }: P) {
  const now = useNow(), [data, setData] = useState<any>(null), [q, setQ] = useState(''), [hits, setHits] = useState<any[]>([]), [f, setF] = useState({ userId: '', reason: '', days: 0, hours: 1 }), [busy, setBusy] = useState(false);
  const load = () => api(`/api/dash/guild/${gid}/jail`).then(setData).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);
  useEffect(() => { const t = setTimeout(() => { if (q.trim().length >= 2 && !/^\\d{15,22}$/.test(q)) api(`/api/dash/guild/${gid}/members?q=${encodeURIComponent(q)}`).then(setHits).catch(() => setHits([])); }, 300); return () => clearTimeout(t); }, [q]);
  const act = async (fn: () => Promise<any>) => { setBusy(true); onError(''); try { await fn(); await load(); } catch (x) { onError((x as Error).message); } finally { setBusy(false); } };
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5">
      {!data.configured && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">The jail isn't set up yet. Run <code className="font-mono">/jail setup</code> in Discord to create the jail role and holding channel.</div>}
      <form className={`${card} grid gap-3 sm:grid-cols-2`} onSubmit={(e) => { e.preventDefault(); void act(() => api(`/api/dash/guild/${gid}/jail`, { method: 'POST', body: JSON.stringify(f) })).then(() => { setF({ ...f, userId: '', reason: '' }); setQ(''); }); }}>
        <h2 className="font-semibold text-slate-100 sm:col-span-2">⛓️ Jail a member</h2>
        <Field label="Member" hint={f.userId ? `Selected: ${f.userId}` : 'Type a name, or paste a user ID'}>
          <input className={input} list="jail-members" placeholder="Search members…" value={q} onChange={(e) => { setQ(e.target.value); const hit = hits.find((h) => `${h.name} (@${h.tag})` === e.target.value); setF({ ...f, userId: hit?.id ?? (/^\\d{15,22}$/.test(e.target.value) ? e.target.value : '') }); }} />
          <datalist id="jail-members">{hits.map((h) => <option key={h.id} value={`${h.name} (@${h.tag})`} />)}</datalist></Field>
        <Field label="Reason"><input className={input} maxLength={400} placeholder="Why are they being jailed?" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Days"><input className={`${input} font-mono`} type="number" min={0} max={365} value={f.days} onChange={(e) => setF({ ...f, days: Math.trunc(Number(e.target.value)) })} /></Field>
          <Field label="Hours"><input className={`${input} font-mono`} type="number" min={0} max={23} value={f.hours} onChange={(e) => setF({ ...f, hours: Math.trunc(Number(e.target.value)) })} /></Field></div>
        <div className="flex items-end"><button className={`${btn} w-full bg-red-500 hover:bg-red-400`} disabled={busy || !f.userId || !data.configured}>Jail member</button></div>
        <p className="text-[11px] text-slate-500 sm:col-span-2">0 days and 0 hours = until released by hand. Their roles are saved and given back when they are released.</p>
      </form>
      <section className={card}>
        <h2 className="mb-3 font-semibold text-slate-100">🔒 Currently jailed</h2>
        {!data.rows.length ? <p className="text-sm text-slate-500">Nobody is jailed.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px]"><thead className="border-b border-[#1E2433]"><tr><th className={th}>User</th><th className={th}>Reason</th><th className={th}>Moderator</th><th className={th}>Jailed until</th><th className={th}>Original roles</th><th className={th}></th></tr></thead>
            <tbody>{data.rows.map((r: any) => <tr key={r.userId} className="border-b border-[#1E2433]/60 align-top"><td className={td}>{r.user}<div className="font-mono text-[10px] text-slate-500">{r.userId}</div></td><td className={td}>{r.reason}</td><td className={td}>{r.mod}</td>
              <td className={`${td} font-mono`}>{r.releaseAt ? left(r.releaseAt, now) : 'until released'}</td><td className={`${td} text-xs text-slate-400`}>{r.roles.join(', ') || '—'}</td>
              <td className={td}><button className={ghost} disabled={busy} onClick={() => confirm(`Release ${r.user} and give their roles back?`) && act(() => api(`/api/dash/guild/${gid}/jail/${r.userId}/release`, { method: 'POST' }))}>Unjail</button></td></tr>)}</tbody></table></div>)}
      </section>
    </div>
  );
}

// ── 🛂 Quarantine: Interactive Scroll Verification ───────────────────────────
export const FLOW_CARDS = [
  { id: 'scroll', emoji: '📜', title: 'Scroll Rules & Unlock', blurb: 'Read every rules page, then Verify unlocks' },
  { id: 'emoji', emoji: '🔑', title: 'Scroll + Emoji Challenge', blurb: 'Read the rules, then press the named emoji' },
  { id: 'quiz', emoji: '🧠', title: 'Scroll + Mini Quiz', blurb: 'Read the rules, then answer one question' },
  { id: 'fast', emoji: '⚡', title: 'Fast Gate (1 page)', blurb: 'One terms card and an instant Verify' },
] as const;
const DEMO_EMOJIS = ['🍎', '🚀', '🌙', '🍀', '💎'];
const md = (t: string) => t.split(/(\*\*[^*]+\*\*)/g).map((x, k) => (x.startsWith('**') ? <b key={k} className="text-white">{x.slice(2, -2)}</b> : <span key={k}>{x}</span>));

/** A Discord-looking preview of the private rules reader, so staff see exactly what members get. */
function ScrollPreview({ flow, pages, question, server }: { flow: string; pages: string[]; question: string; server: string }) {
  const list = flow === 'fast' ? [pages.join('\n\n')] : pages, [p, setP] = useState(0), n = list.length, page = Math.min(p, n - 1), last = page === n - 1;
  useEffect(() => setP(0), [flow, n]);
  const fill = Math.round(((page + 1) / n) * 10), barTxt = `${'■'.repeat(fill)}${'□'.repeat(10 - fill)} ${page + 1}/${n}`;
  const dbtn = 'rounded-[4px] bg-[#4E5058] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50';
  return (
    <div className="rounded-xl bg-[#313338] p-4 font-sans">
      <div className="mb-1 text-[11px] text-[#949BA4]">Only you can see this · preview</div>
      <div className="rounded-[4px] border-l-4 border-[#6366F1] bg-[#2B2D31] p-3">
        <div className="font-semibold text-white">📜 {flow === 'fast' ? `${server} · Terms` : `Server Rules · Page ${page + 1}/${n}`}</div>
        <div className="mt-1 whitespace-pre-wrap text-sm text-[#DBDEE1]">{md(list[page] || '…')}</div>
        <div className="mt-2 text-xs font-semibold text-white">📖 Progress</div><div className="font-mono text-xs text-[#DBDEE1]">{barTxt}{last ? ' · ✅ every page read' : ''}</div>
        {last && flow === 'emoji' && <><div className="mt-2 text-xs font-semibold text-white">🔑 Final step</div><div className="text-sm text-[#DBDEE1]">Press the <b className="text-white">🚀</b> button below to finish.</div></>}
        {last && flow === 'quiz' && <><div className="mt-2 text-xs font-semibold text-white">🧠 Final step</div><div className="text-sm text-[#DBDEE1]">Answer one question: <b className="text-white">{question || 'Your question'}</b></div></>}
        <div className="mt-2 text-[11px] text-[#949BA4]">Eclipse Verification • {last ? 'Final step below' : 'Read every page to unlock verification'}</div>
      </div>
      {n > 1 && <div className="mt-2 flex gap-2"><button className={dbtn} disabled={page === 0} onClick={() => setP(page - 1)}>◀ Back</button><button className={dbtn} disabled>Page {page + 1}/{n}</button><button className={`${dbtn} bg-[#5865F2]`} disabled={last} onClick={() => setP(page + 1)}>Next ▶</button></div>}
      {last && <div className="mt-2 flex flex-wrap gap-2">{flow === 'emoji' ? DEMO_EMOJIS.map((e) => <span key={e} className={dbtn}>{e}</span>) : flow === 'quiz' ? <span className={`${dbtn} bg-[#5865F2]`}>📝 Answer the question</span> : <span className={`${dbtn} bg-[#248046]`}>✅ I agree, verify me</span>}</div>}
    </div>
  );
}

export function Quarantine({ gid, api, meta, onError, server }: P & { server?: string }) {
  const [f, setF] = useState<any>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/dash/guild/${gid}/quarantine`).then((j) => setF({ ...j, quarantineRole: j.quarantineRole ?? '', memberRole: j.memberRole ?? '', channelId: j.channelId ?? '' })).catch((e) => onError(e.message)); }, [gid]);
  const send = async (post: boolean) => { setBusy(true); onError(''); setMsg(''); try { await api(`/api/dash/guild/${gid}/quarantine${post ? '/post' : ''}`, { method: post ? 'POST' : 'PUT', body: JSON.stringify(f) }); setMsg(post ? '✅ Saved and posted the verification message.' : '✅ Saved.'); } catch (x) { onError((x as Error).message); } finally { setBusy(false); } };
  if (!f) return <p className="text-sm text-slate-500">Loading…</p>;
  const setPage = (k: number, v: string) => setF({ ...f, pages: f.pages.map((x: string, j: number) => (j === k ? v : x)) });
  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="mb-3 flex items-baseline justify-between gap-3"><h2 className="font-semibold text-slate-100">🧭 Verification mode</h2><span className="text-xs text-slate-500">Scroll → pick one</span></div>
        <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]" role="radiogroup" aria-label="Verification mode">
          {FLOW_CARDS.map((c) => (
            <button key={c.id} role="radio" aria-checked={f.flow === c.id} onClick={() => setF({ ...f, flow: c.id })}
              className={`w-52 shrink-0 snap-start rounded-xl border p-4 text-left transition-colors ${f.flow === c.id ? 'border-[#6366F1] bg-[#6366F1]/15' : 'border-[#1E2433] bg-[#0B0D12] hover:border-[#6366F1]/60'}`}>
              <div className="text-2xl">{c.emoji}</div><div className="mt-2 text-sm font-semibold text-slate-100">{c.title}</div><div className="mt-0.5 text-[11px] text-slate-500">{c.blurb}</div>
            </button>))}
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <form className={`${card} space-y-4`} onSubmit={(e) => { e.preventDefault(); void send(false); }}>
          <div className="flex items-center justify-between gap-4"><div><h2 className="font-semibold text-slate-100">🛂 Quarantine Scroll Gate</h2><p className="text-xs text-slate-400">New members get the quarantine role until they finish the flow.</p></div>
            <button type="button" role="switch" aria-checked={f.enabled} aria-label="Enable Quarantine Scroll Gate" onClick={() => setF({ ...f, enabled: !f.enabled })} className={`relative h-6 w-11 shrink-0 rounded-full ${f.enabled ? 'bg-emerald-500' : 'bg-white/15'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${f.enabled ? 'left-[22px]' : 'left-0.5'}`} /></button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Guild ID"><input className={`${input} font-mono opacity-70`} value={gid} readOnly aria-readonly /></Field>
            <Field label="Welcome channel" hint="Where the Start Verification card is posted"><ChannelSelect meta={meta} value={f.channelId} onChange={(v) => setF({ ...f, channelId: v })} /></Field>
            <Field label="Quarantine role" hint="Given on join, removed after verifying"><RoleSelect meta={meta} label="Quarantine role" value={f.quarantineRole} onChange={(v) => setF({ ...f, quarantineRole: v })} empty="None" /></Field>
            <Field label="Member role" hint="Given after verifying"><RoleSelect meta={meta} label="Member role" value={f.memberRole} onChange={(v) => setF({ ...f, memberRole: v })} /></Field>
          </div>
          <Field label="Card message" hint="{server} becomes your server's name. Leave empty for the default."><textarea className={input} rows={2} maxLength={1000} placeholder="Press Start Verification and read the rules to get into {server}." value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <div>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium text-slate-400">{f.flow === 'fast' ? 'Terms (all pages are joined into one card)' : `Rules pages (${f.pages.length}/10)`}</span>
              <button type="button" className={ghost} disabled={f.pages.length >= 10} onClick={() => setF({ ...f, pages: [...f.pages, ''] })}>+ Add page</button></div>
            <div className="space-y-2">{f.pages.map((pg: string, k: number) => (
              <div key={k} className="flex gap-2"><span className="w-6 pt-2 text-right font-mono text-xs text-slate-500">{k + 1}</span>
                <textarea className={input} rows={2} maxLength={1500} aria-label={`Rules page ${k + 1}`} value={pg} onChange={(e) => setPage(k, e.target.value)} />
                <button type="button" className={ghost} aria-label={`Remove page ${k + 1}`} disabled={f.pages.length <= 1} onClick={() => setF({ ...f, pages: f.pages.filter((_: string, j: number) => j !== k) })}>✕</button></div>))}</div>
            <p className="mt-1 text-[11px] text-slate-500">Use **double stars** for bold, like in Discord.</p>
          </div>
          {f.flow === 'quiz' && <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Quiz question"><input className={input} maxLength={200} placeholder="What is rule 1 about?" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></Field>
            <Field label="Accepted answer(s)" hint="Split several answers with |"><input className={input} maxLength={100} placeholder="respect|being respectful" value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} /></Field></div>}
          {msg && <p className="text-sm text-emerald-400">{msg}</p>}
          <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy}>Save</button><button type="button" className={ghost} disabled={busy || !f.enabled} onClick={() => send(true)}>Save & post verification card</button></div>
        </form>
        <section className={`${card} space-y-3`}>
          <h2 className="font-semibold text-slate-100">👀 Live Discord preview</h2>
          <p className="text-xs text-slate-400">What a member sees after pressing <b>Start Verification</b>. Use Back / Next to scroll through it.</p>
          <ScrollPreview flow={f.flow} pages={f.pages.filter((x: string) => x.trim()).length ? f.pages.filter((x: string) => x.trim()) : ['…']} question={f.question} server={server ?? 'Your server'} />
        </section>
      </div>
    </div>
  );
}
