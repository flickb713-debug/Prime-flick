import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldAlert, X } from 'lucide-react';

export interface DiffFieldItem {
  label: string;
  before: string;
  after: string;
}

interface ChangeReviewConfirmModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  changes: DiffFieldItem[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'save' | 'danger' | 'approve';
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ChangeReviewConfirmModal({
  open,
  title,
  subtitle,
  changes,
  confirmLabel = 'SAVE',
  cancelLabel = 'CANCEL',
  variant = 'save',
  loading = false,
  onCancel,
  onConfirm,
}: ChangeReviewConfirmModalProps) {
  if (!open) return null;

  const confirmBtnCls =
    variant === 'approve'
      ? 'bg-emerald-600 hover:bg-emerald-700'
      : 'bg-[#DC143C] hover:bg-[#b91032]';

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 shadow-2xl space-y-5 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#3A3A3A]">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                variant === 'danger'
                  ? 'bg-[#DC143C]/20 text-[#DC143C]'
                  : variant === 'approve'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-[#DC143C]/15 text-[#DC143C]'
              }`}
            >
              {variant === 'approve' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : variant === 'danger' ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{title}</h3>
              <p className="text-xs text-[#A1A1AA] mt-0.5">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-[#303030] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {changes.length > 0 && (
          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {changes.map((c, idx) => (
              <div
                key={`${c.label}-${idx}`}
                className="p-3 rounded-xl bg-[#141417] border border-[#2F2F35] text-xs space-y-1.5"
              >
                <div className="font-semibold text-white">{c.label}</div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-[#212121] text-[#A1A1AA] line-through break-all">
                    {c.before || '(Empty)'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#DC143C] shrink-0" />
                  <span className="px-2 py-0.5 rounded bg-[#DC143C]/15 border border-[#DC143C]/35 text-white font-medium break-all">
                    {c.after || '(Empty)'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[42px] px-5 rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-bold tracking-wider uppercase text-white cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className={`min-h-[42px] px-5 rounded-xl text-xs font-bold tracking-wider uppercase text-white cursor-pointer disabled:opacity-50 ${confirmBtnCls}`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface UnsavedLeaveConfirmModalProps {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
}

export function UnsavedLeaveConfirmModal({
  open,
  onStay,
  onDiscard,
}: UnsavedLeaveConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 space-y-4 shadow-2xl text-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Unsaved Changes</h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              You have unsaved edits on this page. Leaving now will discard them unless saved first.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onStay}
            className="min-h-[40px] px-4 rounded-xl bg-[#27272A] border border-[#3A3A3A] text-xs font-semibold text-white cursor-pointer"
          >
            Stay & Edit
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="min-h-[40px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white cursor-pointer"
          >
            Discard & Leave
          </button>
        </div>
      </div>
    </div>
  );
}
