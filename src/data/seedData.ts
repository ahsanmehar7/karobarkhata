import { AppData, LedgerEntry, Party } from '../types';

export const STORAGE_KEY = 'karobar_khata_data_v1';

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

export function createSeedData(): AppData {
  return {
    version: 1,
    settings: {
      businessName: 'مہر ٹریڈرز اینڈ جنرل سٹور',
      ownerName: 'احسن مہر',
      phone: '0300-4582910',
      address: 'مین بازار، لاہور',
      currency: 'Rs.',
      defaultTaxPercent: 0,
      lowStockThreshold: 10,
      language: 'ur',
    },
    products: [
      {
        id: 'prod-1',
        name: 'سپر باسمتی چاول (25 کلو تھیلا)',
        sku: 'RCE-25K',
        category: 'کریانہ',
        unit: 'تھیلا',
        purchasePrice: 7400,
        salePrice: 8100,
        quantity: 28,
        minStock: 10,
        updatedAt: today,
      },
      {
        id: 'prod-2',
        name: 'کوکنگ آئل 5 لیٹر بوتل',
        sku: 'OIL-05L',
        category: 'کریانہ',
        unit: 'بوتل',
        purchasePrice: 2450,
        salePrice: 2720,
        quantity: 7,
        minStock: 12,
        updatedAt: today,
      },
      {
        id: 'prod-3',
        name: 'چینی بوری (50 کلو)',
        sku: 'SGR-50K',
        category: 'کریانہ',
        unit: 'بوری',
        purchasePrice: 6850,
        salePrice: 7300,
        quantity: 14,
        minStock: 6,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod-4',
        name: 'چائے کی پتی 900 گرام پیک',
        sku: 'TEA-900',
        category: 'مشروبات',
        unit: 'پیک',
        purchasePrice: 1380,
        salePrice: 1550,
        quantity: 4,
        minStock: 10,
        updatedAt: daysAgo(2),
      },
      {
        id: 'prod-5',
        name: 'آٹا تھیلا (20 کلو)',
        sku: 'FLR-20K',
        category: 'کریانہ',
        unit: 'تھیلا',
        purchasePrice: 2200,
        salePrice: 2450,
        quantity: 35,
        minStock: 15,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod-6',
        name: 'صابن کارٹن (48 عدد)',
        sku: 'SOP-048',
        category: 'گھریلو اشیاء',
        unit: 'کارٹن',
        purchasePrice: 4100,
        salePrice: 4600,
        quantity: 0,
        minStock: 5,
        updatedAt: daysAgo(3),
      },
    ],
    stockMovements: [
      {
        id: 'mov-1',
        productId: 'prod-1',
        productName: 'سپر باسمتی چاول (25 کلو تھیلا)',
        type: 'in',
        quantity: 30,
        reason: 'نیا مال (شالیمار رائس مل)',
        date: daysAgo(4),
      },
      {
        id: 'mov-2',
        productId: 'prod-1',
        productName: 'سپر باسمتی چاول (25 کلو تھیلا)',
        type: 'out',
        quantity: 2,
        reason: 'انوائس INV-2026-001',
        date: daysAgo(2),
      },
      {
        id: 'mov-3',
        productId: 'prod-2',
        productName: 'کوکنگ آئل 5 لیٹر بوتل',
        type: 'out',
        quantity: 5,
        reason: 'انوائس INV-2026-002',
        date: daysAgo(1),
      },
    ],
    parties: [
      {
        id: 'party-1',
        name: 'حاجی رشید جنرل سٹور',
        type: 'customer',
        contactPerson: 'حاجی محمد رشید',
        phone: '0321-8841205',
        whatsapp: '0321-8841205',
        city: 'لاہور',
        address: 'مین جی ٹی روڈ، شاہدرہ، لاہور',
        notes: 'ہفتہ وار کریانہ آرڈر — ادائیگی ہر پیر کو',
        openingBalance: 12000,
        createdAt: daysAgo(20),
      },
      {
        id: 'party-2',
        name: 'المدینہ کیش اینڈ کیری',
        type: 'customer',
        contactPerson: 'عمران صدیقی',
        phone: '0333-4120987',
        whatsapp: '0333-4120987',
        email: 'almadina.cashcarry@example.com',
        city: 'لاہور',
        address: 'لنک روڈ، ماڈل ٹاؤن، لاہور',
        notes: 'بینک ٹرانسفر سے فوری ادائیگی',
        openingBalance: 0,
        createdAt: daysAgo(15),
      },
      {
        id: 'party-3',
        name: 'شالیمار رائس اینڈ آئل ملز',
        type: 'supplier',
        contactPerson: 'چوہدری طارق محمود',
        phone: '0301-7765432',
        whatsapp: '0301-7765432',
        altPhone: '055-3841290',
        email: 'sales@shalimarmills.example.com',
        city: 'گوجرانوالہ',
        address: 'غلہ منڈی، گوجرانوالہ',
        notes: 'باسمتی چاول اور کوکنگ آئل ہول سیل سپلائر',
        openingBalance: -45000,
        createdAt: daysAgo(30),
      },
      {
        id: 'party-4',
        name: 'بختاور بیکرز',
        type: 'customer',
        contactPerson: 'بلال احمد',
        phone: '0345-6102938',
        whatsapp: '0345-6102938',
        city: 'لاہور',
        address: 'بلاک جی 1، جوہر ٹاؤن، لاہور',
        notes: 'چینی، آٹا اور کوکنگ آئل سپلائی',
        openingBalance: 4500,
        createdAt: daysAgo(10),
      },
    ],
    ledgerEntries: [
      {
        id: 'led-1',
        partyId: 'party-1',
        type: 'given',
        amount: 23500,
        date: daysAgo(2),
        note: 'انوائس INV-2026-001 (چاول اور چینی)',
        method: 'cash',
        invoiceId: 'inv-1',
      },
      {
        id: 'led-2',
        partyId: 'party-1',
        type: 'received',
        amount: 15000,
        date: daysAgo(2),
        note: 'انوائس INV-2026-001 کی جزوی وصولی',
        method: 'easypaisa',
        invoiceId: 'inv-1',
      },
      {
        id: 'led-3',
        partyId: 'party-2',
        type: 'given',
        amount: 19800,
        date: daysAgo(1),
        note: 'انوائس INV-2026-002 (کوکنگ آئل اور چائے)',
        method: 'bank',
        invoiceId: 'inv-2',
      },
      {
        id: 'led-4',
        partyId: 'party-2',
        type: 'received',
        amount: 19800,
        date: daysAgo(1),
        note: 'انوائس INV-2026-002 مکمل وصولی',
        method: 'bank',
        invoiceId: 'inv-2',
      },
      {
        id: 'led-5',
        partyId: 'party-3',
        type: 'given',
        amount: 20000,
        date: daysAgo(1),
        note: 'سپلائر کو بینک ٹرانسفر ادائیگی',
        method: 'bank',
      },
    ],
    invoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-2026-001',
        type: 'sale',
        date: daysAgo(2),
        partyId: 'party-1',
        partyName: 'حاجی رشید جنرل سٹور',
        partyPhone: '0321-8841205',
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            name: 'سپر باسمتی چاول (25 کلو تھیلا)',
            unit: 'تھیلا',
            quantity: 2,
            rate: 8100,
            total: 16200,
          },
          {
            id: 'item-2',
            productId: 'prod-3',
            name: 'چینی بوری (50 کلو)',
            unit: 'بوری',
            quantity: 1,
            rate: 7300,
            total: 7300,
          },
        ],
        subtotal: 23500,
        discount: 0,
        taxPercent: 0,
        taxAmount: 0,
        grandTotal: 23500,
        paidAmount: 15000,
        paymentMethod: 'easypaisa',
        notes: 'باقی رقم اگلے ہفتے تک۔',
      },
      {
        id: 'inv-2',
        invoiceNumber: 'INV-2026-002',
        type: 'sale',
        date: daysAgo(1),
        partyId: 'party-2',
        partyName: 'المدینہ کیش اینڈ کیری',
        partyPhone: '0333-4120987',
        items: [
          {
            id: 'item-3',
            productId: 'prod-2',
            name: 'کوکنگ آئل 5 لیٹر بوتل',
            unit: 'بوتل',
            quantity: 5,
            rate: 2720,
            total: 13600,
          },
          {
            id: 'item-4',
            productId: 'prod-4',
            name: 'چائے کی پتی 900 گرام پیک',
            unit: 'پیک',
            quantity: 4,
            rate: 1550,
            total: 6200,
          },
        ],
        subtotal: 19800,
        discount: 0,
        taxPercent: 0,
        taxAmount: 0,
        grandTotal: 19800,
        paidAmount: 19800,
        paymentMethod: 'bank',
        notes: 'مکمل رقم بینک اکاؤنٹ میں موصول ہوئی۔',
      },
    ],
  };
}

export function createEmptyData(existingSettings?: AppData['settings']): AppData {
  return {
    version: 1,
    settings: existingSettings || {
      businessName: 'میرا کاروبار',
      ownerName: '',
      phone: '',
      address: '',
      currency: 'Rs.',
      defaultTaxPercent: 0,
      lowStockThreshold: 10,
      language: 'ur',
    },
    products: [],
    stockMovements: [],
    parties: [],
    ledgerEntries: [],
    invoices: [],
  };
}

export function loadAppData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedData();
    const parsed = JSON.parse(raw);
    if (validateAppData(parsed)) {
      return parsed;
    }
    return createSeedData();
  } catch {
    return createSeedData();
  }
}

export function saveAppData(data: AppData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.error('Failed to persist app data locally:', err);
  }
}

export function validateAppData(obj: unknown): obj is AppData {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Partial<AppData>;
  return (
    Array.isArray(candidate.products) &&
    Array.isArray(candidate.parties) &&
    Array.isArray(candidate.ledgerEntries) &&
    Array.isArray(candidate.invoices) &&
    Boolean(candidate.settings && typeof candidate.settings.businessName === 'string')
  );
}

/**
 * Computes net party balance:
 * Positive (> 0) => Receivable (Party owes us)
 * Negative (< 0) => Payable (We owe party)
 */
export function computePartyBalance(party: Party, entries: LedgerEntry[]): number {
  let balance = party.openingBalance || 0;
  for (const e of entries) {
    if (e.partyId !== party.id) continue;
    if (e.type === 'given') {
      balance += e.amount;
    } else {
      balance -= e.amount;
    }
  }
  return Math.round(balance * 100) / 100;
}

export function getLowStockThreshold(settings?: AppData['settings']): number {
  const val = settings?.lowStockThreshold;
  return typeof val === 'number' && !Number.isNaN(val) && val >= 1 ? val : 10;
}

export function normalizeSku(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isSkuUnique(
  sku: string,
  products: AppData['products'],
  excludeProductId?: string
): boolean {
  const normalized = normalizeSku(sku);
  if (!normalized) return false;
  return !products.some(
    (p) => p.id !== excludeProductId && normalizeSku(p.sku) === normalized
  );
}

export function generateUniqueSku(products: AppData['products'], prefix = 'SKU'): string {
  let seq = products.length + 101;
  let candidate = `${prefix}-${seq}`;
  while (!isSkuUnique(candidate, products)) {
    seq += 1;
    candidate = `${prefix}-${seq}`;
  }
  return candidate;
}

export function generateNextInvoiceNumber(invoices: AppData['invoices']): string {
  const year = new Date().getFullYear();
  let maxSeq = 0;
  for (const inv of invoices) {
    const m = inv.invoiceNumber.match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `INV-${year}-${String(maxSeq + 1).padStart(3, '0')}`;
}
