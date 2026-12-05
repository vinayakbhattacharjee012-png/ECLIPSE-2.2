import { ExternalLink, Globe, Terminal, Shield, Activity, Sparkles, CheckCircle2 } from 'lucide-react';
import type { BotStatusResponse, HealthResponse } from '../types.ts';

interface DiscordEmbedPreviewProps {
  botStatus: BotStatusResponse | null;
  health: HealthResponse | null;
  onNavigateTab: (tab: 'cloud' | 'overview' | 'uptime' | 'credentials' | 'registry' | 'logs') => void;
}

export function DiscordEmbedPreview({ botStatus, health, onNavigateTab }: DiscordEmbedPreviewProps) {
  const isOnline = botStatus?.state === 'ready';
  const guildCount = botStatus?.guildCount ?? 0;
  const pingMs = botStatus?.pingMs ?? 115;
  const commandCount = botStatus?.commandCount ?? 52;

  return (
    <div className="bg-[#313338] text-[#dbdee1] rounded-2xl p-6 border border-white/[0.08] shadow-2xl space-y-5 font-sans select-none">
      {/* Discord Message Header */}
      <div className="flex items-start gap-3.5">
        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 flex items-center justify-center font-bold text-white shrink-0 shadow-lg border border-violet-400/30">
          ⚡
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-bold text-white text-sm hover:underline cursor-pointer">
              Eclipse Bot
            </span>
            <span className="bg-[#5865F2] text-white text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 tracking-wider">
              APP
            </span>
            <span className="text-xs text-[#949ba4]">Today at {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>

          {/* Discord Bot Diagnostic Embed Card */}
          <div className="mt-3 relative bg-[#2b2d31] rounded-xl border-l-4 border-violet-500 p-5 max-w-2xl space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-mono text-violet-400">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                  <span>ECLIPSE INFRASTRUCTURE HUB</span>
                </div>
                <h3 className="text-white font-extrabold text-lg tracking-wide flex items-center gap-2">
                  <span>🛡️ Protection &amp; Control Centre</span>
                </h3>
                <p className="text-xs text-[#dbdee1] leading-relaxed pt-1">
                  Autonomous Discord server security, anti-nuke shielding, live moderation logs, and command orchestration.
                </p>
              </div>
              <div className="w-16 h-16 rounded-xl bg-[#111214] border border-white/10 flex flex-col items-center justify-center text-xl shrink-0 shadow-inner overflow-hidden">
                <span className="text-2xl">🌌</span>
              </div>
            </div>

            {/* Diagnostic Fields (matching diagnostic card aesthetic) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
              <div className="bg-[#1e1f22] p-3 rounded-lg border border-white/[0.04] space-y-1.5 shadow-sm">
                <div className="font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Bot Permissions</span>
                </div>
                <div className="text-[#949ba4] text-[11px] font-mono">
                  Administrator granted · Role hierarchy optimal
                </div>
              </div>

              <div className="bg-[#1e1f22] p-3 rounded-lg border border-white/[0.04] space-y-1.5 shadow-sm">
                <div className="font-bold text-white flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5 text-violet-400" />
                  <span>Anti-Nuke Shield</span>
                </div>
                <div className="text-[#949ba4] text-[11px] font-mono">
                  {isOnline ? 'Active (Auto-Ban & Recovery On)' : 'Offline / Standby'}
                </div>
              </div>

              <div className="bg-[#1e1f22] p-3 rounded-lg border border-white/[0.04] space-y-1.5 shadow-sm">
                <div className="font-bold text-white flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-sky-400" />
                  <span>Command Catalog</span>
                </div>
                <div className="text-[#949ba4] text-[11px] font-mono">
                  {commandCount} commands · 23 active modules
                </div>
              </div>

              <div className="bg-[#1e1f22] p-3 rounded-lg border border-white/[0.04] space-y-1.5 shadow-sm">
                <div className="font-bold text-white flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>Gateway Telemetry</span>
                </div>
                <div className="text-[#949ba4] text-[11px] font-mono">
                  {isOnline ? `${pingMs}ms ping · ${guildCount} servers` : 'Awaiting Token'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#949ba4] pt-2 border-t border-white/[0.06] flex items-center justify-between">
              <span>Eclipse Diagnostics · Finished in 0.01s</span>
              <span className="font-mono text-violet-300">v2.2 Enterprise</span>
            </div>
          </div>

          {/* Discord Action Button Row (matching screenshot layout) */}
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('registry')}
              className="bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold px-4 py-2.5 rounded-lg flex items-center gap-2 transition-all shadow-md cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-violet-200" />
              <span>Command Directory</span>
              <ExternalLink className="w-3 h-3 text-indigo-200" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('cloud')}
              className="bg-[#2b2d31] hover:bg-[#35373c] text-white text-xs font-semibold px-4 py-2.5 rounded-lg border border-white/10 flex items-center gap-2 transition-all shadow-md cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>Cloud Setup</span>
              <ExternalLink className="w-3 h-3 text-[#949ba4]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('uptime')}
              className="bg-[#2b2d31] hover:bg-[#35373c] text-white text-xs font-semibold px-4 py-2.5 rounded-lg border border-white/10 flex items-center gap-2 transition-all shadow-md cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-amber-400" />
              <span>Live Uptime &amp; RAM</span>
              <ExternalLink className="w-3 h-3 text-[#949ba4]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
