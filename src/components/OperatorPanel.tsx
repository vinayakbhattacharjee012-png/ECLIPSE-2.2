import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Upload,
  Wand2,
} from 'lucide-react';
import type { AuthStatusResponse, BotStatusResponse } from '../types.ts';

interface OperatorPanelProps {
  authStatus: AuthStatusResponse;
  sessionToken: string | null;
  botStatus: BotStatusResponse;
  onAuthenticated: (token: string) => void;
  onLogout: () => void;
  onStatusUpdated: (next: BotStatusResponse) => void;
}

function generateReadableSecret(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = 'eclipse-';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function OperatorPanel({
  authStatus,
  sessionToken,
  botStatus,
  onAuthenticated,
  onLogout,
  onStatusUpdated,
}: OperatorPanelProps) {
  const [secretInput, setSecretInput] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [discordToken, setDiscordToken] = useState('');
  const [showDiscordToken, setShowDiscordToken] = useState(false);
  const [clientId, setClientId] = useState('');
  const [devGuildId, setDevGuildId] = useState(botStatus.devGuildId || '');
  const [autoDeployOnConnect, setAutoDeployOnConnect] = useState(true);
  const [firstRunAutoRecover, setFirstRunAutoRecover] = useState(botStatus.autoRecover !== false);
  const [autoRecoverBusy, setAutoRecoverBusy] = useState(false);
  const [showAdvancedAi, setShowAdvancedAi] = useState(false);
  const [aiUrl, setAiUrl] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [aiModel, setAiModel] = useState('');

  const [opBusy, setOpBusy] = useState<'connect' | 'deploy' | 'disconnect' | null>(null);
  const [opMessage, setOpMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const autoRecoverEnabled = botStatus.autoRecover !== false;

  const isClaimMode = !authStatus.envConfigured && !authStatus.claimed;

  function handleCopyInvite() {
    if (!botStatus.inviteUrl) return;
    navigator.clipboard?.writeText(botStatus.inviteUrl).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1600);
  }

  function handleGenerateSecret() {
    const generated = generateReadableSecret();
    setSecretInput(generated);
    setShowSecret(true);
    setAuthError(null);
  }

  function handleCopySecret() {
    if (!secretInput) return;
    navigator.clipboard?.writeText(secretInput).catch(() => {});
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 1600);
  }

  async function handleUnlockSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secretKey: secretInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid secret key.');
        return;
      }
      setSecretInput('');
      onAuthenticated(data.sessionToken);
    } catch {
      setAuthError('Unable to reach server.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleFirstRunConnect(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setOpMessage(null);

    if (secretInput.trim().length < 8) {
      setAuthError('Choose or generate an Operator Secret Key (at least 8 characters).');
      return;
    }

    if (!discordToken.trim() && !botStatus.hasToken) {
      setAuthError('Paste your Discord Bot Token above to connect.');
      return;
    }

    setAuthBusy(true);
    try {
      const claimRes = await fetch('/api/auth/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secretKey: secretInput.trim() }),
      });
      const claimData = await claimRes.json();
      if (!claimRes.ok) {
        setAuthError(claimData.error || 'Failed to save operator secret key.');
        return;
      }

      const token = claimData.sessionToken as string;
      onAuthenticated(token);
      setSecretInput('');

      const connectRes = await fetch('/api/bot/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          token: discordToken.trim() || undefined,
          clientId: clientId.trim() || undefined,
          devGuildId: devGuildId.trim() || undefined,
          aiUrl: aiUrl.trim() || undefined,
          aiKey: aiKey.trim() || undefined,
          aiModel: aiModel.trim() || undefined,
          autoRecover: firstRunAutoRecover,
        }),
      });
      const connectData = await connectRes.json();
      if (!connectRes.ok) {
        if (connectData.status) onStatusUpdated(connectData.status);
        setOpMessage({ kind: 'error', text: connectData.error || 'Failed to connect bot.' });
        return;
      }

      let statusMsg = connectData.status.tag
        ? `Connected to Discord as ${connectData.status.tag}.`
        : 'Bot gateway connection initiated.';

      if (autoDeployOnConnect && (clientId.trim() || connectData.status?.hasClientId)) {
        const deployRes = await fetch('/api/bot/deploy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            token: discordToken.trim() || undefined,
            clientId: clientId.trim() || undefined,
            devGuildId: devGuildId.trim(),
          }),
        });
        const deployData = await deployRes.json();
        if (deployRes.ok) {
          statusMsg = `${statusMsg} ${deployData.message}`;
        } else {
          statusMsg = `${statusMsg} Command deploy note: ${deployData.error}`;
        }
      }

      setDiscordToken('');
      setAiKey('');
      onStatusUpdated(connectData.status);
      setOpMessage({ kind: 'ok', text: statusMsg });
    } catch {
      setAuthError('Network error while configuring bot.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    if (!sessionToken) return;
    setOpMessage(null);

    if (!discordToken.trim() && !botStatus.hasToken) {
      setOpMessage({ kind: 'error', text: 'Enter your Discord Bot Token to start the bot.' });
      return;
    }

    setOpBusy('connect');
    try {
      const res = await fetch('/api/bot/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          token: discordToken.trim() || undefined,
          clientId: clientId.trim() || undefined,
          devGuildId: devGuildId.trim() || undefined,
          aiUrl: aiUrl.trim() || undefined,
          aiKey: aiKey.trim() || undefined,
          aiModel: aiModel.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.status) onStatusUpdated(data.status);
        setOpMessage({ kind: 'error', text: data.error || 'Failed to connect bot.' });
        return;
      }

      let statusMsg = data.status.tag
        ? `Connected to Discord as ${data.status.tag}.`
        : 'Bot gateway connection initiated.';

      if (autoDeployOnConnect && (clientId.trim() || botStatus.hasClientId || data.status?.hasClientId)) {
        const deployRes = await fetch('/api/bot/deploy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            token: discordToken.trim() || undefined,
            clientId: clientId.trim() || undefined,
            devGuildId: devGuildId.trim(),
          }),
        });
        const deployData = await deployRes.json();
        if (deployRes.ok) {
          statusMsg = `${statusMsg} ${deployData.message}`;
        } else {
          statusMsg = `${statusMsg} Command deploy note: ${deployData.error}`;
        }
      }

      setDiscordToken('');
      setAiKey('');
      onStatusUpdated(data.status);
      setOpMessage({ kind: 'ok', text: statusMsg });
    } catch {
      setOpMessage({ kind: 'error', text: 'Network error while connecting bot.' });
    } finally {
      setOpBusy(null);
    }
  }

  async function handleDeployCommands() {
    if (!sessionToken) return;
    setOpMessage(null);
    setOpBusy('deploy');
    try {
      const res = await fetch('/api/bot/deploy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          token: discordToken.trim() || undefined,
          clientId: clientId.trim() || undefined,
          devGuildId: devGuildId.trim(),
        }),
      });
      const data = await res.json();
      if (data.status) onStatusUpdated(data.status);
      if (!res.ok) {
        setOpMessage({ kind: 'error', text: data.error || 'Command registration failed.' });
        return;
      }
      setOpMessage({ kind: 'ok', text: data.message });
    } catch {
      setOpMessage({ kind: 'error', text: 'Network error while deploying commands.' });
    } finally {
      setOpBusy(null);
    }
  }

  async function handleDisconnect() {
    if (!sessionToken) return;
    setOpMessage(null);
    setOpBusy('disconnect');
    try {
      const res = await fetch('/api/bot/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ clearRuntime: false }),
      });
      const data = await res.json();
      if (data.status) onStatusUpdated(data.status);
      setOpMessage({ kind: 'ok', text: 'Discord bot disconnected.' });
    } catch {
      setOpMessage({ kind: 'error', text: 'Network error while disconnecting bot.' });
    } finally {
      setOpBusy(null);
    }
  }

  async function handleToggleAutoRecover() {
    if (!sessionToken || autoRecoverBusy) return;
    const nextEnabled = !autoRecoverEnabled;
    setOpMessage(null);
    setAutoRecoverBusy(true);
    try {
      const res = await fetch('/api/bot/auto-recover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOpMessage({ kind: 'error', text: data.error || 'Failed to update Auto-Recover setting.' });
        return;
      }
      if (data.status) onStatusUpdated(data.status);
      setOpMessage({
        kind: 'ok',
        text: nextEnabled
          ? 'Auto-Recover enabled. The bot will automatically re-authenticate and reconnect if it disconnects or errors.'
          : 'Auto-Recover disabled. Automatic gateway reconnection is paused.',
      });
    } catch {
      setOpMessage({ kind: 'error', text: 'Network error while updating Auto-Recover.' });
    } finally {
      setAutoRecoverBusy(false);
    }
  }

  // First-run setup: allow entering Discord Bot Token + setting Operator Secret Key in one step
  if (!sessionToken && isClaimMode) {
    return (
      <section id="operator-panel" className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/[0.06]">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Enter Your Discord Bot Token & Secret Key
            </h2>
            <p className="mt-1 text-sm text-slate-400 max-w-2xl">
              Paste your Discord Bot Token below to launch Eclipse immediately. Choose or generate a Console Secret Key so only you can change credentials or deploy commands later.
            </p>
          </div>
          <KeyRound className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        </div>

        <form onSubmit={handleFirstRunConnect} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="discord-token" className="block text-sm font-medium text-slate-300 mb-1.5">
                Discord Bot Token (DISCORD_TOKEN)
              </label>
              <div className="relative">
                <input
                  id="discord-token"
                  type={showDiscordToken ? 'text' : 'password'}
                  value={discordToken}
                  onChange={(e) => setDiscordToken(e.target.value)}
                  required={!botStatus.hasToken}
                  autoComplete="off"
                  placeholder="Paste your Discord Bot Token here"
                  className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowDiscordToken((v) => !v)}
                  aria-label={showDiscordToken ? 'Hide Discord token' : 'Show Discord token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showDiscordToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="client-id" className="block text-sm font-medium text-slate-300 mb-1.5">
                Application / Client ID (CLIENT_ID)
              </label>
              <input
                id="client-id"
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={`Required to register the ${botStatus.commandCount} slash commands`}
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
            </div>

            <div>
              <label htmlFor="dev-guild-id" className="block text-sm font-medium text-slate-300 mb-1.5">
                Dev Guild ID (optional)
              </label>
              <input
                id="dev-guild-id"
                type="text"
                value={devGuildId}
                onChange={(e) => setDevGuildId(e.target.value)}
                placeholder="Server ID for instant slash command sync"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
            </div>

            <div className="md:col-span-2 pt-2 border-t border-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="operator-secret" className="block text-sm font-medium text-slate-300">
                  Console Secret Key (saves &amp; locks console after connecting)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateSecret}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Generate Key</span>
                  </button>
                  {secretInput && (
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      {copiedSecret ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <input
                  id="operator-secret"
                  type={showSecret ? 'text' : 'password'}
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Enter an 8+ character secret key or click Generate Key"
                  className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Hide secret key' : 'Show secret key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                Save this key somewhere safe — you will use it to unlock the console on future visits.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoDeployOnConnect}
                onChange={(e) => setAutoDeployOnConnect(e.target.checked)}
                className="w-4 h-4 rounded border-white/[0.14] text-slate-100 focus:ring-slate-900"
              />
              <span>Automatically register {botStatus.commandCount} slash commands on Discord when Client ID is set</span>
            </label>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Auto-Recover</div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Automatically re-authenticate and reconnect to the Discord gateway if the bot reports a connection error or disconnects.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={firstRunAutoRecover}
                aria-label="Toggle Auto-Recover"
                onClick={() => setFirstRunAutoRecover((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-400/50 ${
                  firstRunAutoRecover
                    ? 'bg-emerald-500 border-emerald-400/60'
                    : 'bg-white/[0.08] border-white/[0.14]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    firstRunAutoRecover ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {authError && (
            <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5">
              {authError}
            </p>
          )}

          {opMessage && (
            <div
              role="status"
              className={`text-sm px-4 py-3 rounded-lg border ${
                opMessage.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800'
                  : 'bg-red-500/10 border-red-500/30 text-red-800'
              }`}
            >
              {opMessage.text}
            </div>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{authBusy ? 'Connecting...' : 'Connect Bot & Save Secret Key'}</span>
          </button>
        </form>
      </section>
    );
  }

  // Subsequent visits when locked: require Operator Secret Key
  if (!sessionToken) {
    return (
      <section id="operator-panel" className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/[0.06]">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Unlock Operator Console</h2>
            <p className="mt-1 text-sm text-slate-400 max-w-2xl">
              {authStatus.envConfigured
                ? 'Enter the ECLIPSE_ADMIN_SECRET value from your environment secrets to enter your Discord token and manage deployment.'
                : 'Enter your claimed console secret key to enter or update your Discord token and deploy slash commands.'}
            </p>
          </div>
          <KeyRound className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        </div>

        <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-4 max-w-md">
          <div>
            <label htmlFor="operator-secret" className="block text-sm font-medium text-slate-300 mb-1.5">
              Operator Secret Key
            </label>
            <div className="relative">
              <input
                id="operator-secret"
                type={showSecret ? 'text' : 'password'}
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                required
                autoComplete="current-password"
                placeholder="Enter your secret key"
                className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                aria-label={showSecret ? 'Hide secret key' : 'Show secret key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {authError && (
            <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="w-4 h-4" aria-hidden="true" />
            <span>{authBusy ? 'Verifying...' : 'Unlock Console'}</span>
          </button>
        </form>
      </section>
    );
  }

  return (
    <section id="operator-panel" className="bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] rounded-xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-400">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Operator Session Active</span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-100">Discord Bot Credentials & Deployment</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Tokens submitted here are kept strictly in server memory for this runtime and are never stored in browser storage or returned to the client.
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Lock Session
        </button>
      </div>

      <form onSubmit={handleConnect} className="mt-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="discord-token" className="block text-sm font-medium text-slate-300 mb-1.5">
              DISCORD_TOKEN {botStatus.hasToken ? '(configured on server — leave blank to keep current)' : '(required)'}
            </label>
            <div className="relative">
              <input
                id="discord-token"
                type={showDiscordToken ? 'text' : 'password'}
                value={discordToken}
                onChange={(e) => setDiscordToken(e.target.value)}
                autoComplete="off"
                placeholder={botStatus.hasToken ? '••••••••••••••••••••••••••••••••••••' : 'Paste your Discord Bot Token'}
                className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowDiscordToken((v) => !v)}
                aria-label={showDiscordToken ? 'Hide Discord token' : 'Show Discord token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showDiscordToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="client-id" className="block text-sm font-medium text-slate-300 mb-1.5">
              CLIENT_ID (optional when connected)
            </label>
            <input
              id="client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder={
                botStatus.fullClientId
                  ? `Auto-detected: ${botStatus.fullClientId}`
                  : botStatus.clientId || 'Application ID from Discord Developer Portal'
              }
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
            />
          </div>

          <div>
            <label htmlFor="dev-guild-id" className="block text-sm font-medium text-slate-300 mb-1.5">
              DEV_GUILD_ID (optional instant guild deploy)
            </label>
            <input
              id="dev-guild-id"
              type="text"
              value={devGuildId}
              onChange={(e) => setDevGuildId(e.target.value)}
              placeholder="Leave blank for global command registration"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
            />
          </div>
        </div>

        {botStatus.inviteUrl && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-transparent border border-white/[0.08] rounded-lg text-xs">
            <div className="text-slate-400">
              <span className="font-medium text-slate-100">Discord Invite URL</span> — includes both{' '}
              <code className="font-mono text-slate-200">bot</code> and{' '}
              <code className="font-mono text-slate-200">applications.commands</code> scopes (fixes Missing Access on slash commands).
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-300 bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] hover:bg-white/[0.08] rounded-md transition-colors whitespace-nowrap"
              >
                {copiedInvite ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              <a
                href={botStatus.inviteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-white bg-indigo-500 hover:bg-indigo-400 rounded-md transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Invite to Server</span>
              </a>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-white/[0.08] bg-black/20 px-4 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-slate-100">Auto-Recover</span>
              <span
                className={`text-xs font-mono ${
                  autoRecoverEnabled ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                {autoRecoverBusy
                  ? 'Updating...'
                  : autoRecoverEnabled
                    ? botStatus.autoRecoverPending
                      ? `Active · Retry #${botStatus.reconnectAttempts ?? 1} scheduled`
                      : 'Active'
                    : 'Off'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Automatically re-authenticates and reconnects to the Discord gateway if the bot reports a connection error or disconnected state.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoRecoverEnabled}
            aria-label="Toggle Auto-Recover"
            disabled={autoRecoverBusy}
            onClick={() => void handleToggleAutoRecover()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/50 ${
              autoRecoverEnabled
                ? 'bg-emerald-500 border-emerald-400/60'
                : 'bg-white/[0.08] border-white/[0.14]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                autoRecoverEnabled ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoDeployOnConnect}
              onChange={(e) => setAutoDeployOnConnect(e.target.checked)}
              className="w-4 h-4 rounded border-white/[0.14] text-slate-100 focus:ring-slate-900"
            />
            <span>Register {botStatus.commandCount} slash commands when connecting</span>
          </label>

          <button
            type="button"
            onClick={() => setShowAdvancedAi((v) => !v)}
            className="text-xs font-medium text-slate-400 hover:text-slate-200 underline underline-offset-4"
          >
            {showAdvancedAi ? 'Hide optional AI backend fields' : 'Configure optional /ai OpenAI-compatible backend'}
          </button>
        </div>

        {showAdvancedAi && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-white/[0.06]">
            <div>
              <label htmlFor="ai-url" className="block text-xs font-medium text-slate-300 mb-1">
                AI_API_URL
              </label>
              <input
                id="ai-url"
                type="url"
                value={aiUrl}
                onChange={(e) => setAiUrl(e.target.value)}
                placeholder="https://api.openai.com/v1/chat/completions"
                className="w-full px-3 py-2 text-xs font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="ai-key" className="block text-xs font-medium text-slate-300 mb-1">
                AI_API_KEY
              </label>
              <input
                id="ai-key"
                type="password"
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
                placeholder="Bearer API key"
                className="w-full px-3 py-2 text-xs font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="ai-model" className="block text-xs font-medium text-slate-300 mb-1">
                AI_MODEL
              </label>
              <input
                id="ai-model"
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full px-3 py-2 text-xs font-mono bg-transparent border border-white/[0.08] rounded-lg text-slate-100"
              />
            </div>
          </div>
        )}

        {opMessage && (
          <div
            role="status"
            className={`text-sm px-4 py-3 rounded-lg border ${
              opMessage.kind === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800'
                : 'bg-red-500/10 border-red-500/30 text-red-800'
            }`}
          >
            {opMessage.text}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={opBusy !== null}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {botStatus.state === 'ready' ? (
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {opBusy === 'connect'
                ? 'Connecting...'
                : botStatus.state === 'ready'
                  ? 'Reconnect Bot'
                  : 'Connect & Start Bot'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDeployCommands}
            disabled={opBusy !== null}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.04] backdrop-blur-xl border border-white/[0.14] hover:bg-white/[0.06] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>{opBusy === 'deploy' ? 'Registering...' : `Deploy ${botStatus.commandCount} Slash Commands`}</span>
          </button>

          {botStatus.state === 'ready' && (
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={opBusy !== null}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-red-400 bg-red-500/10 border border-red-500/30 hover:bg-red-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-4 h-4" aria-hidden="true" />
              <span>{opBusy === 'disconnect' ? 'Stopping...' : 'Disconnect'}</span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
