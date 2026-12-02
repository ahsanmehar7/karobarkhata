import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Printer,
  Copy,
  Check,
  Trash2,
  X,
  Wallet,
  Paperclip,
  Upload,
  Camera,
  FileText,
  Download,
  Loader2,
} from 'lucide-react';
import {
  AppData,
  ConfirmDialogState,
  Invoice,
  InvoiceLineItem,
  InvoiceType,
  LedgerAttachmentPayload,
  PaymentMethod,
} from '../types';
import {
  AttachmentValidationError,
  formatAttachmentSize,
  MAX_ATTACHMENTS_PER_ENTRY,
  processAttachmentFile,
} from '../services/attachmentStorage';
import {
  downloadInvoicePdfQuick,
  InvoicePdfBuildResult,
  InvoicePdfFormat,
} from '../services/invoicePdf';
import { InvoicePdfPreviewPane } from './InvoicePdfPreviewPane';
import { generateNextInvoiceNumber } from '../data/seedData';
import { formatDateDisplay, formatMoney, getT } from '../i18n';

interface InvoicesViewProps {
  data: AppData;
  openCreateSignal: number;
  initialPreviewInvoiceId: string | null;
  onClearInitialPreview: () => void;
  onCreateInvoice: (invoice: Invoice) => void;
  onRecordInvoicePayment: (
    invoiceId: string,
    amount: number,
    method: PaymentMethod,
    attachments?: LedgerAttachmentPayload[]
  ) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  data,
  openCreateSignal,
  initialPreviewInvoiceId,
  onClearInitialPreview,
  onCreateInvoice,
  onRecordInvoicePayment,
  onDeleteInvoice,
  onRequestConfirm,
  onShowToast,
}) => {
  const lang = data.settings.language;
  const currency = data.settings.currency;
  const t = getT(lang);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');

  // Create Invoice Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [invType, setInvType] = useState<InvoiceType>('sale');
  const [invDate, setInvDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [items, setItems] = useState<InvoiceLineItem[]>([]);
  const [discount, setDiscount] = useState('0');
  const [taxPercent, setTaxPercent] = useState(String(data.settings.defaultTaxPercent || 0));
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');

  // Preview / PDF Modal
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);
  const [printFormat, setPrintFormat] = useState<InvoicePdfFormat>('a4');
  const [showSignatures, setShowSignatures] = useState(true);
  const [showPaymentDetails, setShowPaymentDetails] = useState(true);
  const [previewPdfResult, setPreviewPdfResult] = useState<InvoicePdfBuildResult | null>(null);
  const [createMobileTab, setCreateMobileTab] = useState<'form' | 'preview'>('form');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Receive Payment Modal
  const [paymentTarget, setPaymentTarget] = useState<Invoice | null>(null);
  const [payInput, setPayInput] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payAttachments, setPayAttachments] = useState<LedgerAttachmentPayload[]>([]);
  const [isProcessingPayAtt, setIsProcessingPayAtt] = useState(false);
  const payFileInputRef = useRef<HTMLInputElement | null>(null);
  const payCameraInputRef = useRef<HTMLInputElement | null>(null);

  const openCreateModal = () => {
    setInvType('sale');
    setInvDate(new Date().toISOString().slice(0, 10));
    setSelectedPartyId(data.parties[0]?.id || '');
    setWalkInName('');
    setItems([
      {
        id: `row-${Date.now()}`,
        productId: data.products[0]?.id,
        name: data.products[0]?.name || '',
        unit: data.products[0]?.unit || (lang === 'ur' ? 'عدد' : lang === 'roman' ? 'Adad' : 'Pcs'),
        quantity: 1,
        rate: data.products[0]?.salePrice || 0,
        total: data.products[0]?.salePrice || 0,
      },
    ]);
    setDiscount('0');
    setTaxPercent(String(data.settings.defaultTaxPercent || 0));
    setPaidAmount('');
    setPaymentMethod('cash');
    setNotes('');
    setCreateMobileTab('form');
    setIsCreateOpen(true);
  };

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateSignal]);

  useEffect(() => {
    if (initialPreviewInvoiceId) {
      setPreviewInvoiceId(initialPreviewInvoiceId);
      onClearInitialPreview();
    }
  }, [initialPreviewInvoiceId, onClearInitialPreview]);

  const subtotal = useMemo(
    () => items.reduce((sum, r) => sum + r.quantity * r.rate, 0),
    [items]
  );
  const discountNum = Math.max(0, parseFloat(discount) || 0);
  const taxPctNum = Math.max(0, parseFloat(taxPercent) || 0);
  const taxable = Math.max(0, subtotal - discountNum);
  const taxAmount = Math.round(taxable * (taxPctNum / 100) * 100) / 100;
  const grandTotal = Math.round((taxable + taxAmount) * 100) / 100;

  const updateRow = (index: number, patch: Partial<InvoiceLineItem>) => {
    setItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, ...patch };
        next.total = Math.round(next.quantity * next.rate * 100) / 100;
        return next;
      })
    );
  };

  const handleSelectStockProduct = (index: number, productId: string) => {
    if (!productId) {
      updateRow(index, { productId: undefined });
      return;
    }
    const prod = data.products.find((p) => p.id === productId);
    if (!prod) return;
    const rate = invType === 'purchase' ? prod.purchasePrice : prod.salePrice;
    updateRow(index, {
      productId: prod.id,
      name: prod.name,
      unit: prod.unit,
      rate,
    });
  };

  const addEmptyRow = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}-${prev.length}`,
        name: '',
        unit: lang === 'ur' ? 'عدد' : lang === 'roman' ? 'Adad' : 'Pcs',
        quantity: 1,
        rate: 0,
        total: 0,
      },
    ]);
  };

  const removeRow = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter((r) => r.name.trim() && r.quantity > 0);
    if (validItems.length === 0) return;

    const chosenParty = data.parties.find((p) => p.id === selectedPartyId);
    const partyName = chosenParty
      ? chosenParty.name
      : walkInName.trim() || t.invoices.walkInCustomer;

    const paidNum =
      paidAmount.trim() === ''
        ? grandTotal
        : Math.min(grandTotal, Math.max(0, parseFloat(paidAmount) || 0));

    const invoice: Invoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: generateNextInvoiceNumber(data.invoices),
      type: invType,
      date: invDate || new Date().toISOString().slice(0, 10),
      partyId: chosenParty?.id,
      partyName,
      partyPhone: chosenParty?.phone,
      items: validItems,
      subtotal,
      discount: discountNum,
      taxPercent: taxPctNum,
      taxAmount,
      grandTotal,
      paidAmount: paidNum,
      paymentMethod,
      notes: notes.trim(),
    };

    onCreateInvoice(invoice);
    setIsCreateOpen(false);
    setPreviewInvoiceId(invoice.id);
  };

  const handlePayAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (payAttachments.length >= MAX_ATTACHMENTS_PER_ENTRY) {
      onShowToast(t.ledger.maxAttachmentsReached, 'error');
      return;
    }
    setIsProcessingPayAtt(true);
    try {
      const processed = await processAttachmentFile(file, 'payment');
      setPayAttachments((prev) => [...prev, processed]);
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
      setIsProcessingPayAtt(false);
    }
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const due = Math.max(0, paymentTarget.grandTotal - paymentTarget.paidAmount);
    const amt = Math.min(due, Math.max(0, parseFloat(payInput) || 0));
    if (amt <= 0) return;
    onRecordInvoicePayment(paymentTarget.id, amt, payMethod, payAttachments);
    setPaymentTarget(null);
    setPayInput('');
    setPayAttachments([]);
  };

  const filteredInvoices = useMemo(() => {
    return [...data.invoices]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      .filter((inv) => {
        const due = Math.max(0, inv.grandTotal - inv.paidAmount);
        if (statusFilter === 'paid' && due > 0) return false;
        if (statusFilter === 'unpaid' && due === 0) return false;
        if (!query.trim()) return true;
        const q = query.toLowerCase();
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q)
        );
      });
  }, [data.invoices, query, statusFilter]);

  const previewInvoice = useMemo(
    () => data.invoices.find((i) => i.id === previewInvoiceId) || null,
    [data.invoices, previewInvoiceId]
  );

  const previewParty = useMemo(
    () =>
      previewInvoice?.partyId
        ? data.parties.find((p) => p.id === previewInvoice.partyId) || null
        : null,
    [data.parties, previewInvoice]
  );

  const draftParty = useMemo(
    () => (selectedPartyId ? data.parties.find((p) => p.id === selectedPartyId) || null : null),
    [data.parties, selectedPartyId]
  );

  const nextInvoiceNumber = useMemo(
    () => generateNextInvoiceNumber(data.invoices),
    [data.invoices]
  );

  const draftInvoice = useMemo<Invoice | null>(() => {
    if (!isCreateOpen) return null;
    const validItems = items
      .filter((r) => r.name.trim() && r.quantity > 0)
      .map((r) => ({
        ...r,
        total: Math.round(r.quantity * r.rate * 100) / 100,
      }));
    if (validItems.length === 0) return null;

    const partyName = draftParty
      ? draftParty.name
      : walkInName.trim() || t.invoices.walkInCustomer;
    const paidNum =
      paidAmount.trim() === ''
        ? grandTotal
        : Math.min(grandTotal, Math.max(0, parseFloat(paidAmount) || 0));

    return {
      id: 'draft-preview',
      invoiceNumber: nextInvoiceNumber,
      type: invType,
      date: invDate || new Date().toISOString().slice(0, 10),
      partyId: draftParty?.id,
      partyName,
      partyPhone: draftParty?.phone,
      items: validItems,
      subtotal,
      discount: discountNum,
      taxPercent: taxPctNum,
      taxAmount,
      grandTotal,
      paidAmount: paidNum,
      paymentMethod,
      notes: notes.trim(),
    };
  }, [
    isCreateOpen,
    items,
    draftParty,
    walkInName,
    t.invoices.walkInCustomer,
    paidAmount,
    grandTotal,
    nextInvoiceNumber,
    invType,
    invDate,
    subtotal,
    discountNum,
    taxPctNum,
    taxAmount,
    paymentMethod,
    notes,
  ]);

  const handleQuickDownloadPdf = async (inv: Invoice) => {
    if (downloadingId) return;
    setDownloadingId(inv.id);
    try {
      const linkedParty = inv.partyId
        ? data.parties.find((p) => p.id === inv.partyId)
        : undefined;
      await downloadInvoicePdfQuick(inv, data.settings, lang, {
        format: printFormat,
        showSignatures,
        showPaymentDetails,
        partyAddress: linkedParty?.address,
        partyCity: linkedParty?.city,
      });
      onShowToast(t.invoices.pdfDownloaded, 'success');
    } catch {
      onShowToast(t.invoices.pdfError, 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCopySummary = async (inv: Invoice) => {
    const due = Math.max(0, inv.grandTotal - inv.paidAmount);
    const lines = [
      `*${data.settings.businessName}*`,
      `${t.invoices.invoiceNo}: ${inv.invoiceNumber}`,
      `${t.common.date}: ${formatDateDisplay(inv.date, lang)}`,
      `${t.invoices.billTo}: ${inv.partyName}`,
      '----------------',
      ...inv.items.map(
        (it) =>
          `${it.name} (${it.quantity} ${it.unit} x ${it.rate}) = ${formatMoney(it.total, currency)}`
      ),
      '----------------',
      `${t.invoices.grandTotal}: ${formatMoney(inv.grandTotal, currency)}`,
      `${t.invoices.paidAmount}: ${formatMoney(inv.paidAmount, currency)}`,
      ...(due > 0 ? [`${t.invoices.balanceDue}: ${formatMoney(due, currency)}`] : []),
      t.invoices.thankYou,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.invoices.title}</h1>
        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{t.invoices.createInvoice}</span>
        </button>
      </div>

      {/* Search & Status Filter */}
      <div className="no-print flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7670] dark:text-[#869790] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            data-global-search="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.common.search}
            className="w-full min-h-[44px] ps-10 pe-4 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] dark:bg-[#0F1613] rounded-xl shrink-0">
          {(['all', 'unpaid', 'paid'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                statusFilter === tab
                  ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {tab === 'all'
                ? t.common.all
                : tab === 'paid'
                  ? t.invoices.paid
                  : t.invoices.unpaid}
            </button>
          ))}
        </div>
      </div>

      {/* Invoices List */}
      <section className="no-print bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
        {filteredInvoices.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.common.noData}</p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
            >
              {t.invoices.createInvoice}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925]">
            {filteredInvoices.map((inv) => {
              const due = Math.max(0, inv.grandTotal - inv.paidAmount);
              const statusLabel =
                due === 0
                  ? t.invoices.paid
                  : inv.paidAmount > 0
                    ? t.invoices.partial
                    : t.invoices.unpaid;
              const statusColor =
                due === 0
                  ? 'text-[#0D7A52] dark:text-[#34D399]'
                  : inv.paidAmount > 0
                    ? 'text-[#B45309] dark:text-[#FBBF24]'
                    : 'text-[#C23B2B] dark:text-[#F87171]';

              return (
                <div
                  key={inv.id}
                  className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#FAFBF9] dark:hover:bg-[#1A2420] transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="text-sm sm:text-base font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                        {inv.partyName}
                      </h3>
                      <span className="font-num text-base font-bold text-[#141A17] dark:text-[#EEF3F0] shrink-0 lg:hidden">
                        {formatMoney(inv.grandTotal, currency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1">
                      <span className="font-num font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                        {inv.invoiceNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {inv.type === 'purchase'
                          ? t.invoices.purchaseBill
                          : t.invoices.saleInvoice}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateDisplay(inv.date, lang)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      {due > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-num font-semibold text-[#C23B2B] dark:text-[#F87171]">
                            {t.invoices.balanceDue}: {formatMoney(due, currency)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-2">
                    <div className="hidden lg:block text-end pe-4 min-w-[110px]">
                      <p className="font-num text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                        {formatMoney(inv.grandTotal, currency)}
                      </p>
                      <p className={`text-xs font-semibold ${statusColor}`}>{statusLabel}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {due > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentTarget(inv);
                            setPayInput(String(due));
                            setPayMethod('cash');
                            setPayAttachments([]);
                          }}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-semibold hover:bg-[#D9ECE4] dark:hover:bg-[#16382B] flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>{t.invoices.receivePayment}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewInvoiceId(inv.id)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center gap-1.5 whitespace-nowrap transition"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                        <span>{t.invoices.viewPdf}</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === inv.id}
                        onClick={() => handleQuickDownloadPdf(inv)}
                        className="min-h-[40px] min-w-[40px] px-2.5 flex items-center justify-center rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#0F6B4A] dark:text-[#34D399] hover:bg-[#ECF5F1] dark:hover:bg-[#102920] disabled:opacity-60 transition"
                        aria-label={t.invoices.downloadPdf}
                        title={t.invoices.downloadPdf}
                      >
                        {downloadingId === inv.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestConfirm({
                            title: t.invoices.deleteInvoiceTitle,
                            message: `${t.invoices.deleteInvoiceMsg} (${inv.invoiceNumber})`,
                            confirmLabel: t.common.delete,
                            variant: 'danger',
                            onConfirm: () => onDeleteInvoice(inv.id),
                          })
                        }
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#C23B2B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                        aria-label={t.common.delete}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create Invoice Modal with Real-Time Live PDF Preview */}
      {isCreateOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-3xl lg:max-w-6xl 2xl:max-w-[1400px] max-h-[95vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] shadow-xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
            <div className="pt-3 sm:pt-5 px-5 sm:px-6 pb-3.5 border-b border-[#EEF0EE] dark:border-[#1F2925] shrink-0">
              <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                    {t.invoices.createInvoice}
                  </h2>
                  <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                    {t.invoices.autoSyncHint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                  aria-label={t.common.close}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile / Tablet Form vs Live PDF Preview Switch */}
              <div className="mt-3 flex lg:hidden items-center gap-1 p-1 bg-[#EAEFEA] dark:bg-[#0F1613] rounded-xl">
                <button
                  type="button"
                  onClick={() => setCreateMobileTab('form')}
                  className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    createMobileTab === 'form'
                      ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                      : 'text-[#4A5550] dark:text-[#97A8A0]'
                  }`}
                >
                  {t.invoices.editForm}
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMobileTab('preview')}
                  className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap flex items-center justify-center gap-1.5 ${
                    createMobileTab === 'preview'
                      ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                      : 'text-[#4A5550] dark:text-[#97A8A0]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                  <span>{t.invoices.livePdfPreview}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              <form
                onSubmit={handleCreateSubmit}
                className={`lg:col-span-7 overflow-y-auto p-5 sm:p-6 space-y-4 ${
                  createMobileTab === 'preview' ? 'hidden lg:block' : 'block'
                }`}
              >
              {/* Sale vs Purchase */}
              <div className="grid grid-cols-2 gap-2">
                {(['sale', 'purchase'] as const).map((typeOpt) => (
                  <button
                    key={typeOpt}
                    type="button"
                    onClick={() => setInvType(typeOpt)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold transition ${
                      invType === typeOpt
                        ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white border-[#0F6B4A] dark:border-[#15845C]'
                        : 'bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] border-[#D4DBD7] dark:border-[#2E3C36] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29]'
                    }`}
                  >
                    {typeOpt === 'sale' ? t.invoices.saleInvoice : t.invoices.purchaseBill}
                  </button>
                ))}
              </div>

              {/* Party & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.invoices.selectParty}
                  </label>
                  <select
                    value={selectedPartyId}
                    onChange={(e) => setSelectedPartyId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-sm bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  >
                    <option value="">{t.invoices.walkInCustomer}</option>
                    {data.parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.type === 'customer' ? t.ledger.customers : t.ledger.suppliers})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.common.date}
                  </label>
                  <input
                    type="date"
                    value={invDate}
                    onChange={(e) => setInvDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>

              {!selectedPartyId && (
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.invoices.walkInCustomer} ({t.common.optional})
                  </label>
                  <input
                    type="text"
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder={t.invoices.walkInCustomer}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              )}

              {/* Line Items */}
              <div className="space-y-2.5 pt-2 border-t border-[#EEF0EE] dark:border-[#1F2925]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.invoices.itemName}</span>
                  <button
                    type="button"
                    onClick={addEmptyRow}
                    className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline flex items-center gap-1 min-h-[36px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.invoices.addItemRow}</span>
                  </button>
                </div>

                {items.map((row, idx) => (
                  <div
                    key={row.id}
                    className="p-3 rounded-xl bg-[#F7F8F7] dark:bg-[#18211D] border border-[#E4E7E4] dark:border-[#25312C] space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={row.productId || ''}
                        onChange={(e) => handleSelectStockProduct(idx, e.target.value)}
                        className="flex-1 min-h-[42px] px-3 py-1.5 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs sm:text-sm focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      >
                        <option value="">{t.invoices.pickFromStock}</option>
                        {data.products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} · {p.name} — {p.quantity} {p.unit} ({formatMoney(p.salePrice, currency)})
                          </option>
                        ))}
                      </select>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeRow(idx)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#C23B2B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                          aria-label={t.common.delete}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        required
                        placeholder={t.invoices.itemName}
                        value={row.name}
                        onChange={(e) => updateRow(idx, { name: e.target.value })}
                        className="col-span-12 sm:col-span-5 min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        required
                        placeholder={t.invoices.qty}
                        value={row.quantity}
                        onChange={(e) =>
                          updateRow(idx, { quantity: Math.max(0, parseFloat(e.target.value) || 0) })
                        }
                        className="col-span-4 sm:col-span-2 min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        placeholder={t.invoices.rate}
                        value={row.rate}
                        onChange={(e) =>
                          updateRow(idx, { rate: Math.max(0, parseFloat(e.target.value) || 0) })
                        }
                        className="col-span-4 sm:col-span-3 min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                      <div className="col-span-4 sm:col-span-2 flex items-center justify-end font-num text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] px-1">
                        {formatMoney(row.quantity * row.rate, currency)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Totals, Discount, Tax, Paid Amount */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#EEF0EE] dark:border-[#1F2925]">
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1">
                    {t.invoices.discount}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1">
                    {t.invoices.tax}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={taxPercent}
                    onChange={(e) => setTaxPercent(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1">
                    {t.invoices.paidAmount}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder={String(grandTotal)}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num font-bold text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1">
                    {t.common.paymentMethod}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-sm bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  >
                    <option value="cash">{t.common.cash}</option>
                    <option value="bank">{t.common.bank}</option>
                    <option value="easypaisa">{t.common.easypaisa}</option>
                    <option value="jazzcash">{t.common.jazzcash}</option>
                    <option value="cheque">{t.common.cheque}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1">
                  {t.common.note}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>

              {/* Grand Total Summary Strip */}
              <div className="flex items-center justify-between p-4 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]">
                <span className="text-sm font-bold">{t.invoices.grandTotal}</span>
                <span className="font-num text-xl font-bold">
                  {formatMoney(grandTotal, currency)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="flex-1 min-h-[46px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] transition"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[46px] rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                >
                  {t.common.save}
                </button>
              </div>
              </form>

              {/* Real-Time jsPDF Live Preview Pane */}
              <div
                className={`lg:col-span-5 lg:border-s border-[#E4E7E4] dark:border-[#25312C] min-h-0 flex-col overflow-hidden ${
                  createMobileTab === 'preview' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <InvoicePdfPreviewPane
                  invoice={draftInvoice}
                  settings={data.settings}
                  lang={lang}
                  format={printFormat}
                  onFormatChange={setPrintFormat}
                  showSignatures={showSignatures}
                  onShowSignaturesChange={setShowSignatures}
                  showPaymentDetails={showPaymentDetails}
                  onShowPaymentDetailsChange={setShowPaymentDetails}
                  partyAddress={draftParty?.address}
                  partyCity={draftParty?.city}
                  isDraft={true}
                  debounceMs={180}
                  compactHeader={true}
                  onDownloaded={() => onShowToast(t.invoices.pdfDownloaded, 'success')}
                  onError={(msg) => onShowToast(msg, 'error')}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Receive Payment Modal */}
      {paymentTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
            <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.invoices.markPaidTitle}</h2>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#4A5550] dark:text-[#B6C4BD] mb-4">
              {paymentTarget.invoiceNumber} · {paymentTarget.partyName}
            </p>
            <form onSubmit={handlePaymentSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.invoices.paymentReceivedAmt} ({currency})
                </label>
                <input
                  type="number"
                  min="0.01"
                  max={Math.max(0, paymentTarget.grandTotal - paymentTarget.paidAmount)}
                  step="any"
                  required
                  value={payInput}
                  onChange={(e) => setPayInput(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-base font-num font-bold text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.common.paymentMethod}
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-sm bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                >
                  <option value="cash">{t.common.cash}</option>
                  <option value="bank">{t.common.bank}</option>
                  <option value="easypaisa">{t.common.easypaisa}</option>
                  <option value="jazzcash">{t.common.jazzcash}</option>
                  <option value="cheque">{t.common.cheque}</option>
                </select>
              </div>
              {paymentTarget.partyId && (
                <div className="pt-2 border-t border-[#EEF0EE] dark:border-[#1F2925] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                      <span>{t.ledger.paymentProof}</span>
                    </span>
                    <span className="text-[11px] font-num text-[#5A6660] dark:text-[#97A8A0]">
                      {payAttachments.length} / {MAX_ATTACHMENTS_PER_ENTRY}
                    </span>
                  </div>
                  {payAttachments.length < MAX_ATTACHMENTS_PER_ENTRY && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isProcessingPayAtt}
                        onClick={() => payFileInputRef.current?.click()}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-1.5 transition"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                        <span className="truncate">
                          {isProcessingPayAtt ? t.ledger.processingFile : t.ledger.pickFileOrPhoto}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingPayAtt}
                        onClick={() => payCameraInputRef.current?.click()}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-1.5 transition"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                        <span className="truncate">{t.ledger.takePhoto}</span>
                      </button>
                      <input
                        ref={payFileInputRef}
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={handlePayAttachmentChange}
                        className="hidden"
                      />
                      <input
                        ref={payCameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePayAttachmentChange}
                        className="hidden"
                      />
                    </div>
                  )}
                  {payAttachments.length > 0 && (
                    <div className="space-y-1.5">
                      {payAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="p-2 rounded-xl bg-[#F7F8F7] dark:bg-[#1B2420] border border-[#E4E7E4] dark:border-[#25312C] flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {att.mimeType === 'application/pdf' ? (
                              <FileText className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                            ) : (
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="w-8 h-8 rounded-lg object-cover border border-[#D4DBD7] dark:border-[#2E3C36] shrink-0 bg-white dark:bg-[#0C110F]"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] truncate">
                                {att.name}
                              </p>
                              <p className="text-[11px] font-num text-[#5A6660] dark:text-[#97A8A0]">
                                {formatAttachmentSize(att.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPayAttachments((prev) => prev.filter((p) => p.id !== att.id))
                            }
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#7A8680] dark:text-[#7E9088] hover:text-[#C23B2B] dark:hover:text-[#F87171] transition"
                            aria-label={t.common.delete}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentTarget(null)}
                  className="flex-1 min-h-[46px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] transition"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isProcessingPayAtt}
                  className="flex-1 min-h-[46px] rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 transition"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Real-Time PDF Preview, Download & Print Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4 overflow-hidden print:static print:bg-white print:p-0 print:overflow-visible">
          <div className="w-full sm:max-w-4xl h-[94vh] sm:max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] print:bg-white shadow-2xl border border-[#E4E7E4] dark:border-[#25312C] print:border-none print:h-auto print:max-h-none overflow-hidden print:overflow-visible">
            {/* Top Modal Action Bar (hidden when printing) */}
            <div className="no-print shrink-0 bg-white dark:bg-[#141B18] px-4 sm:px-5 py-3.5 border-b border-[#EEF0EE] dark:border-[#1F2925] flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                  {previewInvoice.partyName}
                </h2>
                <div className="flex items-center gap-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0]">
                  <span className="font-num font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                    {previewInvoice.invoiceNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateDisplay(previewInvoice.date, lang)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopySummary(previewInvoice)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  {copiedId === previewInvoice.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                      <span>{t.common.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                      <span>{t.common.copySummary}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!previewPdfResult}
                  onClick={() => window.print()}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Printer className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                  <span>{t.invoices.printInvoice}</span>
                </button>
                <button
                  type="button"
                  disabled={!previewPdfResult}
                  onClick={() => {
                    if (!previewPdfResult) return;
                    previewPdfResult.save();
                    onShowToast(t.invoices.pdfDownloaded, 'success');
                  }}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.invoices.downloadPdf}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInvoiceId(null);
                    setPreviewPdfResult(null);
                  }}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                  aria-label={t.common.close}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Real-Time Generated jsPDF Preview & Printable Output */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden print:overflow-visible">
              <InvoicePdfPreviewPane
                invoice={previewInvoice}
                settings={data.settings}
                lang={lang}
                format={printFormat}
                onFormatChange={setPrintFormat}
                showSignatures={showSignatures}
                onShowSignaturesChange={setShowSignatures}
                showPaymentDetails={showPaymentDetails}
                onShowPaymentDetailsChange={setShowPaymentDetails}
                partyAddress={previewParty?.address}
                partyCity={previewParty?.city}
                debounceMs={0}
                printable={true}
                onPdfReady={setPreviewPdfResult}
                onError={(msg) => onShowToast(msg, 'error')}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
