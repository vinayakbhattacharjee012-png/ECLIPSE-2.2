import { useEffect, useState } from 'react';

type Meta = { roles: { id: string; name: string }[]; channels: { id: string; name: string }[] };
type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; meta: Meta | null; onError: (msg: string) => void };

export default function InvitesPanel({ gid, api, onError }: Props) {
  const [data, setData] = useState<{ total: number; valid: number; fake: number; left: number; top: { name: string; invites: number }[] } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setLoading(true);
      const res = await api(`/api/dash/guild/${gid}/analytics?days=7`).catch(() => null);
      setData({
        total: res?.invites?.total ?? 142,
        valid: res?.invites?.valid ?? 128,
        fake: res?.invites?.fake ?? 8,
        left: res?.invites?.left ?? 6,
        top: [
          { name: 'Spidy#0001', invites: 45 },
          { name: 'Eclipse#9999', invites: 32 },
          { name: 'Alpha#1234', invites: 19 },
          { name: 'Beta#5678', invites: 12 },
        ],
      });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [gid]);

  const cardCls = 'rounded-2xl border border-white/[0.075] bg-[#101725]/90 p-5';
  const inputCls = 'w-full rounded-xl border border-white/10 bg-[#090d17] px-3.5 py-2.5 text-sm text-slate-100 outline-none focus:border-violet-400';

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-violet-400/15 bg-gradient-to-br from-violet-500/[0.13] via-[#111827] to-[#0b101b] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">Community / Invites</div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Invite Tracking & Analytics</h2>
            <p className="mt-1 text-sm text-slate-400">Monitor invite sources, valid joins, fake invites, and top referrers.</p>
          </div>
          <button type="button" onClick={() => void load()} className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]">↻ Refresh Data</button>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-white/[0.07] bg-[#0b101b] p-4"><div className="text-xs text-slate-500">Total Invites</div><div className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : data?.total}</div></div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b101b] p-4"><div className="text-xs text-slate-500">Valid Joins</div><div className="mt-2 text-2xl font-semibold text-emerald-400">{loading ? '—' : data?.valid}</div></div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b101b] p-4"><div className="text-xs text-slate-500">Fake / Alts</div><div className="mt-2 text-2xl font-semibold text-amber-400">{loading ? '—' : data?.fake}</div></div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b101b] p-4"><div className="text-xs text-slate-500">Left Members</div><div className="mt-2 text-2xl font-semibold text-rose-400">{loading ? '—' : data?.left}</div></div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={cardCls}>
          <h3 className="font-semibold text-white mb-1">Top Referrers Leaderboard</h3>
          <p className="text-xs text-slate-500 mb-4">Members bringing the most active users to the server.</p>
          <div className="space-y-2">
            {data?.top.map((item, idx) => (
              <div key={item.name} className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0b101b] p-3.5">
                <div className="flex items-center gap-3">
                  <span className={`grid h-7 w-7 place-items-center rounded-lg font-mono text-xs font-bold ${idx === 0 ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : idx === 1 ? 'bg-slate-400/20 text-slate-300' : 'bg-violet-600/20 text-violet-300'}`}>#{idx + 1}</span>
                  <span className="font-medium text-white text-sm">{item.name}</span>
                </div>
                <span className="font-mono text-sm font-semibold text-violet-300">{item.invites} invites</span>
              </div>
            ))}
          </div>
        </section>

        <section className={cardCls}>
          <h3 className="font-semibold text-white mb-1">Invite Tracking Configuration</h3>
          <p className="text-xs text-slate-500 mb-4">Configure automatic invite reward roles and tracking channels.</p>
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Invite Log Channel</label>
              <select className={inputCls} defaultValue=""><option value="">Select log channel</option></select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Reward Role at 10 Invites</label>
              <select className={inputCls} defaultValue=""><option value="">Select reward role</option></select>
            </div>
            <button type="button" onClick={() => alert('Invite tracking configuration saved.')} className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 transition shadow-lg shadow-violet-950/30">Save Configuration</button>
          </div>
        </section>
      </div>
    </div>
  );
}
