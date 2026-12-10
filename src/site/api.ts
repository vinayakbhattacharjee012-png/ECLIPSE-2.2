// One fetch client for the whole site: timeout, cancellation, de-duplication, short cache, and retries for safe (GET) requests only.
export class ApiError extends Error {
  constructor(public kind: 'network' | 'timeout' | 'http' | 'auth', public status = 0, message = 'Request failed') { super(message); }
}
const inflight = new Map<string, Promise<unknown>>();
const cache = new Map<string, { at: number; data: unknown }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const clearApiCache = () => cache.clear();

export interface ApiOpts { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; timeoutMs?: number; retries?: number; ttlMs?: number; signal?: AbortSignal; headers?: Record<string, string> }

async function once<T>(url: string, o: ApiOpts): Promise<T> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort('timeout'), o.timeoutMs ?? 10_000), onAbort = () => ctl.abort('cancelled');
  o.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const r = await fetch(url, { method: o.method ?? 'GET', signal: ctl.signal, credentials: 'same-origin', headers: { ...(o.body ? { 'Content-Type': 'application/json' } : {}), ...o.headers }, body: o.body ? JSON.stringify(o.body) : undefined });
    if (r.status === 401) { window.dispatchEvent(new Event('eclipse:auth-expired')); throw new ApiError('auth', 401, 'Your session expired. Sign in again.'); }
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) { const j = await r.json().catch(() => null); throw new ApiError('http', r.status, (j && typeof j.error === 'string' && j.error) || `The server answered ${r.status}.`); }
    return (await r.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (o.signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    throw new ApiError(ctl.signal.reason === 'timeout' ? 'timeout' : 'network', 0, ctl.signal.reason === 'timeout' ? 'The server took too long to respond.' : 'Could not reach the server.');
  } finally { clearTimeout(t); o.signal?.removeEventListener('abort', onAbort); }
}

export async function api<T>(url: string, o: ApiOpts = {}): Promise<T> {
  if ((o.method ?? 'GET') !== 'GET') return once<T>(url, { ...o, retries: 0 }); // never auto-retry actions that change data
  const hit = cache.get(url); if (hit && Date.now() - hit.at < (o.ttlMs ?? 15_000)) return hit.data as T;
  const dup = inflight.get(url); if (dup) return dup as Promise<T>;
  const run = (async () => {
    const tries = o.retries ?? 2;
    for (let i = 0; ; i++) {
      try { const d = await once<T>(url, o); cache.set(url, { at: Date.now(), data: d }); return d; }
      catch (e) { if (i >= tries || (e instanceof ApiError && (e.kind === 'auth' || (e.kind === 'http' && e.status < 500))) || (e as Error).name === 'AbortError') throw e; await sleep(300 * 2 ** i + Math.random() * 150); }
    }
  })().finally(() => inflight.delete(url));
  inflight.set(url, run); return run;
}
