import { useEffect, useRef, useState } from 'react';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';
import { Confirm } from './Confirm';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Item = { id: string; module: string; kind: string; name: string; status: string; reason?: string; warn?: string; parent?: string; private?: boolean };
type Plan = { preset: string; modules: string[]; items: Item[]; checks: { id: string; label: string; ok: boolean; detail: string }[]; summary: Record<string, number>; canRun: boolean; blockers: string[] };
type Step = { id: string; module: string; kind: string; name: string; status: string; note: string | null };
type Run = { id: string; by: string; preset: string; started: number; finished: number | null; status: string; rolledBack: number | null; steps: Step[] };
const STEPS = ['Overview', 'Server type', 'Review', 'Auto Setup'];
const primary = 'rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-900/30 transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 motion-reduce:transition-none';
const TONE: Record<string, string> = { create: 'bg-emerald-500/15 text-emerald-300', exists: 'bg-slate-500/15 text-slate-300', blocked: 'bg-rose-500/15 text-rose-300', set: 'bg-violet-500/15 text-violet-300', kept: 'bg-slate-500/15 text-slate-300',
  created: 'bg-emerald-500/15 text-emerald-300', reused: 'bg-slate-500/15 text-slate-300', failed: 'bg-rose-500/15 text-rose-300', pending: 'bg-white/10 text-slate-400', skipped: 'bg-amber-500/15 text-amber-300', rolled_back: 'bg-fuchsia-500/15 text-fuchsia-300', kept_on_rollback: 'bg-amber-500/15 text-amber-300' };
const LABEL: Record<string, string> = { create: 'will create', exists: 'already there', blocked: 'blocked', set: 'will configure', kept: 'config kept', created: 'created', reused: 'reused', set_: 'configured', failed: 'failed', pending: 'waiting', skipped: 'skipped', rolled_back: 'removed', kept_on_rollback: 'kept (in use)' };
const Chip = ({ s }: { s: string }) => <span className={`rounded-md px-2 py-0.5 text-xs ${TONE[s] ?? 'bg-white/10'}`}>{s === 'set' ? 'configured' : LABEL[s] ?? s}</span>;
const prefix = (k: string) => (k === 'role' ? '@' : k === 'voice' ? '🔊 ' : k === 'category' ? '▾ ' : k === 'text' ? '# ' : '⚙ ');

/** Onboarding & Auto Setup. Every number and result comes from the bot; nothing is marked done until the bot reports Discord confirmed it. */
export default function SetupWizard({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const base = `/api/dash/guild/${gid}/setup`, post = (p: string, b: object) => api(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const [ov, setOv] = useState<any>(null), [step, setStep] = useState(0), [preset, setPreset] = useState(''), [mods, setMods] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null), [run, setRun] = useState<Run | null>(null), [ask, setAsk] = useState<null | 'run' | { undo: string }>(null), [busy, setBusy] = useState(false), [hist, setHist] = useState<Run[] | null>(null), [view, setView] = useState<'wizard' | 'history'>('wizard');
  const timer = useRef<number | undefined>(undefined);
  const load = () => api(`${base}`).then((o) => { setOv(o); if (o.running) api(`${base}/runs`).then((r) => { const cur = r.runs.find((x: Run) => x.status === 'running'); if (cur) { setRun(cur); setStep(3); } }).catch(() => {}); }).catch((e) => onError(e.message));
  useEffect(() => { setOv(null); setPlan(null); setRun(null); setStep(0); setPreset(''); load(); return () => window.clearTimeout(timer.current); }, [gid]);
  useEffect(() => { if (!run || run.status !== 'running') return; timer.current = window.setTimeout(() => api(`${base}/runs/${run.id}`).then((r) => { setRun(r); if (r.status !== 'running') load(); }).catch((e) => onError(e.message)), 1500); return () => window.clearTimeout(timer.current); }, [run]);
  const pick = (id: string) => { setPreset(id); setMods(ov.presets.find((p: any) => p.id === id).modules); setPlan(null); };
  const review = async () => { setBusy(true); try { setPlan(await post('/plan', { preset, modules: mods })); setStep(2); } catch (e) { onError((e as Error).message); } finally { setBusy(false); } };
  const refreshPlan = async (next: string[]) => { setMods(next); try { setPlan(await post('/plan', { preset, modules: next })); } catch (e) { onError((e as Error).message); } };
  const start = async () => { setBusy(true); try { const r = await post('/run', { preset, modules: mods, confirm: true }); setAsk(null); setRun(await api(`${base}/runs/${r.id}`)); setStep(3); } catch (e) { toast('err', (e as Error).message); setAsk(null); } finally { setBusy(false); } };
  const undo = async (id: string) => { setBusy(true); try { const r = await post(`/runs/${id}/undo`, { confirm: true }); toast('ok', `Removed ${r.undone}, kept ${r.kept} that are in use or changed.`); setAsk(null); const x = await api(`${base}/runs`); setHist(x.runs); load(); } catch (e) { toast('err', (e as Error).message); setAsk(null); } finally { setBusy(false); } };
  const openHistory = () => { setView('history'); api(`${base}/runs`).then((r) => setHist(r.runs)).catch((e) => onError(e.message)); };
  if (!ov) return <div className="space-y-6"><Head t="Auto Setup" s="Get your server organized in minutes." /><Skeleton /></div>;
  const toggle = (id: string) => refreshPlan(mods.includes(id) ? mods.filter((m) => m !== id) : [...mods, id]);
  const g = ov.guild;
  return (
    <div className="space-y-6">
      <Head t="Auto Setup" s="Create only what is missing. Nothing existing is renamed, moved or overwritten." right={<div className="flex gap-2"><button className={btn} onClick={() => setView('wizard')} aria-pressed={view === 'wizard'}>Setup</button><button className={btn} onClick={openHistory} aria-pressed={view === 'history'}>History</button></div>} />
      {view === 'history' ? <History runs={hist} undo={(id) => setAsk({ undo: id })} /> : <>
        <ol className="flex flex-wrap gap-2" aria-label="Setup steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${i === step ? 'border-violet-400/60 bg-violet-500/15 text-white' : i < step ? 'border-white/10 text-fuchsia-300' : 'border-white/10 text-slate-500'}`}><span className="grid h-5 w-5 place-items-center rounded-full bg-white/10 text-[11px]">{i < step ? '✓' : i + 1}</span>{s}</li>)}</ol>
        {step === 0 && <div className="space-y-4">
          <div className={`${box} relative overflow-hidden bg-gradient-to-br from-[#1a1030] via-[#15151f] to-[#1f1030] p-6`}>
            <div className="text-xs uppercase tracking-widest text-fuchsia-300">Welcome</div>
            <h2 className="mt-1 text-2xl font-semibold text-white">{g.name}</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-400">{g.members.toLocaleString()} members · {g.channels} channels · {g.categories} categories · {g.roles} roles. Pick a server type and ECLIPSE builds the missing structure and wires up its own modules.</p>
            <div className="mt-4 flex items-center gap-3"><div className="h-2 w-48 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={ov.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Setup completeness"><div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${ov.progress}%` }} /></div><span className="text-xs text-slate-400">{ov.progress}% configured</span></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{ov.checklist.map((c: any) => <div key={c.id} className={`${box} flex items-start gap-3 p-4`}><span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] ${c.done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-500'}`} aria-label={c.done ? 'configured' : 'not configured'}>{c.done ? '✓' : '·'}</span><div><div className="text-sm text-white">{c.label}</div><div className="text-xs text-slate-500">{c.done ? 'Configured' : c.hint}</div></div></div>)}</div>
          <div className={`${box} flex flex-wrap gap-4 p-4 text-sm`}><Perm ok={ov.bot.admin || ov.bot.manageChannels} t="Manage Channels" /><Perm ok={ov.bot.admin || ov.bot.manageRoles} t="Manage Roles" /><Perm ok={ov.bot.admin || ov.bot.viewChannel} t="View Channels" /></div>
          {ov.last && <div className={`${box} p-4 text-sm text-slate-300`}>Last run: <Chip s={ov.last.status === 'done' ? 'created' : ov.last.status} /> {new Date(ov.last.started).toLocaleString()}</div>}
          <button className={primary} onClick={() => setStep(1)}>Choose server type →</button>
        </div>}
        {step === 1 && <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{ov.presets.map((p: any) => <button key={p.id} onClick={() => pick(p.id)} aria-pressed={preset === p.id} className={`${box} p-4 text-left transition hover:border-violet-400/50 motion-reduce:transition-none ${preset === p.id ? '!border-violet-400 bg-violet-500/10' : ''}`}><div className="text-sm font-semibold text-white">{p.label}</div><div className="mt-1 text-xs text-slate-400">{p.blurb}</div><div className="mt-3 text-xs text-slate-500">{p.modules.length} modules · extra: {p.channels.length ? p.channels.map((c: string) => `#${c}`).join(' ') : 'none'}</div></button>)}</div>
          <div className="flex gap-2"><button className={btn} onClick={() => setStep(0)}>Back</button><button className={primary} disabled={!preset || busy} onClick={review}>{busy ? 'Checking…' : 'Review plan →'}</button></div>
        </div>}
        {step === 2 && plan && <div className="space-y-4">
          <section aria-label="Modules"><h3 className="mb-2 text-sm font-semibold text-white">Modules</h3><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{ov.modules.map((m: any) => { const on = mods.includes(m.id); return <label key={m.id} className={`${box} flex cursor-pointer items-start gap-3 p-3 ${on ? '!border-violet-400/60' : 'opacity-70'}`}><input type="checkbox" className="mt-1 accent-violet-500" checked={on} onChange={() => toggle(m.id)} /><span><span className="block text-sm text-white">{m.label}</span><span className="block text-xs text-slate-500">{m.desc}</span></span></label>; })}</div></section>
          <section aria-label="Checks" className={`${box} space-y-1 p-4`}>{plan.checks.map((c) => <div key={c.id} className="flex items-start gap-2 text-sm"><span className={c.ok ? 'text-emerald-300' : 'text-amber-300'} aria-label={c.ok ? 'passed' : 'warning'}>{c.ok ? '✓' : '!'}</span><span className="text-slate-300">{c.label}<span className="text-slate-500"> — {c.detail}</span></span></div>)}</section>
          <section aria-label="Preview"><h3 className="mb-2 text-sm font-semibold text-white">Channel & role preview</h3><div className={`${box} divide-y divide-white/5`}>{plan.items.length === 0 && <div className="p-4 text-sm text-slate-500">Nothing selected.</div>}{plan.items.map((i) => <div key={i.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm"><span className={i.parent || i.kind === 'config' ? 'pl-4 text-slate-300' : 'text-white'}>{prefix(i.kind)}{i.name}</span>{i.private && <span className="text-xs text-amber-300">private</span>}<Chip s={i.status} /><span className="text-xs text-slate-500">{i.reason ?? i.warn ?? ''}</span></div>)}</div></section>
          {plan.blockers.map((b) => <Notice key={b} kind="err">{b}</Notice>)}
          <p className="text-xs text-slate-500">{plan.summary.create} to create · {plan.summary.set} to configure · {plan.summary.exists + plan.summary.kept} already in place · {plan.summary.blocked} blocked. The plan is checked again against your live server when you start.</p>
          <div className="flex gap-2"><button className={btn} onClick={() => setStep(1)}>Back</button><button className={primary} disabled={!plan.canRun || busy} onClick={() => setAsk('run')}>{plan.canRun ? 'Start Auto Setup' : 'Nothing to do'}</button></div>
        </div>}
        {step === 3 && run && <RunView run={run} cancel={() => post(`/runs/${run.id}/cancel`, {}).then(() => api(`${base}/runs/${run.id}`).then(setRun)).catch((e) => toast('err', e.message))} undo={() => setAsk({ undo: run.id })} again={() => { setStep(0); setRun(null); load(); }} />}
      </>}
      {ask === 'run' && <Confirm title="Run Auto Setup?" confirm="Create it" busy={busy} onCancel={() => setAsk(null)} onConfirm={start}>ECLIPSE will create the {plan?.summary.create} missing items shown and configure {plan?.summary.set} unset settings. Existing channels, roles and settings are left alone. Each item is only reported done once Discord confirms it.</Confirm>}
      {ask && ask !== 'run' && <Confirm title="Undo this setup?" confirm="Undo" danger busy={busy} onCancel={() => setAsk(null)} onConfirm={() => undo(ask.undo)}>Removes only what this run created and that is still unused: empty channels, roles nobody has, and settings you have not changed since. Anything in use is kept.</Confirm>}
    </div>
  );
}
const Perm = ({ ok, t }: { ok: boolean; t: string }) => <span className={`flex items-center gap-1.5 ${ok ? 'text-emerald-300' : 'text-rose-300'}`}><span aria-hidden>{ok ? '✓' : '✕'}</span>{t}<span className="sr-only">{ok ? ' granted' : ' missing'}</span></span>;
function RunView({ run, cancel, undo, again }: { run: Run; cancel: () => void; undo: () => void; again: () => void }) {
  const done = run.steps.filter((s) => s.status !== 'pending').length, pct = run.steps.length ? Math.round((done / run.steps.length) * 100) : 0, live = run.status === 'running', failed = run.steps.filter((s) => s.status === 'failed').length;
  const title = live ? 'Setting up your server…' : run.status === 'done' ? 'Your server is set up' : run.status === 'partial' ? 'Finished with problems' : run.status === 'cancelled' ? 'Cancelled' : run.status === 'rolled_back' ? 'Undone' : 'Setup failed';
  return <div className="space-y-4">
    <div className={`${box} p-5`} role="status" aria-live="polite"><div className="flex items-center justify-between"><h3 className="text-lg font-semibold text-white">{title}</h3><span className="text-xs text-slate-400">{done}/{run.steps.length}</span></div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all motion-reduce:transition-none" style={{ width: `${pct}%` }} /></div>
      {!live && failed > 0 && <p className="mt-3 text-sm text-amber-300">{failed} step(s) failed. Those items were not created; everything else is confirmed.</p>}
      {!live && run.status === 'done' && <p className="mt-3 text-sm text-emerald-300">Every step was confirmed by Discord.</p>}</div>
    <div className={`${box} divide-y divide-white/5`}>{run.steps.map((s) => <div key={s.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm"><span className="text-white">{prefix(s.kind)}{s.name}</span><Chip s={s.status} /><span className="text-xs text-slate-500">{s.note ?? ''}</span></div>)}</div>
    <div className="flex gap-2">{live ? <button className={btn} onClick={cancel}>Cancel</button> : <><button className={primary} onClick={again}>Done</button>{run.status !== 'rolled_back' && run.steps.some((s) => ['created', 'set'].includes(s.status)) && <button className={btn} onClick={undo}>Undo this setup</button>}</>}</div>
    {!live && <p className="text-xs text-slate-500">Next: finish module details with /verify setup, /recruit setup and the tabs in this dashboard.</p>}
  </div>;
}
function History({ runs, undo }: { runs: Run[] | null; undo: (id: string) => void }) {
  if (!runs) return <Skeleton />; if (!runs.length) return <div className={`${box} p-6 text-sm text-slate-400`}>No Auto Setup runs yet.</div>;
  return <div className={`${box} divide-y divide-white/5`}>{runs.map((r) => <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"><span className="text-white">{new Date(r.started).toLocaleString()}</span><span className="text-slate-400">{r.preset}</span><Chip s={r.status === 'done' ? 'created' : r.status === 'running' ? 'pending' : r.status === 'partial' ? 'skipped' : r.status === 'rolled_back' ? 'rolled_back' : 'failed'} /><span className="text-xs text-slate-500">{r.status} · {r.steps.length} steps</span>{r.status !== 'running' && r.status !== 'rolled_back' && r.steps.some((s) => ['created', 'set'].includes(s.status)) && <button className={`${btn} ml-auto`} onClick={() => undo(r.id)}>Undo</button>}</div>)}</div>;
}
