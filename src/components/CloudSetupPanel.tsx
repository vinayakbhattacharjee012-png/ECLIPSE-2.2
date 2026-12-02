import { useMemo, useState } from 'react';
import { Check, Cloud, Copy, Database, Download, HardDrive, RefreshCw, Terminal } from 'lucide-react';
import type { BotStatusResponse, HealthResponse } from '../types.ts';

type CloudProvider = 'oracle' | 'gcp' | 'docker' | 'supabase';
type RunMode = 'full' | 'bot-only';
type GcpRegion = 'us-west1-b' | 'us-central1-a' | 'us-east1-b';

interface CloudSetupPanelProps {
  botStatus: BotStatusResponse | null;
  health: HealthResponse | null;
  onRefresh: () => void;
  onOpenSecrets: () => void;
}

const SUPABASE_SCHEMA_SQL = `-- Eclipse Discord Bot — Supabase Schema (run once in Supabase SQL Editor)
CREATE TABLE IF NOT EXISTS public.guild_configs (
  guild_id   text        NOT NULL,
  section    text        NOT NULL,
  config     jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, section)
);

CREATE TABLE IF NOT EXISTS public.command_settings (
  guild_id      text        NOT NULL,
  command_name  text        NOT NULL,
  enabled       boolean     NOT NULL DEFAULT true,
  cooldown_ms   integer     NOT NULL DEFAULT 0,
  allowed_roles jsonb       NOT NULL DEFAULT '[]'::jsonb,
  settings      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, command_name)
);

CREATE TABLE IF NOT EXISTS public.bot_state (
  state_key  text        PRIMARY KEY,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.action_logs (
  id          bigserial   PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  guild_id    text        NOT NULL DEFAULT 'global',
  channel_id  text,
  actor_id    text        NOT NULL DEFAULT 'system',
  actor_tag   text,
  target_id   text,
  action_type text        NOT NULL DEFAULT 'command',
  category    text        NOT NULL DEFAULT 'server',
  source      text        NOT NULL DEFAULT 'bot',
  phase       text        NOT NULL DEFAULT 'ok',
  feature     text        NOT NULL DEFAULT 'unknown',
  detail      text,
  metadata    jsonb       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_action_logs_guild_created  ON public.action_logs (guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_logs_actor_created  ON public.action_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_logs_type_created   ON public.action_logs (action_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_logs_target_created ON public.action_logs (target_id, created_at DESC) WHERE target_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.eclipse_store (
  store_key  text        PRIMARY KEY,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.guild_configs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.command_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_state        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.action_logs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eclipse_store    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_panels    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_records   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.guild_configs    FROM anon, authenticated;
REVOKE ALL ON public.command_settings FROM anon, authenticated;
REVOKE ALL ON public.bot_state        FROM anon, authenticated;
REVOKE ALL ON public.action_logs      FROM anon, authenticated;
REVOKE ALL ON public.eclipse_store    FROM anon, authenticated;
REVOKE ALL ON public.ticket_panels    FROM anon, authenticated;
REVOKE ALL ON public.ticket_records   FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.ticket_panels (
  guild_id         text        NOT NULL,
  channel_id       text        NOT NULL,
  support_role_id  text,
  log_channel_id   text,
  title            text        NOT NULL DEFAULT 'Support Tickets',
  description      text        NOT NULL DEFAULT 'Select a category below to open a private support ticket.',
  categories       jsonb       NOT NULL DEFAULT '[]'::jsonb,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id)
);

CREATE TABLE IF NOT EXISTS public.ticket_records (
  ticket_id    text        PRIMARY KEY,
  guild_id     text        NOT NULL,
  channel_id   text        NOT NULL,
  user_id      text        NOT NULL,
  category_id  text        NOT NULL,
  reason       text        NOT NULL,
  status       text        NOT NULL DEFAULT 'active',
  claimed_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz
);
`;

function sanitizeRepoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'https://github.com/YOUR_USERNAME/YOUR_ECLIPSE_REPO.git';
  // Prevent shell metacharacters from breaking copy-paste commands
  return trimmed.replace(/[`$;&|<>\\\n\r'"]/g, '');
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CloudSetupPanel({
  botStatus,
  health,
  onRefresh,
  onOpenSecrets,
}: CloudSetupPanelProps) {
  const [provider, setProvider] = useState<CloudProvider>('oracle');
  const [repoUrl, setRepoUrl] = useState('');
  const [runMode, setRunMode] = useState<RunMode>('full');
  const [gcpZone, setGcpZone] = useState<GcpRegion>('us-west1-b');
  const [dailyProcessRestart, setDailyProcessRestart] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const safeRepo = useMemo(() => sanitizeRepoUrl(repoUrl), [repoUrl]);
  const modeFlag = runMode === 'bot-only' ? ' --bot-only' : '';
  const pm2App = runMode === 'bot-only' ? 'eclipse-bot-only' : 'eclipse-server';

  const envTemplate = useMemo(
    () => `# Eclipse 24/7 Production Environment (fill values directly on your VPS — never commit .env)
NODE_ENV=production
PORT=3000

# Required Discord credentials
DISCORD_TOKEN=
CLIENT_ID=
DEV_GUILD_ID=
ECLIPSE_ADMIN_SECRET=
AUTO_REGISTER_COMMANDS=1

# Required Supabase persistence (server-only)
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

# Daily 24h RAM reset (0 = zero-downtime cache sweep + GC, 1 = clean process restart every 24h)
DAILY_PROCESS_RESTART=${dailyProcessRestart ? '1' : '0'}
`,
    [dailyProcessRestart],
  );

  const oracleBootstrapCmd = useMemo(
    () => `git clone '${safeRepo}' eclipse && cd eclipse
chmod +x deploy/setup-vps.sh
./deploy/setup-vps.sh${modeFlag}
# Fill DISCORD_TOKEN, CLIENT_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ECLIPSE_ADMIN_SECRET:
nano .env
./deploy/setup-vps.sh${modeFlag}
pm2 startup && pm2 save`,
    [safeRepo, modeFlag],
  );

  const oracleFirewallCmd = `sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3000 -j ACCEPT
sudo netfilter-persistent save`;

  const gcpCreateVmCmd = useMemo(
    () => `gcloud compute instances create eclipse-bot \\
  --zone=${gcpZone} \\
  --machine-type=e2-micro \\
  --boot-disk-type=pd-standard \\
  --boot-disk-size=30GB \\
  --image-family=ubuntu-2404-lts-amd64 \\
  --image-project=ubuntu-os-cloud`,
    [gcpZone],
  );

  const gcpSwapAndBootstrapCmd = useMemo(
    () => `# 1. Add 1 GB swap so npm build never runs out of RAM on e2-micro
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 2. Clone and bootstrap Eclipse 24/7
git clone '${safeRepo}' eclipse && cd eclipse
chmod +x deploy/setup-vps.sh
./deploy/setup-vps.sh${modeFlag}
nano .env
./deploy/setup-vps.sh${modeFlag}
pm2 startup && pm2 save`,
    [safeRepo, modeFlag],
  );

  const dockerRunCmd = useMemo(
    () => `git clone '${safeRepo}' eclipse && cd eclipse
cp .env.example .env && nano .env
docker build -t eclipse-bot .
docker run -d \\
  --name eclipse \\
  --restart unless-stopped \\
  --env-file .env \\
  -e DAILY_PROCESS_RESTART=${dailyProcessRestart ? '1' : '0'} \\
  -p 3000:3000 \\
  eclipse-bot`,
    [safeRepo, dailyProcessRestart],
  );

  const verifyCmd = `curl http://127.0.0.1:3000/health
pm2 logs ${pm2App} --lines 30`;

  function copyBlock(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  return (
    <div className="space-y-6">
      {/* Live Cloud Readiness */}
      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.06]">
          <div>
            <h2 className="text-xl font-semibold text-slate-100">
              24/7 Cloud Deployment Workspace
            </h2>
            <p className="mt-1 text-sm text-slate-400 max-w-2xl">
              Generate exact setup commands, download your `.env` template and Supabase SQL schema, and move Eclipse onto a permanent Always Free Oracle Cloud or Google Cloud VM.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Check Status</span>
            </button>
            <button
              type="button"
              onClick={onOpenSecrets}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-violet-500 hover:bg-violet-400 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>Manage Secrets</span>
            </button>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3.5">
            <dt className="text-xs text-slate-400">Discord Gateway</dt>
            <dd className="mt-1.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
              {botStatus?.state === 'ready'
                ? `Connected · ${botStatus.guildCount} guild(s)`
                : botStatus?.hasToken
                  ? `Token set (${botStatus.state})`
                  : 'Awaiting DISCORD_TOKEN'}
            </dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3.5">
            <dt className="text-xs text-slate-400">Supabase Database</dt>
            <dd className="mt-1.5 font-mono text-sm font-semibold text-slate-100">
              {health?.dbConnected ? 'Connected · Persistent' : 'Not configured yet'}
            </dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3.5">
            <dt className="text-xs text-slate-400">Current RAM Usage</dt>
            <dd className="mt-1.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
              {health ? `${health.rssMb} MB RSS · 256 MB cap` : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3.5">
            <dt className="text-xs text-slate-400">Daily 24h RAM Reset</dt>
            <dd className="mt-1.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
              {health?.lastDailyRamReset
                ? `${health.lastDailyRamReset.beforeRssMb} → ${health.lastDailyRamReset.afterRssMb} MB`
                : 'Active · Every 24h'}
            </dd>
          </div>
        </dl>
      </section>

      {/* Deployment Configuration Inputs */}
      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex-1 min-w-0">
            <label htmlFor="cloud-repo-url" className="block text-sm font-medium text-slate-200">
              Your Git Repository URL
            </label>
            <p className="mt-0.5 text-xs text-slate-400">
              Export this project to GitHub first, then paste the repository URL below to personalize every setup command.
            </p>
            <input
              id="cloud-repo-url"
              type="url"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/your-username/eclipse-bot.git"
              className="mt-2 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2.5 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-black/30 border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={() => setRunMode('full')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  runMode === 'full'
                    ? 'bg-violet-500 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Console + Bot
              </button>
              <button
                type="button"
                onClick={() => setRunMode('bot-only')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  runMode === 'bot-only'
                    ? 'bg-violet-500 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Headless Bot Only
              </button>
            </div>

            <button
              type="button"
              onClick={() => setDailyProcessRestart((v) => !v)}
              aria-pressed={dailyProcessRestart}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                dailyProcessRestart
                  ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                  : 'bg-black/30 border-white/[0.1] text-slate-300 hover:text-slate-100'
              }`}
            >
              24h Reset: {dailyProcessRestart ? 'Full Process Restart' : 'Zero-Downtime GC'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.06]">
          <div className="text-xs text-slate-400">
            Ready-made repo files included: <span className="font-mono text-slate-300">deploy/setup-vps.sh</span> ·{' '}
            <span className="font-mono text-slate-300">deploy/ecosystem.config.cjs</span> ·{' '}
            <span className="font-mono text-slate-300">Dockerfile</span> ·{' '}
            <span className="font-mono text-slate-300">supabase/schema.sql</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadTextFile('.env.template', envTemplate)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download .env Template</span>
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile('eclipse-supabase-schema.sql', SUPABASE_SCHEMA_SQL)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download schema.sql</span>
            </button>
          </div>
        </div>
      </section>

      {/* Provider Selector + Step-by-Step Commands */}
      <section className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-black/30 border border-white/[0.08] rounded-lg w-fit">
          {(
            [
              ['oracle', 'Oracle Cloud Always Free', Cloud],
              ['gcp', 'Google Cloud Always Free', HardDrive],
              ['docker', 'Docker Container', Terminal],
              ['supabase', 'Supabase SQL Schema', Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setProvider(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                provider === id
                  ? 'bg-violet-500 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {provider === 'oracle' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                01. Create Your Always Free Oracle Cloud VM
              </h3>
              <p className="mt-1 text-sm text-slate-400">
                Oracle Cloud Console → Compute → Instances → Create Instance · Image: Ubuntu 24.04 LTS · Shape: <span className="font-mono text-slate-200">VM.Standard.A1.Flex</span> (Always Free up to 4 ARM OCPUs / 24 GB RAM) or <span className="font-mono text-slate-200">VM.Standard.E2.1.Micro</span> (1 GB RAM).
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-4 mb-2">
                <h3 className="text-base font-semibold text-slate-100">
                  02. SSH Into Your VM &amp; Run Eclipse 24/7
                </h3>
                <button
                  type="button"
                  onClick={() => copyBlock('oracle-boot', oracleBootstrapCmd)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
                >
                  {copiedId === 'oracle-boot' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy Commands</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {oracleBootstrapCmd}
              </pre>
            </div>

            {runMode === 'full' && (
              <div>
                <div className="flex items-center justify-between gap-4 mb-2">
                  <h3 className="text-base font-semibold text-slate-100">
                    03. Optional — Open Port 3000 on Ubuntu Firewall
                  </h3>
                  <button
                    type="button"
                    onClick={() => copyBlock('oracle-fw', oracleFirewallCmd)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
                  >
                    {copiedId === 'oracle-fw' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Firewall Rule</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mb-2 text-xs text-slate-400">
                  Only needed if you want to reach the web console over the VM public IP (also allow TCP 3000 in your Oracle Subnet Security List).
                </p>
                <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                  {oracleFirewallCmd}
                </pre>
              </div>
            )}
          </div>
        )}

        {provider === 'gcp' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  01. Create Your Always Free e2-micro VM in Cloud Shell
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Must use <span className="font-mono text-slate-200">us-west1</span>, <span className="font-mono text-slate-200">us-central1</span>, or <span className="font-mono text-slate-200">us-east1</span> with a <span className="font-mono text-slate-200">pd-standard</span> disk ≤ 30 GB to stay on the Always Free tier.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-black/30 border border-white/[0.08] rounded-lg shrink-0">
                {(['us-west1-b', 'us-central1-a', 'us-east1-b'] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setGcpZone(z)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors ${
                      gcpZone === z ? 'bg-violet-500 text-white' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-4 mb-2">
                <span className="text-xs text-slate-400">Run in Google Cloud Shell</span>
                <button
                  type="button"
                  onClick={() => copyBlock('gcp-vm', gcpCreateVmCmd)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
                >
                  {copiedId === 'gcp-vm' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy gcloud Command</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {gcpCreateVmCmd}
              </pre>
            </div>

            <div>
              <div className="flex items-center justify-between gap-4 mb-2">
                <h3 className="text-base font-semibold text-slate-100">
                  02. SSH Into the VM &amp; Run Swap + 24/7 Setup
                </h3>
                <button
                  type="button"
                  onClick={() => copyBlock('gcp-boot', gcpSwapAndBootstrapCmd)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
                >
                  {copiedId === 'gcp-boot' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy Setup Script</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {gcpSwapAndBootstrapCmd}
              </pre>
            </div>
          </div>
        )}

        {provider === 'docker' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Build &amp; Run Multi-Arch Container (ARM64 Oracle + AMD64 GCP)
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Uses the production Node 22 Alpine <span className="font-mono text-slate-200">Dockerfile</span> with built-in <span className="font-mono text-slate-200">/health</span> probe and 256 MB V8 heap cap.
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyBlock('docker-run', dockerRunCmd)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
              >
                {copiedId === 'docker-run' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Docker Commands</span>
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              {dockerRunCmd}
            </pre>
          </div>
        )}

        {provider === 'supabase' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Run Once in Supabase SQL Editor
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Creates <span className="font-mono text-slate-200">guild_configs</span>, <span className="font-mono text-slate-200">command_settings</span>, <span className="font-mono text-slate-200">bot_state</span>, <span className="font-mono text-slate-200">action_logs</span>, and <span className="font-mono text-slate-200">eclipse_store</span> with Row Level Security locked to your server-side service role key.
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyBlock('supa-sql', SUPABASE_SCHEMA_SQL)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap"
              >
                {copiedId === 'supa-sql' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy SQL</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-80 rounded-lg border border-white/[0.08] bg-black/40 p-4 text-xs font-mono text-slate-200 overflow-auto leading-relaxed">
              {SUPABASE_SCHEMA_SQL}
            </pre>
          </div>
        )}

        {/* Verification command footer */}
        <div className="pt-5 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-4 mb-2">
            <span className="text-xs font-medium text-slate-300">
              Verify Health Endpoint &amp; Live Logs on Your VM
            </span>
            <button
              type="button"
              onClick={() => copyBlock('verify-vm', verifyCmd)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-white/[0.12] rounded transition-colors whitespace-nowrap"
            >
              {copiedId === 'verify-vm' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <pre className="rounded-lg border border-white/[0.08] bg-black/30 px-4 py-3 text-xs font-mono text-slate-300 overflow-x-auto">
            {verifyCmd}
          </pre>
        </div>
      </section>
    </div>
  );
}
