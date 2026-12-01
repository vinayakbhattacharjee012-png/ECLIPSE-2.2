import { useState, useEffect } from 'react';
import { Plus, Trash2, Send, Ticket } from 'lucide-react';
import type { BotStatusResponse } from '../types.ts';
import { SleekSelect } from './ui/SleekSelect';

interface TicketCategory {
  id: string;
  label: string;
  emoji: string;
  description: string;
  prefix: string;
}

interface TicketPanelConfig {
  guildId: string;
  channelId: string;
  supportRoleId: string;
  logChannelId: string;
  title: string;
  description: string;
  categories: TicketCategory[];
}

interface TicketBuilderPanelProps {
  botStatus: BotStatusResponse | null;
  sessionToken: string | null;
}

const DEFAULT_CATEGORIES: TicketCategory[] = [
  { id: 'support', label: 'General Support', emoji: '🎫', description: 'Ask questions or get help with server features.', prefix: 'support' },
  { id: 'report', label: 'Report / Moderation', emoji: '🛡️', description: 'Report rule breakers or appeal punishments.', prefix: 'report' },
  { id: 'billing', label: 'Billing / Store', emoji: '💳', description: 'Inquiries about store ranks, store items or purchases.', prefix: 'billing' },
  { id: 'partnership', label: 'Partnership', emoji: '🤝', description: 'Apply for server partnerships or promotions.', prefix: 'partner' },
];

export function TicketBuilderPanel({ botStatus, sessionToken }: TicketBuilderPanelProps) {
  const [config, setConfig] = useState<TicketPanelConfig>({
    guildId: botStatus?.devGuildId || '',
    channelId: '',
    supportRoleId: '',
    logChannelId: '',
    title: 'Support & Assistance Hub',
    description: 'Select a category from the dropdown menu below to open a private ticket with our support staff.',
    categories: DEFAULT_CATEGORIES,
  });

  const [saving, setSaving] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionToken) return;
    fetch('/api/tickets/config', {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.config) {
          setConfig((prev) => ({ ...prev, ...data.config }));
        }
      })
      .catch(() => {});
  }, [sessionToken]);

  function handleCategoryChange(index: number, field: keyof TicketCategory, val: string) {
    setConfig((prev) => {
      const next = [...prev.categories];
      next[index] = { ...next[index], [field]: val };
      return { ...prev, categories: next };
    });
  }

  function handleAddCategory() {
    const id = `cat_${Date.now()}`;
    setConfig((prev) => ({
      ...prev,
      categories: [...prev.categories, { id, label: 'New Category', emoji: '📌', description: 'Support topic description', prefix: 'ticket' }],
    }));
  }

  function handleRemoveCategory(index: number) {
    setConfig((prev) => ({
      ...prev,
      categories: prev.categories.filter((_, idx) => idx !== index),
    }));
  }

  async function handleSaveConfig() {
    if (!sessionToken) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/tickets/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save configuration.');
      setStatusMsg('✅ Ticket panel configuration saved successfully.');
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeployPanel() {
    if (!sessionToken) return;
    if (!config.channelId) {
      alert('Please specify a Target Channel ID for the ticket panel.');
      return;
    }
    setDeploying(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/tickets/deploy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to deploy ticket panel.');
      setStatusMsg('🚀 Ticket panel successfully deployed to Discord channel!');
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setDeploying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#121620] border border-[#1E2433] rounded-2xl p-6 shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#1E2433]">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Ticket className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-bold text-slate-100">Discord Ticket System Builder</h2>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Configure embed title, description, categories, and support role permissions, then deploy live to Discord.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={!sessionToken || saving}
              className="px-4 py-2.5 text-xs font-semibold text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-[#1E2433] rounded-xl transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
            <button
              type="button"
              onClick={handleDeployPanel}
              disabled={!sessionToken || deploying}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors whitespace-nowrap shadow"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{deploying ? 'Deploying...' : 'Deploy Panel to Discord'}</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs rounded-xl">
            {statusMsg}
          </div>
        )}

        {/* Target IDs & Channels */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Guild ID</label>
            <input
              type="text"
              value={config.guildId}
              onChange={(e) => setConfig({ ...config, guildId: e.target.value })}
              placeholder="123456789012345678"
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Target Channel ID</label>
            <input
              type="text"
              value={config.channelId}
              onChange={(e) => setConfig({ ...config, channelId: e.target.value })}
              placeholder="Channel where panel posts"
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Support Role ID</label>
            <input
              type="text"
              value={config.supportRoleId}
              onChange={(e) => setConfig({ ...config, supportRoleId: e.target.value })}
              placeholder="Staff role ID"
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Transcript Log Channel ID</label>
            <input
              type="text"
              value={config.logChannelId}
              onChange={(e) => setConfig({ ...config, logChannelId: e.target.value })}
              placeholder="Closed ticket logs channel"
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Embed Copy */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Panel Embed Title</label>
            <input
              type="text"
              value={config.title}
              onChange={(e) => setConfig({ ...config, title: e.target.value })}
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3 py-2.5 text-xs text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Panel Embed Description</label>
            <textarea
              rows={2}
              value={config.description}
              onChange={(e) => setConfig({ ...config, description: e.target.value })}
              className="w-full bg-[#0B0D12] border border-[#1E2433] rounded-xl px-3.5 py-2.5 text-xs text-slate-100 focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Categories Manager */}
        <div className="space-y-4 pt-5 border-t border-[#1E2433]">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200">Ticket Categories &amp; Dropdown Options</h3>
            <button
              type="button"
              onClick={handleAddCategory}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded-xl transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Category</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {config.categories.map((cat, idx) => (
              <div key={cat.id || idx} className="bg-[#0B0D12] border border-[#1E2433] rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={cat.emoji}
                    onChange={(e) => handleCategoryChange(idx, 'emoji', e.target.value)}
                    className="w-12 bg-[#121620] border border-[#1E2433] rounded-xl px-2 py-1.5 text-center text-xs text-slate-100"
                    title="Emoji"
                  />
                  <input
                    type="text"
                    value={cat.label}
                    onChange={(e) => handleCategoryChange(idx, 'label', e.target.value)}
                    placeholder="Category Name"
                    className="flex-1 bg-[#121620] border border-[#1E2433] rounded-xl px-3.5 py-1.5 text-xs text-slate-100 font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveCategory(idx)}
                    className="text-slate-500 hover:text-red-400 p-1.5 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Channel Prefix</span>
                    <input
                      type="text"
                      value={cat.prefix}
                      onChange={(e) => handleCategoryChange(idx, 'prefix', e.target.value)}
                      placeholder="support"
                      className="w-full bg-[#121620] border border-[#1E2433] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-300"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Category ID / Key</span>
                    <input
                      type="text"
                      value={cat.id}
                      onChange={(e) => handleCategoryChange(idx, 'id', e.target.value)}
                      placeholder="support"
                      className="w-full bg-[#121620] border border-[#1E2433] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-300"
                    />
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 block mb-1">Description</span>
                  <input
                    type="text"
                    value={cat.description}
                    onChange={(e) => handleCategoryChange(idx, 'description', e.target.value)}
                    placeholder="Short description for dropdown"
                    className="w-full bg-[#121620] border border-[#1E2433] rounded-xl px-3 py-1.5 text-xs text-slate-300"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
