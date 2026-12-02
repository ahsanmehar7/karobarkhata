import React, { useEffect, useState } from 'react';
import { X, Copy } from 'lucide-react';
import { Language, Party, PartyType } from '../types';
import { getT } from '../i18n';

interface PartyContactModalProps {
  open: boolean;
  editingParty: Party | null;
  defaultType?: PartyType;
  lang: Language;
  currency: string;
  mode?: 'contact' | 'party';
  onClose: () => void;
  onSave: (party: Party, isNew: boolean) => void;
}

export const PartyContactModal: React.FC<PartyContactModalProps> = ({
  open,
  editingParty,
  defaultType = 'customer',
  lang,
  currency,
  mode = 'contact',
  onClose,
  onSave,
}) => {
  const t = getT(lang);

  const [name, setName] = useState('');
  const [type, setType] = useState<PartyType>(defaultType);
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingParty) {
      setName(editingParty.name);
      setType(editingParty.type);
      setContactPerson(editingParty.contactPerson || '');
      setPhone(editingParty.phone || '');
      setWhatsapp(editingParty.whatsapp || '');
      setAltPhone(editingParty.altPhone || '');
      setEmail(editingParty.email || '');
      setCity(editingParty.city || '');
      setAddress(editingParty.address || '');
      setOpeningBalance(String(editingParty.openingBalance ?? 0));
      setNotes(editingParty.notes || '');
    } else {
      setName('');
      setType(defaultType);
      setContactPerson('');
      setPhone('');
      setWhatsapp('');
      setAltPhone('');
      setEmail('');
      setCity('');
      setAddress('');
      setOpeningBalance('0');
      setNotes('');
    }
  }, [open, editingParty, defaultType]);

  if (!open) return null;

  const modalTitle = editingParty
    ? mode === 'contact'
      ? t.contacts.editContact
      : t.ledger.editParty
    : mode === 'contact'
      ? t.contacts.addContact
      : t.ledger.addParty;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    const cleanContactPerson = contactPerson.trim();
    const cleanWhatsapp = whatsapp.trim();
    const cleanAltPhone = altPhone.trim();
    const cleanEmail = email.trim();
    const cleanCity = city.trim();
    const cleanNotes = notes.trim();

    const party: Party = {
      id: editingParty ? editingParty.id : `party-${Date.now()}`,
      name: cleanName.slice(0, 140),
      type,
      phone: phone.trim().slice(0, 40),
      ...(cleanWhatsapp ? { whatsapp: cleanWhatsapp.slice(0, 40) } : {}),
      ...(cleanAltPhone ? { altPhone: cleanAltPhone.slice(0, 40) } : {}),
      ...(cleanEmail ? { email: cleanEmail.slice(0, 140) } : {}),
      ...(cleanContactPerson ? { contactPerson: cleanContactPerson.slice(0, 100) } : {}),
      ...(cleanCity ? { city: cleanCity.slice(0, 80) } : {}),
      address: address.trim().slice(0, 240),
      ...(cleanNotes ? { notes: cleanNotes.slice(0, 400) } : {}),
      openingBalance: parseFloat(openingBalance) || 0,
      createdAt: editingParty
        ? editingParty.createdAt
        : new Date().toISOString().slice(0, 10),
    };

    onSave(party, !editingParty);
    onClose();
  };

  const inputClass =
    'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#6E8078] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]';

  return (
    <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">{modalTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Customer / Supplier Switch */}
          <div>
            <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
              {t.ledger.partyType}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['customer', 'supplier'] as const).map((typeOpt) => (
                <button
                  key={typeOpt}
                  type="button"
                  onClick={() => setType(typeOpt)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold transition ${
                    type === typeOpt
                      ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white border-[#0F6B4A] dark:border-[#15845C]'
                      : 'bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] border-[#D4DBD7] dark:border-[#2E3C36] hover:bg-[#F7F9F8] dark:hover:bg-[#232F2A]'
                  }`}
                >
                  {typeOpt === 'customer' ? t.ledger.customers : t.ledger.suppliers}
                </button>
              ))}
            </div>
          </div>

          {/* Business / Party Name & Contact Person */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.contacts.partyNameLabel} *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.contacts.contactPerson}
              </label>
              <input
                type="text"
                maxLength={100}
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder={t.contacts.contactPersonPlaceholder}
                className={inputClass}
              />
            </div>
          </div>

          {/* Phone & WhatsApp */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.common.phone}
              </label>
              <input
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className={`${inputClass} font-num`}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD]">
                  {t.contacts.whatsapp}
                </label>
                {phone.trim() && whatsapp.trim() !== phone.trim() && (
                  <button
                    type="button"
                    onClick={() => setWhatsapp(phone.trim())}
                    className="text-[11px] font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{t.contacts.sameAsPhone}</span>
                  </button>
                )}
              </div>
              <input
                type="tel"
                maxLength={40}
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className={`${inputClass} font-num`}
              />
            </div>
          </div>

          {/* Alternate Phone & Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.contacts.altPhone}
              </label>
              <input
                type="tel"
                maxLength={40}
                value={altPhone}
                onChange={(e) => setAltPhone(e.target.value)}
                className={`${inputClass} font-num`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.contacts.email}
              </label>
              <input
                type="email"
                maxLength={140}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className={`${inputClass} font-num`}
              />
            </div>
          </div>

          {/* City & Street Address */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.contacts.city}
              </label>
              <input
                type="text"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={t.contacts.cityPlaceholder}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                {t.common.address}
              </label>
              <input
                type="text"
                maxLength={240}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          {/* Opening Balance */}
          <div>
            <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
              {t.ledger.openingBalance} ({currency})
            </label>
            <input
              type="number"
              step="any"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className={`${inputClass} font-num`}
            />
          </div>

          {/* Contact Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
              {t.contacts.notes}
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t.contacts.notesPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#6E8078] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399] resize-none"
            />
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F7F9F8] dark:hover:bg-[#232F2A]"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[46px] rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D]"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
