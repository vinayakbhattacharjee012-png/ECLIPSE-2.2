import { useState, useEffect } from 'react';
import { RefreshCw, MessageSquare } from 'lucide-react';

interface TicketRecord {
  ticket_id: string;
  guild_id: string;
  channel_id: string;
  user_id: string;
  category_id: string;
  reason: string;
  status: 'active' | 'closed';
  claimed_by?: string;
  created_at: string;
}

interface TicketManagerPanelProps {
  sessionToken: string | null;
}

export function TicketManagerPanel({ sessionToken }: TicketManagerPanelProps) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'closed'>('active');
  const [loading, setLoading] = useState(true);

  const fetchTickets = () => {
    if (!sessionToken) return;
    setLoading(true);
    fetch('/api/tickets/records', {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => {
        setTickets(data.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchTickets();
  }, [sessionToken]);

  async function handleAction(ticketId: string, action: 'claim' | 'close') {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/tickets/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ ticketId, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      fetchTickets();
    } catch (err) {
      alert((err as Error).message);
    }
  }

  const filtered = tickets.filter((t) => {
    if (filterStatus === 'all') return true;
    return t.status === filterStatus;
  });

  return (
    <div className="space-y-6">
      <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#1E2433]">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-bold text-slate-100">Active &amp; Closed Tickets</h2>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Monitor, claim, or close support tickets managed by Eclipse across your servers.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center bg-[#0B0D12] border border-[#1E2433] rounded-xl p-1 text-xs">
              {(['active', 'closed', 'all'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilterStatus(s)}
                  className={`px-3.5 py-1.5 rounded-lg capitalize transition-colors ${
                    filterStatus === s ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={fetchTickets}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-300 bg-white/[0.06] hover:bg-white/[0.12] border border-[#1E2433] rounded-xl transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[#1E2433] rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0B0D12] border-b border-[#1E2433] text-slate-400 font-semibold">
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Ticket ID / Channel</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Opener User ID</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Staff Claim</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2433]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    {loading ? 'Loading tickets...' : 'No ticket records found.'}
                  </td>
                </tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.ticket_id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold font-mono ${
                          t.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                            : 'bg-slate-500/10 text-slate-400 border border-slate-500/30'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${t.status === 'active' ? 'bg-emerald-400' : 'bg-slate-400'}`} />
                        {t.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-300 font-bold">
                      #{t.ticket_id.slice(-6)}
                    </td>
                    <td className="py-3.5 px-4 text-indigo-300 font-semibold capitalize">
                      {t.category_id}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-400">
                      {t.user_id}
                    </td>
                    <td className="py-3.5 px-4 text-slate-200 max-w-xs truncate" title={t.reason}>
                      {t.reason}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-400">
                      {t.claimed_by ? `Staff <@${t.claimed_by}>` : 'Unclaimed'}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {t.status === 'active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAction(t.ticket_id, 'claim')}
                            className="px-3 py-1.5 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 rounded-lg transition-colors font-semibold"
                          >
                            Claim
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction(t.ticket_id, 'close')}
                            className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded-lg transition-colors font-semibold"
                          >
                            Close
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
