import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Receipt,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  AttachmentKind,
  ConfirmDialogState,
  Language,
  LedgerAttachmentMeta,
  LedgerAttachmentPayload,
  LedgerEntry,
} from '../types';
import {
  AttachmentValidationError,
  dataUrlToBlobUrl,
  downloadAttachment,
  formatAttachmentSize,
  MAX_ATTACHMENTS_PER_ENTRY,
  processAttachmentFile,
} from '../services/attachmentStorage';
import { formatDateDisplay, formatMoney, getT } from '../i18n';

interface LedgerAttachmentModalProps {
  entry: LedgerEntry;
  partyName: string;
  currency: string;
  lang: Language;
  onClose: () => void;
  onLoadAttachment: (meta: LedgerAttachmentMeta) => Promise<LedgerAttachmentPayload | null>;
  onAddAttachment: (payload: LedgerAttachmentPayload) => Promise<void>;
  onRemoveAttachment: (attachmentId: string) => Promise<void>;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

export const LedgerAttachmentModal: React.FC<LedgerAttachmentModalProps> = ({
  entry,
  partyName,
  currency,
  lang,
  onClose,
  onLoadAttachment,
  onAddAttachment,
  onRemoveAttachment,
  onRequestConfirm,
  onShowToast,
}) => {
  const t = getT(lang);
  const attachments = entry.attachments || [];

  const [selectedId, setSelectedId] = useState<string | null>(attachments[0]?.id || null);
  const [loadedMap, setLoadedMap] = useState<Record<string, LedgerAttachmentPayload | null>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  // Add new attachment state
  const [uploadKind, setUploadKind] = useState<AttachmentKind>(
    entry.type === 'received' ? 'payment' : 'bill'
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Keep selectedId valid when attachments change
  useEffect(() => {
    if (attachments.length === 0) {
      setSelectedId(null);
    } else if (!selectedId || !attachments.some((a) => a.id === selectedId)) {
      setSelectedId(attachments[0].id);
    }
  }, [attachments, selectedId]);

  const selectedMeta = attachments.find((a) => a.id === selectedId) || null;
  const selectedPayload = selectedMeta ? loadedMap[selectedMeta.id] : undefined;

  // Load attachment payload on demand (local IndexedDB first, then Firestore cloud fallback)
  useEffect(() => {
    if (!selectedMeta) return;
    if (selectedMeta.id in loadedMap) return;

    let cancelled = false;
    setLoadingId(selectedMeta.id);

    onLoadAttachment(selectedMeta)
      .then((payload) => {
        if (cancelled) return;
        setLoadedMap((prev) => ({ ...prev, [selectedMeta.id]: payload }));
      })
      .catch(() => {
        if (cancelled) return;
        setLoadedMap((prev) => ({ ...prev, [selectedMeta.id]: null }));
      })
      .finally(() => {
        if (!cancelled) setLoadingId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMeta, loadedMap, onLoadAttachment]);

  // Create & revoke Blob URL for PDF preview cleanly
  useEffect(() => {
    if (selectedPayload && selectedPayload.mimeType === 'application/pdf' && selectedPayload.dataUrl) {
      try {
        const url = dataUrlToBlobUrl(selectedPayload.dataUrl);
        setPdfBlobUrl(url);
        return () => URL.revokeObjectURL(url);
      } catch {
        setPdfBlobUrl(null);
      }
    } else {
      setPdfBlobUrl(null);
    }
  }, [selectedPayload]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (attachments.length >= MAX_ATTACHMENTS_PER_ENTRY) {
      onShowToast(t.ledger.maxAttachmentsReached, 'error');
      return;
    }

    setIsProcessing(true);
    try {
      const processed = await processAttachmentFile(file, uploadKind);
      await onAddAttachment(processed);
      setLoadedMap((prev) => ({ ...prev, [processed.id]: processed }));
      setSelectedId(processed.id);
      onShowToast(t.ledger.attachmentAdded, 'success');
    } catch (err) {
      if (err instanceof AttachmentValidationError) {
        const msg =
          err.code === 'PDF_TOO_LARGE'
            ? t.ledger.pdfTooLargeError
            : err.code === 'UNSUPPORTED_TYPE'
              ? t.ledger.unsupportedFileError
              : err.message;
        onShowToast(msg, 'error');
      } else {
        onShowToast(err instanceof Error ? err.message : 'Failed to attach file', 'error');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRequestDelete = (meta: LedgerAttachmentMeta) => {
    onRequestConfirm({
      title: t.ledger.removeAttachmentTitle,
      message: `${t.ledger.removeAttachmentMsg}\n(${meta.name})`,
      confirmLabel: t.common.delete,
      variant: 'danger',
      onConfirm: async () => {
        await onRemoveAttachment(meta.id);
        setLoadedMap((prev) => {
          const next = { ...prev };
          delete next[meta.id];
          return next;
        });
        onShowToast(t.ledger.attachmentRemoved, 'success');
      },
    });
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] shadow-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mt-3 sm:hidden shrink-0" />

        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#EEF0EE] dark:border-[#1F2925] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#141A17] dark:text-[#EEF3F0] flex items-center gap-2">
              <Paperclip className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
              <span className="truncate">{t.ledger.manageAttachments}</span>
            </h2>
            <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5 truncate">
              {partyName} · {entry.note} ·{' '}
              <span className="font-num font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                {formatMoney(entry.amount, currency)}
              </span>{' '}
              · {formatDateDisplay(entry.date, lang)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] shrink-0 transition"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Existing Attachments Selector + Preview */}
          {attachments.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl border border-dashed border-[#D4DBD7] dark:border-[#2E3C36] bg-[#FAFBF9] dark:bg-[#18211D] text-center space-y-1.5">
              <Receipt className="w-7 h-7 text-[#7A8680] dark:text-[#7E9088] mx-auto" />
              <p className="text-sm font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.ledger.noAttachmentsYet}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Attachment List Tabs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {attachments.map((att) => {
                  const active = att.id === selectedMeta?.id;
                  const isPdf = att.mimeType === 'application/pdf';
                  return (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => setSelectedId(att.id)}
                      className={`text-start p-3 rounded-xl border transition min-h-[56px] flex items-center gap-2.5 ${
                        active
                          ? 'bg-[#ECF5F1] dark:bg-[#102920] border-[#0F6B4A] dark:border-[#34D399] text-[#141A17] dark:text-[#EEF3F0]'
                          : 'bg-white dark:bg-[#18211D] border-[#E4E7E4] dark:border-[#25312C] text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F7F9F8] dark:hover:bg-[#1E2924]'
                      }`}
                    >
                      {isPdf ? (
                        <FileText className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">{att.name}</p>
                        <p className="text-[11px] text-[#5A6660] dark:text-[#97A8A0] mt-0.5 truncate">
                          {att.kind === 'bill' ? t.ledger.billCopy : t.ledger.paymentProof}
                          {' · '}
                          <span className="font-num">{formatAttachmentSize(att.size)}</span>
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Attachment Preview Panel */}
              {selectedMeta && (
                <div className="rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] bg-[#F7F8F7] dark:bg-[#101714] overflow-hidden">
                  <div className="px-4 py-3 bg-white dark:bg-[#18211D] border-b border-[#EEF0EE] dark:border-[#1F2925] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                        {selectedMeta.name}
                      </p>
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">
                        {selectedMeta.kind === 'bill'
                          ? t.ledger.billCopy
                          : t.ledger.paymentProof}
                        {' · '}
                        <span className="font-num">{formatAttachmentSize(selectedMeta.size)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {selectedPayload && (
                        <button
                          type="button"
                          onClick={() => downloadAttachment(selectedPayload)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] flex items-center gap-1.5 transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t.ledger.downloadAttachment}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(selectedMeta)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#F4C7C3] dark:border-[#5C2629] bg-[#FDF2F2] dark:bg-[#2A1617] text-[#C23B2B] dark:text-[#F87171] hover:bg-[#F9E1E1] dark:hover:bg-[#381C1E] transition"
                        aria-label={t.common.delete}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex items-center justify-center min-h-[200px]">
                    {loadingId === selectedMeta.id ? (
                      <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] py-10">{t.ledger.loadingAttachment}</p>
                    ) : !selectedPayload ? (
                      <div className="text-center py-8 px-4 max-w-sm space-y-2">
                        <AlertCircle className="w-6 h-6 text-[#B45309] dark:text-[#FBBF24] mx-auto" />
                        <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] leading-relaxed">
                          {t.ledger.attachmentUnavailable}
                        </p>
                      </div>
                    ) : selectedPayload.mimeType === 'application/pdf' ? (
                      pdfBlobUrl ? (
                        <iframe
                          src={pdfBlobUrl}
                          title={selectedPayload.name}
                          className="w-full h-[46vh] rounded-xl border border-[#E4E7E4] dark:border-[#25312C] bg-white"
                        />
                      ) : (
                        <div className="text-center py-8 space-y-3">
                          <FileText className="w-10 h-10 text-[#0F6B4A] dark:text-[#34D399] mx-auto" />
                          <button
                            type="button"
                            onClick={() => downloadAttachment(selectedPayload)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                          >
                            {t.ledger.downloadAttachment}
                          </button>
                        </div>
                      )
                    ) : (
                      <img
                        src={selectedPayload.dataUrl}
                        alt={selectedPayload.name}
                        className="max-h-[48vh] w-auto max-w-full object-contain rounded-xl border border-[#E4E7E4] dark:border-[#25312C] bg-white dark:bg-[#0C110F]"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Add New Attachment Section */}
          {attachments.length < MAX_ATTACHMENTS_PER_ENTRY && (
            <div className="pt-4 border-t border-[#EEF0EE] dark:border-[#1F2925] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.ledger.addAttachment}</span>
                <span className="text-[11px] text-[#5A6660] dark:text-[#97A8A0] font-num">
                  {attachments.length} / {MAX_ATTACHMENTS_PER_ENTRY}
                </span>
              </div>

              {/* Payment Proof vs Bill Copy Type Toggle */}
              <div className="grid grid-cols-2 gap-2">
                {(['payment', 'bill'] as const).map((kindOpt) => (
                  <button
                    key={kindOpt}
                    type="button"
                    onClick={() => setUploadKind(kindOpt)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                      uploadKind === kindOpt
                        ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white border-[#0F6B4A] dark:border-[#15845C]'
                        : 'bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] border-[#D4DBD7] dark:border-[#2E3C36] hover:bg-[#F7F9F8] dark:hover:bg-[#222E29]'
                    }`}
                  >
                    {kindOpt === 'payment' ? t.ledger.paymentProof : t.ledger.billCopy}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs sm:text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                >
                  <Upload className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                  <span>{isProcessing ? t.ledger.processingFile : t.ledger.pickFileOrPhoto}</span>
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs sm:text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                >
                  <Camera className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                  <span>{t.ledger.takePhoto}</span>
                </button>
              </div>

              <p className="text-[11px] text-[#5A6660] dark:text-[#97A8A0]">{t.ledger.attachmentLimitNote}</p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
