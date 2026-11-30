import { ExternalLink, Globe, Terminal, Shield, Activity } from 'lucide-react';
import type { BotStatusResponse, HealthResponse } from '../types.ts';

interface DiscordEmbedPreviewProps {
  botStatus: BotStatusResponse | null;
  health: HealthResponse | null;
  onNavigateTab: (tab: 'cloud' | 'overview' | 'uptime' | 'credentials' | 'registry' | 'logs') => void;
}

export function DiscordEmbedPreview({ botStatus, health, onNavigateTab }: DiscordEmbedPreviewProps) {
  const isOnline = botStatus?.state === 'ready';
  const guildCount = botStatus?.guildCount ?? 0;
  const pingMs = botStatus?.pingMs ?? 120;
  const commandCount = botStatus?.commandCount ?? 52;

  return (
    <div className="bg-[#313338] text-[#dbdee1] rounded-xl p-5 border border-white/[0.08] shadow-2xl space-y-4 font-sans select-none">
      {/* Discord Message Header */}
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-white shrink-0 shadow-md">
          ⚡
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white text-sm hover:underline cursor-pointer">
              Eclipse Bot
            </span>
            <span className="bg-[#5865F2] text-white text-[10px] font-semibold px-1 rounded flex items-center gap-0.5">
              ✓ BOT
            </span>
            <span className="text-xs text-[#949ba4]">Today at {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>

          {/* Embed Container */}
          <div className="mt-2 relative bg-[#2b2d31] rounded-lg border-l-4 border-[#5865F2] p-4 max-w-xl space-y-3 shadow-md">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-white font-bold text-base tracking-wide flex items-center gap-2">
                  <span>Dashboard</span>
                </h3>
                <p className="mt-1 text-xs text-[#dbdee1] leading-relaxed">
                  Search all commands, customize arguments in <span className="font-semibold text-white">Eclipse Community</span>, and copy ready-to-send syntax in one click. Official Website &amp; Hub: <span className="text-indigo-400 underline cursor-pointer">Live Console</span>
                </p>
              </div>
              <div className="w-12 h-12 rounded-lg bg-[#111214] border border-white/10 flex items-center justify-center text-xl shrink-0">
                🛡️
              </div>
            </div>

            {/* Embed Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
              <div className="bg-[#1e1f22] p-2.5 rounded border border-white/[0.04] space-y-1">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Command Explorer</span>
                </div>
                <div className="text-[#949ba4] text-[11px]">
                  Browse <span className="font-mono text-white font-medium">{commandCount} commands</span> across all modules.
                </div>
              </div>

              <div className="bg-[#1e1f22] p-2.5 rounded border border-white/[0.04] space-y-1">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Active Prefix</span>
                </div>
                <div className="text-[#949ba4] text-[11px]">
                  Prefix: <span className="font-mono text-white font-medium">/</span> or <span className="font-mono text-white font-medium">!</span>
                </div>
              </div>

              <div className="bg-[#1e1f22] p-2.5 rounded border border-white/[0.04] space-y-1">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-sky-400" />
                  <span>Bot Health</span>
                </div>
                <div className="text-[#949ba4] text-[11px] font-mono">
                  {isOnline ? `${pingMs}ms · ${guildCount} guild(s)` : 'Awaiting Token'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#949ba4] pt-1">
              Eclipse Dashboard · Tap a button below to open in your browser
            </div>
          </div>

          {/* Discord Action Buttons */}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('registry')}
              className="bg-[#4e5058] hover:bg-[#6d6f78] text-white text-xs font-medium px-3.5 py-2 rounded flex items-center gap-2 transition-colors shadow"
            >
              <Terminal className="w-3.5 h-3.5 text-indigo-300" />
              <span>Open Command Dashboard</span>
              <ExternalLink className="w-3 h-3 text-[#949ba4]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('cloud')}
              className="bg-[#4e5058] hover:bg-[#6d6f78] text-white text-xs font-medium px-3.5 py-2 rounded flex items-center gap-2 transition-colors shadow"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-300" />
              <span>Website &amp; Cloud Setup</span>
              <ExternalLink className="w-3 h-3 text-[#949ba4]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('overview')}
              className="bg-[#4e5058] hover:bg-[#6d6f78] text-white text-xs font-medium px-3.5 py-2 rounded flex items-center gap-2 transition-colors shadow"
            >
              <Shield className="w-3.5 h-3.5 text-amber-300" />
              <span>Live Server Control</span>
              <ExternalLink className="w-3 h-3 text-[#949ba4]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
