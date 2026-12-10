import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';

export type Sec5ApiFn = (subpath: string, init?: RequestInit) => Promise<any>;

export const AUTOMOD_ACTIONS = [
  { id: 'delete', label: 'Delete Message' },
  { id: 'warn', label: 'Warn User' },
  { id: 'timeout', label: 'Timeout' },
  { id: 'kick', label: 'Kick' },
  { id: 'ban', label: 'Ban' },
  { id: 'escalate', label: 'Escalate Policy' },
  { id: 'createCase', label: 'Create Case' },
  { id: 'notifyMods', label: 'Notify Staff' },
  { id: 'requestReview', label: 'Queue Review' },
] as const;

export const ANTINUKE_ACTIONS = [
  { id: 'createIncident', label: 'Create Incident' },
  { id: 'alertStaff', label: 'Alert Staff' },
  { id: 'recordEvidence', label: 'Record Evidence' },
  { id: 'restrictBotOps', label: 'Restrict Bot Ops' },
  { id: 'stripPermissions', label: 'Strip Permissions' },
  { id: 'quarantine', label: 'Quarantine Actor' },
  { id: 'requireApproval', label: 'Require Approval' },
  { id: 'escalateEmergency', label: 'Escalate Emergency' },
] as const;

export function formatAgo(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return 'Never';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function formatTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString();
}

export function StatusText({
  tone,
  label,
}: {
  tone: 'ok' | 'warn' | 'danger' | 'info' | 'muted';
  label: string;
}) {
  const color =
    tone === 'ok'
      ? 'text-[#22C55E]'
      : tone === 'warn'
        ? 'text-[#F59E0B]'
        : tone === 'danger'
          ? 'text-[#EF4444]'
          : tone === 'info'
            ? 'text-[#22D3EE]'
            : 'text-[#A1AABD]';
  const dot =
    tone === 'ok'
      ? 'bg-[#22C55E]'
      : tone === 'warn'
        ? 'bg-[#F59E0B]'
        : tone === 'danger'
          ? 'bg-[#EF4444]'
          : tone === 'info'
            ? 'bg-[#22D3EE]'
            : 'bg-[#64748B]';
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-medium ${color}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function SecPanelHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-5 border-b border-[#252D40]">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-[#F8FAFC]">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-[#A1AABD] leading-relaxed">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger' | 'accent';
}) {
  const valueTone =
    tone === 'ok'
      ? 'text-[#22C55E]'
      : tone === 'warn'
        ? 'text-[#F59E0B]'
        : tone === 'danger'
          ? 'text-[#EF4444]'
          : tone === 'accent'
            ? 'text-[#22D3EE]'
            : 'text-[#F8FAFC]';
  return (
    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-4">
      <div className="text-xs font-medium text-[#A1AABD]">{label}</div>
      <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${valueTone}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-[#7D89A3] truncate">{sub}</div>}
    </div>
  );
}

export function ProtectionSwitch({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-[#252D40]/70 last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[#F8FAFC]">{label}</div>
        {description && <p className="mt-0.5 text-xs text-[#A1AABD] leading-relaxed">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]/60 disabled:opacity-45 ${
          checked ? 'bg-[#8B5CF6] border-[#8B5CF6]' : 'bg-[#1B2233] border-[#252D40]'
        }`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

export function NumberField({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[#CBD5E1]">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          value={Number.isFinite(value) ? value : 0}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 font-mono text-sm text-[#F8FAFC] tabular-nums focus:border-[#8B5CF6] focus:outline-none"
        />
        {suffix && <span className="text-xs font-mono text-[#A1AABD] shrink-0">{suffix}</span>}
      </div>
      {hint && <span className="block text-[11px] text-[#7D89A3]">{hint}</span>}
    </label>
  );
}

export function TextField({
  label,
  hint,
  value,
  placeholder,
  mono,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  mono?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[#CBD5E1]">{label}</span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#8B5CF6] focus:outline-none ${
          mono ? 'font-mono' : ''
        }`}
      />
      {hint && <span className="block text-[11px] text-[#7D89A3]">{hint}</span>}
    </label>
  );
}

export function ActionSelector({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: readonly { id: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const toggle = (id: string) => {
    if (selected.includes(id)) {
      onChange(selected.filter((x) => x !== id));
    } else {
      onChange([...selected, id]);
    }
  };
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-[#CBD5E1]">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = selected.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => toggle(opt.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]/50 ${
                active
                  ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-[#F8FAFC]'
                  : 'border-[#252D40] bg-[#151B2B] text-[#A1AABD] hover:text-[#F8FAFC] hover:border-[#3A4560]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function StringListEditor({
  label,
  hint,
  placeholder,
  items,
  mono,
  onChange,
}: {
  label: string;
  hint?: string;
  placeholder: string;
  items: string[];
  mono?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const clean = draft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!clean.length) return;
    onChange([...new Set([...items, ...clean])]);
    setDraft('');
  };
  return (
    <div className="space-y-2">
      <div>
        <div className="text-xs font-medium text-[#CBD5E1]">{label}</div>
        {hint && <div className="text-[11px] text-[#7D89A3] mt-0.5">{hint}</div>}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          className={`flex-1 rounded-lg border border-[#252D40] bg-[#080A12] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#8B5CF6] focus:outline-none ${
            mono ? 'font-mono' : ''
          }`}
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#8B5CF6] px-3 py-2 text-xs font-medium text-[#F8FAFC] transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Add
        </button>
      </div>
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {items.map((item) => (
            <span
              key={item}
              className={`inline-flex items-center gap-1.5 rounded-md border border-[#252D40] bg-[#151B2B] px-2.5 py-1 text-xs text-[#E2E8F0] ${
                mono ? 'font-mono' : ''
              }`}
            >
              <span>{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((x) => x !== item))}
                className="text-[#7D89A3] hover:text-[#EF4444] transition-colors"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <div className="text-xs text-[#7D89A3]">No entries configured.</div>
      )}
    </div>
  );
}

export function NoticeBanner({
  tone,
  message,
  onClose,
}: {
  tone: 'ok' | 'warn' | 'danger' | 'info';
  message: string;
  onClose?: () => void;
}) {
  const styles =
    tone === 'ok'
      ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#BBF7D0]'
      : tone === 'warn'
        ? 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FDE68A]'
        : tone === 'danger'
          ? 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FECACA]'
          : 'border-[#22D3EE]/35 bg-[#22D3EE]/10 text-[#CFFAFE]';
  const Icon =
    tone === 'ok' ? CheckCircle2 : tone === 'danger' ? ShieldAlert : tone === 'warn' ? AlertTriangle : Info;
  return (
    <div role="status" className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${styles}`}>
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="leading-relaxed">{message}</span>
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss message" className="opacity-70 hover:opacity-100">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function LoadingPanel({ label = 'Loading security telemetry…' }: { label?: string }) {
  return (
    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-10 flex items-center justify-center gap-3 text-sm text-[#A1AABD]">
      <Loader2 className="w-4 h-4 animate-spin text-[#8B5CF6]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyPanel({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[#252D40] bg-[#101421] p-8 text-center">
      <div className="text-sm font-semibold text-[#F8FAFC]">{title}</div>
      <p className="mt-1.5 text-xs text-[#A1AABD] max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function MiniBarChart({
  data,
  valueLabel = 'events',
}: {
  data: { label: string; value: number }[];
  valueLabel?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-2.5">
      {data.map((d) => {
        const pct = Math.round((d.value / max) * 100);
        return (
          <div key={d.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#CBD5E1] truncate pr-3">{d.label}</span>
              <span className="font-mono tabular-nums text-[#F8FAFC]">
                {d.value} <span className="text-[#7D89A3]">{valueLabel}</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-sm bg-[#1B2233] overflow-hidden">
              <div
                className="h-full rounded-sm bg-[#8B5CF6] transition-all"
                style={{ width: `${Math.max(d.value > 0 ? 4 : 0, pct)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  danger,
  busy,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sec5-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#252D40] bg-[#101421] p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="sec5-confirm-title" className="text-base font-semibold text-[#F8FAFC]">
              {title}
            </h3>
            <p className="mt-1 text-xs text-[#A1AABD] leading-relaxed">{description}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="text-[#A1AABD] hover:text-[#F8FAFC]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {children}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#252D40]">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-[#252D40] bg-[#151B2B] hover:border-[#3A4560] px-4 py-2 text-xs font-medium text-[#CBD5E1]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
              danger ? 'bg-[#EF4444] hover:bg-[#DC2626]' : 'bg-[#8B5CF6] hover:bg-[#7C3AED]'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DetailDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
      <div
        role="dialog"
        aria-modal="true"
        className="h-full w-full max-w-xl border-l border-[#252D40] bg-[#101421] flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-[#252D40]">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#F8FAFC] truncate">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-[#A1AABD] font-mono truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-lg border border-[#252D40] bg-[#151B2B] p-1.5 text-[#A1AABD] hover:text-[#F8FAFC]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-5">{children}</div>
      </div>
    </div>
  );
}

export function SaveBar({
  dirty,
  saving,
  onSave,
  onReset,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onReset?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#252D40] bg-[#151B2B] px-4 py-3">
      <div className="text-xs text-[#A1AABD]">
        {dirty ? 'You have unsaved configuration changes.' : 'All settings are synced with the backend store.'}
      </div>
      <div className="flex items-center gap-2">
        {onReset && dirty && (
          <button
            type="button"
            disabled={saving}
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#252D40] bg-[#101421] hover:border-[#3A4560] px-3 py-1.5 text-xs font-medium text-[#CBD5E1]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Revert
          </button>
        )}
        <button
          type="button"
          disabled={saving || !dirty}
          onClick={onSave}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 px-4 py-1.5 text-xs font-semibold text-white transition-colors"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          Save Changes
        </button>
      </div>
    </div>
  );
}

export function SubNavButton({
  active,
  label,
  meta,
  onClick,
}: {
  active: boolean;
  label: string;
  meta?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
        active
          ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/40'
          : 'text-[#A1AABD] hover:bg-[#151B2B] hover:text-[#F8FAFC] border border-transparent'
      }`}
    >
      <span className="truncate">{label}</span>
      {meta ? (
        <span className="font-mono text-[11px] tabular-nums text-[#7D89A3] shrink-0">{meta}</span>
      ) : active ? (
        <ChevronRight className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" aria-hidden="true" />
      ) : null}
    </button>
  );
}
