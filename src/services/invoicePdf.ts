import { jsPDF } from 'jspdf';
import { BusinessSettings, Invoice, Language, PaymentMethod } from '../types';
import { formatDateDisplay, formatMoney, getT } from '../i18n';

export type InvoicePdfFormat = 'a4' | 'thermal';

export interface InvoicePdfOptions {
  format: InvoicePdfFormat;
  showSignatures?: boolean;
  showPaymentDetails?: boolean;
  partyAddress?: string;
  partyCity?: string;
  isDraft?: boolean;
}

export interface InvoicePdfBuildResult {
  fileName: string;
  blob: Blob;
  sizeBytes: number;
  pageCount: number;
  previewPages: string[];
  format: InvoicePdfFormat;
  save: () => void;
}

let fontsReadyPromise: Promise<void> | null = null;

function ensureFontsReady(): Promise<void> {
  if (!fontsReadyPromise) {
    fontsReadyPromise =
      typeof document !== 'undefined' && 'fonts' in document
        ? document.fonts.ready.then(() => undefined).catch(() => undefined)
        : Promise.resolve();
  }
  return fontsReadyPromise;
}

function getMethodLabel(method: PaymentMethod, lang: Language): string {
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

function slugifyFileName(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return cleaned || 'invoice';
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (ctx.measureText(normalized).width <= maxWidth) return [normalized];

  const words = normalized.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines) {
          lines[maxLines - 1] = truncateText(ctx, `${lines[maxLines - 1]} ${word}`, maxWidth);
          return lines;
        }
      }
      if (ctx.measureText(word).width > maxWidth) {
        current = truncateText(ctx, word, maxWidth);
      } else {
        current = word;
      }
    }
  }

  if (current) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export function formatPdfByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildA4InvoicePdf(
  invoice: Invoice,
  settings: BusinessSettings,
  lang: Language,
  options: InvoicePdfOptions
): InvoicePdfBuildResult {
  const t = getT(lang);
  const isRtl = lang === 'ur';
  const currency = settings.currency || 'Rs.';
  const showSignatures = options.showSignatures ?? true;
  const showPaymentDetails = options.showPaymentDetails ?? true;

  const pageWidth = 794; // A4 @ 96dpi
  const pageHeight = 1123;
  const scale = 2; // Crisp 192dpi PDF rasterization
  const marginX = 46;
  const contentWidth = pageWidth - marginX * 2; // 702px
  const rowHeight = 36;

  const fontSans = `'Plus Jakarta Sans', 'Noto Sans Arabic', system-ui, sans-serif`;
  const fontMono = `'JetBrains Mono', ui-monospace, monospace`;

  const due = Math.max(0, Math.round((invoice.grandTotal - invoice.paidAmount) * 100) / 100);
  const statusLabel =
    due === 0
      ? t.invoices.paid
      : invoice.paidAmount > 0
        ? t.invoices.partial
        : t.invoices.unpaid;
  const statusHex =
    due === 0 ? '#0D7A52' : invoice.paidAmount > 0 ? '#B45309' : '#C23B2B';

  const invoiceTypeLabel =
    invoice.type === 'purchase' ? t.invoices.purchaseBill : t.invoices.saleInvoice;

  const summaryBlockHeight =
    185 +
    (invoice.discount > 0 ? 22 : 0) +
    (invoice.taxAmount > 0 ? 22 : 0) +
    (due > 0 ? 24 : 0) +
    (showSignatures ? 76 : 0);

  // Page layout heights
  const firstPageTableStartY = 308;
  const nextPageTableStartY = 120;
  const footerReservedY = pageHeight - 54;

  const maxRowsFirstPageAlone = Math.max(
    4,
    Math.floor((footerReservedY - summaryBlockHeight - firstPageTableStartY - 34) / rowHeight)
  );
  const maxRowsFirstPageFull = Math.max(
    8,
    Math.floor((footerReservedY - firstPageTableStartY - 34) / rowHeight)
  );
  const maxRowsNextPageFull = Math.max(
    14,
    Math.floor((footerReservedY - nextPageTableStartY - 34) / rowHeight)
  );
  const maxRowsLastPageWithSummary = Math.max(
    6,
    Math.floor((footerReservedY - summaryBlockHeight - nextPageTableStartY - 34) / rowHeight)
  );

  // Paginate line items cleanly
  const items = invoice.items;
  const pageChunks: Array<{ startIndex: number; rows: Invoice['items']; includeSummary: boolean }> =
    [];

  if (items.length <= maxRowsFirstPageAlone) {
    pageChunks.push({ startIndex: 0, rows: items, includeSummary: true });
  } else {
    const firstSlice = items.slice(0, maxRowsFirstPageFull);
    pageChunks.push({ startIndex: 0, rows: firstSlice, includeSummary: false });
    let cursor = firstSlice.length;

    while (cursor < items.length) {
      const remaining = items.length - cursor;
      if (remaining <= maxRowsLastPageWithSummary) {
        pageChunks.push({
          startIndex: cursor,
          rows: items.slice(cursor),
          includeSummary: true,
        });
        cursor = items.length;
      } else if (remaining <= maxRowsNextPageFull) {
        pageChunks.push({
          startIndex: cursor,
          rows: items.slice(cursor),
          includeSummary: false,
        });
        pageChunks.push({
          startIndex: items.length,
          rows: [],
          includeSummary: true,
        });
        cursor = items.length;
      } else {
        pageChunks.push({
          startIndex: cursor,
          rows: items.slice(cursor, cursor + maxRowsNextPageFull),
          includeSummary: false,
        });
        cursor += maxRowsNextPageFull;
      }
    }

    if (pageChunks.length > 0 && !pageChunks[pageChunks.length - 1].includeSummary) {
      pageChunks.push({ startIndex: items.length, rows: [], includeSummary: true });
    }
  }

  const totalPages = pageChunks.length;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const previewPages: string[] = [];

  const startX = isRtl ? pageWidth - marginX : marginX;
  const endX = isRtl ? marginX : pageWidth - marginX;
  const startAlign: CanvasTextAlign = isRtl ? 'right' : 'left';
  const endAlign: CanvasTextAlign = isRtl ? 'left' : 'right';

  pageChunks.forEach((chunk, pageIndex) => {
    const canvas = document.createElement('canvas');
    canvas.width = pageWidth * scale;
    canvas.height = pageHeight * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(scale, scale);
    ctx.direction = isRtl ? 'rtl' : 'ltr';

    // Crisp white paper
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    // Emerald top header accent strip
    ctx.fillStyle = '#0F6B4A';
    ctx.fillRect(0, 0, pageWidth, 10);

    let y = 52;

    if (pageIndex === 0) {
      // Business Brand Header (Start)
      ctx.fillStyle = '#0F6B4A';
      ctx.font = `700 22px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(truncateText(ctx, settings.businessName, 410), startX, y);

      // Document Type & Number (End)
      ctx.fillStyle = '#0F6B4A';
      ctx.font = `700 12px ${fontSans}`;
      ctx.textAlign = endAlign;
      ctx.fillText(
        options.isDraft ? `${invoiceTypeLabel} · ${t.invoices.draftLabel}` : invoiceTypeLabel,
        endX,
        y - 6
      );

      ctx.fillStyle = '#141A17';
      ctx.font = `700 18px ${fontMono}`;
      ctx.fillText(invoice.invoiceNumber, endX, y + 18);

      // Business Contact Sub-lines
      let bizY = y + 20;
      ctx.fillStyle = '#4A5550';
      ctx.font = `400 11.5px ${fontSans}`;
      ctx.textAlign = startAlign;
      if (settings.ownerName) {
        ctx.fillText(settings.ownerName, startX, bizY);
        bizY += 16;
      }
      if (settings.address) {
        ctx.fillText(truncateText(ctx, settings.address, 400), startX, bizY);
        bizY += 16;
      }
      if (settings.phone) {
        ctx.font = `500 11px ${fontMono}`;
        ctx.fillText(settings.phone, startX, bizY);
      }

      // Invoice Date & Status (End)
      ctx.fillStyle = '#5A6660';
      ctx.font = `500 11.5px ${fontSans}`;
      ctx.textAlign = endAlign;
      ctx.fillText(`${t.common.date}: ${formatDateDisplay(invoice.date, lang)}`, endX, y + 38);

      ctx.fillStyle = statusHex;
      ctx.font = `700 11.5px ${fontSans}`;
      ctx.fillText(`${t.invoices.paymentStatus}: ${statusLabel}`, endX, y + 55);

      // Header Hairline Divider
      y = 138;
      ctx.strokeStyle = '#E4E7E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, y);
      ctx.lineTo(pageWidth - marginX, y);
      ctx.stroke();

      // Bill To & Summary Card
      y += 20;
      const cardHeight = 114;
      ctx.fillStyle = '#F7F8F7';
      ctx.strokeStyle = '#E4E7E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(marginX, y, contentWidth, cardHeight, 12);
      ctx.fill();
      ctx.stroke();

      const innerStartX = isRtl ? pageWidth - marginX - 20 : marginX + 20;
      const innerEndX = isRtl ? marginX + 20 : pageWidth - marginX - 20;

      // Bill To Info
      ctx.fillStyle = '#5A6660';
      ctx.font = `600 10.5px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(t.invoices.billTo, innerStartX, y + 24);

      ctx.fillStyle = '#141A17';
      ctx.font = `700 16px ${fontSans}`;
      ctx.fillText(truncateText(ctx, invoice.partyName, 360), innerStartX, y + 48);

      let partyMetaY = y + 68;
      if (invoice.partyPhone) {
        ctx.fillStyle = '#4A5550';
        ctx.font = `500 11.5px ${fontMono}`;
        ctx.fillText(invoice.partyPhone, innerStartX, partyMetaY);
        partyMetaY += 18;
      }
      const locationText = [options.partyAddress, options.partyCity].filter(Boolean).join(', ');
      if (locationText) {
        ctx.fillStyle = '#5A6660';
        ctx.font = `400 11px ${fontSans}`;
        ctx.fillText(truncateText(ctx, locationText, 360), innerStartX, partyMetaY);
      }

      // Amount Highlight on Opposite Side
      ctx.textAlign = endAlign;
      ctx.fillStyle = due > 0 ? '#C23B2B' : '#0D7A52';
      ctx.font = `600 10.5px ${fontSans}`;
      ctx.fillText(due > 0 ? t.invoices.balanceDue : t.invoices.grandTotal, innerEndX, y + 26);

      ctx.font = `700 22px ${fontMono}`;
      ctx.fillText(
        formatMoney(due > 0 ? due : invoice.grandTotal, currency),
        innerEndX,
        y + 56
      );

      if (showPaymentDetails) {
        ctx.fillStyle = '#5A6660';
        ctx.font = `500 11px ${fontSans}`;
        ctx.fillText(
          `${t.common.paymentMethod}: ${getMethodLabel(invoice.paymentMethod, lang)}`,
          innerEndX,
          y + 82
        );
      }

      ctx.fillStyle = statusHex;
      ctx.font = `700 11px ${fontSans}`;
      ctx.fillText(statusLabel, innerEndX, y + 100);

      y = firstPageTableStartY;
    } else {
      // Continuation page compact header
      ctx.fillStyle = '#141A17';
      ctx.font = `700 14px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(`${settings.businessName} — ${invoice.partyName}`, startX, y);

      ctx.fillStyle = '#0F6B4A';
      ctx.font = `700 13px ${fontMono}`;
      ctx.textAlign = endAlign;
      ctx.fillText(invoice.invoiceNumber, endX, y);

      ctx.strokeStyle = '#E4E7E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, y + 16);
      ctx.lineTo(pageWidth - marginX, y + 16);
      ctx.stroke();

      y = nextPageTableStartY;
    }

    // Table Layout (sum = 702px)
    // LTR: # (42) | Item (310) | Qty (110) | Rate (120) | Total (120)
    const widths = { num: 42, item: 310, qty: 110, rate: 120, total: 120 };
    const colPos = isRtl
      ? {
          num: pageWidth - marginX - 12,
          item: pageWidth - marginX - widths.num - 8,
          qty: marginX + widths.total + widths.rate + 12,
          rate: marginX + widths.total + 12,
          total: marginX + 12,
        }
      : {
          num: marginX + 12,
          item: marginX + widths.num + 8,
          qty: pageWidth - marginX - widths.total - widths.rate - 12,
          rate: pageWidth - marginX - widths.total - 12,
          total: pageWidth - marginX - 12,
        };

    if (chunk.rows.length > 0 || pageIndex === 0) {
      // Table Header Bar
      ctx.fillStyle = '#141A17';
      ctx.beginPath();
      ctx.roundRect(marginX, y, contentWidth, 34, 8);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `600 11px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText('#', colPos.num, y + 21);
      ctx.fillText(t.invoices.itemName, colPos.item, y + 21);

      ctx.textAlign = endAlign;
      ctx.fillText(t.invoices.qty, colPos.qty, y + 21);
      ctx.fillText(t.invoices.rate, colPos.rate, y + 21);
      ctx.fillText(t.common.total, colPos.total, y + 21);

      y += 36;

      if (chunk.rows.length === 0) {
        ctx.fillStyle = '#7A8680';
        ctx.font = `400 12px ${fontSans}`;
        ctx.textAlign = 'center';
        ctx.fillText(t.common.noData, pageWidth / 2, y + 36);
        y += 64;
      } else {
        chunk.rows.forEach((row, idx) => {
          const rowIndex = chunk.startIndex + idx + 1;
          if (idx % 2 === 1) {
            ctx.fillStyle = '#FAFBF9';
            ctx.fillRect(marginX, y, contentWidth, rowHeight);
          }

          ctx.strokeStyle = '#EEF0EE';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(marginX, y + rowHeight);
          ctx.lineTo(pageWidth - marginX, y + rowHeight);
          ctx.stroke();

          // Row Number
          ctx.fillStyle = '#6B7670';
          ctx.font = `500 10.5px ${fontMono}`;
          ctx.textAlign = startAlign;
          ctx.fillText(String(rowIndex), colPos.num, y + 22);

          // Item Name
          ctx.fillStyle = '#141A17';
          ctx.font = `600 12px ${fontSans}`;
          ctx.fillText(truncateText(ctx, row.name, widths.item - 16), colPos.item, y + 22);

          // Qty + Unit
          ctx.textAlign = endAlign;
          ctx.fillStyle = '#4A5550';
          ctx.font = `500 11px ${fontMono}`;
          ctx.fillText(`${row.quantity} ${row.unit}`, colPos.qty, y + 22);

          // Unit Rate
          ctx.fillText(formatMoney(row.rate, currency), colPos.rate, y + 22);

          // Line Total
          ctx.fillStyle = '#141A17';
          ctx.font = `700 11.5px ${fontMono}`;
          ctx.fillText(formatMoney(row.total, currency), colPos.total, y + 22);

          y += rowHeight;
        });
      }
    }

    // Summary Totals, Notes & Signatures on the Final Page
    if (chunk.includeSummary) {
      y += 22;
      const summaryW = 290;
      const summaryBoxX = isRtl ? marginX : pageWidth - marginX - summaryW;
      const notesW = contentWidth - summaryW - 28;
      const notesX = isRtl ? pageWidth - marginX : marginX;

      // Left/Start Notes & Payment Details Column
      let notesY = y + 14;
      if (invoice.notes) {
        ctx.fillStyle = '#5A6660';
        ctx.font = `700 11px ${fontSans}`;
        ctx.textAlign = startAlign;
        ctx.fillText(t.common.note, notesX, notesY);
        notesY += 18;

        ctx.fillStyle = '#33403A';
        ctx.font = `400 11.5px ${fontSans}`;
        const noteLines = wrapTextLines(ctx, invoice.notes, notesW, 4);
        noteLines.forEach((line) => {
          ctx.fillText(line, notesX, notesY);
          notesY += 17;
        });
        notesY += 10;
      }

      if (showPaymentDetails) {
        ctx.fillStyle = '#5A6660';
        ctx.font = `600 10.5px ${fontSans}`;
        ctx.textAlign = startAlign;
        ctx.fillText(t.common.paymentMethod, notesX, notesY);
        notesY += 17;

        ctx.fillStyle = '#141A17';
        ctx.font = `600 12px ${fontSans}`;
        ctx.fillText(
          `${getMethodLabel(invoice.paymentMethod, lang)} · ${statusLabel}`,
          notesX,
          notesY
        );
      }

      // Totals Column
      let totY = y + 14;
      const labelX = isRtl ? summaryBoxX + summaryW - 12 : summaryBoxX + 12;
      const valueX = isRtl ? summaryBoxX + 12 : summaryBoxX + summaryW - 12;

      const drawTotalRow = (
        label: string,
        val: string,
        opts?: { bold?: boolean; color?: string; highlightBg?: string; size?: number }
      ) => {
        const rowH = opts?.highlightBg ? 36 : 24;
        if (opts?.highlightBg) {
          ctx.fillStyle = opts.highlightBg;
          ctx.beginPath();
          ctx.roundRect(summaryBoxX, totY - 18, summaryW, rowH, 8);
          ctx.fill();
        }
        const textY = opts?.highlightBg ? totY + 4 : totY;
        ctx.fillStyle = opts?.color || '#4A5550';
        ctx.font = `${opts?.bold ? 700 : 500} ${opts?.size || 11.5}px ${fontSans}`;
        ctx.textAlign = startAlign;
        ctx.fillText(label, labelX, textY);

        ctx.font = `${opts?.bold ? 700 : 600} ${opts?.size || 11.5}px ${fontMono}`;
        ctx.textAlign = endAlign;
        ctx.fillText(val, valueX, textY);

        totY += opts?.highlightBg ? 42 : 24;
      };

      drawTotalRow(t.invoices.subtotal, formatMoney(invoice.subtotal, currency));
      if (invoice.discount > 0) {
        drawTotalRow(t.invoices.discount, `-${formatMoney(invoice.discount, currency)}`);
      }
      if (invoice.taxAmount > 0) {
        drawTotalRow(
          `${t.invoices.tax} (${invoice.taxPercent}%)`,
          formatMoney(invoice.taxAmount, currency)
        );
      }

      totY += 6;
      drawTotalRow(t.invoices.grandTotal, formatMoney(invoice.grandTotal, currency), {
        bold: true,
        color: '#0F6B4A',
        highlightBg: '#ECF5F1',
        size: 13.5,
      });

      drawTotalRow(t.invoices.paidAmount, formatMoney(invoice.paidAmount, currency), {
        bold: true,
        color: '#0D7A52',
      });

      if (due > 0) {
        drawTotalRow(t.invoices.balanceDue, formatMoney(due, currency), {
          bold: true,
          color: '#C23B2B',
        });
      }

      // Signature Lines
      if (showSignatures) {
        const sigY = Math.max(totY + 42, footerReservedY - 46);
        const lineW = 190;
        const leftSigX = marginX;
        const rightSigX = pageWidth - marginX - lineW;

        ctx.strokeStyle = '#B8C2BC';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(leftSigX, sigY);
        ctx.lineTo(leftSigX + lineW, sigY);
        ctx.moveTo(rightSigX, sigY);
        ctx.lineTo(rightSigX + lineW, sigY);
        ctx.stroke();

        ctx.fillStyle = '#5A6660';
        ctx.font = `500 10.5px ${fontSans}`;
        ctx.textAlign = 'center';
        ctx.fillText(
          isRtl ? t.invoices.authorizedSignature : t.invoices.receiverSignature,
          leftSigX + lineW / 2,
          sigY + 18
        );
        ctx.fillText(
          isRtl ? t.invoices.receiverSignature : t.invoices.authorizedSignature,
          rightSigX + lineW / 2,
          sigY + 18
        );
      }
    }

    // Page Footer
    const footerY = pageHeight - 28;
    ctx.strokeStyle = '#E4E7E4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(marginX, footerY - 16);
    ctx.lineTo(pageWidth - marginX, footerY - 16);
    ctx.stroke();

    ctx.fillStyle = '#5A6660';
    ctx.font = `500 10.5px ${fontSans}`;
    ctx.textAlign = startAlign;
    ctx.fillText(t.invoices.thankYou, startX, footerY);

    ctx.fillStyle = '#7A8680';
    ctx.font = `500 10px ${fontMono}`;
    ctx.textAlign = endAlign;
    ctx.fillText(`${pageIndex + 1} / ${totalPages}`, endX, footerY);

    const imgData = canvas.toDataURL('image/png');
    previewPages.push(imgData);

    if (pageIndex > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const fileName = `invoice-${slugifyFileName(invoice.invoiceNumber)}-${slugifyFileName(
    invoice.partyName
  )}.pdf`;
  const blob = pdf.output('blob');

  return {
    fileName,
    blob,
    sizeBytes: blob.size,
    pageCount: totalPages,
    previewPages,
    format: 'a4',
    save: () => triggerBlobDownload(blob, fileName),
  };
}

function buildThermalInvoicePdf(
  invoice: Invoice,
  settings: BusinessSettings,
  lang: Language,
  options: InvoicePdfOptions
): InvoicePdfBuildResult {
  const t = getT(lang);
  const isRtl = lang === 'ur';
  const currency = settings.currency || 'Rs.';
  const showPaymentDetails = options.showPaymentDetails ?? true;

  const widthPx = 302; // 80mm @ 96dpi
  const marginX = 16;
  const contentWidth = widthPx - marginX * 2;
  const scale = 2;

  const fontSans = `'Plus Jakarta Sans', 'Noto Sans Arabic', system-ui, sans-serif`;
  const fontMono = `'JetBrains Mono', ui-monospace, monospace`;

  const due = Math.max(0, Math.round((invoice.grandTotal - invoice.paidAmount) * 100) / 100);
  const statusLabel =
    due === 0
      ? t.invoices.paid
      : invoice.paidAmount > 0
        ? t.invoices.partial
        : t.invoices.unpaid;
  const invoiceTypeLabel =
    invoice.type === 'purchase' ? t.invoices.purchaseBill : t.invoices.saleInvoice;

  // Estimate dynamic height smoothly based on content
  const headerLines =
    1 + (settings.address ? 1 : 0) + (settings.phone ? 1 : 0);
  const partyLines = 1 + (invoice.partyPhone ? 1 : 0);
  const itemBlockH = Math.max(1, invoice.items.length) * 34;
  const totalsLines =
    3 +
    (invoice.discount > 0 ? 1 : 0) +
    (invoice.taxAmount > 0 ? 1 : 0) +
    (due > 0 ? 1 : 0) +
    (showPaymentDetails ? 1 : 0);
  const notesH = invoice.notes ? 48 : 0;

  const heightPx = Math.max(
    360,
    130 + headerLines * 16 + partyLines * 16 + itemBlockH + totalsLines * 20 + notesH + 56
  );

  const canvas = document.createElement('canvas');
  canvas.width = widthPx * scale;
  canvas.height = heightPx * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }

  ctx.scale(scale, scale);
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  const startX = isRtl ? widthPx - marginX : marginX;
  const endX = isRtl ? marginX : widthPx - marginX;
  const startAlign: CanvasTextAlign = isRtl ? 'right' : 'left';
  const endAlign: CanvasTextAlign = isRtl ? 'left' : 'right';

  const drawDashedDivider = (yPos: number) => {
    ctx.save();
    ctx.strokeStyle = '#C7CFCB';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(marginX, yPos);
    ctx.lineTo(widthPx - marginX, yPos);
    ctx.stroke();
    ctx.restore();
  };

  let y = 26;

  // Centered Business Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#141A17';
  ctx.font = `700 15px ${fontSans}`;
  ctx.fillText(truncateText(ctx, settings.businessName, contentWidth), widthPx / 2, y);
  y += 16;

  if (settings.address) {
    ctx.fillStyle = '#5A6660';
    ctx.font = `400 10px ${fontSans}`;
    ctx.fillText(truncateText(ctx, settings.address, contentWidth), widthPx / 2, y);
    y += 14;
  }
  if (settings.phone) {
    ctx.fillStyle = '#5A6660';
    ctx.font = `500 10px ${fontMono}`;
    ctx.fillText(settings.phone, widthPx / 2, y);
    y += 14;
  }

  y += 4;
  drawDashedDivider(y);
  y += 18;

  // Receipt Meta
  ctx.fillStyle = '#0F6B4A';
  ctx.font = `700 10.5px ${fontSans}`;
  ctx.textAlign = startAlign;
  ctx.fillText(
    options.isDraft ? `${invoiceTypeLabel} · ${t.invoices.draftLabel}` : invoiceTypeLabel,
    startX,
    y
  );

  ctx.fillStyle = '#141A17';
  ctx.font = `700 11px ${fontMono}`;
  ctx.textAlign = endAlign;
  ctx.fillText(invoice.invoiceNumber, endX, y);
  y += 16;

  ctx.fillStyle = '#5A6660';
  ctx.font = `400 10px ${fontSans}`;
  ctx.textAlign = startAlign;
  ctx.fillText(t.common.date, startX, y);
  ctx.textAlign = endAlign;
  ctx.fillText(formatDateDisplay(invoice.date, lang), endX, y);
  y += 16;

  ctx.fillStyle = '#5A6660';
  ctx.textAlign = startAlign;
  ctx.fillText(t.invoices.billTo, startX, y);
  ctx.fillStyle = '#141A17';
  ctx.font = `600 10.5px ${fontSans}`;
  ctx.textAlign = endAlign;
  ctx.fillText(truncateText(ctx, invoice.partyName, 175), endX, y);
  y += 15;

  if (invoice.partyPhone) {
    ctx.fillStyle = '#5A6660';
    ctx.font = `500 9.5px ${fontMono}`;
    ctx.textAlign = endAlign;
    ctx.fillText(invoice.partyPhone, endX, y);
    y += 14;
  }

  y += 2;
  drawDashedDivider(y);
  y += 16;

  // Items Header
  ctx.fillStyle = '#141A17';
  ctx.font = `700 10px ${fontSans}`;
  ctx.textAlign = startAlign;
  ctx.fillText(t.invoices.itemName, startX, y);
  ctx.textAlign = endAlign;
  ctx.fillText(t.common.total, endX, y);
  y += 8;

  ctx.strokeStyle = '#141A17';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, y);
  ctx.lineTo(widthPx - marginX, y);
  ctx.stroke();
  y += 16;

  // Item Rows
  if (invoice.items.length === 0) {
    ctx.fillStyle = '#7A8680';
    ctx.font = `400 10.5px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(t.common.noData, widthPx / 2, y + 6);
    y += 24;
  } else {
    invoice.items.forEach((item) => {
      ctx.fillStyle = '#141A17';
      ctx.font = `600 10.5px ${fontSans}`;
      ctx.textAlign = startAlign;
      ctx.fillText(truncateText(ctx, item.name, contentWidth), startX, y);
      y += 14;

      ctx.fillStyle = '#5A6660';
      ctx.font = `400 9.5px ${fontMono}`;
      ctx.textAlign = startAlign;
      ctx.fillText(
        `${item.quantity} ${item.unit} x ${formatMoney(item.rate, currency)}`,
        startX,
        y
      );

      ctx.fillStyle = '#141A17';
      ctx.font = `700 10.5px ${fontMono}`;
      ctx.textAlign = endAlign;
      ctx.fillText(formatMoney(item.total, currency), endX, y);
      y += 19;
    });
  }

  drawDashedDivider(y - 4);
  y += 14;

  // Totals
  const drawThermalRow = (
    label: string,
    val: string,
    opts?: { bold?: boolean; color?: string; size?: number }
  ) => {
    ctx.fillStyle = opts?.color || '#4A5550';
    ctx.font = `${opts?.bold ? 700 : 500} ${opts?.size || 10.5}px ${fontSans}`;
    ctx.textAlign = startAlign;
    ctx.fillText(label, startX, y);

    ctx.font = `${opts?.bold ? 700 : 600} ${opts?.size || 10.5}px ${fontMono}`;
    ctx.textAlign = endAlign;
    ctx.fillText(val, endX, y);
    y += opts?.size && opts.size > 11 ? 22 : 18;
  };

  drawThermalRow(t.invoices.subtotal, formatMoney(invoice.subtotal, currency));
  if (invoice.discount > 0) {
    drawThermalRow(t.invoices.discount, `-${formatMoney(invoice.discount, currency)}`);
  }
  if (invoice.taxAmount > 0) {
    drawThermalRow(
      `${t.invoices.tax} (${invoice.taxPercent}%)`,
      formatMoney(invoice.taxAmount, currency)
    );
  }

  y += 2;
  drawThermalRow(t.invoices.grandTotal, formatMoney(invoice.grandTotal, currency), {
    bold: true,
    color: '#141A17',
    size: 13,
  });

  drawThermalRow(t.invoices.paidAmount, formatMoney(invoice.paidAmount, currency), {
    bold: true,
    color: '#0D7A52',
  });

  if (due > 0) {
    drawThermalRow(t.invoices.balanceDue, formatMoney(due, currency), {
      bold: true,
      color: '#C23B2B',
    });
  }

  if (showPaymentDetails) {
    y += 2;
    ctx.fillStyle = '#5A6660';
    ctx.font = `500 9.5px ${fontSans}`;
    ctx.textAlign = startAlign;
    ctx.fillText(t.common.paymentMethod, startX, y);
    ctx.textAlign = endAlign;
    ctx.fillText(`${getMethodLabel(invoice.paymentMethod, lang)} · ${statusLabel}`, endX, y);
    y += 16;
  }

  if (invoice.notes) {
    y += 2;
    drawDashedDivider(y);
    y += 14;
    ctx.fillStyle = '#5A6660';
    ctx.font = `400 9.5px ${fontSans}`;
    ctx.textAlign = startAlign;
    const noteLines = wrapTextLines(ctx, invoice.notes, contentWidth, 3);
    noteLines.forEach((line) => {
      ctx.fillText(line, startX, y);
      y += 13;
    });
  }

  y += 4;
  drawDashedDivider(y);
  y += 18;

  ctx.fillStyle = '#4A5550';
  ctx.font = `600 10px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.fillText(t.invoices.thankYou, widthPx / 2, y);

  // Trim canvas tightly to actual rendered bottom
  const finalHeightPx = Math.min(heightPx, Math.ceil(y + 18));
  const trimmedCanvas = document.createElement('canvas');
  trimmedCanvas.width = widthPx * scale;
  trimmedCanvas.height = finalHeightPx * scale;
  const trimCtx = trimmedCanvas.getContext('2d');
  if (trimCtx) {
    trimCtx.drawImage(
      canvas,
      0,
      0,
      widthPx * scale,
      finalHeightPx * scale,
      0,
      0,
      widthPx * scale,
      finalHeightPx * scale
    );
  }

  const widthMm = 80;
  const heightMm = Math.round(((finalHeightPx / widthPx) * widthMm) * 10) / 10;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });

  const imgData = (trimCtx ? trimmedCanvas : canvas).toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');

  const fileName = `receipt-${slugifyFileName(invoice.invoiceNumber)}-${slugifyFileName(
    invoice.partyName
  )}.pdf`;
  const blob = pdf.output('blob');

  return {
    fileName,
    blob,
    sizeBytes: blob.size,
    pageCount: 1,
    previewPages: [imgData],
    format: 'thermal',
    save: () => triggerBlobDownload(blob, fileName),
  };
}

export async function generateInvoicePdf(
  invoice: Invoice,
  settings: BusinessSettings,
  lang: Language,
  options: InvoicePdfOptions
): Promise<InvoicePdfBuildResult> {
  await ensureFontsReady();
  if (options.format === 'thermal') {
    return buildThermalInvoicePdf(invoice, settings, lang, options);
  }
  return buildA4InvoicePdf(invoice, settings, lang, options);
}

export async function downloadInvoicePdfQuick(
  invoice: Invoice,
  settings: BusinessSettings,
  lang: Language,
  options: InvoicePdfOptions = { format: 'a4', showSignatures: true, showPaymentDetails: true }
): Promise<string> {
  const result = await generateInvoicePdf(invoice, settings, lang, options);
  result.save();
  return result.fileName;
}
