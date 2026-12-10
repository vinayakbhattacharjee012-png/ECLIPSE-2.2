import { useCallback, useEffect, useState } from 'react';

const HELP: Record<string, string> = {
  DISCORD_CLIENT_SECRET: 'Discord Developer Portal → OAuth2 → Client Secret. Enables dashboard login. Write-only: it is never shown again.',
  CLIENT_ID: 'Application ID. Powers the Add to Discord invite button and dashboard login.',
  SUPPORT_URL: 'https:// invite link to your support server (shown on the Support page).',
  AI_API_URL: 'OpenAI-compatible /chat/completions URL. Powers the website assistant and the bot’s /ai commands.',
  AI_API_KEY: 'Key for that AI endpoint. Write-only. Stays on the server.',
  AI_MODEL: 'Model name your AI endpoint expects.',
  APP_URL: 'This site’s public URL, e.g. https://your-site.onrender.com (used by keep-alive and sitemap).',
};

/** Operator-only: write-only settings stored server-side. Needs an unlocked operator session. */
export function SiteSettings({ sessionToken }: { sessionToken: string | null }) {
  const [set, setSet] = useState<Record<string, boolean>>({}), [vals, setVals] = useState<Record<string, string>>({}), [msg, setMsg] = useState<Record<string, string>>({});
  const auth = { Authorization: `Bearer ${sessionToken}` };
  const load = useCallback(() => { if (sessionToken) fetch('/api/operator/settings', { headers: auth }).then((r) => r.json()).then((d) => setSet(Object.fromEntries(d.keys.map((k: { key: string; set: boolean }) => [k.key, k.set])))).catch(() => {}); }, [sessionToken]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  if (!sessionToken) return null;
  const save = async (key: string, value: string) => {
    setMsg((m) => ({ ...m, [key]: 'Saving…' }));
    const r = await fetch('/api/operator/settings', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) });
    const d = await r.json().catch(() => ({}));
    setMsg((m) => ({ ...m, [key]: r.ok ? (value ? 'Saved.' : 'Cleared.') : d.error || 'Failed.' })); setVals((v) => ({ ...v, [key]: '' })); load();
  };
  return (
    <section className="mb-6 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-6">
      <h2 className="text-lg font-semibold text-slate-100">Site settings</h2>
      <p className="mt-1 text-sm text-slate-400">Saved on the server and applied immediately. A real environment variable of the same name takes priority. On hosts with temporary disks, re-enter after a redeploy.</p>
      <div className="mt-4 space-y-4">
        {Object.keys(HELP).map((key) => (
          <form key={key} onSubmit={(e) => { e.preventDefault(); void save(key, vals[key] ?? ''); }} className="space-y-1.5">
            <label htmlFor={`s-${key}`} className="flex items-center gap-2 font-mono text-xs text-slate-200">{key}<span className={set[key] ? 'text-emerald-400' : 'text-amber-400'}>{set[key] ? '● set' : '○ not set'}</span></label>
            <div className="flex gap-2">
              <input id={`s-${key}`} type={/SECRET|_KEY/.test(key) ? 'password' : 'text'} autoComplete="off" value={vals[key] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [key]: e.target.value }))} placeholder={set[key] ? 'Enter a new value to replace' : 'Enter value'} className="min-w-0 flex-1 border px-3 py-2 text-sm" />
              <button type="submit" disabled={!vals[key]} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Save</button>
              {set[key] && <button type="button" onClick={() => void save(key, '')} className="rounded-xl border border-white/[0.1] px-3 py-2 text-sm text-slate-300">Clear</button>}
            </div>
            <p className="text-xs text-slate-500" aria-live="polite">{msg[key] || HELP[key]}</p>
          </form>
        ))}
      </div>
    </section>
  );
}
