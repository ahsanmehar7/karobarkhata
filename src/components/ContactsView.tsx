import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Phone,
  MessageCircle,
  Mail,
  MapPin,
  User,
  Copy,
  Download,
  FileSpreadsheet,
  BookOpen,
  Pencil,
  Trash2,
  StickyNote,
} from 'lucide-react';
import { AppData, ConfirmDialogState, Party, PartyType } from '../types';
import { computePartyBalance } from '../data/seedData';
import { formatMoney, getT } from '../i18n';
import {
  buildBalanceReminderMessage,
  buildWhatsAppLink,
  exportAllContactsVCard,
  exportContactsCSV,
  exportPartyVCard,
  formatContactCopyText,
  normalizePhoneForTel,
} from '../services/contactUtils';
import { PartyContactModal } from './PartyContactModal';

interface ContactsViewProps {
  data: AppData;
  onSaveParty: (party: Party, isNew: boolean) => void;
  onDeleteParty: (partyId: string) => void;
  onOpenPartyLedger: (partyId: string) => void;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  data,
  onSaveParty,
  onDeleteParty,
  onOpenPartyLedger,
  onRequestConfirm,
  onShowToast,
}) => {
  const lang = data.settings.language;
  const currency = data.settings.currency;
  const t = getT(lang);

  const [typeFilter, setTypeFilter] = useState<'all' | PartyType>('all');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);

  const partyBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of data.parties) {
      map.set(p.id, computePartyBalance(p, data.ledgerEntries));
    }
    return map;
  }, [data.parties, data.ledgerEntries]);

  const counts = useMemo(() => {
    let customers = 0;
    let suppliers = 0;
    for (const p of data.parties) {
      if (p.type === 'supplier') suppliers += 1;
      else customers += 1;
    }
    return { total: data.parties.length, customers, suppliers };
  }, [data.parties]);

  const cities = useMemo(() => {
    const set = new Set<string>();
    for (const p of data.parties) {
      if (p.city && p.city.trim()) {
        set.add(p.city.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data.parties]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.parties
      .filter((p) => {
        if (typeFilter !== 'all' && p.type !== typeFilter) return false;
        if (cityFilter !== 'all' && (p.city || '').trim() !== cityFilter) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.contactPerson || '').toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q) ||
          (p.whatsapp || '').toLowerCase().includes(q) ||
          (p.altPhone || '').toLowerCase().includes(q) ||
          (p.email || '').toLowerCase().includes(q) ||
          (p.city || '').toLowerCase().includes(q) ||
          (p.address || '').toLowerCase().includes(q) ||
          (p.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data.parties, typeFilter, cityFilter, query]);

  const openAddModal = () => {
    setEditingParty(null);
    setModalOpen(true);
  };

  const openEditModal = (party: Party) => {
    setEditingParty(party);
    setModalOpen(true);
  };

  const handleCopyContact = async (party: Party) => {
    const bal = partyBalances.get(party.id) || 0;
    const text = formatContactCopyText(party, bal, currency, lang);
    try {
      await navigator.clipboard.writeText(text);
      onShowToast(t.contacts.contactCopied, 'success');
    } catch {
      onShowToast(t.contacts.contactCopied, 'success');
    }
  };

  const handleExportSingleVCard = (party: Party) => {
    exportPartyVCard(party);
    onShowToast(t.contacts.exportedVCard, 'success');
  };

  const handleExportAllVCards = () => {
    if (filteredContacts.length === 0) return;
    exportAllContactsVCard(filteredContacts);
    onShowToast(t.contacts.exportedVCard, 'success');
  };

  const handleExportCsv = () => {
    if (filteredContacts.length === 0) return;
    exportContactsCSV(filteredContacts, partyBalances, data.settings, lang);
    onShowToast(t.contacts.exportedCsv, 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.contacts.title}</h1>
          <p className="text-xs sm:text-sm text-[#5A6660] dark:text-[#97A8A0] mt-0.5">{t.contacts.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filteredContacts.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                <span>{t.contacts.exportContactsCsv}</span>
              </button>
              <button
                type="button"
                onClick={handleExportAllVCards}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <Download className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                <span>{t.contacts.exportAllVCards}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t.contacts.addContact}</span>
          </button>
        </div>
      </div>

      {/* 3-Column Directory Summary */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setTypeFilter('all')}
          className={`text-start bg-white dark:bg-[#141B18] rounded-2xl border p-4 transition ${
            typeFilter === 'all'
              ? 'border-[#0F6B4A] dark:border-[#34D399]'
              : 'border-[#E4E7E4] dark:border-[#25312C] hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50'
          }`}
        >
          <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.contacts.totalContacts}</p>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0] mt-1">
            {counts.total}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTypeFilter('customer')}
          className={`text-start bg-white dark:bg-[#141B18] rounded-2xl border p-4 transition ${
            typeFilter === 'customer'
              ? 'border-[#0F6B4A] dark:border-[#34D399]'
              : 'border-[#E4E7E4] dark:border-[#25312C] hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50'
          }`}
        >
          <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.ledger.customers}</p>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#0D7A52] dark:text-[#34D399] mt-1">
            {counts.customers}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTypeFilter('supplier')}
          className={`text-start bg-white dark:bg-[#141B18] rounded-2xl border p-4 transition ${
            typeFilter === 'supplier'
              ? 'border-[#0F6B4A] dark:border-[#34D399]'
              : 'border-[#E4E7E4] dark:border-[#25312C] hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50'
          }`}
        >
          <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.ledger.suppliers}</p>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#9A580A] dark:text-[#FBBF24] mt-1">
            {counts.suppliers}
          </p>
        </button>
      </div>

      {/* Search, Role Filter & City Filter */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7670] dark:text-[#869790] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            data-global-search="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.contacts.searchPlaceholder}
            className="w-full min-h-[44px] ps-10 pe-4 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] dark:bg-[#0F1613] rounded-xl">
            {(['all', 'customer', 'supplier'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  typeFilter === tab
                    ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                    : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
                }`}
              >
                {tab === 'all'
                  ? t.contacts.allContacts
                  : tab === 'customer'
                    ? t.ledger.customers
                    : t.ledger.suppliers}
              </button>
            ))}
          </div>

          {cities.length > 1 && (
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label={t.contacts.city}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-medium text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
            >
              <option value="all">{t.contacts.allCities}</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Contacts List */}
      {filteredContacts.length === 0 ? (
        <div className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-10 text-center">
          <p className="text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.contacts.emptyState}</p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
          >
            {t.contacts.addContact}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {filteredContacts.map((party) => {
            const bal = partyBalances.get(party.id) || 0;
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

            const telValue = normalizePhoneForTel(party.phone || party.altPhone);
            const waNumber = party.whatsapp || party.phone;
            const waPlainLink = buildWhatsAppLink(waNumber);
            const waReminderLink =
              bal !== 0
                ? buildWhatsAppLink(
                    waNumber,
                    buildBalanceReminderMessage(party, bal, data.settings, lang)
                  )
                : null;
            const isSupplier = party.type === 'supplier';

            return (
              <article
                key={party.id}
                className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 flex flex-col justify-between gap-4 hover:border-[#C9D3CE] dark:hover:border-[#34443D] transition"
              >
                <div className="space-y-3">
                  {/* Top Row: Identity + Balance */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-full font-bold text-base flex items-center justify-center shrink-0 ${
                          isSupplier
                            ? 'bg-[#FDF4E7] dark:bg-[#291F11] text-[#9A580A] dark:text-[#FBBF24]'
                            : 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]'
                        }`}
                      >
                        {party.name.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0] leading-snug break-words">
                          {party.name}
                        </h2>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                          <span
                            className={`font-semibold ${
                              isSupplier
                                ? 'text-[#9A580A] dark:text-[#FBBF24]'
                                : 'text-[#0F6B4A] dark:text-[#34D399]'
                            }`}
                          >
                            {isSupplier ? t.ledger.suppliers : t.ledger.customers}
                          </span>
                          {party.contactPerson && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-[#141A17] dark:text-[#EEF3F0] font-medium">
                                <User className="w-3 h-3 text-[#6B7670] dark:text-[#869790] shrink-0" />
                                {party.contactPerson}
                              </span>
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
                      <p className={`font-num text-sm sm:text-base font-bold ${balColor}`}>
                        {formatMoney(Math.abs(bal), currency)}
                      </p>
                      <p className={`text-[11px] font-medium ${balColor}`}>{balLabel}</p>
                    </div>
                  </div>

                  {/* Contact Info Details */}
                  <div className="space-y-1.5 text-xs sm:text-sm text-[#4A5550] dark:text-[#B6C4BD] pt-1 border-t border-[#F0F2F0] dark:border-[#1F2925]">
                    {party.phone ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 font-num font-medium text-[#141A17] dark:text-[#EEF3F0]">
                          <Phone className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                          <span>{party.phone}</span>
                        </span>
                        {party.whatsapp && party.whatsapp !== party.phone && (
                          <span className="inline-flex items-center gap-1.5 font-num text-[#0D7A52] dark:text-[#34D399]">
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{party.whatsapp}</span>
                          </span>
                        )}
                        {party.altPhone && (
                          <span className="inline-flex items-center gap-1 font-num text-[#5A6660] dark:text-[#97A8A0]">
                            <span aria-hidden="true">·</span>
                            <span>{party.altPhone}</span>
                          </span>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#7A8680] dark:text-[#7E9088]">{t.contacts.noPhone}</p>
                    )}

                    {party.email && (
                      <div className="flex items-center gap-1.5 text-xs text-[#4A5550] dark:text-[#B6C4BD] break-all">
                        <Mail className="w-3.5 h-3.5 text-[#6B7670] dark:text-[#869790] shrink-0" />
                        <span className="font-num">{party.email}</span>
                      </div>
                    )}

                    {(party.address || party.city) && (
                      <div className="flex items-start gap-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0]">
                        <MapPin className="w-3.5 h-3.5 text-[#6B7670] dark:text-[#869790] shrink-0 mt-0.5" />
                        <span>
                          {party.address && party.city && !party.address.includes(party.city)
                            ? `${party.address}, ${party.city}`
                            : party.address || party.city}
                        </span>
                      </div>
                    )}

                    {party.notes && (
                      <div className="flex items-start gap-1.5 text-xs text-[#5A6660] dark:text-[#B6C4BD] bg-[#F7F8F7] dark:bg-[#1B2420] rounded-lg px-2.5 py-1.5">
                        <StickyNote className="w-3.5 h-3.5 text-[#6B7670] dark:text-[#869790] shrink-0 mt-0.5" />
                        <span>{party.notes}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* One-Tap Contact & Ledger Actions */}
                <div className="pt-3 border-t border-[#EEF0EE] dark:border-[#1F2925] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {telValue && (
                      <a
                        href={`tel:${telValue}`}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.contacts.callNow}</span>
                      </a>
                    )}

                    {waPlainLink && (
                      <a
                        href={waReminderLink || waPlainLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] border border-[#0F6B4A]/20 dark:border-[#34D399]/30 text-xs font-semibold hover:bg-[#DCF0E7] dark:hover:bg-[#16382B] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        title={
                          waReminderLink ? t.contacts.whatsappReminder : t.contacts.whatsappChat
                        }
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.contacts.whatsappChat}</span>
                      </a>
                    )}

                    {party.email && (
                      <a
                        href={`mailto:${encodeURIComponent(party.email)}`}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                      >
                        <Mail className="w-3.5 h-3.5 text-[#5A6660] dark:text-[#97A8A0] shrink-0" />
                        <span>{t.contacts.sendEmail}</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenPartyLedger(party.id)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] inline-flex items-center gap-1.5 whitespace-nowrap transition"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                      <span>{t.contacts.openLedger}</span>
                    </button>
                  </div>

                  {/* Secondary Utility Icons */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopyContact(party)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                      aria-label={t.contacts.copyContact}
                      title={t.contacts.copyContact}
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportSingleVCard(party)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:text-[#0F6B4A] dark:hover:text-[#34D399] hover:bg-[#ECF5F1] dark:hover:bg-[#102920] transition"
                      aria-label={t.contacts.saveVCard}
                      title={t.contacts.saveVCard}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(party)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                      aria-label={t.common.edit}
                      title={t.common.edit}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRequestConfirm({
                          title: t.ledger.deletePartyTitle,
                          message: `${t.ledger.deletePartyMsg} (${party.name})`,
                          confirmLabel: t.common.delete,
                          variant: 'danger',
                          onConfirm: () => onDeleteParty(party.id),
                        })
                      }
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#7A8680] dark:text-[#7E9088] hover:text-[#C23B2B] dark:hover:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                      aria-label={t.common.delete}
                      title={t.common.delete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Shared Add / Edit Contact Modal */}
      <PartyContactModal
        open={modalOpen}
        editingParty={editingParty}
        defaultType={typeFilter === 'supplier' ? 'supplier' : 'customer'}
        lang={lang}
        currency={currency}
        mode="contact"
        onClose={() => setModalOpen(false)}
        onSave={(party, isNew) => {
          onSaveParty(party, isNew);
          onShowToast(t.contacts.savedSuccess, 'success');
        }}
      />
    </div>
  );
};
