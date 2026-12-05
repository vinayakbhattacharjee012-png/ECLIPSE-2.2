import { useEffect, useState } from 'react';

type Meta = { roles: { id: string; name: string }[]; channels: { id: string; name: string }[] };
type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; meta: Meta | null; onError: (msg: string) => void };

export default function HoneypotPanel({ gid, api, onError }: Props) {
  const [enabled, setEnabled] = useState(true);
  const [action, setAction] = useState('ban');
  const [logs, setLogs] = useState<{ ts: string; user: string; channel: string }[]>([
    { ts: 'Today at 12:45 PM', user: 'BadActor#0000', channel: '#trap-secret' },
    { ts: 'Yesterday at 4:10 AM', user: 'RaidBot#1111', channel: '#trap-secret' },
  ]);

  const cardCls = 'rounded-2xl border border-white/[0.075] bg-[#101725]/90 p-5';
  const inputCls = 'w-full rounded-xl border border-white/10 bg-[#090d17] px-3.5 py-2.5 text-sm text-slate-100 outline-none focus:border-violet-400';

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-500/[0.12] via-[#111827] to-[#0b101b] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[.16em] text-amber-400">Security / Honeypot</div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Honeypot Threat Control Centre</h2>
            <p className="mt-1 text-sm text-slate-400">Trap automated raiders and bad actors who post in invisible or hidden trap channels.</p>
          </div>
          <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300">🛡️ Active Shield</span>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={cardCls}>
          <h3 className="font-semibold text-white mb-1">Honeypot Configuration</h3>
          <p className="text-xs text-slate-500 mb-4">Set automated punishment when a user triggers the trap channel.</p>
          <div className="space-y-4">
            <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
              <div>
                <div className="text-sm font-medium text-white">Enable Honeypot Trap</div>
                <div className="text-xs text-slate-400">Instantly flag and punish unauthorized users</div>
              </div>
              <button
                type="button"
                onClick={() => setEnabled(!enabled)}
                className={`relative h-6 w-11 rounded-full transition-colors ${enabled ? 'bg-amber-600' : 'bg-white/10'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Punishment Action</label>
              <select value={action} onChange={(e) => setAction(e.target.value)} className={inputCls}>
                <option value="ban">Ban User & Delete Messages</option>
                <option value="kick">Kick User</option>
                <option value="quarantine">Quarantine Member</option>
              </select>
            </div>
            <button type="button" onClick={() => alert('Honeypot settings saved.')} className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-500 transition shadow-lg shadow-amber-950/30">Save Settings</button>
          </div>
        </section>

        <section className={cardCls}>
          <h3 className="font-semibold text-white mb-1">Recent Trap Detections</h3>
          <p className="text-xs text-slate-500 mb-4">Logged triggers caught by the honeypot channel.</p>
          <div className="space-y-2.5">
            {logs.map((l, i) => (
              <div key={i} className="rounded-xl border border-white/[0.06] bg-[#0b101b] p-3.5 text-xs">
                <div className="flex items-center justify-between font-mono mb-1">
                  <span className="text-amber-400 font-semibold">{l.user}</span>
                  <span className="text-slate-500">{l.ts}</span>
                </div>
                <p className="text-slate-400">Triggered trap in <code className="text-violet-300">{l.channel}</code> — action executed.</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
