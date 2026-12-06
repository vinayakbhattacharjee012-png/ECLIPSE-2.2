import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Props = { gid: string; api: Api; onError: (msg: string) => void };

export const box = 'rounded-xl border border-white/[0.075] bg-[#15151f]';
export const btn = 'rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.09] active:scale-[.98] disabled:opacity-50 motion-reduce:transition-none';
export const Head = ({ t, s, right }: { t: string; s: string; right?: ReactNode }) => (
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-semibold tracking-tight text-white">{t}</h2><p className="mt-1 text-sm text-slate-400">{s}</p></div>{right}</div>
);
export const Stat = ({ l, v, onClick, warn }: { l: string; v: ReactNode; onClick?: () => void; warn?: boolean }) => (
  <button type="button" disabled={!onClick} onClick={onClick} className={`${box} p-5 text-left transition-colors ${onClick ? 'hover:border-violet-400/40' : 'cursor-default'}`}>
    <div className="text-xs text-slate-400">{l}</div><div className={`mt-1.5 text-2xl font-semibold ${warn ? 'text-amber-300' : 'text-white'}`}>{v}</div>
  </button>
);
/** Shared loading placeholder: announced once to screen readers, no motion when reduced-motion is set. */
export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div role="status" aria-live="polite" aria-busy="true" className="space-y-3"><span className="sr-only">Loading</span>
    {Array.from({ length: rows }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04] motion-reduce:animate-none" />)}</div>
);
/** Inline success/error feedback after an action. */
export const Notice = ({ kind, children }: { kind: 'ok' | 'err'; children: ReactNode }) => (
  <div role={kind === 'err' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${kind === 'err' ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>{children}</div>
);
export const Empty = ({ t }: { t: string }) => <div className={`${box} px-5 py-10 text-center text-sm text-slate-500`}>{t}</div>;
export const ago = (t: number) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

export function useLoad<T>(gid: string, api: Api, path: string, onError: (m: string) => void) {
  const [d, setD] = useState<T | null>(null);
  const load = () => api(`/api/dash/guild/${gid}/${path}`).then(setD).catch((e) => onError((e as Error).message));
  useEffect(() => { setD(null); void load(); }, [gid, path]);
  return [d, load] as const;
}

/** Admin control center: one screen of live counts, each linking to the page that handles it. */
export function ControlCenter({ gid, api, onError, go }: Props & { go: (tab: string) => void }) {
  const [d] = useLoad<any>(gid, api, 'control', onError);
  return (
    <div className="space-y-6">
      <Head t="Control Center" s="What needs attention right now. Every number comes from this server's records." />
      {!d ? <Skeleton /> : (
        <>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Needs attention</div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat l="AI review queue" v={d.aiPending} warn={d.aiPending > 0} onClick={() => go('aimod')} />
            <Stat l="Suspicious members" v={d.suspiciousOpen} warn={d.suspiciousOpen > 0} onClick={() => go('suspicious')} />
            <Stat l="Open tickets" v={d.openTickets} onClick={() => go('tickets-manager')} />
            <Stat l="Pending applications" v={d.pendingApps} onClick={() => go('recruitment')} />
          </div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Activity</div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat l="Members" v={d.members ?? '—'} />
            <Stat l="Mod cases (7 days)" v={d.cases7d} onClick={() => go('cases')} />
            <Stat l="Active events" v={d.activeEvents} onClick={() => go('events')} />
            <Stat l="Active polls" v={d.activePolls} onClick={() => go('polls')} />
            <Stat l="AI moderation" v={d.aiOn ? 'On' : 'Off'} onClick={() => go('aimod')} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Cases per day (14 days)</div>
              {d.trend.length ? (() => { const mx = Math.max(1, ...d.trend.map((x: any) => x[1])); return <div role="img" aria-label={`Cases per day: ${d.trend.map((x: any) => `${x[0]} ${x[1]}`).join(', ')}`} className="flex h-28 items-end gap-1.5">{d.trend.map(([k, n]: [string, number]) => <div key={k} className="flex flex-1 flex-col items-center gap-1"><div className="w-full rounded-t bg-violet-500" style={{ height: `${(n / mx) * 100}%` }} title={`${k}: ${n}`} /><span className="text-[9px] text-slate-500">{k.slice(3)}</span></div>)}</div>; })() : <div className="text-sm text-slate-500">No cases in the last 14 days.</div>}</div>
            <div className={`${box} p-5`}><div className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500"><span>Upcoming events</span><button className="normal-case text-violet-300 hover:underline" onClick={() => go('events')}>All events</button></div>
              {d.upcoming.length ? <ul className="space-y-2">{d.upcoming.map((e: any) => <li key={e.n}><button className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm text-slate-200 hover:bg-white/[0.05]" onClick={() => go('events')}><span className="truncate">{e.title}</span><span className="ml-3 shrink-0 text-xs text-slate-500">{e.status === 'live' ? 'Live now' : new Date(e.start).toLocaleDateString()} · {e.going}{e.cap ? `/${e.cap}` : ''}</span></button></li>)}</ul> : <div className="text-sm text-slate-500">No upcoming events.</div>}</div>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3"><Stat l="Bot uptime" v={d.bot.uptimeMs === null ? '—' : d.bot.uptimeMs > 86_400_000 ? `${Math.floor(d.bot.uptimeMs / 86_400_000)}d ${Math.floor((d.bot.uptimeMs % 86_400_000) / 3_600_000)}h` : `${Math.floor(d.bot.uptimeMs / 3_600_000)}h ${Math.floor((d.bot.uptimeMs % 3_600_000) / 60_000)}m`} /><Stat l="Gateway latency" v={d.bot.pingMs === null ? '—' : `${d.bot.pingMs} ms`} warn={d.bot.pingMs !== null && d.bot.pingMs > 500} /><Stat l="Servers served" v={d.bot.guilds ?? '—'} /></div>
          <div className={`${box} p-5`}><div className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500"><span>Recent moderation</span><button className="normal-case text-violet-300 hover:underline" onClick={() => go('cases')}>Case management</button></div>
            {d.recent.length ? <ul className="divide-y divide-white/[0.06]">{d.recent.map((c: any) => <li key={c.n} className="flex items-center gap-3 py-2 text-sm text-slate-300"><span className="font-mono text-slate-500">#{c.n}</span><span className="rounded-md bg-white/[0.06] px-1.5 text-xs">{c.type}</span><span className="truncate">{c.user}</span><span className="truncate text-slate-500">{c.reason || ''}</span><span className="ml-auto shrink-0 text-xs text-slate-500">{ago(c.ts)}</span></li>)}</ul> : <div className="text-sm text-slate-500">No moderation cases yet.</div>}</div>
        </>
      )}
    </div>
  );
}

/** AI moderation center: the AI only suggests. Reviewing and acting happens in Discord with the normal permission checks. */
export function AiModCenter({ gid, api, onError }: Props) {
  const [d, load] = useLoad<any>(gid, api, 'aimod', onError);
  const [busy, setBusy] = useState(false);
  const save = async (body: object) => { setBusy(true); try { await api(`/api/dash/guild/${gid}/aimod`, { method: 'PUT', body: JSON.stringify(body) }); await load(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-6">
      <Head t="AI Moderation Center" s="The AI flags messages for staff to review. It never punishes anyone on its own." />
      {!d ? <Skeleton /> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat l="Waiting for review" v={d.pending} warn={d.pending > 0} /><Stat l="Actioned" v={d.actioned} /><Stat l="Dismissed" v={d.dismissed} />
            <Stat l="Status" v={d.cfg ? (d.cfg.on ? 'On' : 'Off') : 'Not set up'} />
          </div>
          {d.cfg ? (
            <div className={`${box} flex flex-wrap items-center gap-4 p-5`}>
              <button type="button" className={btn} disabled={busy} onClick={() => save({ on: !d.cfg.on })}>{d.cfg.on ? 'Turn off' : 'Turn on'}</button>
              <label className="flex items-center gap-2 text-sm text-slate-300">Confidence threshold
                <select disabled={busy} value={d.cfg.threshold} onChange={(e) => save({ threshold: Number(e.target.value) })} className="rounded-lg border border-white/10 bg-[#090d17] px-2 py-1 text-sm text-white">
                  {[...new Set([50, 60, 70, 80, 90, d.cfg.threshold])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}%</option>)}
                </select>
              </label>
              <span className="text-xs text-slate-500">Review channel is set with /aimod setup in Discord.</span>
            </div>
          ) : <Empty t="AI moderation isn't set up. Run /aimod setup in Discord to choose the review channel." />}
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Review queue</div>
          {d.queue.length === 0 ? <Empty t="Nothing waiting for review." /> : (
            <div className="space-y-3">
              {d.queue.map((i: any) => (
                <div key={i.id} className={`${box} p-4`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-amber-400/15 px-2.5 py-1 font-medium text-amber-300">{i.label}</span>
                    <span className="text-slate-400">{i.confidence}% confident{i.band === 'uncertain' ? ' · uncertain' : ''}</span><span className="text-slate-500">· {ago(i.ts)}</span>
                  </div>
                  <p className="mt-2 break-words text-sm text-slate-200">{i.excerpt}</p>
                  {i.reason && <p className="mt-1 text-xs text-slate-500">{i.reason}</p>}
                </div>
              ))}
              <p className="text-xs text-slate-500">Approve or dismiss from the review card in Discord.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Suspicious-activity detection: scored from real account data at join time. Observation only. */
export function SuspiciousPanel({ gid, api, onError }: Props) {
  const [d, load] = useLoad<any>(gid, api, 'suspicious', onError);
  const act = async (url: string, init: RequestInit) => { try { await api(`/api/dash/guild/${gid}/${url}`, init); await load(); } catch (e) { onError((e as Error).message); } };
  const open = d?.items.filter((i: any) => i.status === 'open') ?? [];
  return (
    <div className="space-y-6">
      <Head t="Suspicious Activity" s="New members whose account looks risky. Nothing is done to them automatically; you decide." right={d && (
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-400">Sensitivity
            <select value={d.min} onChange={(e) => act('suspicious', { method: 'PUT', body: JSON.stringify({ min: Number(e.target.value) }) })} className="rounded-lg border border-white/10 bg-[#090d17] px-2 py-1 text-white">
              {[...new Set([30, 40, 50, 60, 70, d.min])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>flag at {n}+</option>)}
            </select>
          </label>
          <button type="button" className={btn} onClick={() => act('suspicious', { method: 'PUT', body: JSON.stringify({ on: !d.on }) })}>{d.on ? 'Turn off' : 'Turn on'}</button>
        </div>)} />
      {!d ? <Skeleton /> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3"><Stat l="Detection" v={d.on ? 'On' : 'Off'} /><Stat l="To review" v={open.length} warn={open.length > 0} /><Stat l="Dismissed" v={d.items.length - open.length} /></div>
          {open.length === 0 ? <Empty t="No suspicious members to review. Detection records new joins from now on." /> : (
            <div className="space-y-3">
              {open.map((i: any) => (
                <div key={i.uid} className={`${box} flex flex-wrap items-center justify-between gap-3 p-4`}>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white">{i.name} <span className="font-mono text-xs text-slate-500">{i.uid}</span></div>
                    <ul className="mt-1 space-y-0.5 text-xs text-slate-400">{i.reasons.map((r: string) => <li key={r}>• {r}</li>)}</ul>
                  </div>
                  <div className="flex items-center gap-3"><span className="rounded-full bg-red-400/15 px-2.5 py-1 text-xs font-medium text-red-300">risk {i.score}</span><span className="text-xs text-slate-500">{ago(i.ts)}</span>
                    <button type="button" className={btn} onClick={() => act(`suspicious/${i.uid}/dismiss`, { method: 'POST' })}>Dismiss</button></div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Moderation reports, quests/achievements and onboarding in one read-only component. */
export function InsightsPanel({ gid, api, onError, view }: Props & { view: 'reports' | 'engage' | 'onboarding' }) {
  const [period, setPeriod] = useState('weekly');
  const [d] = useLoad<any>(gid, api, view === 'reports' ? `reports?period=${period}` : view, onError);
  const title = { reports: 'Moderation Reports', engage: 'Quests & Achievements', onboarding: 'Onboarding' }[view];
  const sub = { reports: 'Summaries built from recorded moderation cases. Scheduled posts and CSV export: /modreport.', engage: 'Member progress. Manage with /achievements and /quest.', onboarding: 'Where new members drop off. Only members seen since tracking began are counted.' }[view];
  const List = ({ rows }: { rows: [string, number][] }) => rows.length ? <ul className="space-y-1.5 text-sm">{rows.map(([k, n]) => <li key={k} className="flex justify-between text-slate-200"><span>{k}</span><span className="text-slate-400">{n}</span></li>)}</ul> : <div className="text-sm text-slate-500">None.</div>;
  return (
    <div className="space-y-6">
      <Head t={title} s={sub} right={view === 'reports' && <select value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-lg border border-white/10 bg-[#090d17] px-2 py-1.5 text-sm text-white"><option value="daily">Last day</option><option value="weekly">Last 7 days</option><option value="monthly">Last 30 days</option></select>} />
      {!d ? <Skeleton /> : view === 'reports' ? (
        <>
          <div className="grid grid-cols-2 gap-4"><Stat l="Cases this period" v={d.total} /><Stat l="Previous period" v={d.prev} /></div>
          <div className="grid gap-4 lg:grid-cols-3">
            {([['By type', d.byType], ['By moderator (user ID)', d.byMod], ['Repeat members (user ID, 3+ cases)', d.repeat]] as [string, [string, number][]][]).map(([t, r]) => <div key={t} className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{t}</div><List rows={r} /></div>)}
          </div>
        </>
      ) : view === 'engage' ? (
        !d.on ? <Empty t="Achievements are off. Run /achievements setup in Discord to turn them on." /> : (
          <>
            <div className="grid grid-cols-2 gap-4"><Stat l="Members tracked" v={d.members} /><Stat l="Quests completed" v={d.questsDone} /></div>
            <div className="grid gap-4 lg:grid-cols-3">
              <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Achievements unlocked</div><List rows={d.achievements.map((a: any) => [`${a.name} (${a.rarity})`, a.unlocked])} /></div>
              <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Quests</div><List rows={d.quests.map((q: any) => [`${q.name} · ${q.period}`, q.points])} /></div>
              <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Top by points</div><List rows={d.top.map((t: any) => [t.name ?? t.uid, t.points])} /></div>
            </div>
          </>)
      ) : !d.configured ? <Empty t="Onboarding isn't set up. Run /onboard setup in Discord." /> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Members tracked" v={d.total} /><Stat l="Completed" v={d.done} /><Stat l="Still onboarding" v={d.pending} warn={d.pending > 0} /><Stat l="Completion rate" v={`${d.rate}%`} /></div>
          <div className={`${box} space-y-3 p-5`}>
            {([['Accepted rules', d.rules], ['Picked interests', d.interests], ...(d.verified === null ? [] : [['Verified', d.verified]]), ['Completed', d.done]] as [string, number][]).map(([l, n]) => (
              <div key={l}><div className="mb-1 flex justify-between text-xs text-slate-400"><span>{l}</span><span>{n} / {d.total}</span></div><div className="h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-violet-500" style={{ width: `${d.total ? Math.round((n / d.total) * 100) : 0}%` }} /></div></div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
