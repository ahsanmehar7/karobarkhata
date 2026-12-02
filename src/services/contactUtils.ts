import { BusinessSettings, Language, Party } from '../types';
import { formatMoney } from '../i18n';

/**
 * Strips formatting characters for safe tel: URIs while preserving a leading +.
 */
export function normalizePhoneForTel(phone?: string): string {
  if (!phone) return '';
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Converts local Pakistani (03xx-xxxxxxx -> 923xxxxxxxxx) or international numbers
 * into digits-only format required by https://wa.me/<number>.
 */
export function normalizePhoneForWhatsApp(phone?: string): string {
  if (!phone) return '';
  let digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('03')) {
    digits = `92${digits.slice(1)}`;
  }
  return digits;
}

export function buildWhatsAppLink(phone?: string, message?: string): string | null {
  const waDigits = normalizePhoneForWhatsApp(phone);
  if (!waDigits) return null;
  const base = `https://wa.me/${waDigits}`;
  if (message && message.trim()) {
    return `${base}?text=${encodeURIComponent(message.trim())}`;
  }
  return base;
}

export function buildBalanceReminderMessage(
  party: Party,
  balance: number,
  settings: BusinessSettings,
  lang: Language
): string {
  const absFormatted = formatMoney(Math.abs(balance), settings.currency);
  if (lang === 'ur') {
    if (balance > 0) {
      return `السلام علیکم ${party.contactPerson || party.name}،\n${settings.businessName} کی جانب سے یاد دہانی: آپ کے کھاتے میں بقایا رقم ${absFormatted} واجب الادا ہے۔ شکریہ!`;
    }
    if (balance < 0) {
      return `السلام علیکم ${party.contactPerson || party.name}،\n${settings.businessName} کی جانب سے اطلاع: آپ کا بقایا بیلنس ${absFormatted} ہمارے ذمے ہے۔ شکریہ!`;
    }
    return `السلام علیکم ${party.contactPerson || party.name}،\n${settings.businessName} کی جانب سے رابطہ۔`;
  }

  if (lang === 'roman') {
    if (balance > 0) {
      return `Assalam-o-Alaikum ${party.contactPerson || party.name},\n${settings.businessName} ki janib se yaad-dihani: Aap ke khate mein baqaya raqam ${absFormatted} wajib-ul-ada hai. Shukriya!`;
    }
    if (balance < 0) {
      return `Assalam-o-Alaikum ${party.contactPerson || party.name},\n${settings.businessName} ki janib se ittila: Aap ka baqaya balance ${absFormatted} hamare zimme hai. Shukriya!`;
    }
    return `Assalam-o-Alaikum ${party.contactPerson || party.name},\n${settings.businessName} ki janib se rabta.`;
  }

  if (balance > 0) {
    return `Hello ${party.contactPerson || party.name},\nFriendly reminder from ${settings.businessName}: Your current outstanding balance is ${absFormatted}. Thank you!`;
  }
  if (balance < 0) {
    return `Hello ${party.contactPerson || party.name},\nUpdate from ${settings.businessName}: Our current payable balance to you is ${absFormatted}. Thank you!`;
  }
  return `Hello ${party.contactPerson || party.name},\nReaching out from ${settings.businessName}.`;
}

export function formatContactCopyText(
  party: Party,
  balance: number,
  currency: string,
  lang: Language
): string {
  const lines: string[] = [];
  const roleLabel =
    party.type === 'supplier'
      ? lang === 'ur'
        ? 'سپلائر'
        : 'Supplier'
      : lang === 'ur'
        ? 'گاہک'
        : lang === 'roman'
          ? 'Gahak'
          : 'Customer';
  lines.push(`${party.name} (${roleLabel})`);
  if (party.contactPerson) {
    lines.push(
      `${lang === 'ur' ? 'رابطہ شخص' : lang === 'roman' ? 'Rabta Shakhs' : 'Contact'}: ${party.contactPerson}`
    );
  }
  if (party.phone) {
    lines.push(`${lang === 'ur' ? 'فون' : 'Phone'}: ${party.phone}`);
  }
  if (party.whatsapp && party.whatsapp !== party.phone) {
    lines.push(`WhatsApp: ${party.whatsapp}`);
  }
  if (party.altPhone) {
    lines.push(
      `${lang === 'ur' ? 'متبادل فون' : lang === 'roman' ? 'Mutabadil Phone' : 'Alt Phone'}: ${party.altPhone}`
    );
  }
  if (party.email) {
    lines.push(`Email: ${party.email}`);
  }
  const location = [party.address, party.city].filter(Boolean).join(', ');
  if (location) {
    lines.push(`${lang === 'ur' ? 'پتہ' : lang === 'roman' ? 'Pata' : 'Address'}: ${location}`);
  }
  if (balance !== 0) {
    const dirLabel =
      balance > 0
        ? lang === 'ur'
          ? 'وصول کرنا ہے'
          : lang === 'roman'
            ? 'Wasool Karna Hai'
            : 'Receivable'
        : lang === 'ur'
          ? 'ادا کرنا ہے'
          : lang === 'roman'
            ? 'Ada Karna Hai'
            : 'Payable';
    lines.push(`${dirLabel}: ${formatMoney(Math.abs(balance), currency)}`);
  }
  if (party.notes) {
    lines.push(`${lang === 'ur' ? 'نوٹ' : lang === 'roman' ? 'Note' : 'Notes'}: ${party.notes}`);
  }
  return lines.join('\n');
}

function escapeVCardField(val?: string): string {
  if (!val) return '';
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function buildVCardBlock(party: Party): string {
  const lines: string[] = ['BEGIN:VCARD', 'VERSION:3.0'];
  const displayName = party.contactPerson
    ? `${party.contactPerson} - ${party.name}`
    : party.name;
  lines.push(`FN:${escapeVCardField(displayName)}`);
  lines.push(`ORG:${escapeVCardField(party.name)}`);
  lines.push(`CATEGORIES:${party.type === 'supplier' ? 'Supplier' : 'Customer'}`);

  if (party.phone) {
    lines.push(`TEL;TYPE=CELL,VOICE:${escapeVCardField(party.phone)}`);
  }
  if (party.whatsapp && party.whatsapp !== party.phone) {
    lines.push(`TEL;TYPE=CELL:${escapeVCardField(party.whatsapp)}`);
  }
  if (party.altPhone) {
    lines.push(`TEL;TYPE=WORK,VOICE:${escapeVCardField(party.altPhone)}`);
  }
  if (party.email) {
    lines.push(`EMAIL;TYPE=WORK:${escapeVCardField(party.email)}`);
  }
  if (party.address || party.city) {
    lines.push(
      `ADR;TYPE=WORK:;;${escapeVCardField(party.address)};${escapeVCardField(party.city)};;;`
    );
  }
  if (party.notes) {
    lines.push(`NOTE:${escapeVCardField(party.notes)}`);
  }
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'contact';
}

export function exportPartyVCard(party: Party): void {
  const content = buildVCardBlock(party);
  const blob = new Blob([content], { type: 'text/vcard;charset=utf-8' });
  triggerFileDownload(blob, `${safeSlug(party.name)}.vcf`);
}

export function exportAllContactsVCard(parties: Party[]): void {
  const content = parties.map((p) => buildVCardBlock(p)).join('\r\n');
  const today = new Date().toISOString().slice(0, 10);
  const blob = new Blob([content], { type: 'text/vcard;charset=utf-8' });
  triggerFileDownload(blob, `karobar-khata-contacts-${today}.vcf`);
}

function csvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportContactsCSV(
  parties: Party[],
  balances: Map<string, number>,
  settings: BusinessSettings,
  lang: Language
): void {
  const headers =
    lang === 'ur'
      ? [
          'کاروبار / پارٹی',
          'قسم',
          'رابطہ شخص',
          'فون',
          'واٹس ایپ',
          'متبادل فون',
          'ای میل',
          'شہر',
          'پتہ',
          `بقایا (${settings.currency})`,
          'کیفیت',
          'نوٹ',
        ]
      : lang === 'roman'
        ? [
            'Karobar / Party',
            'Qism',
            'Rabta Shakhs',
            'Phone',
            'WhatsApp',
            'Mutabadil Phone',
            'Email',
            'Shehar',
            'Pata',
            `Baqaya (${settings.currency})`,
            'Kaifiyat',
            'Note',
          ]
        : [
            'Business / Party',
            'Type',
            'Contact Person',
            'Phone',
            'WhatsApp',
            'Alternate Phone',
            'Email',
            'City',
            'Address',
            `Balance (${settings.currency})`,
            'Status',
            'Notes',
          ];

  const rows = parties.map((party) => {
    const bal = balances.get(party.id) || 0;
    const typeLabel =
      party.type === 'supplier'
        ? lang === 'ur'
          ? 'سپلائر'
          : 'Supplier'
        : lang === 'ur'
          ? 'گاہک'
          : lang === 'roman'
            ? 'Gahak'
            : 'Customer';
    const statusLabel =
      bal > 0
        ? lang === 'ur'
          ? 'وصول کرنا ہے'
          : lang === 'roman'
            ? 'Wasool Karna Hai'
            : 'Receivable'
        : bal < 0
          ? lang === 'ur'
            ? 'ادا کرنا ہے'
            : lang === 'roman'
              ? 'Ada Karna Hai'
              : 'Payable'
          : lang === 'ur'
            ? 'حساب برابر'
            : lang === 'roman'
              ? 'Hisab Barabar'
              : 'Settled';

    return [
      party.name,
      typeLabel,
      party.contactPerson || '',
      party.phone || '',
      party.whatsapp || '',
      party.altPhone || '',
      party.email || '',
      party.city || '',
      party.address || '',
      bal,
      statusLabel,
      party.notes || '',
    ]
      .map(csvCell)
      .join(',');
  });

  // UTF-8 BOM ensures Excel opens Urdu text cleanly without garbling
  const csvContent = `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\r\n')}`;
  const today = new Date().toISOString().slice(0, 10);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  triggerFileDownload(blob, `karobar-khata-contacts-${today}.csv`);
}
