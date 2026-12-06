import type React from 'react';
import { useEffect, useState } from 'react';

type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; onError: (msg: string) => void; view: 'events' | 'polls' | 'recruitment' };
type Data = {
  events: { n: number; title: string; start: number; cap: number; going: number; wait: number; here: number; status: string }[];
  polls: { id: number; q: string; mode: string; status: string; end: number; votes: number }[];
  apps: { id: number; pos: string; status: string; ts: number }[];
};

const TONE: Record<string, string> = { open: 'ok', live: 'ok', scheduled: 'warn', pending: 'warn', interview: 'ok', approved: 'ok', hold: 'mu', info: 'warn', closed: 'mu', ended: 'mu', cancelled: 'mu', rejected: 'bad', withdrawn: 'mu' };
const TONE_CLS: Record<string, string> = { ok: 'bg-emerald-400/15 text-emerald-300', warn: 'bg-amber-400/15 text-amber-300', bad: 'bg-red-400/15 text-red-300', mu: 'bg-white/10 text-slate-400' };
const Pill = ({ s }: { s: string }) => <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE_CLS[TONE[s] ?? 'mu']}`}>{s}</span>;
const when = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const Stat = ({ l, v }: { l: string; v: string | number }) => (
  <div className="rounded-xl border border-white/[0.075] bg-[#15151f] p-5"><div className="text-xs text-slate-400">{l}</div><div className="mt-1.5 text-2xl font-semibold text-white">{v}</div></div>
);

export default function CommunityPanel({ gid, api, onError, view }: Props) {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { setD(null); api(`/api/dash/guild/${gid}/community`).then(setD).catch((e) => onError((e as Error).message)); }, [gid]);

  const title = { events: 'Events', polls: 'Polls', recruitment: 'Recruitment' }[view];
  const sub = { events: 'Events and registrations. Create and host them in Discord with /event.', polls: 'Polls and turnout. Create them in Discord with /poll.', recruitment: 'Application status counts. Answers stay in Discord; review with /recruit.' }[view];
  let stats: [string, string | number][] = [], head: string[] = [], rows: (string | number | React.ReactNode)[][] = [];
  if (d && view === 'events') {
    const up = d.events.filter((e) => e.status === 'open' || e.status === 'live');
    stats = [['Upcoming', up.length], ['Registered', up.reduce((n, e) => n + e.going, 0)], ['Waitlisted', up.reduce((n, e) => n + e.wait, 0)], ['Checked in', d.events.reduce((n, e) => n + e.here, 0)]];
    head = ['Event', 'Starts', 'Going / cap', 'Status'];
    rows = d.events.map((e) => [e.title, when(e.start), `${e.going} / ${e.cap || '∞'}`, <Pill key={e.n} s={e.status} />]);
  } else if (d && view === 'polls') {
    stats = [['Active', d.polls.filter((p) => p.status === 'open').length], ['Scheduled', d.polls.filter((p) => p.status === 'scheduled').length], ['Total votes', d.polls.reduce((n, p) => n + p.votes, 0)], ['Polls', d.polls.length]];
    head = ['Poll', 'Type', 'Votes', 'Status'];
    rows = d.polls.map((p) => [p.q, p.mode, p.votes, <Pill key={p.id} s={p.status} />]);
  } else if (d) {
    const n = (s: string) => d.apps.filter((a) => a.status === s).length;
    stats = [['Pending', n('pending')], ['Interview', n('interview')], ['Approved', n('approved')], ['Rejected', n('rejected')]];
    head = ['Application', 'Position', 'Submitted', 'Status'];
    rows = d.apps.map((a) => [`#${a.id}`, a.pos, when(a.ts), <Pill key={a.id} s={a.status} />]);
  }
  return (
    <div className="space-y-6">
      <div><h2 className="text-2xl font-semibold tracking-tight text-white">{title}</h2><p className="mt-1 text-sm text-slate-400">{sub}</p></div>
      {!d ? <div className="text-sm text-slate-500">Loading…</div> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{stats.map(([l, v]) => <Stat key={l} l={l} v={v} />)}</div>
          <div className="overflow-x-auto rounded-xl border border-white/[0.075] bg-[#15151f]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#101018] text-xs text-slate-400"><tr>{head.map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.length ? rows.map((r, i) => <tr key={i} className="border-t border-white/[0.06] text-slate-200">{r.map((c, j) => <td key={j} className="px-5 py-4">{c}</td>)}</tr>)
                  : <tr><td colSpan={4} className="px-5 py-10 text-center text-slate-500">Nothing here yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
