import { useEffect, useState } from 'react';
import { Empty, Head, Notice, Skeleton, ago, box, btn, useLoad } from './AdminPanels';
import { toast } from './Toast';
import { download } from '../lib/csv';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const TONE = ['text-emerald-300 border-emerald-500/30', 'text-amber-300 border-amber-500/30', 'text-orange-300 border-orange-500/30', 'text-rose-300 border-rose-500/40'];
const PROFILES = [
  { lvl: 1, name: 'Watch (ALERT)', blurb: 'Raises monitoring. Changes no settings.' },
  { lvl: 2, name: 'Lockdown (DEFCON)', blurb: 'Tightens Anti-Nuke limits, turns on Anti-Raid and the main AutoMod rules. Nothing is deleted.' },
  { lvl: 3, name: 'Maximum Defense (DOOMSDAY)', blurb: 'Locks text channels, pauses invites and applies the strongest settings. Must be typed to confirm.' },
  { lvl: 0, name: 'Recovery (NORMAL)', blurb: 'Restores only the settings Doomsday changed. Keeps anything an admin changed since.' },
];

export function DoomsdayPanel({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const [d, load] = useLoad<any>(gid, api, 'doomsday', onError);
  const [pre, setPre] = useState<any>(null), [typed, setTyped] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [reason, setReason] = useState('');
  useEffect(() => { const t = setInterval(() => void load(), 15000); return () => clearInterval(t); }, [gid]);
  const base = `/api/dash/guild/${gid}/doomsday`, post = (path: string, body: object) => api(`${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const [th, setTh] = useState<{ alert: string; defcon: string; doomsday: string } | null>(null);
  useEffect(() => { if (d) setTh({ alert: String(d.thresholds.alert), defcon: String(d.thresholds.defcon), doomsday: String(d.thresholds.doomsday) }); }, [d?.thresholds.alert, d?.thresholds.defcon, d?.thresholds.doomsday]);
  const saveTh = async () => {
    if (!th) return; setBusy(true);
    try { await api(`${base}/thresholds`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alert: Number(th.alert), defcon: Number(th.defcon), doomsday: Number(th.doomsday) }) }); toast('ok', 'Thresholds saved.'); await load(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); }
  };
  const report = async () => { try { const r = await api(`${base}/report`); download(r.filename, r.text); } catch (e) { toast('err', (e as Error).message); } };
  const start = async (lvl: number) => {
    setBusy(true); setErr(''); setTyped('');
    try { const r = await post('start', { level: lvl, reason }); if (r.done) { toast('ok', 'Set to ALERT.'); await load(); } else setPre(r); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true); setErr('');
    try { const r = await post('confirm', { nonce: pre.nonce, typed }); setPre(null); setReason(''); toast('ok', `Done. ${r.changed} setting(s) changed${r.kept ? `, ${r.kept} kept` : ''}.`); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!d) return <div className="space-y-6"><Head t="Doomsday Control Center" s="Emergency server defense." /><Skeleton /></div>;
  const lvl = d.level as number;
  return (
    <div className="space-y-6">
      <Head t="Doomsday Control Center" s="Emergency server defense. Every change needs confirmation and is recorded so it can be recovered." />
      <section aria-label="Security status" className={`${box} border-l-4 p-6 ${TONE[lvl]}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Security status</div><div className={`mt-1 text-3xl font-semibold ${TONE[lvl].split(' ')[0]}`}>{d.levelName}</div>
            <div className="mt-1 text-sm text-slate-400">{d.since ? `Since ${new Date(d.since).toLocaleString()} · set by ${d.source === 'auto' ? 'automatic rules' : d.by}` : 'No emergency level has been set.'}{d.reason ? ` · ${d.reason}` : ''}</div></div>
          <ol className="flex gap-1.5" aria-label="Level ladder">{d.levels.map((n: string, i: number) => <li key={n} className={`rounded-md border px-2.5 py-1 text-xs ${i === lvl ? `${TONE[i]} bg-white/[0.06] font-semibold` : 'border-white/10 text-slate-500'}`} aria-current={i === lvl ? 'step' : undefined}>{n}</li>)}</ol>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div><div className="text-xs text-slate-500">Threat score (last 2 min)</div><div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-violet-500 transition-all motion-reduce:transition-none" style={{ width: `${Math.min(100, d.score.total)}%` }} /></div><div className="mt-1 text-xs text-slate-400">{d.score.total}/100 · ALERT {d.thresholds.alert} · DEFCON {d.thresholds.defcon} · DOOMSDAY {d.thresholds.doomsday}</div></div>
          <div className="text-sm text-slate-300"><div className="text-xs text-slate-500">Protections</div>Anti-Nuke {d.protections.antinuke ? 'on' : 'off'} · Anti-Raid {d.protections.antiraid ? 'on' : 'off'} · AutoMod {d.protections.automodRules} rules</div>
          <div className="text-sm text-slate-300"><div className="text-xs text-slate-500">Channels</div>{d.locked ? 'Locked by Doomsday' : 'Open'}</div>
        </div>
        {d.score.parts.length > 0 && <ul className="mt-4 flex flex-wrap gap-2 text-xs text-slate-300">{d.score.parts.map((p: any) => <li key={p.label} className="rounded-md bg-white/[0.06] px-2 py-1">{p.label} ×{p.count}</li>)}</ul>}
      </section>

      {!d.canOperate && <Notice kind="err">You can view this page, but only the server owner or a trusted operator (Anti-Nuke trusted list) can change the level.</Notice>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {PROFILES.map((p) => {
          const here = p.lvl === lvl, nothing = p.lvl === 0 && lvl === 0 && !d.restrictions.length && !d.locked;
          return (
            <div key={p.lvl} className={`${box} flex flex-col justify-between gap-4 p-5`}>
              <div><h3 className="font-semibold text-white">{p.name}</h3><p className="mt-1 text-sm text-slate-400">{p.blurb}</p></div>
              <button className={`${btn} ${p.lvl === 3 ? 'border-rose-500/40 text-rose-300' : ''}`} disabled={busy || !d.canOperate || (here && d.source === 'manual') || nothing} onClick={() => void start(p.lvl)}>{here ? 'Current level' : p.lvl === 0 ? 'Review recovery' : 'Review & activate'}</button>
            </div>
          );
        })}
      </div>
      <label className="block text-sm text-slate-300">Reason (kept in the timeline)
        <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Optional" className="mt-1 w-full rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" /></label>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${box} p-5`} aria-label="Active restrictions"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Active restrictions</h3>
          {d.restrictions.length ? <ul className="divide-y divide-white/[0.06] text-sm text-slate-300">{d.restrictions.map((r: any) => <li key={r.label} className="flex justify-between gap-3 py-2"><span>{r.label}</span><span className="shrink-0 font-mono text-xs text-slate-400">{r.before} → <b className="text-white">{r.after}</b></span></li>)}</ul> : <div className="text-sm text-slate-500">None. Your normal settings are in place.</div>}</section>
        <section className={`${box} p-5`} aria-label="Recovery center"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Recovery center</h3>
          {d.recovery ? <div className="space-y-2 text-sm text-slate-300"><div>Will restore {d.recovery.restore.length} setting(s){d.recovery.unlock ? ' and unlock channels' : ''}.</div>
            {d.recovery.restore.map((r: any) => <div key={r.label} className="font-mono text-xs text-slate-400">{r.label} → {r.to}</div>)}
            {d.recovery.kept.length > 0 && <div className="text-xs text-amber-300">Kept (changed by an admin since): {d.recovery.kept.join(', ')}</div>}</div> : <div className="text-sm text-slate-500">Nothing to recover.</div>}</section>
      </div>

      <section className={`${box} space-y-3 p-5`} aria-label="Thresholds and report"><h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Thresholds & report</h3>
        {th && <div className="flex flex-wrap items-end gap-3">{(['alert', 'defcon', 'doomsday'] as const).map((k) => <label key={k} className="text-xs text-slate-400">{k.toUpperCase()} at<input type="number" min={10} max={100} disabled={!d.canOperate || busy} value={th[k]} onChange={(e) => setTh({ ...th, [k]: e.target.value })} className="mt-1 block w-24 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" /></label>)}
          <button className={btn} disabled={!d.canOperate || busy} onClick={() => void saveTh()}>Save thresholds</button>
          <button className={btn} disabled={!d.canOperate} onClick={() => void report()}>Export recovery report</button></div>}
        <p className="text-xs text-slate-500">Whole numbers 10–100, each higher than the one before. Automatic escalation still stops at DEFCON. Defaults: {d.defaults.alert} / {d.defaults.defcon} / {d.defaults.doomsday}.</p></section>
      <section className={`${box} p-5`} aria-label="Emergency timeline"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Emergency timeline</h3>
        {d.timeline.length ? <ol className="space-y-2 border-l border-white/10 pl-4">{d.timeline.map((t: any, i: number) => <li key={i} className="text-sm text-slate-300"><span className="rounded bg-white/[0.06] px-1.5 text-xs">{t.kind}</span> {t.detail}<div className="text-xs text-slate-500">{ago(t.ts)}{t.by ? ` · ${t.by}` : ''}</div></li>)}</ol> : <Empty t="No emergency events recorded yet." />}</section>

      {pre && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onMouseDown={() => !busy && setPre(null)}>
          <div role="dialog" aria-modal="true" aria-label="Confirm level change" className={`${box} max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto p-6`} onMouseDown={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-white">{pre.to === 'NORMAL' ? 'End emergency and recover?' : `Change ${pre.from} → ${pre.to}?`}</h3>
            {pre.locksChannels && <p className="text-sm text-rose-300">This locks text channels and pauses invites.</p>}
            {pre.unlocksChannels && <p className="text-sm text-slate-300">This unlocks channels that Doomsday locked.</p>}
            {pre.changes.length ? <ul className="divide-y divide-white/[0.06] text-sm text-slate-300">{pre.changes.map((c: any) => <li key={c.label} className="flex justify-between gap-3 py-1.5"><span>{c.label}</span><span className="font-mono text-xs text-slate-400">{c.from} → <b className="text-white">{c.to}</b></span></li>)}</ul> : <p className="text-sm text-slate-400">No settings will change.</p>}
            {pre.kept.length > 0 && <p className="text-xs text-amber-300">Left alone: {pre.kept.join(', ')}</p>}
            {pre.typed && <label className="block text-sm text-slate-300">Type <b className="text-white">DOOMSDAY</b> to confirm<input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-white" /></label>}
            {err && <Notice kind="err">{err}</Notice>}
            <p className="text-xs text-slate-500">This confirmation expires after 60 seconds.</p>
            <div className="flex justify-end gap-2"><button className={btn} disabled={busy} onClick={() => setPre(null)}>Cancel</button>
              <button className={`${btn} ${pre.typed ? 'border-rose-500/50 text-rose-300' : 'border-violet-400/50 text-violet-200'}`} disabled={busy || (pre.typed && typed.trim().toUpperCase() !== 'DOOMSDAY')} onClick={() => void confirm()}>{busy ? 'Applying…' : 'Confirm'}</button></div>
          </div>
        </div>)}
    </div>
  );
}
