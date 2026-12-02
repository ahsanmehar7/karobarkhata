import { BusinessSettings, Language, Product } from '../types';
import { getLowStockThreshold } from '../data/seedData';
import { getT } from '../i18n';

function slugifyFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40);
  return cleaned || 'karobar-khata';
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

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildStockInventoryCSV(
  products: Product[],
  settings: BusinessSettings,
  lang: Language
): string {
  const t = getT(lang);
  const currency = settings.currency || 'Rs.';
  const threshold = getLowStockThreshold(settings);

  const sortedProducts = [...products].sort(
    (a, b) =>
      a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' }) ||
      a.name.localeCompare(b.name, lang === 'ur' ? 'ur' : 'en')
  );

  const headers: string[] = [
    t.stock.sku,
    t.stock.productName,
    t.stock.category,
    t.stock.csvUnitCol,
    t.stock.quantity,
    t.stock.minStock,
    t.stock.csvStatusCol,
    `${t.stock.purchasePrice} (${currency})`,
    `${t.stock.salePrice} (${currency})`,
    `${t.stock.csvUnitMarginCol} (${currency})`,
    `${t.stock.csvPurchaseValueCol} (${currency})`,
    `${t.stock.csvSaleValueCol} (${currency})`,
    `${t.stock.csvPotentialProfitCol} (${currency})`,
    t.stock.csvUpdatedAtCol,
  ];

  // Columns with pure numeric values (0-indexed): Qty (4), MinStock (5), PurchaseRate (7)..PotentialProfit (12)
  const numericCols = new Set([4, 5, 7, 8, 9, 10, 11, 12]);

  let totalQty = 0;
  let totalPurchaseValue = 0;
  let totalSaleValue = 0;
  let totalPotentialProfit = 0;

  const rows: string[][] = [headers];

  for (const product of sortedProducts) {
    const unitMargin = roundCurrency(product.salePrice - product.purchasePrice);
    const purchaseVal = roundCurrency(product.quantity * product.purchasePrice);
    const saleVal = roundCurrency(product.quantity * product.salePrice);
    const potentialProfit = roundCurrency(saleVal - purchaseVal);

    totalQty += product.quantity;
    totalPurchaseValue += purchaseVal;
    totalSaleValue += saleVal;
    totalPotentialProfit += potentialProfit;

    const status =
      product.quantity === 0
        ? t.stock.outOfStockLabel
        : product.quantity < threshold
          ? t.stock.lowStockLabel
          : t.stock.inStockLabel;

    rows.push([
      product.sku,
      product.name,
      product.category,
      product.unit,
      String(product.quantity),
      String(product.minStock),
      status,
      String(roundCurrency(product.purchasePrice)),
      String(roundCurrency(product.salePrice)),
      String(unitMargin),
      String(purchaseVal),
      String(saleVal),
      String(potentialProfit),
      product.updatedAt,
    ]);
  }

  rows.push([]);
  rows.push([
    t.common.total,
    `${sortedProducts.length} ${t.stock.csvItemsCount}`,
    '',
    '',
    String(roundCurrency(totalQty)),
    '',
    '',
    '',
    '',
    '',
    String(roundCurrency(totalPurchaseValue)),
    String(roundCurrency(totalSaleValue)),
    String(roundCurrency(totalPotentialProfit)),
    new Date().toISOString().slice(0, 10),
  ]);

  return rows
    .map((cols, rowIdx) =>
      cols
        .map((cell, colIdx) => {
          const isNumeric =
            rowIdx > 0 && numericCols.has(colIdx) && /^-?\d+(\.\d+)?$/.test(cell);
          return escapeCsvCell(cell, isNumeric);
        })
        .join(',')
    )
    .join('\r\n');
}

export function exportStockInventoryCSV(
  products: Product[],
  settings: BusinessSettings,
  lang: Language
): string {
  const csvBody = buildStockInventoryCSV(products, settings, lang);
  const today = new Date().toISOString().slice(0, 10);
  const fileName = `stock-inventory-${slugifyFileName(settings.businessName)}-${today}.csv`;

  // UTF-8 BOM ensures Excel and Google Sheets render Urdu/Unicode text cleanly
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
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
