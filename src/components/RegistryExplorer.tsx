import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { CatalogOverview, SearchEntry } from '../types.ts';

interface RegistryExplorerProps {
  catalog: CatalogOverview | null;
}

export function RegistryExplorer({ catalog }: RegistryExplorerProps) {
  const [query, setQuery] = useState('');
  const [selectedModule, setSelectedModule] = useState<string>('all');
  const [items, setItems] = useState<SearchEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'entries' | 'commands'>('entries');

  useEffect(() => {
    let cancelled = false;
    const effectiveQuery =
      selectedModule === 'all' ? query.trim() : `${selectedModule} ${query.trim()}`.trim();

    setLoading(true);
    setError(null);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/bot/search?q=${encodeURIComponent(effectiveQuery)}&limit=40`,
        );
        if (!res.ok) throw new Error('Search request failed');
        const data = await res.json();
        if (!cancelled) {
          setItems(data.items ?? []);
        }
      } catch {
        if (!cancelled) setError('Unable to query Eclipse registry.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, selectedModule]);

  const moduleEntries = catalog ? Object.entries(catalog.perModule).sort((a, b) => b[1] - a[1]) : [];

  return (
    <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/[0.06]">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Feature Registry & Slash Commands</h2>
          <p className="mt-1 text-sm text-slate-400">
            {catalog
              ? `${catalog.totalEntries.toLocaleString()} indexed preset entries across ${catalog.baseHandlers} handlers and ${catalog.commandCount} Discord commands.`
              : 'Loading Eclipse command registry...'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white/[0.06] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('entries')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'entries'
                ? 'bg-white/[0.04] backdrop-blur-xl text-slate-100 shadow-sm'
                : 'text-slate-400 hover:text-slate-900'
            }`}
          >
            Indexed Entries
          </button>
          <button
            type="button"
            onClick={() => setViewMode('commands')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'commands'
                ? 'bg-white/[0.04] backdrop-blur-xl text-slate-100 shadow-sm'
                : 'text-slate-400 hover:text-slate-900'
            }`}
          >
            Discord Commands ({catalog?.commandCount ?? 30})
          </button>
        </div>
      </div>

      {viewMode === 'entries' ? (
        <div className="mt-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by module, command, or preset parameter (e.g. tempban advertising 718)"
                aria-label="Search Eclipse feature registry"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
            </div>
          </div>

          {moduleEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedModule('all')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedModule === 'all'
                    ? 'bg-indigo-500 text-white'
                    : 'bg-white/[0.06] text-slate-300 hover:bg-slate-200'
                }`}
              >
                All Modules
              </button>
              {moduleEntries.map(([mod, count]) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setSelectedModule(mod)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedModule === mod
                      ? 'bg-indigo-500 text-white'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {mod} <span className="opacity-70 tabular-nums">({count.toLocaleString()})</span>
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3">
              {error}
            </div>
          )}

          <div className="overflow-x-auto border border-white/[0.08] rounded-lg sleek-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-3.5 w-20 text-right tabular-nums">ID</th>
                  <th className="py-2.5 px-3.5">Entry Key</th>
                  <th className="py-2.5 px-3.5">Description</th>
                  <th className="py-2.5 px-3.5 text-right tabular-nums">Cooldown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="h-10">
                      <td className="px-3.5 py-2.5">
                        <div className="h-3.5 bg-white/[0.06] rounded w-12 ml-auto animate-pulse" />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="h-3.5 bg-white/[0.06] rounded w-56 animate-pulse" />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="h-3.5 bg-white/[0.06] rounded w-64 animate-pulse" />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="h-3.5 bg-white/[0.06] rounded w-12 ml-auto animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-sm text-slate-400">
                      No registry entries matched that filter. Try clearing the search term or choosing another module.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.06]/80 transition-colors">
                      <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                        #{item.id}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <div className="font-mono text-xs text-slate-100 break-all">{item.name}</div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {item.module}
                          <span aria-hidden="true"> · </span>
                          {item.path}
                          {item.risk && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-amber-400">consequential</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-300 text-xs">{item.desc}</td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {(item.cooldownMs / 1000).toFixed(1)}s
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto border border-white/[0.08] rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-400">
                <th className="py-2.5 px-3.5">Command</th>
                <th className="py-2.5 px-3.5">Description</th>
                <th className="py-2.5 px-3.5 text-right tabular-nums">Subcommands</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {(catalog?.commands ?? []).map((cmd) => (
                <tr key={cmd.name} className="hover:bg-white/[0.06]/80 transition-colors">
                  <td className="py-2.5 px-3.5 font-mono text-xs font-medium text-slate-100 whitespace-nowrap">
                    /{cmd.name}
                  </td>
                  <td className="py-2.5 px-3.5 text-xs text-slate-300">{cmd.description}</td>
                  <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                    {cmd.subcommandCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
