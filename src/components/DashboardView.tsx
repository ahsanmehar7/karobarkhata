import React, { useMemo } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CloudUpload,
  FilePlus2,
  PackagePlus,
  BookOpen,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  Plus,
  RefreshCw,
  CloudOff,
  Smartphone,
  Users,
} from 'lucide-react';
import { AppData, NavTab, SyncStatus } from '../types';
import { computePartyBalance, getLowStockThreshold } from '../data/seedData';
import { formatDateDisplay, formatDateTimeDisplay, formatMoney, getT } from '../i18n';

interface DashboardViewProps {
  data: AppData;
  onNavigate: (tab: NavTab) => void;
  onOpenSyncSettings: () => void;
  onOpenBackupSettings: () => void;
  onOpenLowStockView: () => void;
  onQuickRestockProduct: (productId: string) => void;
  onUpdateThreshold: (threshold: number) => void;
  onQuickCreateInvoice: () => void;
  onQuickAddProduct: () => void;
  onQuickAddParty: () => void;
  onOpenInvoice: (invoiceId: string) => void;
  syncStatus: SyncStatus;
  syncedDevicesCount: number;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  onNavigate,
  onOpenSyncSettings,
  onOpenBackupSettings,
  onOpenLowStockView,
  onQuickRestockProduct,
  onUpdateThreshold,
  onQuickCreateInvoice,
  onQuickAddProduct,
  onQuickAddParty,
  onOpenInvoice,
  syncStatus,
  syncedDevicesCount,
}) => {
  const lang = data.settings.language;
  const currency = data.settings.currency;
  const t = getT(lang);
  const ChevronIcon = lang === 'ur' ? ChevronLeft : ChevronRight;
  const threshold = getLowStockThreshold(data.settings);

  const stats = useMemo(() => {
    let totalReceivable = 0;
    let totalPayable = 0;
    for (const party of data.parties) {
      const bal = computePartyBalance(party, data.ledgerEntries);
      if (bal > 0) totalReceivable += bal;
      else if (bal < 0) totalPayable += Math.abs(bal);
    }

    const stockValue = data.products.reduce(
      (sum, p) => sum + p.purchasePrice * p.quantity,
      0
    );

    const lowStockItems = data.products
      .filter((p) => p.quantity < threshold)
      .sort((a, b) => a.quantity - b.quantity);

    const totalSales = data.invoices
      .filter((inv) => inv.type === 'sale')
      .reduce((sum, inv) => sum + inv.grandTotal, 0);

    return {
      totalReceivable,
      totalPayable,
      stockValue,
      lowStockItems,
      totalSales,
    };
  }, [data, threshold]);

  const recentInvoices = useMemo(
    () => [...data.invoices].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
    [data.invoices]
  );

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.dashboard.welcome}</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141A17] dark:text-[#EEF3F0] mt-0.5 text-balance">
            {data.settings.businessName}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#5A6660] dark:text-[#97A8A0]">
          <button
            type="button"
            onClick={onOpenSyncSettings}
            className="inline-flex items-center gap-1.5 font-semibold hover:underline min-h-[32px]"
          >
            {syncStatus === 'synced' ? (
              <>
                <Smartphone className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                <span className="text-[#0D7A52] dark:text-[#34D399]">
                  {t.sync.statusSynced}
                  {syncedDevicesCount > 0 && (
                    <span className="font-num">
                      {' '}· {syncedDevicesCount}{' '}
                      {syncedDevicesCount === 1 ? t.sync.deviceSingular : t.sync.devicesLabel}
                    </span>
                  )}
                </span>
              </>
            ) : syncStatus === 'connecting' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] animate-spin shrink-0" />
                <span className="text-[#0F6B4A] dark:text-[#34D399]">{t.sync.statusConnecting}</span>
              </>
            ) : syncStatus === 'offline' ? (
              <>
                <CloudOff className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                <span className="text-[#B45309] dark:text-[#FBBF24]">{t.sync.statusOffline}</span>
              </>
            ) : syncStatus === 'error' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-[#C23B2B] dark:text-[#F87171] shrink-0" />
                <span className="text-[#C23B2B] dark:text-[#F87171]">{t.sync.statusError}</span>
              </>
            ) : (
              <>
                <Smartphone className="w-3.5 h-3.5 text-[#5A6660] dark:text-[#97A8A0] shrink-0" />
                <span className="text-[#4A5550] dark:text-[#B6C4BD]">
                  {t.sync.statusLocal} · <span className="text-[#0F6B4A] dark:text-[#34D399]">{t.sync.enableSyncPrompt}</span>
                </span>
              </>
            )}
          </button>

          <span aria-hidden="true" className="hidden sm:inline text-[#C5CEC9] dark:text-[#3A4A43]">
            ·
          </span>

          <div className="flex items-center gap-1.5">
            <span>{t.dashboard.lastBackup}:</span>
            <span className="font-medium text-[#141A17] dark:text-[#EEF3F0]">
              {data.settings.lastCloudBackupAt
                ? formatDateTimeDisplay(data.settings.lastCloudBackupAt, lang)
                : t.dashboard.neverBackedUp}
            </span>
          </div>
        </div>
      </div>

      {/* 4-Column Financial KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('ledger')}
          className="text-start bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-4 sm:p-5 hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50 transition"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.dashboard.receivable}</span>
            <ArrowDownLeft className="w-4 h-4 text-[#0D7A52] dark:text-[#34D399] shrink-0" />
          </div>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#0D7A52] dark:text-[#34D399] mt-2 truncate">
            {formatMoney(stats.totalReceivable, currency)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ledger')}
          className="text-start bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-4 sm:p-5 hover:border-[#C23B2B]/40 dark:hover:border-[#F87171]/50 transition"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">{t.dashboard.payable}</span>
            <ArrowUpRight className="w-4 h-4 text-[#C23B2B] dark:text-[#F87171] shrink-0" />
          </div>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#C23B2B] dark:text-[#F87171] mt-2 truncate">
            {formatMoney(stats.totalPayable, currency)}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            stats.lowStockItems.length > 0 ? onOpenLowStockView() : onNavigate('stock')
          }
          className={`text-start rounded-2xl border p-4 sm:p-5 transition ${
            stats.lowStockItems.length > 0
              ? 'bg-[#FFFDF5] dark:bg-[#231D11] border-[#F0D99B] dark:border-[#57431A] hover:border-[#B45309]/60 dark:hover:border-[#FBBF24]/60'
              : 'bg-white dark:bg-[#141B18] border-[#E4E7E4] dark:border-[#25312C] hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0] block">
              {t.dashboard.stockValue}
            </span>
            {stats.lowStockItems.length > 0 && (
              <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
            )}
          </div>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0] mt-2 truncate">
            {formatMoney(stats.stockValue, currency)}
          </p>
          <p className="text-xs mt-1 font-num flex items-center gap-1.5 flex-wrap">
            <span className="text-[#5A6660] dark:text-[#97A8A0]">
              {data.products.length} {t.dashboard.itemsCount}
            </span>
            {stats.lowStockItems.length > 0 && (
              <>
                <span aria-hidden="true" className="text-[#9AA59F] dark:text-[#5E7068]">
                  ·
                </span>
                <span className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                  {stats.lowStockItems.length} {t.dashboard.belowThresholdNote} (&lt;{threshold})
                </span>
              </>
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="text-start bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-4 sm:p-5 hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50 transition"
        >
          <span className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0] block">{t.dashboard.totalSales}</span>
          <p className="font-num text-xl sm:text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0] mt-2 truncate">
            {formatMoney(stats.totalSales, currency)}
          </p>
          <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1 font-num">
            {data.invoices.length} {t.nav.invoices}
          </p>
        </button>
      </div>

      {/* Quick Actions Bar */}
      <div>
        <h2 className="text-sm font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-3">{t.dashboard.quickActions}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={onQuickCreateInvoice}
            className="min-h-[52px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0F6B4A] dark:bg-[#15845C] text-white font-semibold text-sm hover:bg-[#0B553A] dark:hover:bg-[#11704D] active:scale-[0.98] transition whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>{t.dashboard.newInvoice}</span>
          </button>

          <button
            type="button"
            onClick={onQuickAddProduct}
            className="min-h-[52px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] font-semibold text-sm hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] active:scale-[0.98] transition whitespace-nowrap"
          >
            <PackagePlus className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
            <span>{t.dashboard.addStock}</span>
          </button>

          <button
            type="button"
            onClick={onQuickAddParty}
            className="min-h-[52px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] font-semibold text-sm hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] active:scale-[0.98] transition whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
            <span>{t.dashboard.addLedger}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('contacts')}
            className="min-h-[52px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] font-semibold text-sm hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] active:scale-[0.98] transition whitespace-nowrap"
          >
            <Users className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
            <span>{t.nav.contacts}</span>
          </button>

          <button
            type="button"
            onClick={onOpenBackupSettings}
            className="col-span-2 sm:col-span-1 min-h-[52px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-[#141B18] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] font-semibold text-sm hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] active:scale-[0.98] transition whitespace-nowrap"
          >
            <CloudUpload className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
            <span>{t.dashboard.cloudBackup}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Recent Invoices */}
        <section className="lg:col-span-7 bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF0EE] dark:border-[#1F2925]">
            <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.dashboard.recentInvoices}</h2>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline flex items-center gap-1 min-h-[36px]"
            >
              <span>{t.dashboard.viewAll}</span>
              <ChevronIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentInvoices.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5A6660] dark:text-[#97A8A0]">{t.common.noData}</div>
          ) : (
            <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925]">
              {recentInvoices.map((inv) => {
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
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onOpenInvoice(inv.id)}
                    className="w-full text-start px-5 py-3.5 hover:bg-[#F7F9F8] dark:hover:bg-[#1A2420] transition flex items-center justify-between gap-3 min-h-[64px]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] truncate">
                        {inv.partyName}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                        <span className="font-num">{inv.invoiceNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateDisplay(inv.date, lang)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <p className="font-num text-sm font-bold text-[#141A17] dark:text-[#EEF3F0]">
                        {formatMoney(inv.grandTotal, currency)}
                      </p>
                      {due > 0 && (
                        <p className="font-num text-xs text-[#C23B2B] dark:text-[#F87171] mt-0.5">
                          {t.invoices.balanceDue}: {formatMoney(due, currency)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Replenishment / Low Stock Alerts with Inline Threshold Control */}
        <section
          className={`lg:col-span-5 rounded-2xl border overflow-hidden ${
            stats.lowStockItems.length > 0
              ? 'bg-white dark:bg-[#141B18] border-[#F0D99B] dark:border-[#57431A]'
              : 'bg-white dark:bg-[#141B18] border-[#E4E7E4] dark:border-[#25312C]'
          }`}
        >
          <div className="px-5 py-4 border-b border-[#EEF0EE] dark:border-[#1F2925] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    stats.lowStockItems.length > 0
                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                      : 'text-[#0F6B4A] dark:text-[#34D399]'
                  }`}
                />
                <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
                  {t.dashboard.lowStockAlerts}
                </h2>
                {stats.lowStockItems.length > 0 && (
                  <span className="font-num text-xs font-bold text-[#B45309] dark:text-[#FBBF24]">
                    ({stats.lowStockItems.length})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenLowStockView}
                className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline flex items-center gap-1 min-h-[36px] shrink-0 whitespace-nowrap"
              >
                <span>{t.dashboard.viewAll}</span>
                <ChevronIcon className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Inline Threshold Selector */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <label
                htmlFor="dashboard-threshold-input"
                className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]"
              >
                {t.stock.thresholdLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateThreshold(Math.max(1, threshold - 1))}
                  className="min-h-[34px] min-w-[34px] rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-[#F7F8F7] dark:bg-[#1B2420] text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#EAEFEA] dark:hover:bg-[#24302B] transition"
                  aria-label="Decrease threshold"
                >
                  -
                </button>
                <input
                  id="dashboard-threshold-input"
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
                  className="w-16 min-h-[34px] px-2 text-center rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-num font-bold text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                />
                <button
                  type="button"
                  onClick={() => onUpdateThreshold(threshold + 1)}
                  className="min-h-[34px] min-w-[34px] rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] bg-[#F7F8F7] dark:bg-[#1B2420] text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#EAEFEA] dark:hover:bg-[#24302B] transition"
                  aria-label="Increase threshold"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {stats.lowStockItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5A6660] dark:text-[#97A8A0]">
              {t.dashboard.allStockHealthy}
            </div>
          ) : (
            <div className="divide-y divide-[#F3ECE0] dark:divide-[#362C17]">
              {stats.lowStockItems.slice(0, 6).map((item) => {
                const isOut = item.quantity === 0;
                const deficit = Math.max(1, Math.ceil(threshold - item.quantity));
                const fillPct = Math.min(100, Math.round((item.quantity / threshold) * 100));

                return (
                  <div
                    key={item.id}
                    className={`px-5 py-3.5 flex items-center justify-between gap-3 transition ${
                      isOut
                        ? 'bg-[#FEF6F6] hover:bg-[#FDEEEE] dark:bg-[#241416] dark:hover:bg-[#2E191B]'
                        : 'bg-[#FFFDF4] hover:bg-[#FEF9E6] dark:bg-[#231D11] dark:hover:bg-[#2C2415]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isOut ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-[#C23B2B] dark:text-[#F87171] shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                        )}
                        <p className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">{item.name}</p>
                      </div>
                      <p className="text-xs mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span
                          className={`font-num font-bold ${
                            isOut ? 'text-[#C23B2B] dark:text-[#F87171]' : 'text-[#B45309] dark:text-[#FBBF24]'
                          }`}
                        >
                          {item.quantity} / {threshold} {item.unit}
                        </span>
                        <span aria-hidden="true" className="text-[#9AA59F] dark:text-[#5E7068]">
                          ·
                        </span>
                        <span className="font-semibold text-[#5A6660] dark:text-[#B6C4BD]">
                          {isOut ? t.stock.outOfStockLabel : t.stock.needsReplenishment}
                        </span>
                        <span aria-hidden="true" className="text-[#9AA59F] dark:text-[#5E7068]">
                          ·
                        </span>
                        <span className="font-num text-[#B45309] dark:text-[#FBBF24] font-medium">
                          {t.stock.needQtyPrefix} +{deficit}
                        </span>
                      </p>
                      {/* Clean Stock Level Meter */}
                      <div className="mt-2 h-1.5 w-full max-w-[180px] rounded-full bg-[#ECE8DD] dark:bg-[#2D281E] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isOut ? 'bg-[#C23B2B] dark:bg-[#F87171]' : 'bg-[#D97706] dark:bg-[#FBBF24]'
                          }`}
                          style={{ width: `${Math.max(fillPct, isOut ? 0 : 8)}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onQuickRestockProduct(item.id)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#18211D] border border-[#D4DBD7] dark:border-[#2E3C36] text-[#0F6B4A] dark:text-[#34D399] text-xs font-semibold hover:bg-[#ECF5F1] dark:hover:bg-[#102920] hover:border-[#0F6B4A]/40 dark:hover:border-[#34D399]/50 transition flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t.stock.restockNow}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
