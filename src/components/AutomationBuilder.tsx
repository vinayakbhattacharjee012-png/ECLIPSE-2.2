import { useState } from 'react';
import { btn, box } from './AdminPanels';

export type Meta = { roles: { id: string; name: string; dangerous: boolean }[]; channels: { id: string; name: string }[] };
export type Catalog = { triggers: { id: string; label: string; provides: string[] }[]; actions: { id: string; label: string; needs: string[]; fields: { k: string; kind: string; req?: boolean; max?: number; min?: number; choices?: string[]; label: string }[] }[]; conditions: string[]; variables: { name: string; needs: string | null }[]; templates: any[]; limits: any };
export type Def = { trigger: any; steps: any[]; vars: Record<string, string> };

const sid = () => Math.random().toString(36).slice(2, 9);
export const input = 'rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white outline-none focus:border-violet-400';
const small = 'text-xs text-slate-400';
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LEAF_LABEL: Record<string, string> = { has_role: 'Member has role', no_role: 'Member does not have role', contains: 'Message contains', channel_is: 'Channel is', account_age_gte: 'Account is at least N days old', account_age_lt: 'Account is under N days old', ticket_priority: 'Ticket priority is', event_count_gte: 'Event registrations reach', members_multiple_of: 'Member count is a multiple of', prev_ok: 'Previous action succeeded', prev_failed: 'Previous action failed' };
const LEAF_NEEDS: Record<string, string[]> = { has_role: ['user'], no_role: ['user'], contains: ['message'], channel_is: ['channel'], account_age_gte: ['user'], account_age_lt: ['user'], ticket_priority: ['ticket'], event_count_gte: ['event'], members_multiple_of: [], prev_ok: [], prev_failed: [] };
export const TZ = ['UTC', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];

export const blankDef = (type = 'member_join'): Def => ({ trigger: { type }, steps: [], vars: {} });
const newLeaf = (provides: string[]) => (provides.includes('user') ? { t: 'has_role', roleId: '' } : { t: 'members_multiple_of', n: 100 });

function Field({ f, v, set, meta, add }: { f: any; v: any; set: (v: any) => void; meta: Meta; add?: boolean }) {
  const lbl = <span className={small}>{f.label}{f.req ? ' *' : ''}</span>;
  if (f.kind === 'channel') return <label className="block">{lbl}<select aria-label={f.label} value={v ?? ''} onChange={(e) => set(e.target.value)} className={`${input} mt-1 w-full`}><option value="">{f.req ? 'Choose…' : 'Default'}</option>{meta.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>;
  if (f.kind === 'role') return <label className="block">{lbl}<select aria-label={f.label} value={v ?? ''} onChange={(e) => set(e.target.value)} className={`${input} mt-1 w-full`}><option value="">{f.req ? 'Choose…' : 'None'}</option>{meta.roles.map((r) => <option key={r.id} value={r.id} disabled={add && r.dangerous}>{r.name}{add && r.dangerous ? ' (dangerous, not allowed)' : ''}</option>)}</select></label>;
  if (f.kind === 'long') return <label className="block">{lbl}<textarea aria-label={f.label} rows={3} maxLength={f.max} value={v ?? ''} onChange={(e) => set(e.target.value)} className={`${input} mt-1 w-full`} /><span className="text-[10px] text-slate-500">{String(v ?? '').length}/{f.max}</span></label>;
  if (f.kind === 'int') return <label className="block">{lbl}<input aria-label={f.label} type="number" min={f.min} max={f.max} value={v ?? ''} onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))} className={`${input} mt-1 w-full`} /></label>;
  if (f.kind === 'choice') return <label className="block">{lbl}<select aria-label={f.label} value={v ?? ''} onChange={(e) => set(e.target.value)} className={`${input} mt-1 w-full`}><option value="">Choose…</option>{f.choices.map((c: string) => <option key={c}>{c}</option>)}</select></label>;
  return <label className="block">{lbl}<input aria-label={f.label} maxLength={f.max} value={v ?? ''} onChange={(e) => set(e.target.value)} className={`${input} mt-1 w-full`} placeholder={f.kind === 'color' ? '#7c3aed' : ''} /></label>;
}

function Leaf({ x, set, del, provides, meta }: { x: any; set: (x: any) => void; del: () => void; provides: string[]; meta: Meta }) {
  const types = Object.keys(LEAF_LABEL).filter((t) => LEAF_NEEDS[t].every((n) => provides.includes(n)));
  const pick = (t: string) => set(t === 'has_role' || t === 'no_role' ? { t, roleId: '' } : t === 'contains' ? { t, words: '' } : t === 'channel_is' ? { t, channelId: '' } : t.startsWith('account_age') ? { t, days: 7 } : t === 'ticket_priority' ? { t, priority: 'high' } : t === 'prev_ok' || t === 'prev_failed' ? { t } : { t, n: t === 'members_multiple_of' ? 100 : 10 });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <select aria-label="Condition" value={x.t} onChange={(e) => pick(e.target.value)} className={input}>{types.map((t) => <option key={t} value={t}>{LEAF_LABEL[t]}</option>)}</select>
      {(x.t === 'has_role' || x.t === 'no_role') && <select aria-label="Role" value={x.roleId} onChange={(e) => set({ ...x, roleId: e.target.value })} className={input}><option value="">Choose role…</option>{meta.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
      {x.t === 'contains' && <input aria-label="Keywords" value={x.words} maxLength={300} placeholder="words, separated by commas" onChange={(e) => set({ ...x, words: e.target.value })} className={`${input} min-w-[220px]`} />}
      {x.t === 'channel_is' && <select aria-label="Channel" value={x.channelId} onChange={(e) => set({ ...x, channelId: e.target.value })} className={input}><option value="">Choose channel…</option>{meta.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>}
      {'days' in x && <input aria-label="Days" type="number" min={0} max={3650} value={x.days} onChange={(e) => set({ ...x, days: Number(e.target.value) })} className={`${input} w-24`} />}
      {x.t === 'ticket_priority' && <select aria-label="Priority" value={x.priority} onChange={(e) => set({ ...x, priority: e.target.value })} className={input}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</select>}
      {'n' in x && <input aria-label="Number" type="number" min={1} value={x.n} onChange={(e) => set({ ...x, n: Number(e.target.value) })} className={`${input} w-28`} />}
      <button className={btn} onClick={del} aria-label="Remove condition">Remove</button>
    </div>
  );
}

function Group({ g, set, provides, meta, depth, del }: { g: any; set: (g: any) => void; provides: string[]; meta: Meta; depth: number; del?: () => void }) {
  const items: any[] = g.items;
  return (
    <div className={`space-y-2 rounded-lg border border-white/10 p-3 ${depth > 1 ? 'bg-white/[0.02]' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">Match
        <select aria-label="Match mode" value={g.op} onChange={(e) => set({ ...g, op: e.target.value })} className={input}><option value="and">ALL of these (AND)</option><option value="or">ANY of these (OR)</option></select>
        {del && <button className={btn} onClick={del}>Remove group</button>}</div>
      {items.map((x, i) => 'op' in x
        ? <Group key={i} g={x} depth={depth + 1} provides={provides} meta={meta} set={(n) => set({ ...g, items: items.map((y, j) => (j === i ? n : y)) })} del={() => set({ ...g, items: items.filter((_, j) => j !== i) })} />
        : <Leaf key={i} x={x} provides={provides} meta={meta} set={(n) => set({ ...g, items: items.map((y, j) => (j === i ? n : y)) })} del={() => set({ ...g, items: items.filter((_, j) => j !== i) })} />)}
      <div className="flex gap-2">
        <button className={btn} disabled={items.length >= 10} onClick={() => set({ ...g, items: [...items, newLeaf(provides)] })}>+ Condition</button>
        {depth < 3 && <button className={btn} disabled={items.length >= 10} onClick={() => set({ ...g, items: [...items, { op: 'and', items: [newLeaf(provides)] }] })}>+ Nested group</button>}
      </div>
    </div>
  );
}

const count = (steps: any[]): number => steps.reduce((n, s) => n + 1 + (s.kind === 'if' ? count(s.then) + count(s.else) : 0), 0);

/** Recursive step list. Every change flows up through onChange, so nested branches edit exactly like the top level. */
export function Steps({ steps, onChange, provides, meta, cat, depth, total }: { steps: any[]; onChange: (s: any[]) => void; provides: string[]; meta: Meta; cat: Catalog; depth: number; total: number }) {
  const [adding, setAdding] = useState('');
  const allowed = cat.actions.filter((a) => a.needs.every((n) => provides.includes(n)));
  const put = (i: number, s: any) => onChange(steps.map((x, j) => (j === i ? s : x)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= steps.length) return; const c = [...steps]; [c[i], c[j]] = [c[j], c[i]]; onChange(c); };
  const copy = (i: number) => { const re = (s: any): any => (s.kind === 'if' ? { ...structuredClone(s), id: sid(), then: s.then.map(re), else: s.else.map(re) } : { ...structuredClone(s), id: sid() }); const c = [...steps]; c.splice(i + 1, 0, re(steps[i])); onChange(c); };
  const full = total >= cat.limits.nodes;
  return (
    <div className="space-y-3">
      {steps.map((s, i) => (
        <div key={s.id} className="relative border-l-2 border-violet-500/40 pl-4">
          <div className={`${box} space-y-3 p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-white">{s.kind === 'if' ? '◇ If' : `${i + 1}. ${cat.actions.find((a) => a.id === s.type)?.label ?? s.type}`}</div>
              <div className="flex gap-1.5"><button className={btn} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button><button className={btn} aria-label="Move down" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button className={btn} disabled={full} onClick={() => copy(i)}>Duplicate</button><button className={btn} onClick={() => onChange(steps.filter((_, j) => j !== i))}>Delete</button></div>
            </div>
            {s.kind === 'if' ? (
              <>
                <Group g={s.cond} depth={1} provides={provides} meta={meta} set={(g) => put(i, { ...s, cond: g })} />
                <div className="grid gap-3 lg:grid-cols-2">
                  <div><div className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">Then</div><Steps steps={s.then} onChange={(t) => put(i, { ...s, then: t })} provides={provides} meta={meta} cat={cat} depth={depth + 1} total={total} /></div>
                  <div><div className="mb-1 text-xs font-semibold uppercase tracking-wider text-amber-300">Else</div><Steps steps={s.else} onChange={(t) => put(i, { ...s, else: t })} provides={provides} meta={meta} cat={cat} depth={depth + 1} total={total} /></div>
                </div>
              </>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2"><span className={small}>Action</span><select aria-label="Action" value={s.type} onChange={(e) => put(i, { ...s, type: e.target.value, p: {} })} className={`${input} mt-1 w-full`}>{allowed.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
                {cat.actions.find((a) => a.id === s.type)?.fields.map((f) => <div key={f.k} className={f.kind === 'long' ? 'sm:col-span-2' : ''}><Field f={f} meta={meta} add={s.type === 'add_role'} v={s.p[f.k]} set={(v) => put(i, { ...s, p: { ...s.p, [f.k]: v } })} /></div>)}
              </div>
            )}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 border-l-2 border-dashed border-white/10 pl-4">
        <select aria-label="Add action" value={adding} disabled={full} onChange={(e) => { const t = e.target.value; setAdding(''); if (t) onChange([...steps, { kind: 'action', id: sid(), type: t, p: {} }]); }} className={input}><option value="">{full ? 'Step limit reached' : '+ Add action…'}</option>{allowed.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
        {depth < cat.limits.depth && <button className={btn} disabled={full} onClick={() => onChange([...steps, { kind: 'if', id: sid(), cond: { op: 'and', items: [newLeaf(provides)] }, then: [], else: [] }])}>+ If / else branch</button>}
      </div>
    </div>
  );
}

export function TriggerEditor({ t, set, cat, meta }: { t: any; set: (t: any) => void; cat: Catalog; meta: Meta }) {
  const msg = ['message_create', 'message_edit', 'message_delete', 'reaction_add', 'reaction_remove', 'ticket_open'].includes(t.type), react = t.type.startsWith('reaction'), role = t.type === 'role_added' || t.type === 'role_removed', sch = t.schedule;
  const setSch = (s: any) => set({ ...t, schedule: s });
  const kind = (k: string) => setSch(k === 'once' ? { kind: 'once', at: Date.now() + 3_600_000 } : k === 'interval' ? { kind: 'interval', minutes: 60 } : k === 'daily' ? { kind: 'daily', time: '09:00', tz: 'UTC' } : { kind: 'weekly', dow: 1, time: '09:00', tz: 'UTC' });
  const local = sch?.kind === 'once' ? new Date(sch.at - new Date(sch.at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
  return (
    <div className={`${box} space-y-3 border-violet-500/30 p-4`}>
      <div className="text-sm font-semibold text-white">⚡ When this happens</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={small}>Trigger</span><select aria-label="Trigger" value={t.type} onChange={(e) => set(e.target.value === 'schedule' ? { type: 'schedule', schedule: { kind: 'daily', time: '09:00', tz: 'UTC' } } : { type: e.target.value })} className={`${input} mt-1 w-full`}>{cat.triggers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        {msg && <label className="block"><span className={small}>Only in channel (optional)</span><select aria-label="Channel filter" value={t.channelId ?? ''} onChange={(e) => set({ ...t, channelId: e.target.value || undefined })} className={`${input} mt-1 w-full`}><option value="">Any channel</option>{meta.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>}
        {react && <label className="block"><span className={small}>Only this emoji (optional)</span><input aria-label="Emoji filter" maxLength={64} value={t.emoji ?? ''} onChange={(e) => set({ ...t, emoji: e.target.value || undefined })} className={`${input} mt-1 w-full`} placeholder="✅" /></label>}
        {role && <label className="block"><span className={small}>Role *</span><select aria-label="Watched role" value={t.roleId ?? ''} onChange={(e) => set({ ...t, roleId: e.target.value })} className={`${input} mt-1 w-full`}><option value="">Choose role…</option>{meta.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
        {t.type === 'schedule' && sch && (
          <>
            <label className="block"><span className={small}>Repeats</span><select aria-label="Schedule type" value={sch.kind} onChange={(e) => kind(e.target.value)} className={`${input} mt-1 w-full`}><option value="once">Once</option><option value="interval">Every N minutes</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
            {sch.kind === 'once' && <label className="block"><span className={small}>When (your browser time)</span><input aria-label="Run at" type="datetime-local" value={local} onChange={(e) => e.target.value && setSch({ kind: 'once', at: new Date(e.target.value).getTime() })} className={`${input} mt-1 w-full`} /></label>}
            {sch.kind === 'interval' && <label className="block"><span className={small}>Minutes (5–10080)</span><input aria-label="Interval minutes" type="number" min={5} max={10080} value={sch.minutes} onChange={(e) => setSch({ kind: 'interval', minutes: Number(e.target.value) })} className={`${input} mt-1 w-full`} /></label>}
            {(sch.kind === 'daily' || sch.kind === 'weekly') && <>
              {sch.kind === 'weekly' && <label className="block"><span className={small}>Day</span><select aria-label="Weekday" value={sch.dow} onChange={(e) => setSch({ ...sch, dow: Number(e.target.value) })} className={`${input} mt-1 w-full`}>{DOW.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>}
              <label className="block"><span className={small}>Time</span><input aria-label="Time" type="time" value={sch.time} onChange={(e) => setSch({ ...sch, time: e.target.value })} className={`${input} mt-1 w-full`} /></label>
              <label className="block"><span className={small}>Time zone</span><select aria-label="Time zone" value={sch.tz} onChange={(e) => setSch({ ...sch, tz: e.target.value })} className={`${input} mt-1 w-full`}>{[...new Set([sch.tz, ...TZ])].map((z) => <option key={z}>{z}</option>)}</select></label></>}
          </>)}
      </div>
    </div>
  );
}

export function Vars({ v, set, max }: { v: Record<string, string>; set: (v: Record<string, string>) => void; max: number }) {
  const [k, setK] = useState(''), [val, setVal] = useState(''), names = Object.keys(v), bad = k !== '' && !/^[a-z_][a-z0-9_]{0,23}$/.test(k);
  return (
    <div className={`${box} space-y-2 p-4`}><div className="text-sm font-semibold text-white">Custom variables</div><p className={small}>Use as {'{{var.name}}'}. Text only: they are never run as code.</p>
      {names.map((n) => <div key={n} className="flex items-center gap-2 text-sm text-slate-300"><code className="rounded bg-white/[0.06] px-1.5">{`{{var.${n}}}`}</code><span className="truncate">{v[n]}</span><button className={`${btn} ml-auto`} onClick={() => { const c = { ...v }; delete c[n]; set(c); }}>Remove</button></div>)}
      <div className="flex flex-wrap gap-2"><input aria-label="Variable name" value={k} onChange={(e) => setK(e.target.value.toLowerCase())} placeholder="name" className={`${input} w-36`} aria-invalid={bad} /><input aria-label="Variable value" value={val} maxLength={200} onChange={(e) => setVal(e.target.value)} placeholder="value" className={`${input} min-w-[160px] flex-1`} />
        <button className={btn} disabled={!k || bad || names.length >= max || k in v} onClick={() => { set({ ...v, [k]: val }); setK(''); setVal(''); }}>Add</button></div>
      {bad && <p className="text-xs text-rose-300">Lowercase letters, digits and _ only, max 24 characters.</p>}</div>
  );
}

/** Plain-language preview, updated live as the workflow is edited. */
export function summary(def: Def, cat: Catalog, meta: Meta): string[] {
  const ch = (id: string) => (id ? `#${meta.channels.find((c) => c.id === id)?.name ?? '?'}` : 'the channel it happened in'), ro = (id: string) => meta.roles.find((r) => r.id === id)?.name ?? '?';
  const leaf = (x: any): string => 'op' in x ? `(${x.items.map(leaf).join(x.op === 'and' ? ' AND ' : ' OR ')})` : ({ has_role: `member has ${ro(x.roleId)}`, no_role: `member lacks ${ro(x.roleId)}`, contains: `message contains “${x.words}”`, channel_is: `channel is ${ch(x.channelId)}`, account_age_gte: `account is ≥ ${x.days} days old`, account_age_lt: `account is < ${x.days} days old`, ticket_priority: `ticket is ${x.priority}`, event_count_gte: `registrations ≥ ${x.n}`, members_multiple_of: `member count is a multiple of ${x.n}`, prev_ok: 'previous action succeeded', prev_failed: 'previous action failed' } as Record<string, string>)[x.t] ?? x.t;
  const act = (s: any) => { const l = cat.actions.find((a) => a.id === s.type)?.label ?? s.type; return s.p.channelId ? `${l} in ${ch(s.p.channelId)}` : s.p.roleId ? `${l}: ${ro(s.p.roleId)}` : l; };
  const out: string[] = [`When: ${cat.triggers.find((t) => t.id === def.trigger.type)?.label ?? def.trigger.type}`];
  const walk = (steps: any[], pad: string) => steps.forEach((s) => { if (s.kind === 'if') { out.push(`${pad}If ${leaf(s.cond)}`); walk(s.then, `${pad}   `); if (s.else.length) { out.push(`${pad}Otherwise`); walk(s.else, `${pad}   `); } } else out.push(`${pad}→ ${act(s)}`); });
  walk(def.steps, ''); return out;
}
export { count as countSteps };
