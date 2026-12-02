import { useEffect, useState } from 'react';
import { Analytics, Logs } from './DashboardInsights';
import { Giveaways, Jail, Leveling, Quarantine, Shield, card as darkCard, type Meta } from './DashboardModules';
import { EIcon } from './components/EIcon';

interface Me { configured: boolean; user: { id: string; name: string; avatar: string | null } | null }
interface G { id: string; name: string; icon: string | null; members: number }
interface S {
  guild: G; rank: { tier: number; owner: boolean; security: boolean }; prefix: string;
  antinuke: { on: boolean; beast: boolean; recovery: boolean; autoLock: boolean; autoRestore: boolean; punish: string; whitelisted: number };
  antiraid: { on: boolean; active: boolean }; automod: Record<string, boolean>;
  backups: { hours: number; snapshots: number; latest: number | null; dmMe: boolean };
  incidents: { ts: number; guard: string; by: string; note: string }[]; counts: { autoresponders: number; tags: number };
}
let csrf = '';
const api = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', 'x-eclipse-dash': '1', 'x-eclipse-csrf': csrf, ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`); return j;
};
const card = darkCard;
const TABS = [['overview', 'Overview'], ['analytics', 'Analytics'], ['logs', 'Logs'], ['shield', 'Shield'], ['giveaways', 'Giveaways'], ['leveling', 'Leveling'], ['jail', 'Jail'], ['quarantine', 'Verification']] as const;
const Icon = ({ g, size = 'w-12 h-12' }: { g: G; size?: string }) => g.icon ? <img src={g.icon} alt="" className={`${size} rounded-xl`} /> : <div className={`${size} rounded-xl bg-violet-500/30 grid place-items-center font-bold`}>{g.name.slice(0, 1)}</div>;

function Toggle({ label, hint, on, disabled, lock, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; lock?: string; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 border-b border-white/[0.06] last:border-0">
      <div><div className="text-sm font-medium text-slate-100">{label}</div><div className="text-xs text-slate-400">{disabled && lock ? `🔒 ${lock}` : hint}</div></div>
      <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40 ${on ? 'bg-emerald-500' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

export function Dashboard() {
  const [me, setMe] = useState<Me | null>(null), [guilds, setGuilds] = useState<G[] | null>(null), [sel, setSel] = useState<string | null>(null);
  const [s, setS] = useState<S | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [prefix, setPrefix] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('overview'), [meta, setMeta] = useState<Meta | null>(null);
  const loginError = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('error');
  useEffect(() => { api('/api/dash/me').then((j) => { csrf = j.csrf ?? ''; setMe(j); }).catch(() => setMe({ configured: false, user: null })); }, []);
  useEffect(() => { if (me?.user) api('/api/dash/guilds').then((j) => setGuilds(j.guilds)).catch((e) => setErr(e.message)); }, [me]);
  useEffect(() => { if (sel) { setS(null); setMeta(null); setTab('overview'); api(`/api/dash/guild/${sel}`).then((j) => { setS(j); setPrefix(j.prefix); }).catch((e) => setErr(e.message)); api(`/api/dash/guild/${sel}/meta`).then(setMeta).catch(() => {}); } }, [sel]);
  const save = async (patch: Record<string, unknown>) => {
    if (!sel) return; setBusy(true); setErr('');
    try { const j = await api(`/api/dash/guild/${sel}`, { method: 'PATCH', body: JSON.stringify(patch) }); setS(j); setPrefix(j.prefix); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (!me) return <p className="text-slate-400">Loading…</p>;
  if (!me.user) return (
    <div className={`${card} text-center py-12`}>
      <div className="text-5xl"><EIcon n="shield" /></div><h1 className="mt-4 text-3xl font-bold text-slate-100">Eclipse Dashboard</h1>
      <p className="mt-2 text-slate-400">Manage anti-nuke, AutoMod, backups and more for every server you run.</p>
      {loginError && <p className="mt-4 text-sm text-red-400">Login didn't finish ({loginError}). Please try again.</p>}
      {me.configured ? <a href="/api/dash/login" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-6 py-3 font-semibold text-white hover:bg-[#4752c4]">Log in with Discord</a>
        : <p className="mt-6 text-sm text-amber-400">Login isn't set up yet: the bot owner needs to add DISCORD_CLIENT_SECRET and the redirect URL (see the setup notes).</p>}
    </div>
  );

  const head = (
    <div className="mb-6 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">{me.user.avatar && <img src={me.user.avatar} alt="" className="h-9 w-9 rounded-full" />}<span className="text-sm text-slate-300">Signed in as <b className="text-slate-100">{me.user.name}</b></span></div>
      <button onClick={() => api('/api/dash/logout', { method: 'POST' }).then(() => setMe({ ...me, user: null }))} className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06]">Log out</button>
    </div>
  );
  const banner = err && <div role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{err}</div>;

  if (!sel) return (
    <div>{head}{banner}
      <h1 className="text-3xl font-bold text-slate-100">Your servers</h1><p className="mt-1 mb-6 text-sm text-slate-400">Servers where you are the owner or have Manage Server, and Eclipse is a member.</p>
      {!guilds ? <p className="text-slate-400">Loading servers…</p> : !guilds.length ? <p className="text-slate-400">No servers found. Add Eclipse to a server you manage first.</p> : (
        <div className="grid gap-3 sm:grid-cols-2">{guilds.map((g) => (
          <button key={g.id} onClick={() => setSel(g.id)} className={`${card} flex items-center gap-4 text-left hover:bg-white/[0.07]`}>
            <Icon g={g} /><div><div className="font-semibold text-slate-100">{g.name}</div><div className="text-xs text-slate-400">{g.members.toLocaleString()} members</div></div><span className="ml-auto text-violet-300">Manage →</span>
          </button>))}</div>)}
    </div>
  );

  if (!s) return <div>{head}{banner}<p className="text-slate-400">Loading server…</p></div>;
  const a = s.antinuke, secLock = 'Owner or Extra Owner only', ownLock = 'Server owner only';
  const pct = Object.values(s.automod).filter(Boolean).length;
  return (
    <div className={busy ? 'opacity-80' : ''}>{head}
      <button onClick={() => { setSel(null); setS(null); }} className="mb-4 text-sm text-violet-300 hover:underline">← All servers</button>
      <div className="mb-6 flex items-center gap-4"><Icon g={s.guild} size="w-14 h-14" /><div><h1 className="text-2xl font-bold text-slate-100">{s.guild.name}</h1>
        <p className="text-sm text-slate-400">{s.guild.members.toLocaleString()} members · {a.on ? <span className="text-emerald-400"><EIcon n="shield" /> Protected</span> : <span className="text-amber-400"><EIcon n="warning" /> Anti-nuke off</span>}{s.antiraid.active && <span className="text-red-400"> · 🔴 Raid mode</span>}</p></div></div>
      {banner}
      <nav className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Modules">{TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? 'page' : undefined}
        className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-medium ${tab === k ? 'border-[#7C3AED] bg-[#7C3AED] text-white' : 'border-[#1E2433] bg-[#121620] text-slate-300 hover:bg-white/[0.06]'}`}>{l}</button>)}</nav>
      {tab === 'analytics' && <Analytics gid={sel} api={api} onError={setErr} />}
      {tab === 'logs' && <Logs gid={sel} api={api} onError={setErr} />}
      {tab === 'shield' && <Shield gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
      {tab === 'giveaways' && <Giveaways gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
      {tab === 'leveling' && <Leveling gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
      {tab === 'jail' && <Jail gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} />}
      {tab === 'quarantine' && <Quarantine gid={sel} api={api} meta={meta} onError={setErr} me={me.user.name} server={s.guild.name} />}
      {tab === 'overview' && <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}><h2 className="mb-1 font-semibold text-slate-100">Anti-Nuke Protection</h2>
          <Toggle label="Anti-Nuke" hint="Watch for mass deletes, bans, webhooks and bots" on={a.on} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antinuke: { on: v } })} />
          <Toggle label="Beast Mode" hint="First destructive action by anyone not whitelisted is punished" on={a.beast} disabled={!s.rank.owner} lock={ownLock} onChange={(v) => save({ antinuke: { beast: v } })} />
          <Toggle label="Recovery" hint="Recreate deleted channels and roles instantly; undo an attacker's bans" on={a.recovery} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antinuke: { recovery: v } })} />
          <Toggle label="Auto-lock" hint="Lock every channel when an attack is caught" on={a.autoLock} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antinuke: { autoLock: v } })} />
          <Toggle label="Auto-restore" hint="Restore missing items from the latest backup after an attack" on={a.autoRestore} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antinuke: { autoRestore: v } })} />
          <div className="flex items-center justify-between gap-4 pt-3"><div><div className="text-sm font-medium text-slate-100">Punishment</div><div className="text-xs text-slate-400">{s.rank.owner ? 'What happens to a caught attacker' : `🔒 ${ownLock}`}</div></div>
            <select value={a.punish} disabled={!s.rank.owner} onChange={(e) => save({ antinuke: { punish: e.target.value } })} className="rounded-lg border border-white/[0.08] bg-black/40 px-3 py-1.5 text-sm text-slate-100 disabled:opacity-40">
              {['quarantine', 'strip', 'kick', 'ban'].map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
          <p className="mt-3 text-xs text-slate-500">{a.whitelisted} whitelisted user/role(s). Manage the whitelist with /antinuke whitelist.</p>
        </section>
        <section className={card}><h2 className="mb-1 font-semibold text-slate-100">Anti-Raid & Backups</h2>
          <Toggle label="Anti-Raid" hint="Detect join surges and suspicious new accounts" on={s.antiraid.on} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ antiraid: { on: v } })} />
          <div className="flex items-center justify-between gap-4 py-3 border-b border-white/[0.06]"><div><div className="text-sm font-medium text-slate-100">Auto-backup</div><div className="text-xs text-slate-400">{s.backups.snapshots} snapshot(s){s.backups.latest ? ` · latest ${new Date(s.backups.latest).toLocaleString()}` : ''}</div></div>
            <select value={s.backups.hours} disabled={!s.rank.security} onChange={(e) => save({ backups: { hours: Number(e.target.value) } })} className="rounded-lg border border-white/[0.08] bg-black/40 px-3 py-1.5 text-sm text-slate-100 disabled:opacity-40">
              {[0, 6, 12, 24, 48, 168].map((h) => <option key={h} value={h}>{h === 0 ? 'Off' : h === 168 ? 'Weekly' : h === 24 ? 'Daily' : `Every ${h}h`}</option>)}</select></div>
          <Toggle label="Send backups to my DMs" hint="Get every auto-backup file privately" on={s.backups.dmMe} disabled={!s.rank.security} lock={secLock} onChange={(v) => save({ backups: { dmMe: v } })} />
        </section>
        <section className={card}><h2 className="mb-1 font-semibold text-slate-100">AutoMod <span className="text-xs font-normal text-slate-400">{pct}/{Object.keys(s.automod).length} rules on</span></h2>
          {Object.entries(s.automod).map(([k, v]) => <Toggle key={k} label={k[0].toUpperCase() + k.slice(1)} hint={`Filter ${k}`} on={v} onChange={(x) => save({ automod: { [k]: x } })} />)}
        </section>
        <section className={card}><h2 className="mb-3 font-semibold text-slate-100">General Settings</h2>
          <label className="text-sm text-slate-300" htmlFor="pfx">Command prefix</label>
          <div className="mt-1 flex gap-2"><input id="pfx" value={prefix} maxLength={8} onChange={(e) => setPrefix(e.target.value)} className="w-28 rounded-lg border border-white/[0.08] bg-black/40 px-3 py-1.5 font-mono text-slate-100" />
            <button disabled={prefix === s.prefix} onClick={() => save({ prefix })} className="rounded-lg bg-violet-500 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">Save</button></div>
          <p className="mt-4 text-sm text-slate-400">{s.counts.autoresponders} auto responder(s) · {s.counts.tags} tag(s)</p>
          <h3 className="mt-5 mb-2 text-sm font-semibold text-slate-100">Recent Incidents</h3>
          {s.incidents.length ? <ul className="space-y-2">{s.incidents.map((x, i) => <li key={i} className="text-xs text-slate-400"><span className="text-slate-200">{x.guard}</span> · {new Date(x.ts).toLocaleString()}<br />{x.note}</li>)}</ul> : <p className="text-xs text-slate-500">No incidents. All quiet.</p>}
        </section>
      </div>}
    </div>
  );
}
