import { jsPDF } from 'jspdf';
import {
  BusinessSettings,
  Language,
  LedgerAttachmentMeta,
  LedgerEntry,
  Party,
  PaymentMethod,
} from '../types';
import { formatDateDisplay, formatMoney, getT } from '../i18n';

export interface StatementRow {
  id: string;
  date: string;
  note: string;
  method?: PaymentMethod;
  debit: number;
  credit: number;
  runningBalance: number;
  isOpening?: boolean;
  attachments?: LedgerAttachmentMeta[];
}

export interface LedgerExportPayload {
  party: Party;
  rows: StatementRow[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  settings: BusinessSettings;
  lang: Language;
  dateFrom?: string;
  dateTo?: string;
}

function getMethodLabel(method: PaymentMethod | undefined, lang: Language): string {
  if (!method) return '';
  const t = getT(lang);
  switch (method) {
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
}

function slugifyFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40);
  return cleaned || 'party';
}

function escapeCsvCell(value: string | number, isNumeric = false): string {
  const str = String(value ?? '');
  if (isNumeric) {
    return str;
  }
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildPartyStatementRows(
  party: Party,
  allEntries: LedgerEntry[],
  lang: Language,
  dateFrom?: string,
  dateTo?: string
): {
  rows: StatementRow[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
} {
  const partyEntries = allEntries
    .filter((e) => e.partyId === party.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  let running = party.openingBalance || 0;
  let broughtForward = running;
  const rows: StatementRow[] = [];

  if (dateFrom) {
    for (const e of partyEntries) {
      if (e.date < dateFrom) {
        broughtForward = e.type === 'given' ? broughtForward + e.amount : broughtForward - e.amount;
      }
    }
    broughtForward = Math.round(broughtForward * 100) / 100;
    running = broughtForward;
    if (broughtForward !== 0) {
      rows.push({
        id: 'opening-bf',
        date: dateFrom,
        note:
          lang === 'ur'
            ? 'سابقہ بقایا (Brought Forward)'
            : lang === 'roman'
              ? 'Sabiqa Baqaya (Brought Forward)'
              : 'Brought Forward Balance',
        debit: broughtForward > 0 ? broughtForward : 0,
        credit: broughtForward < 0 ? Math.abs(broughtForward) : 0,
        runningBalance: broughtForward,
        isOpening: true,
      });
    }
  } else if (party.openingBalance !== 0) {
    rows.push({
      id: 'opening-initial',
      date: party.createdAt,
      note:
        lang === 'ur'
          ? 'ابتدائی بقایا'
          : lang === 'roman'
            ? 'Ibtidai Baqaya'
            : 'Opening Balance',
      debit: party.openingBalance > 0 ? party.openingBalance : 0,
      credit: party.openingBalance < 0 ? Math.abs(party.openingBalance) : 0,
      runningBalance: party.openingBalance,
      isOpening: true,
    });
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const e of partyEntries) {
    if (dateFrom && e.date < dateFrom) continue;
    if (dateTo && e.date > dateTo) continue;

    running = e.type === 'given' ? running + e.amount : running - e.amount;
    running = Math.round(running * 100) / 100;
    const debit = e.type === 'given' ? e.amount : 0;
    const credit = e.type === 'received' ? e.amount : 0;
    totalDebit += debit;
    totalCredit += credit;

    rows.push({
      id: e.id,
      date: e.date,
      note: e.note,
      method: e.method,
      debit,
      credit,
      runningBalance: running,
      attachments: e.attachments,
    });
  }

  return {
    rows,
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
    closingBalance: Math.round(running * 100) / 100,
  };
}

export function exportPartyLedgerCSV(payload: LedgerExportPayload): string {
  const { party, rows, totalDebit, totalCredit, closingBalance, settings, lang, dateFrom, dateTo } =
    payload;
  const t = getT(lang);
  const today = new Date().toISOString().slice(0, 10);
  const statusText =
    closingBalance > 0
      ? t.ledger.youWillGet
      : closingBalance < 0
        ? t.ledger.youWillGive
        : t.ledger.settled;

  const lines: string[][] = [
    [t.backup.businessName, settings.businessName],
    [t.ledger.statement, party.name],
    [t.ledger.partyType, party.type === 'customer' ? t.ledger.customers : t.ledger.suppliers],
    ...(party.phone ? [[t.common.phone, party.phone]] : []),
    ...(party.address ? [[t.common.address, party.address]] : []),
    ...(dateFrom || dateTo
      ? [[t.ledger.dateRange, `${dateFrom || '...'} -> ${dateTo || '...'}`]]
      : []),
    [t.ledger.closingBalance, `${formatMoney(Math.abs(closingBalance), settings.currency)} (${statusText})`],
    [],
    [
      t.common.date,
      t.common.note,
      t.common.paymentMethod,
      `${t.ledger.debitCol} (${settings.currency})`,
      `${t.ledger.creditCol} (${settings.currency})`,
      `${t.ledger.runningBalance} (${settings.currency})`,
    ],
  ];

  for (const row of rows) {
    lines.push([
      row.date,
      row.note,
      row.isOpening ? '-' : getMethodLabel(row.method, lang),
      row.debit > 0 ? String(row.debit) : '0',
      row.credit > 0 ? String(row.credit) : '0',
      String(row.runningBalance),
    ]);
  }

  lines.push([]);
  lines.push([
    t.common.total,
    '',
    '',
    String(totalDebit),
    String(totalCredit),
    String(closingBalance),
  ]);

  const csvBody = lines
    .map((cols, idx) =>
      cols
        .map((cell, colIdx) => {
          const isNumericCol = idx >= 9 && colIdx >= 3;
          return escapeCsvCell(cell, isNumericCol && /^-?\d+(\.\d+)?$/.test(cell));
        })
        .join(',')
    )
    .join('\r\n');

  // UTF-8 BOM ensures Excel/Sheets render Urdu & Arabic script cleanly
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
  const fileName = `ledger-${slugifyFileName(party.name)}-${today}.csv`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return fileName;
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(trimmed + '…').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed + '…';
}

export async function exportPartyLedgerPDF(payload: LedgerExportPayload): Promise<string> {
  const { party, rows, totalDebit, totalCredit, closingBalance, settings, lang, dateFrom, dateTo } =
    payload;
  const t = getT(lang);
  const isRtl = lang === 'ur';
  const currency = settings.currency || 'Rs.';
  const today = new Date().toISOString().slice(0, 10);

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system fonts if font loading fails
    }
  }

  const pageWidth = 794; // A4 @ 96dpi
  const pageHeight = 1123;
  const scale = 2; // High-DPI crispness
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const rowHeight = 36;

  const fontSans = `'Plus Jakarta Sans', 'Noto Sans Arabic', system-ui, sans-serif`;
  const fontMono = `'JetBrains Mono', ui-monospace, monospace`;

  const statusText =
    closingBalance > 0
      ? t.ledger.youWillGet
      : closingBalance < 0
        ? t.ledger.youWillGive
        : t.ledger.settled;
  const statusHex =
    closingBalance > 0 ? '#0D7A52' : closingBalance < 0 ? '#C23B2B' : '#5A6660';

  // Split rows across pages cleanly
  const firstPageRowsCapacity = 19;
  const nextPageRowsCapacity = 25;
  const pages: StatementRow[][] = [];

  if (rows.length === 0) {
    pages.push([]);
  } else {
    pages.push(rows.slice(0, firstPageRowsCapacity));
    let cursor = firstPageRowsCapacity;
    while (cursor < rows.length) {
      pages.push(rows.slice(cursor, cursor + nextPageRowsCapacity));
      cursor += nextPageRowsCapacity;
    }
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const renderPage = (pageRows: StatementRow[], pageIndex: number, totalPages: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = pageWidth * scale;
    canvas.height = pageHeight * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    ctx.scale(scale, scale);
    ctx.direction = isRtl ? 'rtl' : 'ltr';

    // Crisp white paper background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    // Subtle emerald top accent bar
    ctx.fillStyle = '#0F6B4A';
    ctx.fillRect(0, 0, pageWidth, 8);

    const startX = isRtl ? pageWidth - marginX : marginX;
    const endX = isRtl ? marginX : pageWidth - marginX;
    const startAlign: CanvasTextAlign = isRtl ? 'right' : 'left';
    const endAlign: CanvasTextAlign = isRtl ? 'left' : 'right';

    let y = 44;

    if (pageIndex === 0) {
      // Business Header
      ctx.fillStyle = '#0F6B4A';
      ctx.font = `700 20px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(settings.businessName, startX, y);

      ctx.fillStyle = '#5A6660';
      ctx.font = `600 13px ${fontSans}`;
      ctx.textAlign = endAlign;
      ctx.fillText(t.ledger.statement, endX, y - 2);

      y += 20;
      const bizMeta = [settings.phone, settings.address].filter(Boolean).join(' · ');
      ctx.fillStyle = '#5A6660';
      ctx.font = `400 11px ${fontSans}`;
      ctx.textAlign = startAlign;
      if (bizMeta) ctx.fillText(bizMeta, startX, y);

      ctx.textAlign = endAlign;
      ctx.fillText(`${t.common.date}: ${formatDateDisplay(today, lang)}`, endX, y);

      // Divider
      y += 16;
      ctx.strokeStyle = '#E4E7E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, y);
      ctx.lineTo(pageWidth - marginX, y);
      ctx.stroke();

      // Party Summary Box
      y += 18;
      const boxHeight = 96;
      ctx.fillStyle = '#F7F8F7';
      ctx.strokeStyle = '#E4E7E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(marginX, y, contentWidth, boxHeight, 12);
      ctx.fill();
      ctx.stroke();

      const innerStartX = isRtl ? pageWidth - marginX - 18 : marginX + 18;
      const innerEndX = isRtl ? marginX + 18 : pageWidth - marginX - 18;

      ctx.fillStyle = '#141A17';
      ctx.font = `700 16px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(party.name, innerStartX, y + 30);

      const partyMeta = [
        party.type === 'customer' ? t.ledger.customers : t.ledger.suppliers,
        party.phone,
        party.address,
      ]
        .filter(Boolean)
        .join(' · ');
      ctx.fillStyle = '#5A6660';
      ctx.font = `400 11.5px ${fontSans}`;
      ctx.fillText(partyMeta, innerStartX, y + 52);

      if (dateFrom || dateTo) {
        const rangeLabel = `${t.ledger.dateRange}: ${
          dateFrom ? formatDateDisplay(dateFrom, lang) : '—'
        }  –  ${dateTo ? formatDateDisplay(dateTo, lang) : '—'}`;
        ctx.fillStyle = '#0F6B4A';
        ctx.font = `600 11px ${fontSans}`;
        ctx.fillText(rangeLabel, innerStartX, y + 74);
      }

      // Net Balance on opposite side
      ctx.fillStyle = statusHex;
      ctx.font = `600 11.5px ${fontSans}`;
      ctx.textAlign = endAlign;
      ctx.fillText(statusText, innerEndX, y + 30);

      ctx.font = `700 22px ${fontMono}`;
      ctx.fillText(formatMoney(Math.abs(closingBalance), currency), innerEndX, y + 60);

      ctx.fillStyle = '#5A6660';
      ctx.font = `500 10.5px ${fontSans}`;
      ctx.fillText(t.ledger.closingBalance, innerEndX, y + 78);

      // 3-Column Summary Totals Strip
      y += boxHeight + 14;
      const stripH = 52;
      const colW = (contentWidth - 20) / 3;
      const summaryCards = [
        {
          label: t.ledger.debitCol,
          value: formatMoney(totalDebit, currency),
          color: '#C23B2B',
        },
        {
          label: t.ledger.creditCol,
          value: formatMoney(totalCredit, currency),
          color: '#0D7A52',
        },
        {
          label: t.ledger.closingBalance,
          value: formatMoney(closingBalance, currency),
          color: '#141A17',
        },
      ];

      summaryCards.forEach((card, idx) => {
        const visualIdx = isRtl ? 2 - idx : idx;
        const cx = marginX + visualIdx * (colW + 10);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#E4E7E4';
        ctx.beginPath();
        ctx.roundRect(cx, y, colW, stripH, 10);
        ctx.fill();
        ctx.stroke();

        const tx = isRtl ? cx + colW - 14 : cx + 14;
        ctx.textAlign = startAlign;
        ctx.fillStyle = '#5A6660';
        ctx.font = `500 10.5px ${fontSans}`;
        ctx.fillText(card.label, tx, y + 20);

        ctx.fillStyle = card.color;
        ctx.font = `700 14px ${fontMono}`;
        ctx.fillText(card.value, tx, y + 40);
      });

      y += stripH + 22;
    } else {
      // Continuation page compact header
      ctx.fillStyle = '#141A17';
      ctx.font = `700 14px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(`${settings.businessName} — ${party.name}`, startX, y);

      ctx.fillStyle = '#5A6660';
      ctx.font = `500 11px ${fontSans}`;
      ctx.textAlign = endAlign;
      ctx.fillText(t.ledger.statement, endX, y);

      y += 22;
    }

    // Table Column Layout (sum = 706px)
    // LTR order: Date (96) | Note & Method (280) | Debit (110) | Credit (110) | Balance (110)
    const widths = { date: 96, note: 280, debit: 110, credit: 110, balance: 110 };
    const colPos = isRtl
      ? {
          date: pageWidth - marginX - 10,
          note: pageWidth - marginX - widths.date - 10,
          debit: marginX + widths.balance + widths.credit + 10,
          credit: marginX + widths.balance + 10,
          balance: marginX + 10,
        }
      : {
          date: marginX + 10,
          note: marginX + widths.date + 10,
          debit: pageWidth - marginX - widths.balance - widths.credit - 10,
          credit: pageWidth - marginX - widths.balance - 10,
          balance: pageWidth - marginX - 10,
        };

    // Table Header Bar
    ctx.fillStyle = '#141A17';
    ctx.beginPath();
    ctx.roundRect(marginX, y, contentWidth, 32, 8);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 11px ${fontSans}`;
    ctx.textAlign = startAlign;
    ctx.fillText(t.common.date, colPos.date, y + 20);
    ctx.fillText(t.common.note, colPos.note, y + 20);

    ctx.textAlign = endAlign;
    ctx.fillText(t.ledger.debitCol, colPos.debit, y + 20);
    ctx.fillText(t.ledger.creditCol, colPos.credit, y + 20);
    ctx.fillText(t.ledger.runningBalance, colPos.balance, y + 20);

    y += 34;

    if (pageRows.length === 0) {
      ctx.fillStyle = '#5A6660';
      ctx.font = `400 13px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(t.ledger.noEntries, pageWidth / 2, y + 48);
    } else {
      pageRows.forEach((row, idx) => {
        if (row.isOpening) {
          ctx.fillStyle = '#F2F6F4';
          ctx.fillRect(marginX, y, contentWidth, rowHeight);
        } else if (idx % 2 === 1) {
          ctx.fillStyle = '#FAFBF9';
          ctx.fillRect(marginX, y, contentWidth, rowHeight);
        }

        // Bottom hairline
        ctx.strokeStyle = '#EEF0EE';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(marginX, y + rowHeight);
        ctx.lineTo(pageWidth - marginX, y + rowHeight);
        ctx.stroke();

        // Date
        ctx.fillStyle = '#4A5550';
        ctx.font = `500 10.5px ${fontMono}`;
        ctx.textAlign = startAlign;
        ctx.fillText(row.date, colPos.date, y + 22);

        // Note & Method
        ctx.fillStyle = '#141A17';
        ctx.font = `600 11.5px ${fontSans}`;
        const noteText = truncateTextToWidth(ctx, row.note, widths.note - 16);
        ctx.fillText(noteText, colPos.note, row.method ? y + 16 : y + 22);

        if (row.method && !row.isOpening) {
          ctx.fillStyle = '#6B7670';
          ctx.font = `400 9.5px ${fontSans}`;
          ctx.fillText(getMethodLabel(row.method, lang), colPos.note, y + 30);
        }

        // Debit
        ctx.textAlign = endAlign;
        ctx.font = `600 11px ${fontMono}`;
        ctx.fillStyle = row.debit > 0 ? '#C23B2B' : '#9AA59F';
        ctx.fillText(
          row.debit > 0 ? formatMoney(row.debit, currency) : '—',
          colPos.debit,
          y + 22
        );

        // Credit
        ctx.fillStyle = row.credit > 0 ? '#0D7A52' : '#9AA59F';
        ctx.fillText(
          row.credit > 0 ? formatMoney(row.credit, currency) : '—',
          colPos.credit,
          y + 22
        );

        // Running Balance
        ctx.fillStyle = '#141A17';
        ctx.font = `700 11px ${fontMono}`;
        ctx.fillText(formatMoney(row.runningBalance, currency), colPos.balance, y + 22);

        y += rowHeight;
      });
    }

    // Footer with page numbers
    const footerY = pageHeight - 32;
    ctx.strokeStyle = '#E4E7E4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(marginX, footerY - 14);
    ctx.lineTo(pageWidth - marginX, footerY - 14);
    ctx.stroke();

    ctx.fillStyle = '#7A8680';
    ctx.font = `400 10px ${fontSans}`;
    ctx.textAlign = startAlign;
    ctx.fillText(settings.businessName, startX, footerY);

    ctx.textAlign = endAlign;
    ctx.fillText(`${pageIndex + 1} / ${totalPages}`, endX, footerY);

    return canvas;
  };

  pages.forEach((pageRows, idx) => {
    const canvas = renderPage(pageRows, idx, pages.length);
    const imgData = canvas.toDataURL('image/png');
    if (idx > 0) {
      pdf.addPage();
    }
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const fileName = `ledger-${slugifyFileName(party.name)}-${today}.pdf`;
  pdf.save(fileName);
  return fileName;
}
