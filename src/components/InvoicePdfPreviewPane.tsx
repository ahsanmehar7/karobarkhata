import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, ZoomIn, ZoomOut, FileText } from 'lucide-react';
import { BusinessSettings, Invoice, Language } from '../types';
import { getT } from '../i18n';
import {
  formatPdfByteSize,
  generateInvoicePdf,
  InvoicePdfBuildResult,
  InvoicePdfFormat,
} from '../services/invoicePdf';

interface InvoicePdfPreviewPaneProps {
  invoice: Invoice | null;
  settings: BusinessSettings;
  lang: Language;
  format: InvoicePdfFormat;
  onFormatChange: (format: InvoicePdfFormat) => void;
  showSignatures: boolean;
  onShowSignaturesChange?: (next: boolean) => void;
  showPaymentDetails: boolean;
  onShowPaymentDetailsChange?: (next: boolean) => void;
  partyAddress?: string;
  partyCity?: string;
  isDraft?: boolean;
  debounceMs?: number;
  printable?: boolean;
  compactHeader?: boolean;
  onPdfReady?: (result: InvoicePdfBuildResult | null) => void;
  onDownloaded?: (fileName: string) => void;
  onError?: (message: string) => void;
}

export const InvoicePdfPreviewPane: React.FC<InvoicePdfPreviewPaneProps> = ({
  invoice,
  settings,
  lang,
  format,
  onFormatChange,
  showSignatures,
  onShowSignaturesChange,
  showPaymentDetails,
  onShowPaymentDetailsChange,
  partyAddress,
  partyCity,
  isDraft = false,
  debounceMs = 0,
  printable = false,
  compactHeader = false,
  onPdfReady,
  onDownloaded,
  onError,
}) => {
  const t = getT(lang);
  const [pdfResult, setPdfResult] = useState<InvoicePdfBuildResult | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual'>('fit');
  const requestIdRef = useRef(0);

  const hasRenderableInvoice = Boolean(invoice && invoice.items.length > 0);

  useEffect(() => {
    if (!invoice || invoice.items.length === 0) {
      setPdfResult(null);
      setIsGenerating(false);
      onPdfReady?.(null);
      return;
    }

    const reqId = ++requestIdRef.current;
    setIsGenerating(true);

    const timer = window.setTimeout(async () => {
      try {
        const result = await generateInvoicePdf(invoice, settings, lang, {
          format,
          showSignatures,
          showPaymentDetails,
          partyAddress,
          partyCity,
          isDraft,
        });
        if (reqId !== requestIdRef.current) return;
        setPdfResult(result);
        onPdfReady?.(result);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        const msg = err instanceof Error ? err.message : t.invoices.pdfError;
        onError?.(msg);
      } finally {
        if (reqId === requestIdRef.current) {
          setIsGenerating(false);
        }
      }
    }, debounceMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    invoice,
    settings,
    lang,
    format,
    showSignatures,
    showPaymentDetails,
    partyAddress,
    partyCity,
    isDraft,
    debounceMs,
  ]);

  const handleDownload = () => {
    if (!pdfResult) return;
    pdfResult.save();
    onDownloaded?.(pdfResult.fileName);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Live Controls & Metadata Strip */}
      <div
        className={`no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7E4] dark:border-[#25312C] bg-[#F7F8F7] dark:bg-[#111715] ${
          compactHeader ? 'px-3.5 py-2.5' : 'px-5 py-3'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Format Segmented Toggle */}
          <div className="flex items-center gap-1 p-0.5 bg-[#EAEFEA] dark:bg-[#0C110F] rounded-lg">
            <button
              type="button"
              onClick={() => onFormatChange('a4')}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                format === 'a4'
                  ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {t.invoices.a4Format}
            </button>
            <button
              type="button"
              onClick={() => onFormatChange('thermal')}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                format === 'thermal'
                  ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {t.invoices.thermalFormat}
            </button>
          </div>

          {/* Optional PDF Content Toggles */}
          {format === 'a4' && onShowSignaturesChange && (
            <label className="inline-flex items-center gap-1.5 min-h-[34px] px-2 text-xs font-medium text-[#4A5550] dark:text-[#B6C4BD] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showSignatures}
                onChange={(e) => onShowSignaturesChange(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[#0F6B4A] dark:accent-[#34D399]"
              />
              <span>{t.invoices.showSignatures}</span>
            </label>
          )}
          {onShowPaymentDetailsChange && (
            <label className="inline-flex items-center gap-1.5 min-h-[34px] px-2 text-xs font-medium text-[#4A5550] dark:text-[#B6C4BD] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showPaymentDetails}
                onChange={(e) => onShowPaymentDetailsChange(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[#0F6B4A] dark:accent-[#34D399]"
              />
              <span>{t.invoices.showPaymentDetails}</span>
            </label>
          )}
        </div>

        {/* Clean Unboxed PDF Metadata + Zoom + Draft Download */}
        <div className="flex items-center gap-2.5 ms-auto">
          {isGenerating ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0] whitespace-nowrap">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F6B4A] dark:text-[#34D399]" />
              <span>{t.invoices.generatingPdf}</span>
            </span>
          ) : pdfResult ? (
            <div className="flex items-center gap-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0] font-num whitespace-nowrap">
              <span>{format === 'a4' ? 'A4' : '80mm'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {pdfResult.pageCount}{' '}
                {pdfResult.pageCount === 1 ? t.invoices.pageLabel : t.invoices.pagesLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatPdfByteSize(pdfResult.sizeBytes)}</span>
            </div>
          ) : null}

          {!compactHeader && format === 'a4' && pdfResult && (
            <button
              type="button"
              onClick={() => setZoomMode((z) => (z === 'fit' ? 'actual' : 'fit'))}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1 whitespace-nowrap transition"
              title={zoomMode === 'fit' ? t.invoices.actualSize : t.invoices.fitWidth}
            >
              {zoomMode === 'fit' ? (
                <>
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>{t.invoices.actualSize}</span>
                </>
              ) : (
                <>
                  <ZoomOut className="w-3.5 h-3.5" />
                  <span>{t.invoices.fitWidth}</span>
                </>
              )}
            </button>
          )}

          {isDraft && pdfResult && (
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{t.invoices.downloadDraftPdf}</span>
            </button>
          )}
        </div>
      </div>

      {/* Rendered PDF Page Preview Canvas Tray */}
      <div
        className={`flex-1 overflow-auto bg-[#E9EDE9] dark:bg-[#0C110F] print:bg-white print:overflow-visible ${
          compactHeader ? 'p-3.5 sm:p-4' : 'p-4 sm:p-6'
        } print:p-0`}
      >
        {!hasRenderableInvoice ? (
          <div className="min-h-[260px] flex flex-col items-center justify-center text-center p-6">
            <FileText className="w-8 h-8 text-[#7A8680] dark:text-[#63746C] mb-2.5" />
            <p className="text-xs sm:text-sm text-[#5A6660] dark:text-[#97A8A0] max-w-xs">
              {t.invoices.addItemsForPreview}
            </p>
          </div>
        ) : !pdfResult ? (
          <div className="min-h-[300px] flex items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-[#5A6660] dark:text-[#97A8A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#0F6B4A] dark:text-[#34D399]" />
              <span>{t.invoices.generatingPdf}</span>
            </div>
          </div>
        ) : (
          <div
            className={`${
              printable ? 'print-only-sheet' : ''
            } flex flex-col items-center gap-4 print:gap-0`}
          >
            {pdfResult.previewPages.map((pageDataUrl, idx) => (
              <div
                key={`${pdfResult.fileName}-p-${idx}`}
                className={`bg-white shadow-lg dark:shadow-black/50 print:shadow-none rounded-lg print:rounded-none overflow-hidden border border-[#D9DFDA] dark:border-[#25312C] print:border-none ${
                  format === 'thermal'
                    ? 'w-full max-w-[302px]'
                    : zoomMode === 'actual'
                      ? 'w-[794px] max-w-none'
                      : 'w-full max-w-[700px]'
                }`}
                style={
                  idx < pdfResult.previewPages.length - 1
                    ? { breakAfter: 'page', pageBreakAfter: 'always' }
                    : undefined
                }
              >
                <img
                  src={pageDataUrl}
                  alt={`${invoice?.invoiceNumber || 'Invoice'} - ${idx + 1}`}
                  className="block w-full h-auto select-none"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
