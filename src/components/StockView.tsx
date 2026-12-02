import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
  History,
  X,
  AlertTriangle,
  AlertCircle,
  ArrowUpDown,
  ScanLine,
  Download,
} from 'lucide-react';
import { AppData, ConfirmDialogState, Product, StockMovement } from '../types';
import {
  generateUniqueSku,
  getLowStockThreshold,
  isSkuUnique,
  normalizeSku,
} from '../data/seedData';
import { formatDateDisplay, formatMoney, getT } from '../i18n';
import { exportStockInventoryCSV } from '../services/stockExport';
import { BarcodeScannerModal } from './BarcodeScannerModal';

export type StockFilter = 'all' | 'low' | 'out';
type StockSort = 'priority' | 'sku-asc' | 'sku-desc' | 'name-asc' | 'qty-asc';

interface StockViewProps {
  data: AppData;
  openAddSignal: number;
  initialFilter: StockFilter | null;
  restockProductId: string | null;
  onClearInitialFilter: () => void;
  onClearRestockProduct: () => void;
  onUpdateThreshold: (threshold: number) => void;
  onSaveProduct: (product: Product, isNew: boolean) => void;
  onDeleteProduct: (productId: string) => void;
  onAdjustStock: (
    productId: string,
    type: 'in' | 'out',
    quantity: number,
    reason: string
  ) => void;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error') => void;
}

export const StockView: React.FC<StockViewProps> = ({
  data,
  openAddSignal,
  initialFilter,
  restockProductId,
  onClearInitialFilter,
  onClearRestockProduct,
  onUpdateThreshold,
  onSaveProduct,
  onDeleteProduct,
  onAdjustStock,
  onRequestConfirm,
  onShowToast,
}) => {
  const lang = data.settings.language;
  const currency = data.settings.currency;
  const t = getT(lang);
  const threshold = getLowStockThreshold(data.settings);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [sortBy, setSortBy] = useState<StockSort>('priority');
  const [showHistory, setShowHistory] = useState(false);

  // Add / Edit Product modal state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [skuError, setSkuError] = useState<string | null>(null);

  // QR/Barcode Scanner state
  const [scannerMode, setScannerMode] = useState<'lookup' | 'fill-sku' | null>(null);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);

  // Stock In/Out adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<{
    product: Product;
    type: 'in' | 'out';
  } | null>(null);
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');

  // Form fields
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState(lang === 'ur' ? 'عدد' : lang === 'roman' ? 'Adad' : 'Pcs');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [quantity, setQuantity] = useState('0');
  const [minStock, setMinStock] = useState(String(threshold));

  const openAddModal = (prefilledSku?: string) => {
    setEditingProduct(null);
    setName('');
    setSku(prefilledSku ? normalizeSku(prefilledSku) : generateUniqueSku(data.products));
    setSkuError(null);
    setCategory(lang === 'ur' ? 'جنرل' : 'General');
    setUnit(lang === 'ur' ? 'عدد' : lang === 'roman' ? 'Adad' : 'Pcs');
    setPurchasePrice('');
    setSalePrice('');
    setQuantity('0');
    setMinStock(String(threshold));
    setIsProductModalOpen(true);
  };

  useEffect(() => {
    if (openAddSignal > 0) {
      openAddModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openAddSignal]);

  useEffect(() => {
    if (initialFilter) {
      setFilter(initialFilter);
      onClearInitialFilter();
    }
  }, [initialFilter, onClearInitialFilter]);

  useEffect(() => {
    if (restockProductId) {
      const target = data.products.find((p) => p.id === restockProductId);
      if (target) {
        const recommended = Math.max(1, Math.ceil(threshold - target.quantity));
        setAdjustTarget({ product: target, type: 'in' });
        setAdjustQty(String(recommended));
        setAdjustReason(lang === 'ur' ? 'ری اسٹاک' : lang === 'roman' ? 'Restock' : 'Replenishment');
      }
      onClearRestockProduct();
    }
  }, [restockProductId, data.products, threshold, lang, onClearRestockProduct]);

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setName(product.name);
    setSku(product.sku);
    setSkuError(null);
    setCategory(product.category);
    setUnit(product.unit);
    setPurchasePrice(String(product.purchasePrice));
    setSalePrice(String(product.salePrice));
    setQuantity(String(product.quantity));
    setMinStock(String(product.minStock));
    setIsProductModalOpen(true);
  };

  const handleSkuChange = (value: string) => {
    setSku(value);
    const normalized = normalizeSku(value);
    if (!normalized) {
      setSkuError(t.stock.skuRequiredError);
    } else if (!isSkuUnique(normalized, data.products, editingProduct?.id)) {
      setSkuError(t.stock.skuDuplicateError);
    } else {
      setSkuError(null);
    }
  };

  const handleProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const normalizedSku = normalizeSku(sku);
    if (!normalizedSku) {
      setSkuError(t.stock.skuRequiredError);
      return;
    }
    if (!isSkuUnique(normalizedSku, data.products, editingProduct?.id)) {
      setSkuError(t.stock.skuDuplicateError);
      return;
    }

    const product: Product = {
      id: editingProduct ? editingProduct.id : `prod-${Date.now()}`,
      name: name.trim(),
      sku: normalizedSku,
      category: category.trim() || (lang === 'ur' ? 'جنرل' : 'General'),
      unit: unit.trim() || (lang === 'ur' ? 'عدد' : lang === 'roman' ? 'Adad' : 'Pcs'),
      purchasePrice: Math.max(0, parseFloat(purchasePrice) || 0),
      salePrice: Math.max(0, parseFloat(salePrice) || 0),
      quantity: Math.max(0, parseFloat(quantity) || 0),
      minStock: Math.max(0, parseFloat(minStock) || 0),
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    onSaveProduct(product, !editingProduct);
    setSkuError(null);
    setIsProductModalOpen(false);
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const qtyNum = parseFloat(adjustQty);
    if (!qtyNum || qtyNum <= 0) return;
    onAdjustStock(
      adjustTarget.product.id,
      adjustTarget.type,
      qtyNum,
      adjustReason.trim() ||
        (adjustTarget.type === 'in'
          ? lang === 'ur'
            ? 'سٹاک میں اضافہ'
            : lang === 'roman'
              ? 'Stock mein izafa'
              : 'Stock added'
          : lang === 'ur'
            ? 'سٹاک کمی'
            : lang === 'roman'
              ? 'Stock mein kami'
              : 'Stock removed')
    );
    setAdjustTarget(null);
    setAdjustQty('1');
    setAdjustReason('');
  };

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.products
      .filter((p) => {
        if (filter === 'low' && p.quantity >= threshold) {
          return false;
        }
        if (filter === 'out' && p.quantity !== 0) {
          return false;
        }
        if (!q) return true;
        return (
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // When actively searching, rank exact/prefix SKU matches first
        if (q) {
          const aExact = a.sku.toLowerCase() === q ? 0 : a.sku.toLowerCase().startsWith(q) ? 1 : 2;
          const bExact = b.sku.toLowerCase() === q ? 0 : b.sku.toLowerCase().startsWith(q) ? 1 : 2;
          if (aExact !== bExact) return aExact - bExact;
        }

        if (sortBy === 'sku-asc') {
          return a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (sortBy === 'sku-desc') {
          return b.sku.localeCompare(a.sku, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (sortBy === 'name-asc') {
          return a.name.localeCompare(b.name, lang === 'ur' ? 'ur' : 'en');
        }
        if (sortBy === 'qty-asc') {
          return a.quantity - b.quantity;
        }
        // Default: priority (below threshold items first, then lowest quantity)
        const aLow = a.quantity < threshold ? 0 : 1;
        const bLow = b.quantity < threshold ? 0 : 1;
        if (aLow !== bLow) return aLow - bLow;
        return a.quantity - b.quantity;
      });
  }, [data.products, filter, query, threshold, sortBy, lang]);

  const summary = useMemo(() => {
    const totalWorth = data.products.reduce(
      (sum, p) => sum + p.purchasePrice * p.quantity,
      0
    );
    const totalUnits = data.products.reduce((sum, p) => sum + p.quantity, 0);
    const lowCount = data.products.filter((p) => p.quantity < threshold).length;
    const outCount = data.products.filter((p) => p.quantity === 0).length;
    return { totalWorth, totalUnits, lowCount, outCount };
  }, [data.products, threshold]);

  const movements: StockMovement[] = useMemo(
    () => [...data.stockMovements].slice(0, 25),
    [data.stockMovements]
  );

  const handleExportStockCsv = () => {
    if (data.products.length === 0) {
      onShowToast?.(t.stock.exportCsvEmpty, 'error');
      return;
    }
    const fileName = exportStockInventoryCSV(data.products, data.settings, lang);
    onShowToast?.(`${t.stock.exportCsvSuccess} (${fileName})`, 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.stock.title}</h1>
          <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1 font-num">
            {t.stock.totalWorth}: {formatMoney(summary.totalWorth, currency)} ·{' '}
            {t.stock.totalUnits}: {summary.totalUnits}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setScannerMode('lookup')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#0F6B4A]/35 dark:border-[#34D399]/35 bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-sm font-semibold flex items-center gap-2 hover:bg-[#D9ECE4] dark:hover:bg-[#16382B] active:scale-[0.98] transition whitespace-nowrap"
          >
            <ScanLine className="w-4 h-4 shrink-0" />
            <span>{t.stock.scanSku}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-sm font-semibold flex items-center gap-2 transition whitespace-nowrap ${
              showHistory
                ? 'bg-[#141A17] dark:bg-[#EEF3F0] text-white dark:text-[#141A17] border-[#141A17] dark:border-[#EEF3F0]'
                : 'bg-white dark:bg-[#141B18] text-[#141A17] dark:text-[#EEF3F0] border-[#D4DBD7] dark:border-[#2E3C36] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <span>{t.stock.recentMovements}</span>
          </button>
          <button
            type="button"
            onClick={handleExportStockCsv}
            disabled={data.products.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold flex items-center gap-2 hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
            <span>{t.stock.exportCsv}</span>
          </button>
          <button
            type="button"
            onClick={() => openAddModal()}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold flex items-center gap-2 hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t.stock.addProduct}</span>
          </button>
        </div>
      </div>

      {/* Replenishment Summary Alert Banner when items are below threshold */}
      {summary.lowCount > 0 && (
        <div className="rounded-2xl bg-[#FFFDF4] dark:bg-[#231D11] border border-[#F0D99B] dark:border-[#57431A] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-sm font-medium text-[#5C3A05] dark:text-[#FDE68A]">
              <span className="font-num font-bold text-[#9A4707] dark:text-[#FBBF24]">{summary.lowCount}</span>{' '}
              {t.stock.replenishBanner}{' '}
              <span className="font-num font-semibold text-[#9A4707] dark:text-[#FBBF24]">(&lt; {threshold})</span>
            </p>
          </div>
          {filter !== 'low' ? (
            <button
              type="button"
              onClick={() => setFilter('low')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#18211D] border border-[#E5C97B] dark:border-[#6B5322] text-[#9A4707] dark:text-[#FBBF24] text-xs font-semibold hover:bg-[#FEF8E2] dark:hover:bg-[#2C2415] transition whitespace-nowrap shrink-0"
            >
              {t.stock.viewReplenishOnly}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#18211D] border border-[#E5C97B] dark:border-[#6B5322] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#222E29] transition whitespace-nowrap shrink-0"
            >
              {t.stock.allItems}
            </button>
          )}
        </div>
      )}

      {/* Search, Sort, Threshold Control & Segmented Filter Bar */}
      <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7670] dark:text-[#869790] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            data-global-search="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.stock.searchPlaceholder}
            className="w-full min-h-[44px] ps-10 pe-4 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Sort Selector (including SKU A-Z / Z-A) */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] min-h-[44px]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#5A6660] dark:text-[#97A8A0] shrink-0" />
            <label
              htmlFor="stock-sort-select"
              className="text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] whitespace-nowrap sr-only sm:not-sr-only"
            >
              {t.stock.sortBy}
            </label>
            <select
              id="stock-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StockSort)}
              className="bg-transparent text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] dark:bg-[#1B2420] focus:outline-none cursor-pointer"
            >
              <option value="priority">{t.stock.sortPriority}</option>
              <option value="sku-asc">{t.stock.sortSkuAsc}</option>
              <option value="sku-desc">{t.stock.sortSkuDesc}</option>
              <option value="name-asc">{t.stock.sortNameAsc}</option>
              <option value="qty-asc">{t.stock.sortQtyAsc}</option>
            </select>
          </div>

          {/* Defined Replenishment Threshold Input */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] min-h-[44px]">
            <label
              htmlFor="stock-threshold-input"
              className="text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] whitespace-nowrap"
            >
              {t.stock.thresholdLabel}
            </label>
            <input
              id="stock-threshold-input"
              type="number"
              min={1}
              max={9999}
              value={threshold}
              onChange={(e) => {
                const next = parseInt(e.target.value, 10);
                if (!Number.isNaN(next) && next >= 1) {
                  onUpdateThreshold(next);
                }
              }}
              className="w-16 px-2 py-1 text-center rounded-lg bg-[#F7F8F7] dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num font-bold text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] dark:bg-[#0F1613] rounded-xl shrink-0 overflow-x-auto">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white dark:bg-[#1E2924] text-[#141A17] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {t.stock.allItems} ({data.products.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('low')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                filter === 'low'
                  ? 'bg-white dark:bg-[#1E2924] text-[#B45309] dark:text-[#FBBF24] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {t.stock.lowStock} ({summary.lowCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('out')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                filter === 'out'
                  ? 'bg-white dark:bg-[#1E2924] text-[#C23B2B] dark:text-[#F87171] shadow-xs'
                  : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
              }`}
            >
              {t.stock.outOfStock} ({summary.outCount})
            </button>
          </div>
        </div>
      </div>

      {/* Inventory List + Optional Large-Screen Side-by-Side Movement History */}
      <div
        className={
          showHistory
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
            : 'space-y-5'
        }
      >
        {/* Optional Stock Movement History Drawer */}
        {showHistory && (
          <section className="xl:col-span-4 xl:order-2 xl:sticky xl:top-[80px] bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#EEF0EE] dark:border-[#1F2925]">
              <h2 className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.stock.recentMovements}</h2>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {movements.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.common.noData}</div>
            ) : (
              <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925] max-h-64 xl:max-h-[calc(100vh-170px)] overflow-y-auto">
                {movements.map((m) => (
                  <div
                    key={m.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141A17] dark:text-[#EEF3F0] truncate">{m.productName}</p>
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">
                        {m.reason} · {formatDateDisplay(m.date, lang)}
                      </p>
                    </div>
                    <span
                      className={`font-num font-bold shrink-0 ${
                        m.type === 'in'
                          ? 'text-[#0D7A52] dark:text-[#34D399]'
                          : 'text-[#C23B2B] dark:text-[#F87171]'
                      }`}
                    >
                      {m.type === 'in' ? '+' : '-'}
                      {m.quantity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Inventory List */}
        <section
          className={`${
            showHistory ? 'xl:col-span-8 xl:order-1' : ''
          } bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden`}
        >
        {filteredProducts.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.common.noData}</p>
            <button
              type="button"
              onClick={() => openAddModal()}
              className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
            >
              {t.stock.addProduct}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925]">
            {filteredProducts.map((item) => {
              const isOut = item.quantity === 0;
              const isBelowThreshold = item.quantity < threshold;
              const isScannedHighlight = highlightedProductId === item.id;
              const deficit = Math.max(1, Math.ceil(threshold - item.quantity));
              const fillPct = Math.min(100, Math.round((item.quantity / threshold) * 100));

              const statusText = isOut
                ? t.stock.outOfStockLabel
                : isBelowThreshold
                  ? t.stock.needsReplenishment
                  : t.stock.inStockLabel;
              const statusColor = isOut
                ? 'text-[#C23B2B] dark:text-[#F87171]'
                : isBelowThreshold
                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                  : 'text-[#0D7A52] dark:text-[#34D399]';
              const rowSurface = isScannedHighlight
                ? 'bg-[#ECF5F1] dark:bg-[#102920] ring-2 ring-inset ring-[#0F6B4A]/45 dark:ring-[#34D399]/55'
                : isOut
                  ? 'bg-[#FEF6F6] hover:bg-[#FDEEEE] dark:bg-[#241416] dark:hover:bg-[#2E191B]'
                  : isBelowThreshold
                    ? 'bg-[#FFFDF4] hover:bg-[#FEF9E6] dark:bg-[#231D11] dark:hover:bg-[#2C2415]'
                    : 'bg-white hover:bg-[#FAFBF9] dark:bg-[#141B18] dark:hover:bg-[#1A2420]';

              return (
                <div
                  key={item.id}
                  className={`p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition ${rowSurface}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {isOut ? (
                          <AlertTriangle className="w-4 h-4 text-[#C23B2B] dark:text-[#F87171] shrink-0" />
                        ) : isBelowThreshold ? (
                          <AlertCircle className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                        ) : null}
                        <span className="font-num text-xs font-bold text-[#0F6B4A] dark:text-[#34D399] shrink-0">
                          {item.sku}
                        </span>
                        <span aria-hidden="true" className="text-[#B8C2BC] dark:text-[#43544C] shrink-0">
                          ·
                        </span>
                        <h3 className="text-sm sm:text-base font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                          {item.name}
                        </h3>
                      </div>
                      <span
                        className={`font-num text-base font-bold shrink-0 lg:hidden ${statusColor}`}
                      >
                        {item.quantity} {item.unit}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                      {isBelowThreshold && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={`font-num font-semibold ${statusColor}`}>
                            {t.stock.needQtyPrefix} +{deficit} {item.unit}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-num">
                        {t.stock.purchasePrice}: {formatMoney(item.purchasePrice, currency)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-num font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                        {t.stock.salePrice}: {formatMoney(item.salePrice, currency)}
                      </span>
                    </div>

                    {isBelowThreshold && (
                      <div className="mt-2.5 flex items-center gap-2.5">
                        <div className="h-1.5 w-36 sm:w-48 rounded-full bg-[#EAE5D8] dark:bg-[#2D281E] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isOut ? 'bg-[#C23B2B] dark:bg-[#F87171]' : 'bg-[#D97706] dark:bg-[#FBBF24]'
                            }`}
                            style={{ width: `${Math.max(fillPct, isOut ? 0 : 8)}%` }}
                          />
                        </div>
                        <span className="font-num text-[11px] font-medium text-[#6B7670] dark:text-[#97A8A0]">
                          {item.quantity} / {threshold} {item.unit}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Desktop Qty + Actions */}
                  <div className="flex items-center justify-between lg:justify-end gap-2 pt-1 lg:pt-0">
                    <div className="hidden lg:block text-end pe-4 min-w-[110px]">
                      <p className={`font-num text-base font-bold ${statusColor}`}>
                        {item.quantity} {item.unit}
                      </p>
                      <p className={`text-[11px] font-semibold ${statusColor}`}>{statusText}</p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustTarget({ product: item, type: 'in' });
                          setAdjustQty(isBelowThreshold ? String(deficit) : '1');
                          setAdjustReason(
                            isBelowThreshold
                              ? lang === 'ur'
                                ? 'ری اسٹاک'
                                : lang === 'roman'
                                  ? 'Restock'
                                  : 'Replenishment'
                              : ''
                          );
                        }}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1 whitespace-nowrap ${
                          isBelowThreshold
                            ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white hover:bg-[#0B553A] dark:hover:bg-[#11704D]'
                            : 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] hover:bg-[#D9ECE4] dark:hover:bg-[#16382B]'
                        }`}
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBelowThreshold ? t.stock.restockNow : t.stock.stockIn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustTarget({ product: item, type: 'out' });
                          setAdjustQty('1');
                          setAdjustReason('');
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] text-[#C23B2B] dark:text-[#F87171] text-xs font-semibold hover:bg-[#F9E1E1] dark:hover:bg-[#381C1E] transition flex items-center gap-1 whitespace-nowrap"
                      >
                        <ArrowDownCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.stock.stockOut}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#EEF1EF] dark:hover:bg-[#1E2924] transition"
                        aria-label={t.common.edit}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestConfirm({
                            title: t.stock.deleteConfirmTitle,
                            message: `${t.stock.deleteConfirmMsg} (${item.name})`,
                            confirmLabel: t.common.delete,
                            variant: 'danger',
                            onConfirm: () => onDeleteProduct(item.id),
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
      </div>

      {/* Add / Edit Product Modal */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
            <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                {editingProduct ? t.stock.editProduct : t.stock.addProduct}
              </h2>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleProductSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.stock.productName} *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD]">
                      {t.stock.sku} *
                    </label>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setScannerMode('fill-sku')}
                        className="text-[11px] font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline inline-flex items-center gap-1"
                      >
                        <ScanLine className="w-3 h-3" />
                        <span>{t.stock.scanSku}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSkuChange(generateUniqueSku(data.products))}
                        className="text-[11px] font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline"
                      >
                        {t.stock.generateSku}
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder={t.stock.skuPlaceholder}
                    value={sku}
                    onChange={(e) => handleSkuChange(e.target.value)}
                    aria-invalid={Boolean(skuError)}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm font-num uppercase text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none ${
                      skuError
                        ? 'border-[#C23B2B] dark:border-[#F87171] bg-[#FEF6F6] dark:bg-[#2A1617] focus:border-[#C23B2B]'
                        : 'bg-white dark:bg-[#1B2420] border-[#D4DBD7] dark:border-[#2E3C36] focus:border-[#0F6B4A] dark:focus:border-[#34D399]'
                    }`}
                  />
                  {skuError && (
                    <p className="mt-1 text-xs font-medium text-[#C23B2B] dark:text-[#F87171]">{skuError}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.category}
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.purchasePrice} ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.salePrice} ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.quantity}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.unit}
                  </label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                    {t.stock.minStock}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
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
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-6 shadow-xl border border-[#E4E7E4] dark:border-[#25312C]">
            <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                {adjustTarget.type === 'in' ? t.stock.stockIn : t.stock.stockOut}
              </h2>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#4A5550] dark:text-[#B6C4BD] mb-4">
              {adjustTarget.product.name} ({t.stock.quantity}:{' '}
              <span className="font-num font-bold text-[#141A17] dark:text-[#EEF3F0]">
                {adjustTarget.product.quantity} {adjustTarget.product.unit}
              </span>
              )
            </p>

            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.stock.adjustQty} ({adjustTarget.product.unit})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                  {t.stock.adjustReason}
                </label>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
              </div>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="flex-1 min-h-[46px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] transition"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className={`flex-1 min-h-[46px] rounded-xl text-white text-sm font-semibold transition ${
                    adjustTarget.type === 'in'
                      ? 'bg-[#0F6B4A] hover:bg-[#0B553A] dark:bg-[#15845C] dark:hover:bg-[#11704D]'
                      : 'bg-[#C23B2B] hover:bg-[#A63123] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]'
                  }`}
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Camera QR / Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={scannerMode !== null}
        mode={scannerMode || 'lookup'}
        lang={lang}
        currency={currency}
        products={data.products}
        onClose={() => setScannerMode(null)}
        onSelectMatchedProduct={(product) => {
          setFilter('all');
          setQuery(product.sku);
          setHighlightedProductId(product.id);
          setTimeout(() => setHighlightedProductId(null), 5000);
        }}
        onCreateWithScannedSku={(code) => {
          openAddModal(code);
        }}
        onFillSku={(code) => {
          handleSkuChange(code);
        }}
      />
    </div>
  );
};
