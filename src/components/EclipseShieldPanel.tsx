import { useState, useEffect } from 'react';
import { Shield, RefreshCw, CheckCircle2, AlertTriangle, Radio, Lock, Terminal } from 'lucide-react';
import { SleekSelect } from './ui/SleekSelect';

interface ShieldConfig {
  guild_id: string;
  antinuke_enabled: boolean;
  automod_enabled: boolean;
  antiraid_enabled: boolean;
  channel_delete_limit: number;
  role_delete_limit: number;
  ban_limit: number;
  window_seconds: number;
  punishment_mode: 'strip_roles' | 'quarantine' | 'ban';
  preset_profanity: boolean;
  preset_slurs: boolean;
  preset_sexual: boolean;
  block_invites: boolean;
  block_suspicious_links: boolean;
  custom_blocked_words: string;
  flood_msg_limit: number;
  flood_window_sec: number;
  mention_limit: number;
  emoji_limit: number;
  timeout_minutes: number;
  raid_join_limit: number;
  raid_window_sec: number;
  quarantine_role_id: string;
  log_channel_id: string;
}

interface WhitelistRow {
  id: number;
  user_id: string;
  label: string;
}

interface LogRow {
  id: number;
  module: 'Anti-Nuke' | 'Auto-Mod' | 'Anti-Raid';
  target_id: string;
  reason: string;
  action_taken: string;
  created_at: string;
}

const DEFAULT_CONFIG = (guildId: string): ShieldConfig => ({
  guild_id: guildId,
  antinuke_enabled: true,
  automod_enabled: true,
  antiraid_enabled: true,
  channel_delete_limit: 2,
  role_delete_limit: 2,
  ban_limit: 3,
  window_seconds: 10,
  punishment_mode: 'strip_roles',
  preset_profanity: true,
  preset_slurs: true,
  preset_sexual: true,
  block_invites: true,
  block_suspicious_links: true,
  custom_blocked_words: '',
  flood_msg_limit: 5,
  flood_window_sec: 4,
  mention_limit: 5,
  emoji_limit: 8,
  timeout_minutes: 10,
  raid_join_limit: 8,
  raid_window_sec: 15,
  quarantine_role_id: '',
  log_channel_id: '',
});

interface EclipseShieldPanelProps {
  guildId: string;
  sessionToken: string | null;
}

export function EclipseShieldPanel({ guildId, sessionToken }: EclipseShieldPanelProps) {
  const [tab, setTab] = useState<'automod' | 'antinuke' | 'logs'>('automod');
  const [cfg, setCfg] = useState<ShieldConfig>(() => DEFAULT_CONFIG(guildId));
  const [whitelist, setWhitelist] = useState<WhitelistRow[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [userIdInput, setUserIdInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<string>('All');

  const loadAll = async () => {
    if (!guildId) return;
    try {
      const res = await fetch(`/api/security/${guildId}`, {
        headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      setCfg({ ...DEFAULT_CONFIG(guildId), ...(data.config || {}) });
      setWhitelist(data.whitelist || []);
      setLogs(data.logs || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, [guildId]);

  const setField = <K extends keyof ShieldConfig>(key: K, val: ShieldConfig[K]) => {
    setCfg((prev) => ({ ...prev, [key]: val }));
  };

  const saveConfig = async (syncDiscord: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/security/${guildId}/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ config: cfg, syncDiscord }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save configuration');
      setNotice(
        syncDiscord
          ? '✅ Saved settings & synced native Discord AutoMod rules successfully.'
          : '✅ Security configuration saved successfully.'
      );
    } catch (err) {
      setNotice(`❌ ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const addWhitelist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userIdInput.trim()) return;
    try {
      const res = await fetch(`/api/security/${guildId}/whitelist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ user_id: userIdInput.trim(), label: labelInput.trim() || 'Trusted' }),
      });
      if (res.ok) {
        const { entry } = await res.json();
        setWhitelist((prev) => [entry, ...prev.filter((w) => w.user_id !== entry.user_id)]);
        setUserIdInput('');
        setLabelInput('');
      }
    } catch {
      // ignore
    }
  };

  const removeWhitelist = async (id: number) => {
    try {
      const res = await fetch(`/api/security/${guildId}/whitelist/${id}`, {
        method: 'DELETE',
        headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      });
      if (res.ok) setWhitelist((prev) => prev.filter((w) => w.id !== id));
    } catch {
      // ignore
    }
  };

  const filteredLogs = logs.filter((l) => {
    if (logFilter === 'All') return true;
    return l.module === logFilter;
  });

  return (
    <div className="space-y-6">
      {/* Top Master Defense Strip (3 Instant Toggle Cards) */}
      <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100">Eclipse Shield Control Center</h2>
              <p className="text-xs text-slate-400 font-mono mt-0.5">GUILD: {guildId}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { label: 'Auto-Mod Engine', key: 'automod_enabled' as const },
            { label: 'Anti-Nuke Shield', key: 'antinuke_enabled' as const },
            { label: 'Anti-Raid Lockdown', key: 'antiraid_enabled' as const },
          ].map((item) => {
            const on = cfg[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setField(item.key, !on)}
                className={`px-4 py-3 rounded-xl border text-left transition-all ${
                  on
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 shadow-sm'
                    : 'bg-[#0B0D12] border-[#1E2433] text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] uppercase font-bold tracking-wider opacity-80">{item.label}</div>
                <div className="text-xs font-mono font-bold mt-1 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${on ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                  {on ? 'ARMED' : 'PAUSED'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div className="p-4 bg-indigo-500/10 border border-indigo-500/30 text-indigo-200 text-xs rounded-xl flex items-center justify-between">
          <span className="font-medium">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-mono text-indigo-400 hover:text-indigo-200">
            DISMISS
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E2433] pb-3">
        {[
          { id: 'automod', label: '🛡️ Auto-Mod & Language Guardrails' },
          { id: 'antinuke', label: '☢️ Anti-Nuke, Anti-Raid & Whitelist' },
          { id: 'logs', label: `🚨 Live Incident Feed (${logs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              tab === t.id
                ? 'bg-[#6366F1] text-white shadow-md shadow-indigo-500/20'
                : 'bg-[#121620] border border-[#1E2433] text-slate-300 hover:bg-white/[0.04]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB A: AUTO-MOD & LANGUAGE GUARDRAILS */}
      {tab === 'automod' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Discord Native Presets & Filters</span>
            </h3>
            <div className="space-y-3">
              {[
                { label: 'Severe Profanity Preset', key: 'preset_profanity' as const },
                { label: 'Insults & Slurs Preset', key: 'preset_slurs' as const },
                { label: 'Sexual Content Preset', key: 'preset_sexual' as const },
                { label: 'Block Discord Invites (discord.gg/*)', key: 'block_invites' as const },
                { label: 'Block Multi-Link / Phishing Spam (3+ URLs)', key: 'block_suspicious_links' as const },
              ].map((row) => (
                <label
                  key={row.key}
                  className="flex items-center justify-between bg-[#0B0D12] border border-[#1E2433] rounded-xl px-4 py-3 text-xs text-slate-200 cursor-pointer hover:border-slate-700 transition-colors"
                >
                  <span className="font-medium">{row.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(cfg[row.key])}
                    onChange={(e) => setField(row.key, e.target.checked)}
                    className="h-4 w-4 rounded accent-[#6366F1]"
                  />
                </label>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Custom Blocked Words & Obfuscation Normalizer (comma-separated)
              </label>
              <textarea
                rows={3}
                value={cfg.custom_blocked_words || ''}
                onChange={(e) => setField('custom_blocked_words', e.target.value)}
                className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl p-3 text-xs font-mono text-slate-100 focus:ring-2 focus:ring-[#6366F1]"
                placeholder="free nitro, scam link, badword..."
              />
              <span className="text-[10px] text-slate-500 mt-1 block">
                Eclipse normalizes leetspeak automatically (e.g., 3→e, 1→i, 0→o).
              </span>
            </div>
          </div>

          <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Rate Limits & Escalation Grid</span>
            </h3>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Max Flood Messages</label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  value={cfg.flood_msg_limit}
                  onChange={(e) => setField('flood_msg_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Flood Window (Sec)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={cfg.flood_window_sec}
                  onChange={(e) => setField('flood_window_sec', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Max Mentions</label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  value={cfg.mention_limit}
                  onChange={(e) => setField('mention_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Max Emojis</label>
                <input
                  type="number"
                  min={3}
                  max={50}
                  value={cfg.emoji_limit}
                  onChange={(e) => setField('emoji_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SleekSelect
                label="Base Timeout Duration"
                value={String(cfg.timeout_minutes)}
                onChange={(val) => setField('timeout_minutes', Number(val))}
                options={[
                  { value: '5', label: '5 Minutes' },
                  { value: '10', label: '10 Minutes' },
                  { value: '15', label: '15 Minutes' },
                  { value: '30', label: '30 Minutes' },
                  { value: '60', label: '1 Hour' },
                  { value: '1440', label: '24 Hours' },
                ]}
              />

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Alert Log Channel ID</label>
                <input
                  type="text"
                  value={cfg.log_channel_id || ''}
                  onChange={(e) => setField('log_channel_id', e.target.value)}
                  placeholder="Channel ID for security logs"
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => saveConfig(true)}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors shadow"
              >
                {busy ? 'Syncing...' : 'Save & Sync Discord AutoMod'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => saveConfig(false)}
                className="px-4 py-2.5 bg-white/[0.06] hover:bg-white/[0.12] border border-[#1E2433] text-slate-200 text-xs font-semibold rounded-xl transition-colors"
              >
                Save Config Only
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB B: ANTI-NUKE, ANTI-RAID & WHITELIST */}
      {tab === 'antinuke' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Radio className="w-4 h-4 text-rose-400" />
              <span>Anti-Nuke &amp; Anti-Raid Thresholds</span>
            </h3>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Channel Deletes</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cfg.channel_delete_limit}
                  onChange={(e) => setField('channel_delete_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Role Deletes</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cfg.role_delete_limit}
                  onChange={(e) => setField('role_delete_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Member Bans</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cfg.ban_limit}
                  onChange={(e) => setField('ban_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Sliding Window (s)</label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={cfg.window_seconds}
                  onChange={(e) => setField('window_seconds', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Raid Join Limit</label>
                <input
                  type="number"
                  min={3}
                  max={50}
                  value={cfg.raid_join_limit}
                  onChange={(e) => setField('raid_join_limit', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Raid Window (s)</label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={cfg.raid_window_sec}
                  onChange={(e) => setField('raid_window_sec', Number(e.target.value))}
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SleekSelect
                label="Neutralization Mode"
                value={cfg.punishment_mode}
                onChange={(val) => setField('punishment_mode', val as ShieldConfig['punishment_mode'])}
                options={[
                  { value: 'strip_roles', label: 'Strip All Roles' },
                  { value: 'quarantine', label: 'Move to Quarantine' },
                  { value: 'ban', label: 'Ban Executor Immediately' },
                ]}
              />
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Quarantine Role ID</label>
                <input
                  type="text"
                  value={cfg.quarantine_role_id || ''}
                  onChange={(e) => setField('quarantine_role_id', e.target.value)}
                  placeholder="Role ID"
                  className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => saveConfig(false)}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors shadow"
            >
              Save Anti-Nuke &amp; Anti-Raid Thresholds
            </button>
          </div>

          <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-indigo-400" />
              <span>Trusted Whitelist Manager</span>
            </h3>

            <form onSubmit={addWhitelist} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                placeholder="Discord User or Bot ID"
                className="flex-1 bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
              />
              <input
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Label (e.g. Vault Bot)"
                className="sm:w-36 bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors"
              >
                Add ID
              </button>
            </form>

            <div className="space-y-2 max-h-64 overflow-y-auto [scrollbar-width:thin]">
              {whitelist.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">No whitelisted IDs configured.</div>
              ) : (
                whitelist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between bg-[#0B0D12] border border-[#1E2433] rounded-xl px-4 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono text-indigo-300 font-semibold">{item.user_id}</span>
                      <span className="text-slate-400 ml-2">({item.label})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeWhitelist(item.id)}
                      className="text-rose-400 hover:text-rose-300 font-mono text-[11px]"
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB C: LIVE SECURITY INCIDENT FEED */}
      {tab === 'logs' && (
        <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#1E2433]">
            <div className="flex items-center gap-2">
              <Terminal className="w-5 h-5 text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-100">Live Security Incident Feed</h3>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center bg-[#0B0D12] border border-[#1E2433] rounded-xl p-1 text-xs">
                {['All', 'Auto-Mod', 'Anti-Nuke', 'Anti-Raid'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setLogFilter(f)}
                    className={`px-3 py-1 rounded-lg transition-colors ${
                      logFilter === f ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={loadAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.06] hover:bg-white/[0.12] border border-[#1E2433] rounded-xl transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#1E2433] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0B0D12] border-b border-[#1E2433] text-slate-400 font-medium">
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Target User ID</th>
                  <th className="py-3 px-4">Trigger Reason</th>
                  <th className="py-3 px-4">Action Taken</th>
                  <th className="py-3 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2433]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No security incidents recorded yet. All quiet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold font-mono ${
                            l.module === 'Anti-Nuke'
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                              : l.module === 'Auto-Mod'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                              : 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/30'
                          }`}
                        >
                          {l.module}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300">{l.target_id}</td>
                      <td className="py-3 px-4 text-slate-200">{l.reason}</td>
                      <td className="py-3 px-4 text-slate-400">{l.action_taken}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500">
                        {new Date(l.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
