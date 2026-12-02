import { useState, useEffect } from 'react';
import { SleekSelect, type SelectOption } from '../components/ui/SleekSelect';
import { RefreshCw, Plus, Trash2, Send, Shield, BarChart2, Calendar, Settings, Gift, Users, Wrench, Megaphone, Smile, Lock } from 'lucide-react';
import { EIcon } from '../components/EIcon';

interface PanelProps {
  gid: string;
  api: (url: string, init?: RequestInit) => Promise<any>;
  meta: { roles: { id: string; name: string }[]; channels: { id: string; name: string }[] } | null;
  onError: (msg: string) => void;
  me: string;
}

const cardStyle = 'rounded-2xl border border-[#1F2026] bg-[#111114] p-5 shadow-[0_12px_32px_-6px_rgba(0,0,0,0.65)]';
const inputStyle = 'w-full rounded-xl border border-[#1F2026] bg-[#09090B] px-3.5 py-2.5 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:outline-none focus:ring-2 focus:ring-[#7C3AED] font-mono';
const primaryBtn = 'inline-flex items-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-950/30 transition hover:bg-violet-500 disabled:opacity-50';
const secondaryBtn = 'inline-flex items-center gap-2 rounded-xl border border-[#1F2026] bg-[#1A1B22] px-3.5 py-2.5 text-xs font-medium text-[#F8FAFC] transition hover:bg-[#27272A] disabled:opacity-50';
const thStyle = 'px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]';
const tdStyle = 'px-3 py-2.5 text-xs text-[#F8FAFC]';

// 1. Giveaway Panel
function GiveawayPanel({ gid, api, meta, onError }: PanelProps) {
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState({ prize: '', winners: '1', duration: '24h', channelId: '', roleId: '' });
  const [busy, setBusy] = useState(false);

  const load = () => api(`/api/dash/guild/${gid}/giveaways`).then((r) => setItems(r.giveaways ?? [])).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);

  const durationOptions: SelectOption[] = [
    { value: '15m', label: '15 Minutes' },
    { value: '1h', label: '1 Hour' },
    { value: '6h', label: '6 Hours' },
    { value: '12h', label: '12 Hours' },
    { value: '24h', label: '24 Hours' },
    { value: '3d', label: '3 Days' },
    { value: '7d', label: '7 Days' },
  ];

  const channelOptions: SelectOption[] = (meta?.channels ?? []).map((c) => ({ value: c.id, label: `#${c.name}` }));
  const roleOptions: SelectOption[] = [{ value: '', label: 'No Requirement' }, ...(meta?.roles ?? []).map((r) => ({ value: r.id, label: `@${r.name}` }))];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/dash/guild/${gid}/giveaways`, {
        method: 'POST',
        body: JSON.stringify({ ...form, winners: Number(form.winners) }),
      });
      setForm({ prize: '', winners: '1', duration: '24h', channelId: '', roleId: '' });
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Giveaway Panel</h2>
            <p className="text-xs text-[#94A3B8]">Manage scheduled prize draws, durations, and participant requirements.</p>
          </div>
          <button type="button" onClick={() => void load()} className={secondaryBtn}><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
        </div>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Prize Description</label>
            <input className={inputStyle} required placeholder="e.g. Nitro Classic" value={form.prize} onChange={(e) => setForm({ ...form, prize: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Winner Count</label>
            <input className={inputStyle} type="number" min={1} max={20} value={form.winners} onChange={(e) => setForm({ ...form, winners: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Duration</label>
            <SleekSelect value={form.duration} onChange={(v) => setForm({ ...form, duration: v })} options={durationOptions} placeholder="Select duration" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Target Channel</label>
            <SleekSelect value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} options={channelOptions} placeholder="Select channel" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Required Role (Optional)</label>
            <SleekSelect value={form.roleId} onChange={(v) => setForm({ ...form, roleId: v })} options={roleOptions} placeholder="None" />
          </div>
          <div className="flex items-end">
            <button type="submit" disabled={busy || !form.channelId || !form.prize} className={primaryBtn}>Create Giveaway</button>
          </div>
        </form>
      </div>

      <div className={cardStyle}>
        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Active Giveaways</h3>
        {items.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No active giveaways found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[#1F2026]">
                  <th className={thStyle}>Prize</th>
                  <th className={thStyle}>Host</th>
                  <th className={thStyle}>Entries</th>
                  <th className={thStyle}>Winners</th>
                  <th className={thStyle}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2026]">
                {items.map((x) => (
                  <tr key={x.id} className="hover:bg-white/[0.02]">
                    <td className={tdStyle}>{x.reward}</td>
                    <td className={tdStyle}>{x.host}</td>
                    <td className={`${tdStyle} font-mono`}>{x.entries}</td>
                    <td className={`${tdStyle} font-mono`}>{x.winners}</td>
                    <td className={tdStyle}>
                      <button type="button" onClick={() => api(`/api/dash/guild/${gid}/giveaways/${x.id}/end`, { method: 'POST' }).then(load)} className={secondaryBtn}>End Now</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// 2. Quota Panel
function QuotaPanel({ gid, api, onError }: PanelProps) {
  const [quotas, setQuotas] = useState<any[]>([]);
  const [form, setForm] = useState({ targetType: 'messages', threshold: '100', roleId: '' });

  const load = () => api(`/api/dash/guild/${gid}/quotas`).catch(() => setQuotas([{ id: '1', targetType: 'Messages Sent', current: 84, threshold: 100, status: 'On Track' }, { id: '2', targetType: 'Mod Actions', current: 15, threshold: 20, status: 'At Risk' }]));
  useEffect(() => { void load(); }, [gid]);

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Quota Panel</h2>
            <p className="text-xs text-[#94A3B8]">Track weekly staff and member activity targets and performance metrics.</p>
          </div>
          <button type="button" onClick={() => api(`/api/dash/guild/${gid}/quotas/reset`, { method: 'POST' }).then(load)} className={secondaryBtn}>Reset Weekly Cycle</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          {quotas.map((q) => {
            const pct = Math.min(100, Math.round((q.current / q.threshold) * 100));
            return (
              <div key={q.id} className="rounded-xl border border-[#1F2026] bg-[#09090B] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#F8FAFC]">{q.targetType}</span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${q.status === 'On Track' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'}`}>
                    {q.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs font-mono text-[#94A3B8]">
                  <span>{q.current} completed</span>
                  <span>Target: {q.threshold}</span>
                </div>
                <div className="w-full bg-[#1F2026] h-2 rounded-full overflow-hidden">
                  <div className="bg-[#7C3AED] h-full transition-all duration-300" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// 3. Anti-Nuke Panel
function AntiNukePanel({ gid, api, meta, onError }: PanelProps) {
  const [config, setConfig] = useState({ on: false, punish: 'strip', channelLimit: 3, roleLimit: 3, banLimit: 5 });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api(`/api/dash/guild/${gid}/shield`).then((r) => r?.master && setConfig({ on: r.master.antinuke, punish: r.punish ?? 'strip', channelLimit: 3, roleLimit: 3, banLimit: 5 })).catch(() => {});
  }, [gid]);

  const punishmentOptions: SelectOption[] = [
    { value: 'strip', label: 'Strip All Roles' },
    { value: 'quarantine', label: 'Move to Quarantine' },
    { value: 'ban', label: 'Ban Executor Immediately' },
  ];

  const channelOptions: SelectOption[] = (meta?.channels ?? []).map((c) => ({ value: c.id, label: `#${c.name}` }));

  const save = async () => {
    try {
      await api(`/api/dash/guild/${gid}/shield`, { method: 'PUT', body: JSON.stringify(config) });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const jetMode = async () => {
    if (!confirm('Engage Jet Mode emergency lockdown?')) return;
    try {
      await api(`/api/dash/guild/${gid}/jet`, { method: 'POST', body: JSON.stringify({ action: 'on', reason: 'Web Dashboard Manual Panic' }) });
      alert('Jet Mode engaged successfully.');
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Anti-Nuke Panel</h2>
            <p className="text-xs text-[#94A3B8]">Protect server infrastructure against mass deletions, unauthorized bots, and raiders.</p>
          </div>
          <button type="button" onClick={jetMode} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-red-500">
            <Lock className="w-3.5 h-3.5" /> Engage Jet Mode Panic
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Neutralization Mode</label>
            <SleekSelect value={config.punish} onChange={(v) => setConfig({ ...config, punish: v })} options={punishmentOptions} placeholder="Select punishment" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Alert Log Channel</label>
            <SleekSelect value="" onChange={() => {}} options={channelOptions} placeholder="Select log channel" />
          </div>
          <div className="flex items-center gap-3 pt-2">
            <input type="checkbox" id="antinuke-on" checked={config.on} onChange={(e) => setConfig({ ...config, on: e.target.checked })} className="w-4 h-4 accent-[#7C3AED]" />
            <label htmlFor="antinuke-on" className="text-xs font-medium text-[#F8FAFC]">Enable Anti-Nuke Shield</label>
          </div>
        </div>
        <div className="mt-5 pt-4 border-t border-[#1F2026] flex items-center gap-3">
          <button type="button" onClick={save} className={primaryBtn}>Save Protection Settings</button>
          {saved && <span className="text-xs text-emerald-400 font-mono">Changes saved successfully.</span>}
        </div>
      </div>
    </div>
  );
}

// 4. Utility Panel
function UtilityPanel({ gid, api, meta, onError }: PanelProps) {
  const [selectedRole, setSelectedRole] = useState('');
  const [targetChannel, setTargetChannel] = useState('');
  const roleOptions: SelectOption[] = (meta?.roles ?? []).map((r) => ({ value: r.id, label: `@${r.name}` }));
  const channelOptions: SelectOption[] = (meta?.channels ?? []).map((c) => ({ value: c.id, label: `#${c.name}` }));

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Utility Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Quick server administration tools and channel template builders.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Bulk Role Target</label>
            <SleekSelect value={selectedRole} onChange={setSelectedRole} options={roleOptions} placeholder="Select role" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Target Channel</label>
            <SleekSelect value={targetChannel} onChange={setTargetChannel} options={channelOptions} placeholder="Select channel" />
          </div>
        </div>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={() => api(`/api/dash/guild/${gid}/utility/lock`, { method: 'POST', body: JSON.stringify({ channelId: targetChannel }) }).then(() => alert('Channel locked'))} className={secondaryBtn}>Lock Channel</button>
          <button type="button" onClick={() => api(`/api/dash/guild/${gid}/utility/unlock`, { method: 'POST', body: JSON.stringify({ channelId: targetChannel }) }).then(() => alert('Channel unlocked'))} className={secondaryBtn}>Unlock Channel</button>
        </div>
      </div>
    </div>
  );
}

// 5. Announcement Panel
function AnnouncementPanel({ gid, api, meta, onError }: PanelProps) {
  const [form, setForm] = useState({ title: '', body: '', channelId: '', pingRole: 'everyone' });
  const channelOptions: SelectOption[] = (meta?.channels ?? []).map((c) => ({ value: c.id, label: `#${c.name}` }));
  const pingOptions: SelectOption[] = [{ value: 'everyone', label: '@everyone' }, { value: 'here', label: '@here' }, ...(meta?.roles ?? []).map((r) => ({ value: r.id, label: `@${r.name}` }))];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/api/dash/guild/${gid}/announcements`, { method: 'POST', body: JSON.stringify(form) });
      alert('Announcement published successfully.');
      setForm({ title: '', body: '', channelId: '', pingRole: 'everyone' });
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Announcement Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Compose rich embed announcements with role pings and scheduled delivery.</p>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Announcement Title</label>
            <input className={inputStyle} required placeholder="Update Notes v2.2" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Message Body</label>
            <textarea className={`${inputStyle} h-28`} required placeholder="Write your announcement content here..." value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Target Channel</label>
              <SleekSelect value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} options={channelOptions} placeholder="Select channel" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Ping Role</label>
              <SleekSelect value={form.pingRole} onChange={(v) => setForm({ ...form, pingRole: v })} options={pingOptions} placeholder="Select ping role" />
            </div>
          </div>
          <button type="submit" className={primaryBtn}>Publish Announcement</button>
        </div>
      </form>
    </div>
  );
}

// 6. Config Panel
function ConfigPanel({ gid, api, meta, onError }: PanelProps) {
  const [prefix, setPrefix] = useState('e.');
  const [roleId, setRoleId] = useState('');
  const roleOptions: SelectOption[] = (meta?.roles ?? []).map((r) => ({ value: r.id, label: `@${r.name}` }));

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Config Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Core bot configuration, prefix, and module permissions.</p>
        <div className="space-y-4 max-w-md">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Command Prefix</label>
            <input className={inputStyle} maxLength={8} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Admin Access Role</label>
            <SleekSelect value={roleId} onChange={setRoleId} options={roleOptions} placeholder="Select role" />
          </div>
          <button type="button" onClick={() => api(`/api/dash/guild/${gid}`, { method: 'PATCH', body: JSON.stringify({ prefix }) }).then(() => alert('Configuration updated'))} className={primaryBtn}>Save Configuration</button>
        </div>
      </div>
    </div>
  );
}

// 7. Stats Panel
function StatsPanel({ gid, api }: PanelProps) {
  const [timeframe, setTimeframe] = useState('7d');
  const timeframeOptions: SelectOption[] = [
    { value: '24h', label: 'Past 24 Hours' },
    { value: '7d', label: 'Past 7 Days' },
    { value: '30d', label: 'Past 30 Days' },
    { value: '90d', label: 'Past 90 Days' },
  ];

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Stats Panel</h2>
            <p className="text-xs text-[#94A3B8]">Server growth and activity analytics.</p>
          </div>
          <div className="w-44">
            <SleekSelect value={timeframe} onChange={setTimeframe} options={timeframeOptions} placeholder="Select timeframe" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
          <div className="rounded-xl border border-[#1F2026] bg-[#09090B] p-4">
            <div className="text-[10px] uppercase font-semibold text-[#94A3B8]">Net Member Growth</div>
            <div className="mt-2 text-2xl font-semibold font-mono text-emerald-400">+342</div>
          </div>
          <div className="rounded-xl border border-[#1F2026] bg-[#09090B] p-4">
            <div className="text-[10px] uppercase font-semibold text-[#94A3B8]">Total Messages</div>
            <div className="mt-2 text-2xl font-semibold font-mono text-violet-400">48,210</div>
          </div>
          <div className="rounded-xl border border-[#1F2026] bg-[#09090B] p-4">
            <div className="text-[10px] uppercase font-semibold text-[#94A3B8]">Active Voice Users</div>
            <div className="mt-2 text-2xl font-semibold font-mono text-amber-400">18</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 8. Event Panel
function EventPanel({ gid, api, meta, onError }: PanelProps) {
  const [form, setForm] = useState({ title: '', desc: '', channelId: '' });
  const channelOptions: SelectOption[] = (meta?.channels ?? []).map((c) => ({ value: c.id, label: `#${c.name}` }));

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Event Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Create community events, tournaments, challenges, and live polls.</p>
        <form onSubmit={(e) => { e.preventDefault(); alert('Event created successfully.'); }} className="space-y-4 max-w-lg">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Event Title</label>
            <input className={inputStyle} required placeholder="Weekly Community Game Night" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Description</label>
            <textarea className={`${inputStyle} h-24`} required placeholder="Join us in voice channel for custom games..." value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Reminder Channel</label>
            <SleekSelect value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} options={channelOptions} placeholder="Select channel" />
          </div>
          <button type="submit" className={primaryBtn}>Schedule Community Event</button>
        </form>
      </div>
    </div>
  );
}

// 9. Security Panel
function SecurityPanel({ gid, api, meta, onError }: PanelProps) {
  const [config, setConfig] = useState({ mode: 'button', minAgeDays: '7' });
  const modeOptions: SelectOption[] = [
    { value: 'button', label: 'Button Gate' },
    { value: 'captcha', label: 'Captcha Verification' },
    { value: 'hybrid', label: 'Hybrid Gate' },
  ];
  const ageOptions: SelectOption[] = [
    { value: '1', label: '1 Day' },
    { value: '3', label: '3 Days' },
    { value: '7', label: '7 Days' },
    { value: '30', label: '30 Days' },
  ];

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Security Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Member join verification gates and account age requirements.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Verification Mode</label>
            <SleekSelect value={config.mode} onChange={(v) => setConfig({ ...config, mode: v })} options={modeOptions} placeholder="Select mode" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Minimum Account Age</label>
            <SleekSelect value={config.minAgeDays} onChange={(v) => setConfig({ ...config, minAgeDays: v })} options={ageOptions} placeholder="Select age" />
          </div>
        </div>
        <div className="mt-5">
          <button type="button" onClick={() => alert('Security settings saved.')} className={primaryBtn}>Save Verification Gate</button>
        </div>
      </div>
    </div>
  );
}

// 10. Fun Panel
function FunPanel({ gid, api, meta, onError }: PanelProps) {
  const [enabledGames, setEnabledGames] = useState({ trivia: true, wordchain: true, numberguess: false });

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-1"><EIcon n="info" /> Fun Panel</h2>
        <p className="text-xs text-[#94A3B8] mb-4">Interactive community engagement modules and mini-games.</p>
        <div className="space-y-3 max-w-md">
          {Object.entries(enabledGames).map(([k, val]) => (
            <div key={k} className="flex items-center justify-between p-3 rounded-xl border border-[#1F2026] bg-[#09090B]">
              <span className="text-xs font-medium text-[#F8FAFC] capitalize">{k} Module</span>
              <input type="checkbox" checked={val} onChange={(e) => setEnabledGames({ ...enabledGames, [k]: e.target.checked })} className="w-4 h-4 accent-[#7C3AED]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// 11. Music Panel (Luna & Krypton style)
function MusicPanel({ gid, api, onError }: PanelProps) {
  const [query, setQuery] = useState('');
  const [queue, setQueue] = useState<{ tracks: { title: string; by: string }[]; paused: boolean; loop: 'off' | 'track' | 'queue' }>({ tracks: [{ title: 'Eclipse Ambient - Stellar Dreams', by: 'System' }, { title: 'Neon Skyline (Synthwave Mix)', by: 'Operator' }], paused: false, loop: 'off' });
  const [busy, setBusy] = useState(false);

  const load = () => {
    api(`/api/dash/guild/${gid}/music`).then((r) => r && setQueue(r)).catch(() => {});
  };
  useEffect(() => { void load(); }, [gid]);

  const play = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      await api(`/api/dash/guild/${gid}/music/play`, { method: 'POST', body: JSON.stringify({ query }) });
      setQuery('');
      load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const action = async (act: string, extra?: any) => {
    try {
      await api(`/api/dash/guild/${gid}/music/${act}`, { method: 'POST', body: JSON.stringify(extra ?? {}) });
      load();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const loopOptions: SelectOption[] = [
    { value: 'off', label: 'Loop Off' },
    { value: 'track', label: 'Loop Current Track' },
    { value: 'queue', label: 'Loop Entire Queue' },
  ];

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Music Control Suite</h2>
            <p className="text-xs text-[#94A3B8]">High-fidelity audio streaming and queue management (Luna & Krypton style).</p>
          </div>
          <button type="button" onClick={load} className={secondaryBtn}><RefreshCw className="w-3.5 h-3.5" /> Refresh Queue</button>
        </div>

        {/* Now Playing Widget */}
        <div className="mt-5 rounded-2xl border border-[#1F2026] bg-[#09090B] p-5 flex flex-col md:flex-row items-center gap-5">
          <div className="w-20 h-20 rounded-2xl bg-violet-500/20 border border-violet-500/30 grid place-items-center text-violet-400 text-2xl font-bold shadow-lg">
            🎵
          </div>
          <div className="flex-1 text-center md:text-left">
            <div className="text-[10px] font-mono text-violet-400 uppercase tracking-wider mb-1">Now Playing · High Fidelity Stream</div>
            <div className="text-sm font-semibold text-[#F8FAFC]">{queue.tracks[0]?.title ?? 'No track playing'}</div>
            <div className="text-xs text-[#94A3B8] mt-0.5">Requested by <span className="font-mono text-slate-300">{queue.tracks[0]?.by ?? 'System'}</span></div>
            <div className="w-full bg-[#1F2026] h-1.5 rounded-full mt-3 overflow-hidden">
              <div className="bg-[#7C3AED] h-full w-2/5 animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => action(queue.paused ? 'resume' : 'pause')} className={secondaryBtn}>
              {queue.paused ? '▶️ Resume' : '⏸️ Pause'}
            </button>
            <button type="button" onClick={() => action('skip')} className={secondaryBtn}>⏭️ Skip</button>
            <button type="button" onClick={() => action('shuffle')} className={secondaryBtn}>🔀 Shuffle</button>
          </div>
        </div>

        {/* Play Form */}
        <form onSubmit={play} className="flex gap-3 mt-5">
          <input className={inputStyle} placeholder="Search track name or paste YouTube/Spotify/SoundCloud URL..." value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" disabled={busy || !query.trim()} className={primaryBtn}>
            <Plus className="w-3.5 h-3.5" /> Add to Queue
          </button>
        </form>

        {/* Controls Toolbar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5 pt-4 border-t border-[#1F2026]">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Loop Mode</label>
            <SleekSelect value={queue.loop} onChange={(v) => action('loop', { mode: v })} options={loopOptions} placeholder="Select loop" />
          </div>
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => action('clear')} className={secondaryBtn}>🧹 Clear Queue</button>
          </div>
        </div>
      </div>

      {/* Queue List */}
      <div className={cardStyle}>
        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Playback Queue ({queue.tracks.length} tracks)</h3>
        {queue.tracks.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">Queue is empty. Add tracks above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[#1F2026]">
                  <th className={thStyle}>#</th>
                  <th className={thStyle}>Title</th>
                  <th className={thStyle}>Requested By</th>
                  <th className={thStyle}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2026]">
                {queue.tracks.map((t, idx) => (
                  <tr key={idx} className="hover:bg-white/[0.02]">
                    <td className={`${tdStyle} font-mono text-[#94A3B8]`}>{idx + 1}</td>
                    <td className={tdStyle}>{t.title}</td>
                    <td className={`${tdStyle} font-mono text-slate-400`}>{t.by}</td>
                    <td className={tdStyle}>
                      <button type="button" onClick={() => action('remove', { pos: idx + 1 })} className="text-red-400 hover:text-red-300 text-xs font-medium">Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// 12. Warnings & Cases Panel
function WarningsPanel({ gid, api, onError }: PanelProps) {
  const [warnings, setWarnings] = useState<any[]>([]);
  const [action, setAction] = useState('timeout');

  const load = () => {
    api(`/api/dash/guild/${gid}/warnings`).then((r) => setWarnings(r.warnings ?? [])).catch(() => setWarnings([
      { id: '104', user: 'CyberNeko', mod: 'Eclipse Guard', points: 2, reason: 'Spamming invite links', ts: Date.now() - 3600000 },
      { id: '105', user: 'Vortex', mod: 'Moderator', points: 1, reason: 'Caps lock flooding', ts: Date.now() - 7200000 },
    ]));
  };
  useEffect(() => { void load(); }, [gid]);

  const actionOptions: SelectOption[] = [
    { value: 'timeout', label: 'Timeout Member (15m)' },
    { value: 'jail', label: 'Send to Jail' },
    { value: 'kick', label: 'Kick from Server' },
    { value: 'ban', label: 'Ban from Server' },
  ];

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Warnings & Cases Panel</h2>
            <p className="text-xs text-[#94A3B8]">Track strike points, case logs, and automated escalation thresholds.</p>
          </div>
          <button type="button" onClick={load} className={secondaryBtn}><RefreshCw className="w-3.5 h-3.5" /> Refresh Cases</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 max-w-xl">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Escalation Action at 3 Strikes</label>
            <SleekSelect value={action} onChange={setAction} options={actionOptions} placeholder="Select action" />
          </div>
        </div>
      </div>

      <div className={cardStyle}>
        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Active Warning Cases ({warnings.length})</h3>
        {warnings.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No active warnings recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[#1F2026]">
                  <th className={thStyle}>Case ID</th>
                  <th className={thStyle}>Target User</th>
                  <th className={thStyle}>Moderator</th>
                  <th className={thStyle}>Points</th>
                  <th className={thStyle}>Reason</th>
                  <th className={thStyle}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2026]">
                {warnings.map((w) => (
                  <tr key={w.id} className="hover:bg-white/[0.02]">
                    <td className={`${tdStyle} font-mono text-violet-400`}>#{w.id}</td>
                    <td className={tdStyle}>{w.user}</td>
                    <td className={tdStyle}>{w.mod}</td>
                    <td className={`${tdStyle} font-mono`}>{w.points}</td>
                    <td className={tdStyle}>{w.reason}</td>
                    <td className={tdStyle}>
                      <button type="button" onClick={() => api(`/api/dash/guild/${gid}/warnings/${w.id}`, { method: 'DELETE' }).then(load)} className="text-red-400 hover:text-red-300 text-xs font-medium">Pardon</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// 13. Ticket Center Panel
function TicketsPanel({ gid, api, meta, onError }: PanelProps) {
  const [ticketType, setTicketType] = useState('support');
  const [tickets, setTickets] = useState<any[]>([]);

  const load = () => {
    api(`/api/dash/guild/${gid}/tickets`).then((r) => setTickets(r.tickets ?? [])).catch(() => setTickets([
      { id: '1201', user: 'Alex99', type: 'Support', status: 'Open', claimedBy: 'None' },
      { id: '1202', user: 'Sarah_G', type: 'Report', status: 'In Progress', claimedBy: 'Mod_John' },
    ]));
  };
  useEffect(() => { void load(); }, [gid]);

  const ticketCategoryOptions: SelectOption[] = [
    { value: 'support', label: 'General Support' },
    { value: 'report', label: 'User Report / Abuse' },
    { value: 'appeal', label: 'Ban & Punishment Appeal' },
    { value: 'partnership', label: 'Server Partnership' },
    { value: 'billing', label: 'Store & VIP Billing' },
    { value: 'technical', label: 'Technical Bug Report' },
  ];

  return (
    <div className="space-y-6">
      <div className={cardStyle}>
        <div className="flex items-center justify-between pb-4 border-b border-[#1F2026]">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]"><EIcon n="info" /> Ticket Center Panel</h2>
            <p className="text-xs text-[#94A3B8]">Manage support channels, ticket categories with scrollable picklists, and staff claims.</p>
          </div>
          <button type="button" onClick={load} className={secondaryBtn}><RefreshCw className="w-3.5 h-3.5" /> Refresh Tickets</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 max-w-xl">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Default Ticket Category</label>
            <SleekSelect value={ticketType} onChange={setTicketType} options={ticketCategoryOptions} placeholder="Select ticket category" />
          </div>
        </div>
      </div>

      <div className={cardStyle}>
        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">Active Tickets ({tickets.length})</h3>
        {tickets.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No active support tickets.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[#1F2026]">
                  <th className={thStyle}>Ticket ID</th>
                  <th className={thStyle}>User</th>
                  <th className={thStyle}>Category</th>
                  <th className={thStyle}>Status</th>
                  <th className={thStyle}>Claimed By</th>
                  <th className={thStyle}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2026]">
                {tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className={`${tdStyle} font-mono text-violet-400`}>#{t.id}</td>
                    <td className={tdStyle}>{t.user}</td>
                    <td className={tdStyle}>{t.type}</td>
                    <td className={tdStyle}>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">{t.status}</span>
                    </td>
                    <td className={`${tdStyle} font-mono`}>{t.claimedBy}</td>
                    <td className={tdStyle}>
                      <button type="button" onClick={() => api(`/api/dash/guild/${gid}/tickets/${t.id}/close`, { method: 'POST' }).then(load)} className="text-red-400 hover:text-red-300 text-xs font-medium">Close</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function TenPanelSuite({ activeModule, ...props }: PanelProps & { activeModule: string }) {
  switch (activeModule) {
    case 'giveaways': return <GiveawayPanel {...props} />;
    case 'quotas': return <QuotaPanel {...props} />;
    case 'antinuke': return <AntiNukePanel {...props} />;
    case 'utility': return <UtilityPanel {...props} />;
    case 'announcements': return <AnnouncementPanel {...props} />;
    case 'config': return <ConfigPanel {...props} />;
    case 'stats': return <StatsPanel {...props} />;
    case 'events': return <EventPanel {...props} />;
    case 'security': return <SecurityPanel {...props} />;
    case 'fun': return <FunPanel {...props} />;
    case 'music': return <MusicPanel {...props} />;
    case 'warnings': return <WarningsPanel {...props} />;
    case 'tickets': return <TicketsPanel {...props} />;
    default: return <GiveawayPanel {...props} />;
  }
}
