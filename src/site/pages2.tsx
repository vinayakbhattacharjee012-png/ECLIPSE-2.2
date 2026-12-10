import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, ChevronUp, Send, Sparkles } from 'lucide-react';
import { api, ApiError } from './api';
import { CHANGELOG } from './changelog';
import { DOCS, FEATURES } from './data';
import { Link } from './router';
import { toast } from '../components/Toast';
import {
  AddToDiscord, btnGhost, btnPrimary, CommandRow, Container, CTASection, cx, ErrorState, LoadingSkeleton, PageHeader, Reveal, SectionHead, StatusIndicator,
  useAsync, useCommands, useSiteInfo,
} from './ui';

/* ───────── feature detail pages (Moderation, AutoMod, Leveling, Tickets) ───────── */
const DETAIL: Record<string, { feature: string; roots: string[]; doc: string }> = {
  moderation: { feature: 'moderation', roots: ['mod', 'jail', 'appeal', 'modcenter'], doc: 'moderation' },
  automod: { feature: 'automod', roots: ['automod', 'antiscam', 'honeypot'], doc: 'moderation' },
  leveling: { feature: 'leveling', roots: ['level'], doc: 'leveling' },
  tickets: { feature: 'tickets', roots: ['ticket'], doc: 'tickets' },
  antinuke: { feature: 'antinuke', roots: ['antinuke', 'backup'], doc: 'security' },
  antiraid: { feature: 'antiraid', roots: ['antiraid', 'joingate', 'webhookguard', 'botguard'], doc: 'security' },
  verification: { feature: 'verification', roots: ['verify', 'joingate', 'onboard'], doc: 'configuration' },
  giveaways: { feature: 'giveaways', roots: ['giveaway'], doc: 'getting-started' },
  polls: { feature: 'polls', roots: ['poll', 'suggest', 'starboard'], doc: 'getting-started' },
  logging: { feature: 'logging', roots: ['logs'], doc: 'configuration' },
  invites: { feature: 'invites', roots: ['invitelog', 'invites', 'invite-leaderboard'], doc: 'configuration' },
};

export function FeatureDetail({ id }: { id: keyof typeof DETAIL }) {
  const d = DETAIL[id], f = FEATURES.find((x) => x.id === d.feature)!, doc = DOCS.find((x) => x.id === d.doc)!, { data, error, loading, retry } = useCommands(), Icon = f.icon;
  const groups = useMemo(() => (data?.categories.flatMap((c) => c.groups) ?? []).filter((g) => d.roots.includes(g.root)), [data, d.roots]);
  return (
    <>
      <PageHeader eyebrow={f.title} title={f.tagline} text={f.body}><AddToDiscord /><Link to={`/docs#${doc.id}`} className={btnGhost}>Setup guide</Link></PageHeader>
      <Container className="space-y-20 py-16">
        <section className="grid gap-4 md:grid-cols-2">
          {f.points.map((p, i) => <Reveal key={p} delay={i * 70}><div className="flex h-full items-start gap-4 rounded-2xl border border-[#272333] bg-[#17171D] p-5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#8B5CF6]/12 text-[#A78BFA]"><Icon size={18} aria-hidden /></span><p className="pt-1.5 text-sm text-[#D4D4D8]">{p}</p></div></Reveal>)}
        </section>
        <section>
          <SectionHead eyebrow="Set it up" title={doc.title} text={doc.intro} />
          <ol className="mx-auto max-w-3xl space-y-3">{doc.steps.map((s, i) => <Reveal key={s} delay={i * 50}><li className="flex gap-4 rounded-xl border border-[#272333] bg-[#17171D] p-4 text-sm leading-relaxed text-[#D4D4D8]"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#8B5CF6]/20 text-xs font-bold text-[#C4B5FD]">{i + 1}</span><span>{s}</span></li></Reveal>)}</ol>
        </section>
        <section>
          <SectionHead eyebrow="Command reference" title="Every command, from the live registry" />
          {loading ? <LoadingSkeleton rows={4} /> : error || !data ? <ErrorState onRetry={retry} text="The command list could not be loaded." /> : (
            <div className="space-y-4">{groups.map((g) => (
              <details key={g.root} className="group rounded-xl border border-[#272333] bg-[#111114] open:bg-[#17171D]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden"><span><code className="font-mono text-sm font-semibold text-[#A78BFA]">/{g.root}</code> <span className="text-sm text-[#A1A1AA]">{g.desc}</span></span><span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-[#A1A1AA]">{g.cmds.length}</span></summary>
                <ul className="divide-y divide-[#272333] border-t border-[#272333]">{g.cmds.map((c) => <CommandRow key={c.name} c={c} />)}</ul>
              </details>))}</div>)}
        </section>
      </Container>
      <CTASection />
    </>
  );
}

/* ───────── changelog ───────── */
export function Changelog() {
  return (
    <>
      <PageHeader eyebrow="Changelog" title="What’s new in ECLIPSE." text="Summarised from the project’s real commit history, newest first." />
      <Container className="max-w-3xl py-14">
        <ol className="relative space-y-10 border-l border-[#272333] pl-8">
          {CHANGELOG.map((c) => (
            <Reveal key={c.date}><li className="relative">
              <span aria-hidden className="absolute -left-[2.45rem] top-1.5 h-3 w-3 rounded-full border-2 border-[#8B5CF6] bg-[#09090B]" />
              <time dateTime={c.date} className="text-xs font-semibold uppercase tracking-[.18em] text-[#A78BFA]">{new Date(c.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</time>
              <h2 className="mt-1 font-display text-xl font-semibold text-white">{c.title}</h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[#A1A1AA]">{c.items.map((i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D946EF]" />{i}</li>)}</ul>
            </li></Reveal>
          ))}
        </ol>
      </Container>
    </>
  );
}

/* ───────── community hub ───────── */
interface Ann { id: string; kind: 'announcement' | 'maintenance' | 'incident'; title: string; body: string; ts: number; resolvedAt?: number }
interface Req { id: string; title: string; body: string; ts: number; votes: number }
interface RM { id: string; title: string; body: string; status: 'planned' | 'developing' | 'testing' | 'released'; ts: number }
interface Me { configured: boolean; user: { id: string; name: string } | null; csrf: string | null }

export const ROAD_COLS: [RM['status'], string][] = [['planned', 'Planned'], ['developing', 'In development'], ['testing', 'In testing'], ['released', 'Released']];

export function Community() {
  const { data: info } = useSiteInfo(), c = useAsync((s) => api<{ requests: Req[]; roadmap: RM[] }>('/api/public/community', { signal: s })), a = useAsync((s) => api<{ items: Ann[] }>('/api/public/announcements', { signal: s }));
  const me = useAsync((s) => api<Me>('/api/dash/me', { signal: s, ttlMs: 5000 }).catch(() => ({ configured: false, user: null, csrf: null }) as Me));
  const [voted, setVoted] = useState<Set<string>>(new Set()), [busy, setBusy] = useState<string | null>(null), [reqs, setReqs] = useState<Req[] | null>(null);
  useEffect(() => { if (c.data) setReqs(c.data.requests); }, [c.data]);
  useEffect(() => { if (!me.data?.user) return; const ctl = new AbortController(); api<{ voted: string[] }>('/api/dash/community/mine', { signal: ctl.signal }).then((d) => setVoted(new Set(d.voted))).catch(() => {}); return () => ctl.abort(); }, [me.data?.user]);
  const hdr = useMemo(() => ({ 'x-eclipse-dash': '1', 'x-eclipse-csrf': me.data?.csrf ?? '' }), [me.data?.csrf]);
  const vote = useCallback(async (id: string) => {
    setBusy(id);
    try { const r = await api<{ voted: boolean; votes: number }>('/api/dash/community/vote', { method: 'POST', body: { id }, headers: hdr }); setReqs((l) => l?.map((x) => (x.id === id ? { ...x, votes: r.votes } : x)).sort((p, q) => q.votes - p.votes) ?? l); setVoted((s) => { const n = new Set(s); r.voted ? n.add(id) : n.delete(id); return n; }); }
    catch (e) { toast('err', (e as Error).message); } finally { setBusy(null); }
  }, [hdr]);
  const [title, setTitle] = useState(''), [body, setBody] = useState(''), [sending, setSending] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSending(true);
    try { await api('/api/dash/community/requests', { method: 'POST', body: { title, body }, headers: hdr }); toast('ok', 'Request submitted. Thank you!'); setTitle(''); setBody(''); c.retry(); }
    catch (er) { toast('err', (er as Error).message); } finally { setSending(false); }
  };
  const active = (a.data?.items ?? []).filter((x) => !x.resolvedAt && x.kind !== 'announcement');
  return (
    <>
      <PageHeader eyebrow="Community" title="Shape what ECLIPSE becomes." text="Announcements, the public roadmap and feature voting. Everything here is real: submitted and voted on by people who signed in with Discord.">
        <Link to="/support" className={btnGhost}>Join the support server</Link>
      </PageHeader>
      <Container className="space-y-20 py-16">
        {active.length > 0 && <div className="space-y-3">{active.map((x) => <div key={x.id} role="status" className={cx('rounded-xl border px-5 py-4 text-sm', x.kind === 'incident' ? 'border-rose-500/30 bg-rose-500/[0.07] text-rose-200' : 'border-amber-500/30 bg-amber-500/[0.07] text-amber-200')}><strong className="capitalize">{x.kind}: {x.title}</strong>{x.body && <p className="mt-1 opacity-90">{x.body}</p>}</div>)}</div>}
        <section>
          <SectionHead eyebrow="Announcements" title="Latest news" />
          {a.loading ? <LoadingSkeleton rows={2} /> : a.error ? <ErrorState onRetry={a.retry} text="Announcements could not be loaded." /> : (a.data?.items.filter((x) => x.kind === 'announcement').length ? (
            <ul className="mx-auto max-w-3xl space-y-3">{a.data.items.filter((x) => x.kind === 'announcement').map((x) => <li key={x.id} className="rounded-2xl border border-[#272333] bg-[#17171D] p-5"><time className="text-xs uppercase tracking-wider text-[#A78BFA]">{new Date(x.ts).toLocaleDateString()}</time><h3 className="mt-1 font-display text-lg font-semibold text-white">{x.title}</h3><p className="mt-1 text-sm text-[#A1A1AA]">{x.body}</p></li>)}</ul>
          ) : <p className="mx-auto max-w-md rounded-2xl border border-dashed border-[#272333] p-8 text-center text-sm text-[#71717A]">No announcements yet. Release notes are on the <Link to="/changelog" className="text-[#A78BFA] underline">changelog</Link>.</p>)}
        </section>
        <section>
          <SectionHead eyebrow="Roadmap" title="Where we’re heading" text="Only items the maintainers have chosen to publish." />
          {c.loading ? <LoadingSkeleton rows={2} /> : c.error ? <ErrorState onRetry={c.retry} text="The roadmap could not be loaded." /> : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{ROAD_COLS.map(([k, label]) => { const items = c.data?.roadmap.filter((r) => r.status === k) ?? []; return (
              <div key={k} className="rounded-2xl border border-[#272333] bg-[#111114] p-4"><h3 className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">{label}<span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[#A1A1AA]">{items.length}</span></h3>
                <ul className="space-y-2">{items.map((r) => <li key={r.id} className="rounded-xl border border-[#272333] bg-[#17171D] p-3"><p className="text-sm font-medium text-white">{r.title}</p>{r.body && <p className="mt-1 text-xs text-[#A1A1AA]">{r.body}</p>}</li>)}{!items.length && <li className="py-4 text-center text-xs text-[#71717A]">Nothing here yet</li>}</ul></div>); })}</div>)}
        </section>
        <section>
          <SectionHead eyebrow="Feature requests" title="Vote on what’s next" text="Sign in with Discord to submit or vote. One vote per person per request." />
          <div className="mx-auto max-w-3xl space-y-4">
            {me.data && !me.data.user && <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/[0.07] p-4 text-sm text-[#D4D4D8]">{me.data.configured || info?.dashboardConfigured ? <>You need to sign in to vote. <a href="/api/dash/login" className="font-medium text-[#A78BFA] underline">Sign in with Discord</a></> : 'Sign-in is not configured on this deployment, so voting is unavailable.'}</div>}
            {me.data?.user && (
              <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#272333] bg-[#17171D] p-5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#A78BFA]" htmlFor="rt">Suggest a feature</label>
                <input id="rt" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required minLength={4} placeholder="Short title" className="w-full rounded-xl border border-[#272333] bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-[#71717A]" />
                <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} aria-label="Details" placeholder="Why would it help? (optional)" className="w-full rounded-xl border border-[#272333] bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-[#71717A]" />
                <button type="submit" disabled={sending || title.trim().length < 4} className={cx(btnPrimary, 'disabled:opacity-50')}>{sending ? 'Sending…' : 'Submit request'}</button>
              </form>)}
            {c.loading ? <LoadingSkeleton rows={3} /> : c.error ? <ErrorState onRetry={c.retry} text="Requests could not be loaded." /> : !reqs?.length ? <p className="rounded-2xl border border-dashed border-[#272333] p-8 text-center text-sm text-[#71717A]">No requests yet. Be the first to suggest something.</p> : (
              <ul className="space-y-2">{reqs.map((r) => (
                <li key={r.id} className="flex items-start gap-4 rounded-2xl border border-[#272333] bg-[#17171D] p-4">
                  <button type="button" disabled={!me.data?.user || busy === r.id} onClick={() => vote(r.id)} aria-pressed={voted.has(r.id)} aria-label={`${voted.has(r.id) ? 'Remove vote from' : 'Vote for'} ${r.title}`} title={me.data?.user ? '' : 'Sign in to vote'} className={cx('flex w-14 shrink-0 flex-col items-center rounded-xl border py-2 text-sm transition-colors disabled:cursor-not-allowed', voted.has(r.id) ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-white' : 'border-[#272333] text-[#A1A1AA] enabled:hover:border-[#8B5CF6]/60')}><ChevronUp size={16} aria-hidden /><span className="font-semibold">{r.votes}</span></button>
                  <div className="min-w-0"><h3 className="font-medium text-white">{r.title}</h3>{r.body && <p className="mt-1 text-sm text-[#A1A1AA]">{r.body}</p>}</div>
                </li>))}</ul>)}
          </div>
        </section>
        <section className="mx-auto max-w-3xl rounded-2xl border border-[#272333] bg-[#111114] p-8">
          <h2 className="font-display text-2xl font-bold text-white">Community guidelines</h2>
          <ul className="mt-4 space-y-2 text-sm leading-relaxed text-[#A1A1AA]">{['Be respectful. No harassment, hate or personal attacks.', 'Keep requests specific and on topic: one idea per request.', 'Search before posting. Vote on an existing request instead of duplicating it.', 'Never share tokens, passwords or private server data. Staff will never ask for them.', 'Follow Discord’s Terms of Service and Community Guidelines.'].map((g) => <li key={g} className="flex gap-3"><Check size={15} className="mt-0.5 shrink-0 text-[#A78BFA]" aria-hidden />{g}</li>)}</ul>
        </section>
      </Container>
    </>
  );
}

/* ───────── assistant ───────── */
interface Msg { role: 'user' | 'assistant'; text: string; err?: boolean }
const SUGGEST = ['How do I set up anti-nuke?', 'What does /antiraid panic do?', 'How do I create a ticket panel?', 'My bot can’t ban someone. Why?'];

export function Assistant() {
  const [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(''), [busy, setBusy] = useState(false), end = useRef<HTMLDivElement>(null), ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs, busy]);
  const ask = async (q: string) => {
    q = q.trim(); if (!q || busy) return;
    const history = msgs.filter((m) => !m.err); setMsgs((m) => [...m, { role: 'user', text: q }]); setText(''); setBusy(true);
    ctl.current = new AbortController();
    try { const r = await api<{ reply: string }>('/api/public/assistant', { method: 'POST', body: { message: q, history }, signal: ctl.current.signal, timeoutMs: 40_000 }); setMsgs((m) => [...m, { role: 'assistant', text: r.reply }]); }
    catch (e) { if ((e as Error).name !== 'AbortError') setMsgs((m) => [...m, { role: 'assistant', err: true, text: e instanceof ApiError && e.kind === 'http' ? e.message : 'I could not reach the assistant. Check your connection and try again.' }]); }
    finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader eyebrow="Assistant" title="Ask ECLIPSE." text="Get help with setup, commands and security settings. It can explain and recommend, but it can’t run commands or change anything in your server." />
      <Container className="max-w-3xl py-10">
        <div className="flex min-h-[26rem] flex-col rounded-2xl border border-[#272333] bg-[#111114]">
          <div className="flex-1 space-y-4 p-5" aria-live="polite">
            {!msgs.length && <div className="py-6 text-center"><Sparkles className="mx-auto mb-3 text-[#A78BFA]" aria-hidden /><p className="text-sm text-[#A1A1AA]">Try one of these:</p><div className="mt-4 flex flex-wrap justify-center gap-2">{SUGGEST.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-[#272333] px-3.5 py-1.5 text-xs text-[#D4D4D8] transition-colors hover:border-[#8B5CF6]/60 hover:bg-white/[0.04]">{s}</button>)}</div></div>}
            {msgs.map((m, i) => <div key={i} className={cx('fade-in flex', m.role === 'user' ? 'justify-end' : 'justify-start')}><div className={cx('max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed', m.role === 'user' ? 'bg-[#8B5CF6] text-white' : m.err ? 'border border-rose-500/30 bg-rose-500/[0.07] text-rose-200' : 'border border-[#272333] bg-[#17171D] text-[#D4D4D8]')}>{m.text}</div></div>)}
            {busy && <div className="flex gap-1 px-2" role="status" aria-label="Thinking">{[0, 1, 2].map((i) => <span key={i} style={{ animationDelay: `${i * 150}ms` }} className="h-2 w-2 animate-bounce rounded-full bg-[#8B5CF6]" />)}</div>}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="flex gap-2 border-t border-[#272333] p-3">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={800} aria-label="Your question" placeholder="Ask about setup, commands or security…" className="min-w-0 flex-1 rounded-xl border border-[#272333] bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-[#71717A]" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className={cx(btnPrimary, '!px-4 disabled:opacity-50')}><Send size={16} /></button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs leading-relaxed text-[#71717A]">Answers can be wrong. Check the <Link to="/docs" className="text-[#A78BFA] underline">documentation</Link> for anything important. Never share bot tokens or passwords here.</p>
      </Container>
    </>
  );
}

/* ───────── status (real health + sampled history) ───────── */
interface Hist { since: number | null; samples: number; intervalMin: number; uptimePct: number | null; incidents: { start: number; end: number; kind: 'bot' | 'service' }[]; points: { t: number; bot: number; guilds: number | null; ping: number | null }[] }
interface Health { botState: string; uptimeSec: number; guilds: number | null; pingMs: number | null; storage: string; dbConnected: boolean }
const fmtUp = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const fmtDur = (ms: number) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

function UptimeBars({ points }: { points: Hist['points'] }) {
  return (
    <div className="flex h-14 items-end gap-[2px]" role="img" aria-label="Bot availability over the selected period">
      {points.map((p, i) => <div key={p.t} title={`${new Date(p.t).toLocaleString()} · ${Math.round(p.bot * 100)}% up`} style={{ animationDelay: `${Math.min(i, 60) * 8}ms`, height: '100%' }} className={cx('bar-grow min-w-[3px] flex-1 rounded-sm', p.bot >= 0.99 ? 'bg-emerald-400/80' : p.bot > 0 ? 'bg-amber-400/80' : 'bg-rose-400/80')} />)}
    </div>
  );
}
function Spark({ points, pick, label }: { points: Hist['points']; pick: (p: Hist['points'][number]) => number | null; label: string }) {
  const v = points.map((p) => ({ t: p.t, y: pick(p) })).filter((p): p is { t: number; y: number } => p.y != null);
  if (v.length < 2) return <p className="text-xs text-[#71717A]">Not enough samples yet.</p>;
  const lo = Math.min(...v.map((p) => p.y)), hi = Math.max(...v.map((p) => p.y)), W = 300, H = 56, x = (i: number) => (i / (v.length - 1)) * W, y = (n: number) => H - 4 - (hi === lo ? 0.5 : (n - lo) / (hi - lo)) * (H - 8);
  const d = v.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" role="img" aria-label={`${label}: from ${lo} to ${hi}`} preserveAspectRatio="none"><path d={`${d} L${W} ${H} L0 ${H} Z`} fill="rgba(139,92,246,.15)" /><path d={d} pathLength={1} fill="none" stroke="#A78BFA" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="draw-line" /></svg>;
}

export function Status() {
  const [days, setDays] = useState<1 | 7>(1);
  const h = useAsync(async (signal) => { const t0 = performance.now(); const d = await api<Health>('/api/health', { signal, ttlMs: 0, retries: 1 }); return { d, ms: Math.round(performance.now() - t0), at: Date.now() }; });
  const hist = useAsync((s) => api<Hist>(`/api/public/history?days=${days}`, { signal: s, ttlMs: 20_000 }), [days]);
  const ann = useAsync((s) => api<{ items: Ann[] }>('/api/public/announcements', { signal: s }));
  const { data: info } = useSiteInfo(), refetch = h.retry;
  useEffect(() => { const id = setInterval(() => { if (!document.hidden) refetch(); }, 30_000); return () => clearInterval(id); }, [refetch]);
  const d = h.data?.d;
  const bot: ['ok' | 'warn' | 'bad' | 'unknown', string] = !d ? ['unknown', 'Unknown'] : d.botState === 'ready' ? ['ok', 'Operational'] : d.botState === 'connecting' ? ['warn', 'Connecting'] : d.botState === 'awaiting_token' ? ['warn', 'Awaiting setup'] : ['bad', d.botState === 'stopped' ? 'Stopped' : 'Error'];
  const rows = [
    { name: 'Discord bot', tone: bot[0], label: bot[1], detail: d ? (d.botState === 'ready' ? `Gateway ping ${d.pingMs ?? '—'} ms · ${d.guilds ?? 0} servers` : 'Not connected to Discord.') : '' },
    { name: 'API', tone: h.error ? 'bad' as const : d ? 'ok' as const : 'unknown' as const, label: h.error ? 'Unreachable' : d ? 'Operational' : 'Checking', detail: h.data ? `Responded in ${h.data.ms} ms` : '' },
    { name: 'Dashboard', tone: !info ? 'unknown' as const : info.dashboardConfigured ? 'ok' as const : 'warn' as const, label: !info ? 'Checking' : info.dashboardConfigured ? 'Login configured' : 'Login not configured', detail: 'Reports whether Discord OAuth2 is set up, not a live login test.' },
    { name: 'Database', tone: !d ? 'unknown' as const : d.dbConnected ? 'ok' as const : 'warn' as const, label: !d ? 'Checking' : d.dbConnected ? 'Connected' : 'Not connected', detail: d ? `Storage backend: ${d.storage}` : '' },
    { name: 'Background services', tone: !d ? 'unknown' as const : d.botState === 'ready' ? 'ok' as const : 'warn' as const, label: !d ? 'Checking' : d.botState === 'ready' ? 'Running' : 'Waiting for bot', detail: 'Scheduled jobs, protection modules and cleanup run inside the bot process.' },
  ];
  const worst = rows.some((r) => r.tone === 'bad') ? 'bad' : rows.some((r) => r.tone === 'warn') ? 'warn' : rows.every((r) => r.tone === 'ok') ? 'ok' : 'unknown';
  const live = (ann.data?.items ?? []).filter((x) => x.kind !== 'announcement');
  return (
    <>
      <PageHeader eyebrow="Status" title="Service status." text="Live readings from this deployment, refreshed every 30 seconds, plus availability sampled every 5 minutes. Nothing here is estimated." />
      <Container className="max-w-3xl space-y-8 py-12">
        {h.error && !d ? <ErrorState title="Status unavailable" text="The health endpoint did not respond. The service may be down or restarting." onRetry={h.retry} /> : h.loading && !d ? <LoadingSkeleton rows={5} /> : (
          <>
            <div className="flex items-center justify-between rounded-2xl border border-[#272333] bg-[#17171D] px-6 py-5"><StatusIndicator tone={worst} label={worst === 'ok' ? 'All systems operational' : worst === 'bad' ? 'Service disruption' : worst === 'warn' ? 'Partial or pending' : 'Checking'} /><span className="text-xs text-[#71717A]">Checked {h.data ? new Date(h.data.at).toLocaleTimeString() : '—'}</span></div>
            <ul className="divide-y divide-[#272333] overflow-hidden rounded-2xl border border-[#272333] bg-[#111114]">{rows.map((r) => <li key={r.name} className="flex flex-wrap items-center justify-between gap-2 px-6 py-4"><div><p className="font-medium text-white">{r.name}</p>{r.detail && <p className="mt-0.5 text-xs text-[#71717A]">{r.detail}</p>}</div><StatusIndicator tone={r.tone} label={r.label} /></li>)}</ul>
          </>
        )}
        <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-lg font-semibold text-white">Availability</h2>
            <div role="radiogroup" aria-label="Period" className="grid grid-flow-col gap-1 rounded-lg border border-[#272333] bg-black/30 p-1">{([1, 7] as const).map((n) => <button key={n} type="button" role="radio" aria-checked={days === n} onClick={() => setDays(n)} className={cx('rounded-md px-3 py-1 text-xs', days === n ? 'bg-[#8B5CF6] text-white' : 'text-[#A1A1AA]')}>{n === 1 ? '24 hours' : '7 days'}</button>)}</div></div>
          {hist.loading ? <LoadingSkeleton rows={1} className="mt-4" /> : hist.error || !hist.data ? <p className="mt-4 text-sm text-[#A1A1AA]">History is unavailable right now.</p> : hist.data.samples < 2 ? <p className="mt-4 text-sm text-[#A1A1AA]">Monitoring has just started. History appears after a few samples (one every {hist.data.intervalMin} minutes).</p> : (
            <div className="mt-5 space-y-5">
              <div className="flex items-baseline gap-3"><span className="font-display text-4xl font-bold text-white">{hist.data.uptimePct != null ? `${hist.data.uptimePct}%` : '—'}</span><span className="text-sm text-[#A1A1AA]">bot availability{hist.data.since ? `, monitored since ${new Date(hist.data.since).toLocaleDateString()}` : ''}</span></div>
              <UptimeBars points={hist.data.points} />
              <div className="grid gap-4 sm:grid-cols-2"><div><p className="mb-1 text-xs uppercase tracking-wider text-[#71717A]">Servers</p><Spark points={hist.data.points} pick={(p) => p.guilds} label="Servers" /></div><div><p className="mb-1 text-xs uppercase tracking-wider text-[#71717A]">Gateway ping (ms)</p><Spark points={hist.data.points} pick={(p) => p.ping} label="Ping" /></div></div>
              <p className="text-xs leading-relaxed text-[#71717A]">Based on {hist.data.samples} real samples. A restart or redeploy shows up as downtime. Data resets if the host’s disk is wiped.</p>
            </div>)}
        </section>
        <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><h2 className="font-display text-lg font-semibold text-white">Incident history</h2>
          {!hist.data?.incidents.length && !live.length ? <p className="mt-3 text-sm text-[#A1A1AA]">No incidents recorded in this period.</p> : (
            <ul className="mt-4 space-y-3">
              {live.map((x) => <li key={x.id} className="rounded-xl border border-[#272333] bg-black/20 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium capitalize text-white">{x.kind}: {x.title}</span><StatusIndicator tone={x.resolvedAt ? 'ok' : x.kind === 'incident' ? 'bad' : 'warn'} label={x.resolvedAt ? 'Resolved' : 'Active'} /></div>{x.body && <p className="mt-1 text-sm text-[#A1A1AA]">{x.body}</p>}<p className="mt-1 text-xs text-[#71717A]">{new Date(x.ts).toLocaleString()}</p></li>)}
              {hist.data?.incidents.map((i) => <li key={i.start} className="rounded-xl border border-[#272333] bg-black/20 p-4 text-sm"><span className="font-medium text-white">{i.kind === 'bot' ? 'Bot offline' : 'Service not running'}</span> <span className="text-[#A1A1AA]">· {fmtDur(i.end - i.start)}</span><p className="mt-1 text-xs text-[#71717A]">{new Date(i.start).toLocaleString()} → {new Date(i.end).toLocaleString()} (detected by monitoring)</p></li>)}
            </ul>)}
        </section>
        <p className="text-center text-xs text-[#71717A]">Process uptime: {d ? fmtUp(d.uptimeSec) : '—'} · Announcements are posted on the <Link to="/community" className="text-[#A78BFA] underline">community page</Link>.</p>
      </Container>
    </>
  );
}

/* ───────── interactive security architecture ───────── */
interface Node { id: string; title: string; layer: number; blurb: string; how: string; cmds: string[]; feeds: string[] }
const NODES: Node[] = [
  { id: 'verify', title: 'Verification', layer: 0, blurb: 'Checks new members before they reach your channels.', how: 'Members pass a gate (with staff overrides) before getting access. Failed or abandoned verifications never reach the rest of the server.', cmds: ['/verify setup', '/verify override', '/joingate enable'], feeds: ['AutoMod', 'Logging'] },
  { id: 'raid', title: 'Anti-Raid', layer: 0, blurb: 'Stops join floods at the door.', how: 'Join gate screens by account age and join speed. A panic switch tightens the server at once and a recover command reopens it.', cmds: ['/antiraid panel', '/antiraid panic', '/antiraid recover', '/joingate min-age'], feeds: ['Security monitoring', 'Logging'] },
  { id: 'automod', title: 'AutoMod', layer: 1, blurb: 'Filters spam, invites, links and scams.', how: 'Rules and strikes escalate automatically. Anti-scam blocks dangerous links and attachments; a honeypot channel catches compromised accounts.', cmds: ['/automod rule', '/automod escalate', '/antiscam enable', '/honeypot setup'], feeds: ['Security monitoring', 'Logging'] },
  { id: 'nuke', title: 'Anti-Nuke', layer: 2, blurb: 'Contains destructive admin actions.', how: 'Counts channel, role, ban and webhook actions against thresholds, punishes and quarantines the actor, can lock down, and restores from a snapshot.', cmds: ['/antinuke panel', '/antinuke threshold', '/antinuke lockdown', '/antinuke recover'], feeds: ['Security monitoring', 'Logging'] },
  { id: 'perm', title: 'Permission protection', layer: 2, blurb: 'Limits who can do what.', how: 'A staff hierarchy, command access by role, webhook and bot guards, and an approval queue for sensitive moderation actions.', cmds: ['/staff panel', '/access panel', '/webhookguard enable', '/botguard', '/modcenter queue'], feeds: ['Logging'] },
  { id: 'monitor', title: 'Security monitoring', layer: 3, blurb: 'Surfaces incidents and risk.', how: 'Anti-nuke incidents, suspicious-activity detection and Doomsday emergency mode give staff one place to review what happened and recover.', cmds: ['/antinuke incidents', '/modreport', '/doomsday status'], feeds: ['Logging'] },
  { id: 'logs', title: 'Logging', layer: 3, blurb: 'Keeps the record.', how: 'Five log categories route to channels you choose, and risky actions keep an audit entry so you can see who did what and when.', cmds: ['/logs panel', '/logs autosetup', '/logs toggle'], feeds: [] },
];
const LAYERS = ['Entry', 'Content', 'Admin actions', 'Visibility'];

export function SecurityViz() {
  const [sel, setSel] = useState('nuke'), n = NODES.find((x) => x.id === sel)!;
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-4">
        {LAYERS.map((l, li) => (
          <div key={l} className="relative">
            <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-[.18em] text-[#71717A]">{li + 1}. {l}</p>
            <div className="space-y-3">{NODES.filter((x) => x.layer === li).map((x) => (
              <button key={x.id} type="button" onClick={() => setSel(x.id)} aria-pressed={sel === x.id} className={cx('block w-full rounded-xl border px-4 py-3 text-left transition-all duration-200', sel === x.id ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 shadow-[0_0_30px_-8px_rgba(139,92,246,.7)]' : n.feeds.includes(x.title) ? 'border-[#D946EF]/50 bg-[#17171D]' : 'border-[#272333] bg-[#17171D] hover:border-[#8B5CF6]/40')}>
                <span className="block text-sm font-semibold text-white">{x.title}</span><span className="mt-0.5 block text-xs text-[#A1A1AA]">{x.blurb}</span>
              </button>))}</div>
            {li < 3 && <span aria-hidden className="flow-line absolute -right-3 top-1/2 hidden h-px w-6 md:block" />}
          </div>))}
      </div>
      <div key={n.id} className="fade-in mt-6 rounded-2xl border border-[#272333] bg-[#111114] p-6">
        <h3 className="font-display text-xl font-semibold text-white">{n.title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">{n.how}</p>
        {n.feeds.length > 0 && <p className="mt-3 text-sm text-[#A1A1AA]"><span className="text-[#D946EF]">Reports to:</span> {n.feeds.join(', ')} <span className="text-[#71717A]">(highlighted above)</span></p>}
        <div className="mt-4 flex flex-wrap gap-1.5">{n.cmds.map((c) => <code key={c} className="rounded-md border border-[#272333] bg-black/30 px-2 py-1 font-mono text-[11px] text-[#C4B5FD]">{c}</code>)}</div>
        <Link to="/docs#security" className="mt-4 inline-flex items-center gap-1.5 text-sm text-[#A78BFA] hover:text-white">Configuration guide <ArrowRight size={14} aria-hidden /></Link>
      </div>
      <p className="mt-3 text-center text-xs text-[#71717A]">A map of implemented capabilities, not a live security feed.</p>
    </div>
  );
}
