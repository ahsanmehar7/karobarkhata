import React, { useState } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { ConfirmDialogState } from '../types';

interface ConfirmModalProps {
  dialog: ConfirmDialogState | null;
  defaultCancelLabel: string;
  onClose: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  dialog,
  defaultCancelLabel,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);

  if (!dialog || !dialog.open) return null;

  const handleConfirm = async () => {
    try {
      setBusy(true);
      await dialog.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const isDanger = dialog.variant === 'danger';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-[#FDF2F2] dark:bg-[#2A1617] text-[#C23B2B] dark:text-[#F87171]'
                : 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]'
            }`}
          >
            {isDanger ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-modal-title" className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
              {dialog.title}
            </h3>
            <p className="mt-1.5 text-sm text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed whitespace-pre-line">
              {dialog.message}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] transition disabled:opacity-50"
          >
            {dialog.cancelLabel || defaultCancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl text-white text-sm font-semibold transition disabled:opacity-50 ${
              isDanger
                ? 'bg-[#C23B2B] hover:bg-[#A63123] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]'
                : 'bg-[#0F6B4A] hover:bg-[#0B553A] dark:bg-[#15845C] dark:hover:bg-[#11704D]'
            }`}
          >
            {busy ? '...' : dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
