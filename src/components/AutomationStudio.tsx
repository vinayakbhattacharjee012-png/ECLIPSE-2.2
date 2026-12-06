import { useEffect, useMemo, useState } from 'react';
import { Empty, Head, Notice, Skeleton, Stat, ago, box, btn, useLoad } from './AdminPanels';
import { blankDef, countSteps, input, summary, Steps, TriggerEditor, Vars, type Catalog, type Def, type Meta } from './AutomationBuilder';
import { Confirm } from './Confirm';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const HEALTH: Record<string, string> = { healthy: 'text-emerald-300', degraded: 'text-amber-300', failing: 'text-rose-300', idle: 'text-slate-500' };
const STATUS: Record<string, string> = { active: 'bg-emerald-500/15 text-emerald-300', draft: 'bg-slate-500/15 text-slate-300', paused: 'bg-amber-500/15 text-amber-300' };
const Pill = ({ s }: { s: string }) => <span className={`rounded-md px-2 py-0.5 text-xs ${STATUS[s] ?? 'bg-white/10'}`}>{s}</span>;
const when = (t: number | null) => (t ? new Date(t).toLocaleString() : '—');
const TABS: [string, string][] = [['overview', 'Overview'], ['workflows', 'My workflows'], ['builder', 'Builder'], ['templates', 'Templates'], ['library', 'Libraries'], ['history', 'Execution history'], ['scheduled', 'Scheduled jobs'], ['settings', 'Settings']];

/** Automation Studio: build, test, publish and monitor workflows. Everything shown comes from the bot's own records. */
export function AutomationStudio({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const base = `/api/dash/guild/${gid}`, [tab, setTab] = useState('overview');
  const [cat, setCat] = useState<Catalog | null>(null), [meta, setMeta] = useState<Meta | null>(null);
  const [edit, setEdit] = useState<{ id?: string; name: string; def: Def; saved: string } | null>(null), [ver, setVer] = useState(0);
  useEffect(() => { api(`${base}/auto/catalog`).then(setCat).catch((e) => onError(e.message)); api(`${base}/meta`).then(setMeta).catch((e) => onError(e.message)); }, [gid]);
  const refresh = () => setVer((v) => v + 1);
  const go = (t: string) => { if (tab === 'builder' && edit && JSON.stringify({ n: edit.name, d: edit.def }) !== edit.saved && t !== 'builder' && !window.confirm('You have unsaved changes in the builder. Leave anyway?')) return; setTab(t); };
  const open = (id: string | undefined, name: string, def: Def) => { setEdit({ id, name, def, saved: id ? JSON.stringify({ n: name, d: def }) : '' }); setTab('builder'); };
  if (!cat || !meta) return <div className="space-y-6"><Head t="Automation Studio" s="Build no-code workflows for your server." /><Skeleton /></div>;
  return (
    <div className="space-y-6">
      <Head t="Automation Studio" s="Triggers, conditions and actions that run on their own. Drafts never run until you publish." />
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-white/10">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-violet-400 text-white' : 'text-slate-400 hover:text-white'}`}>{l}</button>)}</div>
      {tab === 'overview' && <Overview gid={gid} api={api} onError={onError} ver={ver} go={go} />}
      {tab === 'workflows' && <Workflows gid={gid} api={api} onError={onError} ver={ver} refresh={refresh} open={open} go={go} />}
      {tab === 'builder' && <Builder gid={gid} api={api} cat={cat} meta={meta} edit={edit} setEdit={setEdit} refresh={refresh} open={open} />}
      {tab === 'templates' && <Templates gid={gid} api={api} cat={cat} open={open} />}
      {tab === 'library' && <Library cat={cat} />}
      {tab === 'history' && <History gid={gid} api={api} onError={onError} ver={ver} refresh={refresh} />}
      {tab === 'scheduled' && <Scheduled gid={gid} api={api} onError={onError} ver={ver} />}
      {tab === 'settings' && <Settings gid={gid} api={api} onError={onError} refresh={refresh} cat={cat} />}
    </div>
  );
}

function Overview({ gid, api, onError, ver, go }: any) {
  const [d] = useLoad<any>(gid, api, `auto/overview?v=${ver}`, onError);
  if (!d) return <Skeleton />;
  return (
    <div className="space-y-6">
      {!d.on && <Notice kind="err">Automation is switched off for this server. No workflow will run until you turn it on in Settings.</Notice>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat l="Active workflows" v={`${d.active} of ${d.workflows}`} onClick={() => go('workflows')} /><Stat l="Runs (24 h)" v={d.runs24h} onClick={() => go('history')} />
        <Stat l="Succeeded (24 h)" v={d.runs24h ? `${Math.round((d.ok24h / d.runs24h) * 100)}%` : '—'} /><Stat l="Failed (24 h)" v={d.failed24h} warn={d.failed24h > 0} onClick={() => go('history')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${box} p-5`} aria-label="Workflow health"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Workflow health</h3>
          {d.byWorkflow.length ? <ul className="space-y-2 text-sm">{d.byWorkflow.map((w: any) => <li key={w.id} className="flex items-center justify-between gap-3 text-slate-200"><span className="truncate">{w.name}</span><span className="flex items-center gap-2"><Pill s={w.status} /><span className={HEALTH[w.health]}>{w.health}</span></span></li>)}</ul> : <div className="text-sm text-slate-500">No workflows yet. Start from a template.</div>}
          <p className="mt-3 text-xs text-slate-500">Health is the success rate of the last 20 real runs. Average run time (24 h): {d.avgMs === null ? '—' : `${d.avgMs} ms`}.</p></section>
        <section className={`${box} p-5`} aria-label="Recent errors"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Recent errors</h3>
          {d.errors.length ? <ul className="space-y-2 text-sm text-slate-300">{d.errors.map((e: any) => <li key={e.id}><span className="text-rose-300">{e.name}</span> · {e.err}<div className="text-xs text-slate-500">{ago(e.ts)}</div></li>)}</ul> : <div className="text-sm text-slate-500">No failed runs recorded.</div>}</section>
      </div>
      <section className={`${box} p-5`} aria-label="Recent activity"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Recent activity</h3>
        {d.recent.length ? <ul className="divide-y divide-white/[0.06] text-sm text-slate-300">{d.recent.map((r: any) => <li key={r.id} className="flex items-center gap-3 py-2"><span aria-hidden>{r.ok ? '✅' : '❌'}</span><span className="truncate">{r.name}</span><span className="text-xs text-slate-500">{r.ms} ms</span><span className="ml-auto text-xs text-slate-500">{ago(r.ts)}</span></li>)}</ul> : <div className="text-sm text-slate-500">Nothing has run yet.</div>}</section>
    </div>
  );
}

function Workflows({ gid, api, onError, ver, refresh, open, go }: any) {
  const base = `/api/dash/guild/${gid}/auto`, [d] = useLoad<any>(gid, api, `auto/list?v=${ver}`, onError), [busy, setBusy] = useState(false), [ask, setAsk] = useState<any>(null);
  const post = async (path: string, ok: string) => { setBusy(true); try { const r = await api(`${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); toast('ok', ok); refresh(); return r; } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); setAsk(null); } };
  const edit = async (id: string) => { try { const w = await api(`${base}/wf/${id}`); open(w.id, w.name, w.draft); } catch (e) { onError((e as Error).message); } };
  if (!d) return <Skeleton />;
  return (
    <div className="space-y-4">
      <div className="flex justify-between gap-3"><p className="text-sm text-slate-400">{d.items.length} of {d.limits.workflows} workflows.</p><div className="flex gap-2"><button className={btn} onClick={() => go('templates')}>From template</button><button className={btn} onClick={() => open(undefined, '', blankDef())}>New workflow</button></div></div>
      {!d.items.length ? <Empty t="No workflows yet. Pick a template or start from scratch." /> : (
        <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Workflow', 'Status', 'Trigger', 'Health', 'Runs (24 h)', 'Last run', 'Next run', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.items.map((w: any) => <tr key={w.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-3"><b className="text-white">{w.name}</b>{w.dirty && w.status !== 'draft' && <span className="ml-2 text-xs text-amber-300">unpublished changes</span>}<div className="font-mono text-[10px] text-slate-500">{w.id} · v{w.version}</div></td>
            <td className="px-4 py-3"><Pill s={w.status} /></td><td className="px-4 py-3">{w.trigger}</td><td className={`px-4 py-3 ${HEALTH[w.health]}`}>{w.health}</td><td className="px-4 py-3">{w.runs24h}</td>
            <td className="px-4 py-3">{w.lastRun ? `${w.lastRun.ok ? '✅' : '❌'} ${ago(w.lastRun.ts)}` : '—'}</td><td className="px-4 py-3 whitespace-nowrap">{when(w.next)}</td>
            <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5"><button className={btn} disabled={busy} onClick={() => void edit(w.id)}>Edit</button>
              {w.status === 'active' && <button className={btn} disabled={busy} onClick={() => void post(`wf/${w.id}/pause`, 'Paused.')}>Pause</button>}
              {w.status === 'paused' && <button className={btn} disabled={busy} onClick={() => void post(`wf/${w.id}/resume`, 'Resumed.')}>Resume</button>}
              <button className={btn} disabled={busy} onClick={() => void post(`wf/${w.id}/duplicate`, 'Duplicated as a draft.')}>Duplicate</button>
              <button className={btn} disabled={busy} onClick={() => setAsk(w)}>Delete</button></div></td></tr>)}</tbody></table></div>)}
      {ask && <Confirm title={`Delete “${ask.name}”?`} danger confirm="Delete" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void post(`wf/${ask.id}/delete`, 'Deleted.')}>This removes the workflow and its schedule. Its past runs stay in the history.</Confirm>}
    </div>
  );
}

function Builder({ gid, api, cat, meta, edit, setEdit, refresh, open }: any) {
  const base = `/api/dash/guild/${gid}/auto`, [busy, setBusy] = useState(false), [err, setErr] = useState(''), [res, setRes] = useState<any>(null), [sample, setSample] = useState({ sample: 'hello world', priority: 'normal', count: 1 }), [ask, setAsk] = useState(false);
  const provides: string[] = useMemo(() => (edit ? cat.triggers.find((t: any) => t.id === edit.def.trigger.type)?.provides ?? [] : []), [edit?.def.trigger.type, cat]);
  if (!edit) return <Empty t="Open a workflow from My workflows, or start from a template, to edit it here." />;
  const snapshot = JSON.stringify({ n: edit.name, d: edit.def }), dirty = snapshot !== edit.saved, set = (patch: Partial<typeof edit>) => setEdit({ ...edit, ...patch }), setDef = (d: Partial<Def>) => set({ def: { ...edit.def, ...d } }), total = countSteps(edit.def.steps);
  const post = (path: string, body: object) => api(`${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const save = async (): Promise<string | null> => { setBusy(true); setErr(''); try { const r = await post('save', { id: edit.id, name: edit.name, def: edit.def }); setEdit({ ...edit, id: r.id, saved: snapshot }); refresh(); return r.id; } catch (e) { setErr((e as Error).message); return null; } finally { setBusy(false); } };
  const publish = async () => { setAsk(false); const id = await save(); if (!id) return; setBusy(true); try { await post(`wf/${id}/publish`, {}); toast('ok', 'Published. The workflow is live.'); refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const test = async () => { const id = edit.id ?? (await save()); if (!id) return; if (dirty && edit.id) { const s = await save(); if (!s) return; } setBusy(true); setErr(''); try { setRes(await post(`wf/${id}/test`, sample)); } catch (e) { setErr((e as Error).message); setRes(null); } finally { setBusy(false); } };
  const sum = summary(edit.def, cat, meta);
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3"><input aria-label="Workflow name" value={edit.name} maxLength={cat.limits.name} onChange={(e) => set({ name: e.target.value })} placeholder="Workflow name" className={`${input} min-w-[220px] flex-1 text-base`} />
          {dirty && <span className="text-xs text-amber-300">Unsaved changes</span>}</div>
        {err && <Notice kind="err">{err}</Notice>}
        <TriggerEditor t={edit.def.trigger} cat={cat} meta={meta} set={(t) => setDef({ trigger: t, steps: t.type === edit.def.trigger.type ? edit.def.steps : [] })} />
        <div className="pl-2 text-slate-600" aria-hidden>↓</div>
        <Steps steps={edit.def.steps} onChange={(s) => setDef({ steps: s })} provides={provides} meta={meta} cat={cat} depth={1} total={total} />
        <Vars v={edit.def.vars} set={(v) => setDef({ vars: v })} max={cat.limits.vars} />
        <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
          <button className={btn} disabled={busy || !edit.name.trim()} onClick={() => void save().then((id) => id && toast('ok', 'Draft saved.'))}>Save draft</button>
          <button className={btn} disabled={busy || !edit.name.trim()} onClick={() => void test()}>Test (dry run)</button>
          <button className={`${btn} border-violet-400/50 text-violet-200`} disabled={busy || !edit.name.trim()} onClick={() => setAsk(true)}>Publish</button>
          <button className={btn} disabled={busy} onClick={() => open(undefined, '', blankDef())}>Start over</button>
        </div>
        {res && (
          <section className={`${box} space-y-3 p-5`} aria-label="Test result"><h3 className="text-sm font-semibold text-white">Dry run · {res.ok ? 'passed' : 'a step failed'} · {res.ms} ms</h3>
            <ul className="space-y-1 text-sm">{res.steps.map((s: any, i: number) => <li key={i} className={s.ok ? 'text-slate-300' : 'text-rose-300'}><span aria-hidden>{s.ok ? '✓' : '✗'}</span> {s.label}{s.detail ? ` — ${s.detail}` : ''}{s.err ? ` — ${s.err}` : ''}</li>)}</ul>
            {!res.steps.length && <p className="text-sm text-slate-500">No steps ran.</p>}<p className="text-xs text-slate-500">{res.note}</p></section>)}
      </div>
      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <section className={`${box} p-4`} aria-label="Workflow preview"><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Live preview</h3>
          <pre className="whitespace-pre-wrap text-xs leading-6 text-slate-300">{sum.join('\n')}</pre><p className="mt-2 text-[11px] text-slate-500">{total} of {cat.limits.nodes} steps</p></section>
        <section className={`${box} space-y-2 p-4`} aria-label="Test inputs"><h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Test inputs</h3>
          {provides.includes('message') && <label className="block text-xs text-slate-400">Sample message<input aria-label="Sample message" value={sample.sample} maxLength={300} onChange={(e) => setSample({ ...sample, sample: e.target.value })} className={`${input} mt-1 w-full`} /></label>}
          {provides.includes('ticket') && <label className="block text-xs text-slate-400">Ticket priority<select aria-label="Sample priority" value={sample.priority} onChange={(e) => setSample({ ...sample, priority: e.target.value })} className={`${input} mt-1 w-full`}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</select></label>}
          {provides.includes('event') && <label className="block text-xs text-slate-400">Registrations<input aria-label="Sample registrations" type="number" min={0} value={sample.count} onChange={(e) => setSample({ ...sample, count: Number(e.target.value) })} className={`${input} mt-1 w-full`} /></label>}
          <p className="text-[11px] text-slate-500">A dry run uses your draft and you as the triggering member. Nothing is sent, changed or recorded.</p></section>
        <section className={`${box} p-4`} aria-label="Variables"><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Variables you can use</h3>
          <div className="flex flex-wrap gap-1">{cat.variables.filter((v: any) => !v.needs || provides.includes(v.needs)).map((v: any) => <code key={v.name} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-slate-300">{`{{${v.name}}}`}</code>)}</div></section>
      </aside>
      {ask && <Confirm title={`Publish “${edit.name}”?`} confirm="Publish" busy={busy} onCancel={() => setAsk(false)} onConfirm={() => void publish()}>The workflow goes live now and runs on its trigger. You can pause it at any time. Roles and channels are checked again against your permissions.</Confirm>}
    </div>
  );
}

function Templates({ gid, api, cat, open }: any) {
  const [busy, setBusy] = useState('');
  const use = async (id: string) => { setBusy(id); try { const t = await api(`/api/dash/guild/${gid}/auto/template/${id}`); open(undefined, t.name, t.def); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(''); } };
  return (
    <div className="space-y-3"><p className="text-sm text-slate-400">Templates open in the builder as a draft. Channels and roles are left blank on purpose: you choose them, review everything and publish yourself.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cat.templates.map((t: any) => (
        <div key={t.id} className={`${box} flex flex-col justify-between gap-3 p-5`}><div><h3 className="font-semibold text-white">{t.name}</h3><p className="mt-1 text-sm text-slate-400">{t.blurb}</p>
          <p className="mt-2 text-xs text-slate-500">Trigger: {cat.triggers.find((x: any) => x.id === t.trigger)?.label}{t.needs.length ? ` · you choose: ${t.needs.join(', ')}` : ''}</p></div>
          <button className={btn} disabled={busy === t.id} onClick={() => void use(t.id)}>{busy === t.id ? 'Opening…' : 'Customise & use'}</button></div>))}</div></div>
  );
}

function Library({ cat }: { cat: Catalog }) {
  return (
    <div className="space-y-6">
      <section className={`${box} overflow-x-auto`} aria-label="Trigger library"><h3 className="px-5 pt-5 text-xs font-semibold uppercase tracking-wider text-slate-500">Triggers</h3>
        <table className="mt-3 w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Trigger', 'Provides'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody>{cat.triggers.map((t) => <tr key={t.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-2.5">{t.label}</td><td className="px-4 py-2.5 text-slate-400">{t.provides.join(', ') || 'server only'}</td></tr>)}</tbody></table>
        <p className="px-5 pb-4 pt-2 text-xs text-slate-500">Message triggers need the Message Content intent; member triggers need Server Members. Ticket escalation, event creation and custom webhooks are not available yet.</p></section>
      <section className={`${box} overflow-x-auto`} aria-label="Action library"><h3 className="px-5 pt-5 text-xs font-semibold uppercase tracking-wider text-slate-500">Actions</h3>
        <table className="mt-3 w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Action', 'Needs', 'Settings'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody>{cat.actions.map((a) => <tr key={a.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-2.5">{a.label}</td><td className="px-4 py-2.5 text-slate-400">{a.needs.join(', ') || '—'}</td><td className="px-4 py-2.5 text-slate-400">{a.fields.map((f) => f.label).join(' · ') || '—'}</td></tr>)}</tbody></table></section>
      <section className={`${box} p-5`} aria-label="Safety rules"><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Built-in safety</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-300"><li>Bots never trigger workflows, and role changes made by automation do not trigger more workflows.</li><li>Roles with dangerous permissions are never assigned, and you can only assign roles below your own.</li><li>Pings are suppressed except the member and the role you choose. Variables are plain text, never code.</li>
          <li>At most {cat.limits.runsPerMinuteWorkflow} runs a minute per workflow, {cat.limits.runsPerMinuteGuild} per server, {cat.limits.actionsPerRun} actions per run, {cat.limits.nodes} steps per workflow.</li></ul></section>
    </div>
  );
}

function History({ gid, api, onError, ver, refresh }: any) {
  const [wf, setWf] = useState(''), [status, setStatus] = useState(''), [page, setPage] = useState(1), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<any>(null);
  const [list] = useLoad<any>(gid, api, 'auto/list', onError), [d] = useLoad<any>(gid, api, `auto/history?${new URLSearchParams({ wf, status, page: String(page) })}&v=${ver}`, onError);
  const retry = async (id: string) => { setBusy(true); try { const r = await api(`/api/dash/guild/${gid}/auto/wf/${id}/retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); toast(r.ok ? 'ok' : 'err', r.ok ? 'Retried successfully.' : 'Retried, but it failed again.'); refresh(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); setAsk(null); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3"><select aria-label="Workflow" value={wf} onChange={(e) => { setWf(e.target.value); setPage(1); }} className={input}><option value="">All workflows</option>{list?.items.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select aria-label="Result" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={input}><option value="">All results</option><option value="failed">Failed only</option><option value="ok">Succeeded only</option></select></div>
      {!d ? <Skeleton /> : !d.items.length ? <Empty t="No runs match." /> : (
        <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['When', 'Workflow', 'Trigger', 'Result', 'Time', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.items.map((r: any) => <><tr key={r.id} tabIndex={0} onClick={() => setOpen(open === r.id ? null : r.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(open === r.id ? null : r.id)} className="cursor-pointer border-t border-white/[0.06] text-slate-200 hover:bg-white/[0.03]"><td className="px-4 py-3 whitespace-nowrap">{ago(r.ts)}</td><td className="px-4 py-3">{r.name}{r.retryOf && <span className="ml-2 text-xs text-slate-500">retry of {r.retryOf}</span>}</td><td className="px-4 py-3">{r.trigger}</td><td className={`px-4 py-3 ${r.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{r.ok ? 'Succeeded' : 'Failed'}</td><td className="px-4 py-3">{r.ms} ms</td>
            <td className="px-4 py-3">{r.retryable && <button className={btn} disabled={busy} onClick={(e) => { e.stopPropagation(); setAsk(r); }}>Retry</button>}</td></tr>
            {open === r.id && <tr key={`${r.id}-d`} className="bg-white/[0.02]"><td colSpan={6} className="px-4 py-3 text-sm">{r.err && <div className="mb-2 text-rose-300">{r.err}</div>}{r.steps.length ? <ol className="space-y-1">{r.steps.map((s: any, i: number) => <li key={i} className={s.ok ? 'text-slate-300' : 'text-rose-300'}><span aria-hidden>{s.ok ? '✓' : '✗'}</span> {s.label}{s.detail ? ` — ${s.detail}` : ''}{s.err ? ` — ${s.err}` : ''}</li>)}</ol> : <span className="text-slate-500">No steps ran.</span>}</td></tr>}</>)}</tbody></table></div>)}
      {d && d.pages > 1 && <div className="flex items-center justify-between text-sm text-slate-400"><button className={btn} disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>Previous</button><span>Page {d.page} of {d.pages} · {d.total} runs</span><button className={btn} disabled={d.page >= d.pages} onClick={() => setPage(d.page + 1)}>Next</button></div>}
      <p className="text-xs text-slate-500">The bot keeps the last 200 runs per server. A retry runs the workflow again from the saved trigger details, so conditions are checked again.</p>
      {ask && <Confirm title="Retry this run?" confirm="Retry" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void retry(ask.id)}>“{ask.name}” will run again for the same member and message. Its actions will happen again if its conditions still pass.</Confirm>}
    </div>
  );
}

function Scheduled({ gid, api, onError, ver }: any) {
  const [d] = useLoad<any>(gid, api, `auto/scheduled?v=${ver}`, onError);
  if (!d) return <Skeleton />;
  const desc = (s: any) => (s.kind === 'once' ? `Once, ${when(s.at)}` : s.kind === 'interval' ? `Every ${s.minutes} min` : s.kind === 'daily' ? `Daily ${s.time} (${s.tz})` : `Weekly, day ${s.dow}, ${s.time} (${s.tz})`);
  return !d.items.length ? <Empty t="No scheduled workflows. Create one with the Scheduled trigger." /> : (
    <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Workflow', 'Status', 'Schedule', 'Next run', 'Last run'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
      <tbody>{d.items.map((w: any) => <tr key={w.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-3">{w.name}</td><td className="px-4 py-3"><Pill s={w.status} /></td><td className="px-4 py-3">{desc(w.schedule)}</td><td className="px-4 py-3 whitespace-nowrap">{w.status === 'active' ? when(w.next) : '—'}</td><td className="px-4 py-3">{w.last ? `${w.last.ok ? '✅' : '❌'} ${ago(w.last.ts)}` : '—'}</td></tr>)}</tbody></table>
      <p className="px-4 py-3 text-xs text-slate-500">Runs missed while the bot was offline for more than 10 minutes are skipped and recorded, then the next slot is scheduled. One-time workflows pause themselves after they run.</p></div>
  );
}

function Settings({ gid, api, onError, refresh, cat }: any) {
  const [d, load] = useLoad<any>(gid, api, 'auto/settings', onError), [busy, setBusy] = useState(false), [alertCh, setAlertCh] = useState<string | null>(null), [ask, setAsk] = useState(false);
  if (!d) return <Skeleton />;
  const ch = alertCh ?? d.alertChannel ?? '';
  const save = async (body: object, ok: string) => { setBusy(true); try { await api(`/api/dash/guild/${gid}/auto/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: d.on, alertChannel: ch, ...body }) }); toast('ok', ok); setAlertCh(null); await load(); refresh(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); setAsk(false); } };
  return (
    <div className="space-y-4">
      <section className={`${box} flex flex-wrap items-center justify-between gap-3 p-5`}><div><h3 className="font-semibold text-white">Automation is {d.on ? 'on' : 'off'}</h3><p className="text-sm text-slate-400">The master switch for this server. When off, nothing runs, including schedules (they are skipped).</p></div>
        <button className={`${btn} ${d.on ? 'border-rose-500/40 text-rose-300' : ''}`} disabled={busy} onClick={() => (d.on ? setAsk(true) : void save({ on: true }, 'Automation is on.'))}>{d.on ? 'Switch off' : 'Switch on'}</button></section>
      <section className={`${box} space-y-3 p-5`}><h3 className="font-semibold text-white">Failure alerts</h3><p className="text-sm text-slate-400">When a run fails, the bot posts a short note here. At most one per workflow every 10 minutes.</p>
        <div className="flex flex-wrap gap-2"><select aria-label="Alert channel" value={ch} onChange={(e) => setAlertCh(e.target.value)} className={input}><option value="">No alerts</option>{d.channels.map((c: any) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>
          <button className={btn} disabled={busy || ch === (d.alertChannel ?? '')} onClick={() => void save({}, 'Saved.')}>Save</button></div></section>
      <section className={`${box} p-5 text-sm text-slate-400`}><h3 className="mb-2 font-semibold text-white">Limits</h3>{cat.limits.workflows} workflows per server · {cat.limits.nodes} steps per workflow · {cat.limits.runsPerMinuteWorkflow} runs/min per workflow · {cat.limits.runsPerMinuteGuild} runs/min per server · run history keeps {cat.limits.history} runs.</section>
      {ask && <Confirm title="Switch automation off?" danger confirm="Switch off" busy={busy} onCancel={() => setAsk(false)} onConfirm={() => void save({ on: false }, 'Automation is off.')}>No workflow will run, and scheduled runs are skipped, until you switch it back on.</Confirm>}
    </div>
  );
}
