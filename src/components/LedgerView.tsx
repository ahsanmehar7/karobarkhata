import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  ArrowRight,
  ArrowLeft,
  Phone,
  MessageCircle,
  Mail,
  Download,
  User,
  Users,
  Pencil,
  Trash2,
  Printer,
  FileDown,
  FileSpreadsheet,
  Paperclip,
  Camera,
  Upload,
  FileText,
  BookOpen,
  X,
} from 'lucide-react';
import {
  AppData,
  AttachmentKind,
  ConfirmDialogState,
  LedgerAttachmentMeta,
  LedgerAttachmentPayload,
  LedgerEntry,
  Party,
  PartyType,
  PaymentMethod,
} from '../types';
import { computePartyBalance } from '../data/seedData';
import {
  AttachmentValidationError,
  formatAttachmentSize,
  MAX_ATTACHMENTS_PER_ENTRY,
  processAttachmentFile,
} from '../services/attachmentStorage';
import {
  buildPartyStatementRows,
  exportPartyLedgerCSV,
  exportPartyLedgerPDF,
} from '../services/ledgerExport';
import { formatDateDisplay, formatMoney, getT } from '../i18n';
import {
  buildBalanceReminderMessage,
  buildWhatsAppLink,
  exportPartyVCard,
  normalizePhoneForTel,
} from '../services/contactUtils';
import { LedgerAttachmentModal } from './LedgerAttachmentModal';
import { PartyContactModal } from './PartyContactModal';

interface LedgerViewProps {
  data: AppData;
  openAddPartySignal: number;
  initialPartyId?: string | null;
  onClearInitialParty?: () => void;
  onOpenContacts?: () => void;
  onSaveParty: (party: Party, isNew: boolean) => void;
  onDeleteParty: (partyId: string) => void;
  onAddLedgerEntry: (entry: LedgerEntry, attachments?: LedgerAttachmentPayload[]) => void;
  onUpdateLedgerEntryAttachments: (
    entryId: string,
    partyId: string,
    nextMeta: LedgerAttachmentMeta[],
    addedPayloads: LedgerAttachmentPayload[],
    removedIds: string[]
  ) => Promise<void>;
  onLoadAttachment: (meta: LedgerAttachmentMeta) => Promise<LedgerAttachmentPayload | null>;
  onDeleteLedgerEntry: (entryId: string) => void;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  data,
  openAddPartySignal,
  initialPartyId,
  onClearInitialParty,
  onOpenContacts,
  onSaveParty,
  onDeleteParty,
  onAddLedgerEntry,
  onUpdateLedgerEntryAttachments,
  onLoadAttachment,
  onDeleteLedgerEntry,
  onRequestConfirm,
  onShowToast,
}) => {
  const lang = data.settings.language;
  const currency = data.settings.currency;
  const t = getT(lang);
  const BackIcon = lang === 'ur' ? ArrowRight : ArrowLeft;

  const [partyTab, setPartyTab] = useState<'all' | PartyType>('all');
  const [query, setQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  // Statement date range filter & export loading state
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Shared Party / Contact Modal State
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);

  // Entry Modal State
  const [entryModalType, setEntryModalType] = useState<'given' | 'received' | null>(null);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryMethod, setEntryMethod] = useState<PaymentMethod>('cash');
  const [entryNote, setEntryNote] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<LedgerAttachmentPayload[]>([]);
  const [pendingAttachmentKind, setPendingAttachmentKind] = useState<AttachmentKind>('payment');
  const [isProcessingAttachment, setIsProcessingAttachment] = useState(false);
  const entryFileInputRef = useRef<HTMLInputElement | null>(null);
  const entryCameraInputRef = useRef<HTMLInputElement | null>(null);

  // Existing Entry Attachment Viewer/Manager Modal
  const [attachmentModalEntryId, setAttachmentModalEntryId] = useState<string | null>(null);

  const openAddParty = () => {
    setEditingParty(null);
    setPartyModalOpen(true);
  };

  useEffect(() => {
    if (openAddPartySignal > 0) {
      openAddParty();
    }
  }, [openAddPartySignal]);

  useEffect(() => {
    if (initialPartyId) {
      setSelectedPartyId(initialPartyId);
      setDateFrom('');
      setDateTo('');
      onClearInitialParty?.();
    }
  }, [initialPartyId, onClearInitialParty]);

  const openEditParty = (party: Party) => {
    setEditingParty(party);
    setPartyModalOpen(true);
  };

  const handlePendingAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (pendingAttachments.length >= MAX_ATTACHMENTS_PER_ENTRY) {
      onShowToast(t.ledger.maxAttachmentsReached, 'error');
      return;
    }

    setIsProcessingAttachment(true);
    try {
      const processed = await processAttachmentFile(file, pendingAttachmentKind);
      setPendingAttachments((prev) => [...prev, processed]);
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
      setIsProcessingAttachment(false);
    }
  };

  const handleEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartyId || !entryModalType) return;
    const amt = parseFloat(entryAmount);
    if (!amt || amt <= 0) return;

    const attachmentMeta: LedgerAttachmentMeta[] = pendingAttachments.map(
      ({ dataUrl: _, ...meta }) => meta
    );

    const entry: LedgerEntry = {
      id: `led-${Date.now()}`,
      partyId: selectedPartyId,
      type: entryModalType,
      amount: amt,
      date: entryDate || new Date().toISOString().slice(0, 10),
      method: entryMethod,
      note:
        entryNote.trim() ||
        (entryModalType === 'given' ? t.ledger.gaveEntry : t.ledger.gotEntry),
      ...(attachmentMeta.length > 0 ? { attachments: attachmentMeta } : {}),
    };
    onAddLedgerEntry(entry, pendingAttachments);
    setEntryModalType(null);
    setEntryAmount('');
    setEntryNote('');
    setPendingAttachments([]);
  };

  const partyBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of data.parties) {
      map.set(p.id, computePartyBalance(p, data.ledgerEntries));
    }
    return map;
  }, [data.parties, data.ledgerEntries]);

  const totals = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    partyBalances.forEach((bal) => {
      if (bal > 0) receivable += bal;
      else if (bal < 0) payable += Math.abs(bal);
    });
    return { receivable, payable };
  }, [partyBalances]);

  const filteredParties = useMemo(() => {
    return data.parties.filter((p) => {
      if (partyTab !== 'all' && p.type !== partyTab) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.contactPerson || '').toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        (p.whatsapp || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q)
      );
    });
  }, [data.parties, partyTab, query]);

  const selectedParty = useMemo(
    () => data.parties.find((p) => p.id === selectedPartyId) || null,
    [data.parties, selectedPartyId]
  );

  // On large screens (xl+ Chromebook/Desktop), auto-select the first party so the split detail pane is immediately useful
  useEffect(() => {
    if (selectedPartyId || data.parties.length === 0) return;
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches) {
      setSelectedPartyId(data.parties[0].id);
    }
  }, [selectedPartyId, data.parties]);

  const attachmentModalEntry = useMemo(
    () => data.ledgerEntries.find((e) => e.id === attachmentModalEntryId) || null,
    [data.ledgerEntries, attachmentModalEntryId]
  );

  const statementData = useMemo(() => {
    if (!selectedParty) {
      return { rows: [], totalDebit: 0, totalCredit: 0, closingBalance: 0 };
    }
    return buildPartyStatementRows(
      selectedParty,
      data.ledgerEntries,
      lang,
      dateFrom || undefined,
      dateTo || undefined
    );
  }, [selectedParty, data.ledgerEntries, lang, dateFrom, dateTo]);

  const paymentMethodLabel = (m?: PaymentMethod) => {
    switch (m) {
      case 'bank':
        return t.common.bank;
      case 'easypaisa':
        return t.common.easypaisa;
      case 'jazzcash':
        return t.common.jazzcash;
      case 'cheque':
        return t.common.cheque;
      default:
        return t.common.cash;
    }
  };

  const handleExportCsv = () => {
    if (!selectedParty) return;
    try {
      exportPartyLedgerCSV({
        party: selectedParty,
        rows: statementData.rows,
        totalDebit: statementData.totalDebit,
        totalCredit: statementData.totalCredit,
        closingBalance: statementData.closingBalance,
        settings: data.settings,
        lang,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      onShowToast(t.ledger.exportedCsv, 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'CSV export failed', 'error');
    }
  };

  const handleExportPdf = async () => {
    if (!selectedParty || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportPartyLedgerPDF({
        party: selectedParty,
        rows: statementData.rows,
        totalDebit: statementData.totalDebit,
        totalCredit: statementData.totalCredit,
        closingBalance: statementData.closingBalance,
        settings: data.settings,
        lang,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      onShowToast(t.ledger.exportedPdf, 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const netBal = statementData.closingBalance;
  const statusLabel =
    netBal > 0
      ? t.ledger.youWillGet
      : netBal < 0
        ? t.ledger.youWillGive
        : t.ledger.settled;
  const statusColor =
    netBal > 0
      ? 'text-[#0D7A52] dark:text-[#34D399] print:text-[#0D7A52]'
      : netBal < 0
        ? 'text-[#C23B2B] dark:text-[#F87171] print:text-[#C23B2B]'
        : 'text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660]';

  const telValue = selectedParty
    ? normalizePhoneForTel(selectedParty.phone || selectedParty.altPhone)
    : '';
  const waNumber = selectedParty ? selectedParty.whatsapp || selectedParty.phone : '';
  const waLink = selectedParty
    ? buildWhatsAppLink(
        waNumber,
        netBal !== 0
          ? buildBalanceReminderMessage(selectedParty, netBal, data.settings, lang)
          : undefined
      )
    : null;

  return (
    <div className="space-y-5">
      {/* Top Workspace Header & Summary (hidden on mobile while drilling into a party statement; always visible on xl+ split view) */}
      <div className={`no-print space-y-5 ${selectedParty ? 'hidden xl:block' : 'block'}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.ledger.title}</h1>
          <div className="flex items-center gap-2">
            {onOpenContacts && (
              <button
                type="button"
                onClick={onOpenContacts}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center justify-center gap-2 transition whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                <span>{t.contacts.openContacts}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openAddParty}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t.ledger.addParty}</span>
            </button>
          </div>
        </div>

        {/* Receivable / Payable Summary */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.dashboard.receivable}</p>
            <p className="font-num text-xl sm:text-2xl font-bold text-[#0D7A52] dark:text-[#34D399] mt-1.5">
              {formatMoney(totals.receivable, currency)}
            </p>
          </div>
          <div className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.dashboard.payable}</p>
            <p className="font-num text-xl sm:text-2xl font-bold text-[#C23B2B] dark:text-[#F87171] mt-1.5">
              {formatMoney(totals.payable, currency)}
            </p>
          </div>
        </div>
      </div>

      {/* Master-Detail Two-Pane Grid on xl+ (Single-Pane Drill-Down on < xl) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 xl:gap-6 xl:items-start">
        {/* Master Pane: Search, Filter & Party List */}
        <div
          className={`no-print space-y-3 xl:col-span-4 xl:sticky xl:top-[80px] ${
            selectedParty ? 'hidden xl:block' : 'block'
          }`}
        >
          {/* Search & Customer/Supplier Filter */}
          <div className="flex flex-col md:flex-row xl:flex-col items-stretch md:items-center xl:items-stretch gap-2.5">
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
              {(['all', 'customer', 'supplier'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPartyTab(tab)}
                  className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    partyTab === tab
                      ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                      : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {tab === 'all'
                    ? t.common.all
                    : tab === 'customer'
                      ? t.ledger.customers
                      : t.ledger.suppliers}
                </button>
              ))}
            </div>
          </div>

          {/* Party List Rows */}
          <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
            {filteredParties.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.common.noData}</p>
                <button
                  type="button"
                  onClick={openAddParty}
                  className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                >
                  {t.ledger.addParty}
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925] xl:max-h-[calc(100vh-235px)] xl:overflow-y-auto">
                {filteredParties.map((party) => {
                  const bal = partyBalances.get(party.id) || 0;
                  const isActive = selectedPartyId === party.id;
                  const balColor =
                    bal > 0
                      ? 'text-[#0D7A52] dark:text-[#34D399]'
                      : bal < 0
                        ? 'text-[#C23B2B] dark:text-[#F87171]'
                        : 'text-[#5A6660] dark:text-[#97A8A0]';
                  const balLabel =
                    bal > 0
                      ? t.ledger.youWillGet
                      : bal < 0
                        ? t.ledger.youWillGive
                        : t.ledger.settled;

                  return (
                    <button
                      key={party.id}
                      type="button"
                      onClick={() => {
                        setSelectedPartyId(party.id);
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className={`w-full text-start px-4 sm:px-5 py-3.5 transition flex items-center justify-between gap-3 min-h-[66px] ${
                        isActive
                          ? 'bg-[#ECF5F1] dark:bg-[#102920]'
                          : 'hover:bg-[#F7F9F8] dark:hover:bg-[#1A2420]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full font-bold text-sm flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white'
                              : 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]'
                          }`}
                        >
                          {party.name.slice(0, 1)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                            {party.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                            <span>
                              {party.type === 'customer'
                                ? t.ledger.customers
                                : t.ledger.suppliers}
                            </span>
                            {party.contactPerson && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{party.contactPerson}</span>
                              </>
                            )}
                            {party.phone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-num">{party.phone}</span>
                              </>
                            )}
                            {party.city && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{party.city}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <p className={`font-num text-sm font-bold ${balColor}`}>
                          {formatMoney(Math.abs(bal), currency)}
                        </p>
                        <p className={`text-[11px] font-medium ${balColor}`}>{balLabel}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Detail Pane: Live Party Account Statement */}
        <div
          className={`xl:col-span-8 space-y-4 ${selectedParty ? 'block' : 'hidden xl:block'}`}
        >
          {selectedParty ? (
            <>
              {/* Top Back (mobile/tablet only) & Export/Print Actions */}
              <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartyId(null);
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="xl:hidden min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-2 whitespace-nowrap transition"
                >
                  <BackIcon className="w-4 h-4 shrink-0" />
                  <span>{t.ledger.backToParties}</span>
                </button>

                <div className="flex flex-wrap items-center gap-2 xl:ms-auto">
                  <button
                    type="button"
                    disabled={isExportingPdf}
                    onClick={handleExportPdf}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <FileDown className="w-4 h-4 shrink-0" />
                    <span>{isExportingPdf ? t.ledger.exportingPdf : t.ledger.exportPdf}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.ledger.exportCsv}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <Printer className="w-4 h-4 shrink-0 text-[#4A5550] dark:text-[#B6C4BD]" />
                    <span className="hidden sm:inline">{t.ledger.printStatement}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditParty(selectedParty)}
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                    aria-label={t.common.edit}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        title: t.ledger.deletePartyTitle,
                        message: `${t.ledger.deletePartyMsg} (${selectedParty.name})`,
                        confirmLabel: t.common.delete,
                        variant: 'danger',
                        onConfirm: () => {
                          onDeleteParty(selectedParty.id);
                          setSelectedPartyId(null);
                        },
                      })
                    }
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#C23B2B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                    aria-label={t.common.delete}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Printable Statement Header Card */}
              <div className="print-only-sheet bg-white dark:bg-[#141B18] print:bg-white rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] print:border-[#E4E7E4] p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#EEF0EE] dark:border-[#1F2925] print:border-[#EEF0EE]">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660]">
                      {data.settings.businessName} · {t.ledger.statement}
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0] print:text-[#141A17]">
                      {selectedParty.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660]">
                      <span>
                        {selectedParty.type === 'customer'
                          ? t.ledger.customers
                          : t.ledger.suppliers}
                      </span>
                      {selectedParty.contactPerson && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#141A17] dark:text-[#EEF3F0] print:text-[#141A17] font-medium">
                            <User className="w-3 h-3" />
                            {selectedParty.contactPerson}
                          </span>
                        </>
                      )}
                      {selectedParty.phone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-num inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {selectedParty.phone}
                          </span>
                        </>
                      )}
                      {selectedParty.altPhone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-num">{selectedParty.altPhone}</span>
                        </>
                      )}
                      {selectedParty.email && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-num">{selectedParty.email}</span>
                        </>
                      )}
                      {(selectedParty.address || selectedParty.city) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {selectedParty.address &&
                            selectedParty.city &&
                            !selectedParty.address.includes(selectedParty.city)
                              ? `${selectedParty.address}, ${selectedParty.city}`
                              : selectedParty.address || selectedParty.city}
                          </span>
                        </>
                      )}
                    </div>

                    {selectedParty.notes && (
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660] pt-0.5">
                        {selectedParty.notes}
                      </p>
                    )}

                    {/* Quick Contact Actions */}
                    <div className="no-print flex flex-wrap items-center gap-2 pt-1.5">
                      {telValue && (
                        <a
                          href={`tel:${telValue}`}
                          className="min-h-[36px] px-3 py-1 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-semibold hover:bg-[#DCF0E7] dark:hover:bg-[#16382B] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>{t.contacts.callNow}</span>
                        </a>
                      )}
                      {waLink && (
                        <a
                          href={waLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 py-1 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                          <span>
                            {netBal !== 0 ? t.contacts.whatsappReminder : t.contacts.whatsappChat}
                          </span>
                        </a>
                      )}
                      {selectedParty.email && (
                        <a
                          href={`mailto:${encodeURIComponent(selectedParty.email)}`}
                          className="min-h-[36px] px-3 py-1 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Mail className="w-3.5 h-3.5 text-[#5A6660] dark:text-[#97A8A0] shrink-0" />
                          <span>{t.contacts.sendEmail}</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          exportPartyVCard(selectedParty);
                          onShowToast(t.contacts.exportedVCard, 'success');
                        }}
                        className="min-h-[36px] px-3 py-1 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                      >
                        <Download className="w-3.5 h-3.5 text-[#5A6660] dark:text-[#97A8A0] shrink-0" />
                        <span>{t.contacts.saveVCard}</span>
                      </button>
                    </div>
                  </div>

                  <div className="sm:text-end shrink-0">
                    <p className={`text-xs font-semibold ${statusColor}`}>{statusLabel}</p>
                    <p className={`font-num text-2xl sm:text-3xl font-bold mt-0.5 ${statusColor}`}>
                      {formatMoney(Math.abs(netBal), currency)}
                    </p>
                  </div>
                </div>

                {/* Action Buttons: Gave (Debit) vs Got (Credit) */}
                <div className="no-print grid grid-cols-2 gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setEntryModalType('given');
                      setEntryDate(new Date().toISOString().slice(0, 10));
                      setEntryMethod('cash');
                      setEntryAmount('');
                      setEntryNote('');
                      setPendingAttachments([]);
                      setPendingAttachmentKind('bill');
                    }}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-[#C23B2B] dark:bg-[#DC2626] text-white text-sm font-semibold hover:bg-[#A63123] dark:hover:bg-[#B91C1C] active:scale-[0.98] transition"
                  >
                    {t.ledger.gaveEntry}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryModalType('received');
                      setEntryDate(new Date().toISOString().slice(0, 10));
                      setEntryMethod('cash');
                      setEntryAmount('');
                      setEntryNote('');
                      setPendingAttachments([]);
                      setPendingAttachmentKind('payment');
                    }}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition"
                  >
                    {t.ledger.gotEntry}
                  </button>
                </div>

                {/* Optional Date Range Filter for Statement & Exports */}
                <div className="no-print mt-4 pt-4 border-t border-[#EEF0EE] dark:border-[#1F2925] flex flex-wrap items-end gap-3">
                  <div className="flex-1 min-w-[140px]">
                    <label className="block text-[11px] font-semibold text-[#5A6660] dark:text-[#97A8A0] mb-1">
                      {t.ledger.fromDate}
                    </label>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-num bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                    />
                  </div>
                  <div className="flex-1 min-w-[140px]">
                    <label className="block text-[11px] font-semibold text-[#5A6660] dark:text-[#97A8A0] mb-1">
                      {t.ledger.toDate}
                    </label>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-num bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                    />
                  </div>
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] whitespace-nowrap transition"
                    >
                      {t.ledger.clearDates}
                    </button>
                  )}
                </div>

                {/* Statement Table */}
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E7E4] dark:border-[#25312C] print:border-[#E4E7E4] text-xs text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660]">
                        <th className="py-2.5 text-start font-semibold">
                          {t.common.date} / {t.common.note}
                        </th>
                        <th className="py-2.5 text-end font-semibold">{t.ledger.debitCol}</th>
                        <th className="py-2.5 text-end font-semibold">{t.ledger.creditCol}</th>
                        <th className="py-2.5 text-end font-semibold">{t.ledger.runningBalance}</th>
                        <th className="no-print py-2.5 w-20"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925] print:divide-[#EEF0EE]">
                      {statementData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-sm text-[#5A6660] dark:text-[#97A8A0]">
                            {t.ledger.noEntries}
                          </td>
                        </tr>
                      ) : (
                        statementData.rows.map((row) => {
                          const rowAttachments = row.attachments || [];
                          const hasPayment = rowAttachments.some((a) => a.kind === 'payment');
                          const hasBill = rowAttachments.some((a) => a.kind === 'bill');
                          const kindSummary = [
                            hasPayment ? t.ledger.paymentProof : null,
                            hasBill ? t.ledger.billCopy : null,
                          ]
                            .filter(Boolean)
                            .join(' · ');

                          return (
                            <tr
                              key={row.id}
                              className={
                                row.isOpening
                                  ? 'bg-[#FAFBF9] dark:bg-[#18211D] print:bg-[#FAFBF9]'
                                  : 'hover:bg-[#FAFBF9] dark:hover:bg-[#1A2420]'
                              }
                            >
                              <td className="py-3 pe-3">
                                <p className="font-medium text-[#141A17] dark:text-[#EEF3F0] print:text-[#141A17]">{row.note}</p>
                                <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] print:text-[#5A6660] mt-0.5">
                                  {formatDateDisplay(row.date, lang)}
                                  {row.method && !row.isOpening
                                    ? ` · ${paymentMethodLabel(row.method)}`
                                    : ''}
                                </p>
                                {!row.isOpening && rowAttachments.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setAttachmentModalEntryId(row.id)}
                                    className="no-print mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline"
                                  >
                                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                                    <span className="font-num">
                                      {rowAttachments.length}{' '}
                                      {rowAttachments.length === 1
                                        ? t.ledger.attachmentSingular
                                        : t.ledger.attachmentsPlural}
                                    </span>
                                    {kindSummary && (
                                      <>
                                        <span aria-hidden="true" className="text-[#9AA59F] dark:text-[#5E7068]">
                                          ·
                                        </span>
                                        <span>{kindSummary}</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </td>
                              <td className="py-3 text-end font-num font-semibold text-[#C23B2B] dark:text-[#F87171] print:text-[#C23B2B] whitespace-nowrap">
                                {row.debit > 0 ? formatMoney(row.debit, currency) : '—'}
                              </td>
                              <td className="py-3 text-end font-num font-semibold text-[#0D7A52] dark:text-[#34D399] print:text-[#0D7A52] whitespace-nowrap">
                                {row.credit > 0 ? formatMoney(row.credit, currency) : '—'}
                              </td>
                              <td className="py-3 text-end font-num font-bold text-[#141A17] dark:text-[#EEF3F0] print:text-[#141A17] whitespace-nowrap">
                                {formatMoney(row.runningBalance, currency)}
                              </td>
                              <td className="no-print py-3 text-end">
                                {!row.isOpening && (
                                  <div className="inline-flex items-center justify-end gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setAttachmentModalEntryId(row.id)}
                                      className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg transition ${
                                        rowAttachments.length > 0
                                          ? 'text-[#0F6B4A] dark:text-[#34D399] bg-[#ECF5F1] dark:bg-[#102920] hover:bg-[#D9ECE4] dark:hover:bg-[#16382B]'
                                          : 'text-[#7A8680] dark:text-[#7E9088] hover:text-[#0F6B4A] dark:hover:text-[#34D399] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]'
                                      }`}
                                      aria-label={t.ledger.manageAttachments}
                                      title={t.ledger.manageAttachments}
                                    >
                                      <Paperclip className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onRequestConfirm({
                                          title: t.ledger.deleteEntryTitle,
                                          message: t.ledger.deleteEntryMsg,
                                          confirmLabel: t.common.delete,
                                          variant: 'danger',
                                          onConfirm: () => onDeleteLedgerEntry(row.id),
                                        })
                                      }
                                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#7A8680] dark:text-[#7E9088] hover:text-[#C23B2B] dark:hover:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                                      aria-label={t.common.delete}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {statementData.rows.length > 0 && (
                      <tfoot>
                        <tr className="border-t-2 border-[#D4DBD7] dark:border-[#2E3C36] print:border-[#D4DBD7] bg-[#F7F8F7] dark:bg-[#1B2420] print:bg-[#F7F8F7] font-bold">
                          <td className="py-3 pe-3 text-xs uppercase text-[#4A5550] dark:text-[#B6C4BD] print:text-[#4A5550]">
                            {t.common.total}
                          </td>
                          <td className="py-3 text-end font-num text-[#C23B2B] dark:text-[#F87171] print:text-[#C23B2B] whitespace-nowrap">
                            {formatMoney(statementData.totalDebit, currency)}
                          </td>
                          <td className="py-3 text-end font-num text-[#0D7A52] dark:text-[#34D399] print:text-[#0D7A52] whitespace-nowrap">
                            {formatMoney(statementData.totalCredit, currency)}
                          </td>
                          <td className="py-3 text-end font-num text-[#141A17] dark:text-[#EEF3F0] print:text-[#141A17] whitespace-nowrap">
                            {formatMoney(statementData.closingBalance, currency)}
                          </td>
                          <td className="no-print" />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-12 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center mx-auto mb-3.5">
                <BookOpen className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                {t.largeScreen.selectPartyPromptTitle}
              </h2>
              <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1.5 max-w-md mx-auto leading-relaxed">
                {t.largeScreen.selectPartyPromptDesc}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Add Ledger Entry Modal */}
      {selectedParty && entryModalType && (
        <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
            <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                {entryModalType === 'given' ? t.ledger.gaveEntry : t.ledger.gotEntry}
              </h2>
              <button
                type="button"
                onClick={() => setEntryModalType(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEntrySubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.common.amount} ({currency}) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-base font-num font-bold text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.common.date}
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.common.paymentMethod}
                  </label>
                  <select
                    value={entryMethod}
                    onChange={(e) => setEntryMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-sm bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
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
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.common.note}
                </label>
                <input
                  type="text"
                  value={entryNote}
                  onChange={(e) => setEntryNote(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>

              {/* Payment Receipt / Bill Copy Attachments */}
              <div className="pt-2 border-t border-[#EEF0EE] dark:border-[#1F2925] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.ledger.attachments}</span>
                  </span>
                  <span className="text-[11px] font-num text-[#5A6660] dark:text-[#97A8A0]">
                    {pendingAttachments.length} / {MAX_ATTACHMENTS_PER_ENTRY}
                  </span>
                </div>

                {pendingAttachments.length < MAX_ATTACHMENTS_PER_ENTRY && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      {(['payment', 'bill'] as const).map((kindOpt) => (
                        <button
                          key={kindOpt}
                          type="button"
                          onClick={() => setPendingAttachmentKind(kindOpt)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                            pendingAttachmentKind === kindOpt
                              ? 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] border-[#0F6B4A] dark:border-[#34D399]'
                              : 'bg-white dark:bg-[#1B2420] text-[#4A5550] dark:text-[#B6C4BD] border-[#D4DBD7] dark:border-[#2E3C36]'
                          }`}
                        >
                          {kindOpt === 'payment' ? t.ledger.paymentProof : t.ledger.billCopy}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isProcessingAttachment}
                        onClick={() => entryFileInputRef.current?.click()}
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-1.5 transition"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                        <span className="truncate">
                          {isProcessingAttachment
                            ? t.ledger.processingFile
                            : t.ledger.pickFileOrPhoto}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingAttachment}
                        onClick={() => entryCameraInputRef.current?.click()}
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-1.5 transition"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                        <span className="truncate">{t.ledger.takePhoto}</span>
                      </button>
                    </div>

                    <input
                      ref={entryFileInputRef}
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handlePendingAttachmentChange}
                      className="hidden"
                    />
                    <input
                      ref={entryCameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePendingAttachmentChange}
                      className="hidden"
                    />
                  </>
                )}

                {pendingAttachments.length > 0 && (
                  <div className="space-y-2">
                    {pendingAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-2.5 rounded-xl bg-[#F7F8F7] dark:bg-[#1B2420] border border-[#E4E7E4] dark:border-[#25312C] flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {att.mimeType === 'application/pdf' ? (
                            <div className="w-9 h-9 rounded-lg bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                          ) : (
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              className="w-9 h-9 rounded-lg object-cover border border-[#D4DBD7] dark:border-[#2E3C36] shrink-0 bg-white dark:bg-[#0C110F]"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] truncate">
                              {att.name}
                            </p>
                            <p className="text-[11px] text-[#5A6660] dark:text-[#97A8A0]">
                              {att.kind === 'bill' ? t.ledger.billCopy : t.ledger.paymentProof}
                              {' · '}
                              <span className="font-num">{formatAttachmentSize(att.size)}</span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id))
                          }
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#7A8680] dark:text-[#7E9088] hover:text-[#C23B2B] dark:hover:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] shrink-0 transition"
                          aria-label={t.common.delete}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-[#5A6660] dark:text-[#97A8A0]">{t.ledger.attachmentLimitNote}</p>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setEntryModalType(null)}
                  className="flex-1 min-h-[46px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] transition"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isProcessingAttachment}
                  className={`flex-1 min-h-[46px] rounded-xl text-white text-sm font-semibold disabled:opacity-60 transition ${
                    entryModalType === 'given'
                      ? 'bg-[#C23B2B] hover:bg-[#A63123] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]'
                      : 'bg-[#0F6B4A] hover:bg-[#0B553A] dark:bg-[#15845C] dark:hover:bg-[#11704D]'
                  }`}
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Existing Entry Attachment Viewer / Manager Modal */}
      {selectedParty && attachmentModalEntry && (
        <LedgerAttachmentModal
          entry={attachmentModalEntry}
          partyName={selectedParty.name}
          currency={currency}
          lang={lang}
          onClose={() => setAttachmentModalEntryId(null)}
          onLoadAttachment={onLoadAttachment}
          onAddAttachment={async (payload) => {
            const existing = attachmentModalEntry.attachments || [];
            const { dataUrl: _, ...meta } = payload;
            const nextMeta = [...existing, meta].slice(0, MAX_ATTACHMENTS_PER_ENTRY);
            await onUpdateLedgerEntryAttachments(
              attachmentModalEntry.id,
              attachmentModalEntry.partyId,
              nextMeta,
              [payload],
              []
            );
          }}
          onRemoveAttachment={async (attachmentId) => {
            const existing = attachmentModalEntry.attachments || [];
            const nextMeta = existing.filter((a) => a.id !== attachmentId);
            await onUpdateLedgerEntryAttachments(
              attachmentModalEntry.id,
              attachmentModalEntry.partyId,
              nextMeta,
              [],
              [attachmentId]
            );
          }}
          onRequestConfirm={onRequestConfirm}
          onShowToast={onShowToast}
        />
      )}

      {/* Shared Add / Edit Party Contact Modal */}
      <PartyContactModal
        open={partyModalOpen}
        editingParty={editingParty}
        defaultType={selectedParty ? selectedParty.type : partyTab === 'supplier' ? 'supplier' : 'customer'}
        lang={lang}
        currency={currency}
        mode="party"
        onClose={() => setPartyModalOpen(false)}
        onSave={(party, isNew) => {
          onSaveParty(party, isNew);
          if (isNew) {
            setSelectedPartyId(party.id);
          }
          onShowToast(t.contacts.savedSuccess, 'success');
        }}
      />
    </div>
  );
};
