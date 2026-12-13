-- ECLIPSE per-item storage. Run once in the Supabase SQL editor. Safe to run again.
-- The bot copies its data here on the next start; the old single-row table (eclipse_store) is not changed or removed.
CREATE TABLE IF NOT EXISTS public.eclipse_kv (
  collection text        NOT NULL,
  key        text        NOT NULL,
  value      jsonb       NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection, key)
);
CREATE INDEX IF NOT EXISTS idx_eclipse_kv_updated ON public.eclipse_kv (updated_at DESC);
ALTER TABLE public.eclipse_kv ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.eclipse_kv FROM anon, authenticated;
