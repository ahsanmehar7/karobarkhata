import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  Package,
  BookOpen,
  Users,
  FileText,
  Settings,
  Plus,
  LogIn,
  Phone,
  PanelLeftClose,
  PanelLeftOpen,
  Keyboard,
} from 'lucide-react';
import { useTheme } from './context/ThemeContext';
import {
  AppData,
  BusinessSettings,
  ConfirmDialogState,
  Invoice,
  LedgerAttachmentMeta,
  LedgerAttachmentPayload,
  LedgerEntry,
  NavTab,
  Party,
  PaymentMethod,
  Product,
  StockMovement,
  SyncedDevice,
  SyncStatus,
} from './types';
import { createEmptyData, loadAppData, saveAppData } from './data/seedData';
import { getNextLanguage, getT } from './i18n';
import {
  clearAllAttachmentsLocal,
  deleteAttachmentsLocal,
  getAttachmentLocal,
  saveAttachmentLocal,
  saveAttachmentsLocal,
} from './services/attachmentStorage';
import { subscribeFirebaseUser } from './services/googleAuth';
import {
  ensureCloudWorkspaceInitialized,
  extractPairingIdFromScan,
  fsAddLedgerEntry,
  fsAdjustStock,
  fsCreateInvoiceAtomic,
  fsDeleteInvoice,
  fsDeleteLedgerEntry,
  fsDeleteParty,
  fsDeleteProduct,
  fsGetLedgerAttachment,
  fsGetLinkedWorkspacePointer,
  fsLeaveSharedWorkspace,
  fsRecordInvoicePayment,
  fsRemoveDevice,
  fsRenameDevice,
  fsReplaceAllWorkspaceData,
  fsSaveLinkedWorkspacePointer,
  fsSaveParty,
  fsSaveProduct,
  fsSaveSettings,
  fsUpdateLedgerEntryAttachments,
  getLocalLinkedWorkspaceOwnerId,
  getOrCreateDeviceId,
  registerOrUpdateCurrentDevice,
  subscribeWorkspace,
} from './services/firebaseDb';
import { DashboardView } from './components/DashboardView';
import { StockFilter, StockView } from './components/StockView';
import { LedgerView } from './components/LedgerView';
import { ContactsView } from './components/ContactsView';
import { InvoicesView } from './components/InvoicesView';
import { BackupSettingsView, SettingsSection } from './components/BackupSettingsView';
import { ConfirmModal } from './components/ConfirmModal';
import { AuthModal } from './components/AuthModal';
import { DeviceQrPairModal, QrPairModalTab } from './components/DeviceQrPairModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { OfflineIndicator } from './components/PWAInstallButton';

const SIDEBAR_COLLAPSED_KEY = 'karobar_khata_sidebar_collapsed';
const VALID_TABS: readonly NavTab[] = [
  'dashboard',
  'stock',
  'ledger',
  'contacts',
  'invoices',
  'backup',
];

function extractFriendlySyncError(err: unknown, quotaFallbackMsg: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/quota exceeded|resource-exhausted/i.test(raw)) {
    return quotaFallbackMsg;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      if (/quota exceeded|resource-exhausted/i.test(parsed.error)) {
        return quotaFallbackMsg;
      }
      return parsed.error;
    }
  } catch {
    // Plain message
  }
  return raw;
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const dataRef = useRef<AppData>(data);
  dataRef.current = data;

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('general');

  // Multi-device cloud sync state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [linkedWorkspaceOwnerId, setLinkedWorkspaceOwnerId] = useState<string | null>(null);
  const [workspaceMemberIds, setWorkspaceMemberIds] = useState<string[]>([]);
  const workspaceMemberIdsRef = useRef<string[]>([]);
  workspaceMemberIdsRef.current = workspaceMemberIds;
  const checkedPointerUidRef = useRef<string | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [syncedDevices, setSyncedDevices] = useState<SyncedDevice[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncRetryNonce, setSyncRetryNonce] = useState(0);
  const currentDeviceIdRef = useRef<string>(getOrCreateDeviceId());

  const activeWorkspaceUid = cloudUser ? linkedWorkspaceOwnerId || cloudUser.uid : null;
  const isSharedWorkspace = Boolean(
    cloudUser && linkedWorkspaceOwnerId && linkedWorkspaceOwnerId !== cloudUser.uid
  );

  // Action triggers passed to child views from quick-action buttons
  const [openAddProductSignal, setOpenAddProductSignal] = useState(0);
  const [stockInitialFilter, setStockInitialFilter] = useState<StockFilter | null>(null);
  const [restockProductId, setRestockProductId] = useState<string | null>(null);
  const [openAddPartySignal, setOpenAddPartySignal] = useState(0);
  const [selectedLedgerPartyId, setSelectedLedgerPartyId] = useState<string | null>(null);
  const [openCreateInvoiceSignal, setOpenCreateInvoiceSignal] = useState(0);
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);

  // Global Auth Modal, QR Pairing Modal, Shortcuts Modal, Sidebar State, Confirmation Modal & Toast
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrModalTab, setQrModalTab] = useState<QrPairModalTab>('show');
  const [pendingPairingId, setPendingPairingId] = useState<string | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const resumeQrAfterAuthRef = useRef<{ pairingId: string | null; tab: QrPairModalTab } | null>(
    null
  );
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(
    null
  );

  const lang = data.settings.language;
  const t = getT(lang);
  const { toggleTheme } = useTheme();

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // Detect ?pair=<pairingId> or PWA shelf shortcut ?tab=<tab>&action=new on boot and clean URL
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawPair = params.get('pair');
      const rawTab = params.get('tab');
      const rawAction = params.get('action');

      if (!rawPair && !rawTab) return;

      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);

      if (rawTab && (VALID_TABS as readonly string[]).includes(rawTab)) {
        setActiveTab(rawTab as NavTab);
        if (rawTab === 'invoices' && rawAction === 'new') {
          setOpenCreateInvoiceSignal((n) => n + 1);
        }
      }

      if (rawPair) {
        const cleanId = extractPairingIdFromScan(rawPair);
        if (cleanId) {
          setPendingPairingId(cleanId);
          setQrModalTab('scan');
          setQrModalOpen(true);
        }
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, []);

  // Sync RTL/LTR direction and persist locally as offline cache
  useEffect(() => {
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang === 'roman' ? 'ur-Latn' : lang;
  }, [lang]);

  useEffect(() => {
    saveAppData(data);
  }, [data]);

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleCloudWriteError = useCallback(
    (err: unknown) => {
      const msg = extractFriendlySyncError(err, getT(dataRef.current.settings.language).sync.quotaExceededError);
      setSyncError(msg);
      setSyncStatus('error');
      showToast(msg, 'error');
    },
    [showToast]
  );

  // Subscribe to Firebase Auth state for seamless multi-device sync across reloads
  useEffect(() => {
    const unsub = subscribeFirebaseUser((user) => {
      setCloudUser(user);
      if (!user) {
        checkedPointerUidRef.current = null;
        setLinkedWorkspaceOwnerId(null);
        setWorkspaceMemberIds([]);
        setSyncStatus('local');
        setSyncedDevices([]);
        setSyncError(null);
      } else {
        const cachedOwner = getLocalLinkedWorkspaceOwnerId(user.uid);
        setLinkedWorkspaceOwnerId(cachedOwner);
      }
    });
    return () => unsub();
  }, []);

  // Track browser online/offline status while cloud sync is enabled
  useEffect(() => {
    const onOnline = () => {
      if (cloudUser && activeWorkspaceUid) {
        setSyncStatus((prev) => (prev === 'offline' ? 'synced' : prev));
        void registerOrUpdateCurrentDevice(
          activeWorkspaceUid,
          cloudUser.uid,
          workspaceMemberIdsRef.current
        ).catch(() => {});
      }
    };
    const onOffline = () => {
      if (cloudUser) {
        setSyncStatus('offline');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [cloudUser, activeWorkspaceUid]);

  // Connect real-time Firestore workspace listeners when signed in
  useEffect(() => {
    if (!cloudUser) return;

    let cancelled = false;
    let unsubWorkspace: (() => void) | null = null;
    const myUid = cloudUser.uid;
    const targetWorkspaceUid = linkedWorkspaceOwnerId || myUid;
    const viewingShared = targetWorkspaceUid !== myUid;

    setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting');
    setSyncError(null);

    const startSync = async () => {
      try {
        // Ensure own root doc exists so linkedWorkspaceOwnerId can always be saved/read
        if (!viewingShared) {
          const { bootstrapped } = await ensureCloudWorkspaceInitialized(myUid, dataRef.current);
          if (cancelled) return;

          if (checkedPointerUidRef.current !== myUid) {
            checkedPointerUidRef.current = myUid;
            const remoteLinkedOwner = await fsGetLinkedWorkspacePointer(myUid);
            if (cancelled) return;
            if (remoteLinkedOwner && remoteLinkedOwner !== myUid) {
              setLinkedWorkspaceOwnerId(remoteLinkedOwner);
              return;
            }
          }

          if (bootstrapped) {
            showToast(getT(dataRef.current.settings.language).sync.syncedBootstrapped, 'success');
          }
        } else {
          // Heartbeat device under shared workspace
          void registerOrUpdateCurrentDevice(
            targetWorkspaceUid,
            myUid,
            workspaceMemberIdsRef.current
          ).catch(() => {});
        }

        unsubWorkspace = subscribeWorkspace(targetWorkspaceUid, myUid, {
          onSettings: (settings) => {
            setData((prev) => ({
              ...prev,
              settings: viewingShared
                ? { ...settings, language: prev.settings.language }
                : settings,
            }));
            setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
            setSyncError(null);
          },
          onMemberIds: (memberIds) => {
            setWorkspaceMemberIds(memberIds);
          },
          onProducts: (products) => {
            setData((prev) => ({ ...prev, products }));
          },
          onStockMovements: (stockMovements) => {
            setData((prev) => ({ ...prev, stockMovements }));
          },
          onParties: (parties) => {
            setData((prev) => ({ ...prev, parties }));
          },
          onLedgerEntries: (ledgerEntries) => {
            setData((prev) => ({ ...prev, ledgerEntries }));
          },
          onInvoices: (invoices) => {
            setData((prev) => ({ ...prev, invoices }));
          },
          onDevices: (devices) => {
            setSyncedDevices(devices);
          },
          onError: (err) => {
            const raw = err instanceof Error ? err.message : String(err);
            if (viewingShared && /permission-denied|insufficient permissions/i.test(raw)) {
              // Companion access was revoked by owner — cleanly return to own workspace
              void fsSaveLinkedWorkspacePointer(myUid, null).catch(() => {});
              setLinkedWorkspaceOwnerId(null);
              setWorkspaceMemberIds([]);
              showToast(getT(dataRef.current.settings.language).qrSync.leftSharedWorkspace, 'error');
              return;
            }
            handleCloudWriteError(err);
          },
        });
      } catch (err) {
        if (cancelled) return;
        handleCloudWriteError(err);
      }
    };

    void startSync();

    // Refresh device heartbeat when app returns to foreground or every 5 minutes
    const refreshHeartbeat = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void registerOrUpdateCurrentDevice(
          targetWorkspaceUid,
          myUid,
          workspaceMemberIdsRef.current
        ).catch(() => {});
      }
    };
    const heartbeatTimer = window.setInterval(refreshHeartbeat, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refreshHeartbeat);

    return () => {
      cancelled = true;
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', refreshHeartbeat);
      if (unsubWorkspace) unsubWorkspace();
    };
  }, [cloudUser, linkedWorkspaceOwnerId, syncRetryNonce, showToast, handleCloudWriteError]);

  const requestConfirm = (dialog: Omit<ConfirmDialogState, 'open'>) => {
    setConfirmDialog({ ...dialog, open: true });
  };

  // --- Device Management & QR Pairing Handlers ---
  const handleRenameDevice = async (deviceId: string, newName: string) => {
    if (!activeWorkspaceUid) return;
    await fsRenameDevice(activeWorkspaceUid, deviceId, newName);
  };

  const handleRemoveDevice = async (deviceId: string, memberUid?: string) => {
    if (!activeWorkspaceUid) return;
    await fsRemoveDevice(activeWorkspaceUid, deviceId, memberUid);
  };

  const handleOpenQrPairModal = (tab: QrPairModalTab) => {
    setPendingPairingId(null);
    setQrModalTab(tab);
    setQrModalOpen(true);
  };

  const handleRequireSignInForPairing = (pairingId: string | null, resumeTab: QrPairModalTab) => {
    resumeQrAfterAuthRef.current = { pairingId, tab: resumeTab };
    setQrModalOpen(false);
    setIsAuthModalOpen(true);
  };

  const handleWorkspaceLinked = useCallback(
    (ownerUid: string, _workspaceName: string) => {
      if (!cloudUser) return;
      setPendingPairingId(null);
      if (ownerUid !== cloudUser.uid) {
        checkedPointerUidRef.current = cloudUser.uid;
        void ensureCloudWorkspaceInitialized(cloudUser.uid, dataRef.current)
          .then(() => fsSaveLinkedWorkspacePointer(cloudUser.uid, ownerUid))
          .catch(() => {});
        setLinkedWorkspaceOwnerId(ownerUid);
      } else {
        setSyncRetryNonce((n) => n + 1);
      }
      showToast(getT(dataRef.current.settings.language).qrSync.linkedSuccessTitle, 'success');
    },
    [cloudUser, showToast]
  );

  const handleLeaveSharedWorkspace = async () => {
    if (!cloudUser || !activeWorkspaceUid || !isSharedWorkspace) return;
    await fsLeaveSharedWorkspace(activeWorkspaceUid, cloudUser.uid);
    checkedPointerUidRef.current = cloudUser.uid;
    setLinkedWorkspaceOwnerId(null);
    setWorkspaceMemberIds([]);
    showToast(t.qrSync.leftSharedWorkspace, 'success');
  };

  // --- Stock Handlers ---
  const handleSaveProduct = (product: Product, isNew: boolean) => {
    const openingMovement: StockMovement | undefined =
      isNew && product.quantity > 0
        ? {
            id: `mov-${Date.now()}`,
            productId: product.id,
            productName: product.name,
            type: 'in',
            quantity: product.quantity,
            reason:
              lang === 'ur'
                ? 'ابتدائی سٹاک'
                : lang === 'roman'
                  ? 'Ibtidai Stock'
                  : 'Opening stock',
            date: product.updatedAt,
          }
        : undefined;

    setData((prev) => {
      const products = isNew
        ? [product, ...prev.products]
        : prev.products.map((p) => (p.id === product.id ? product : p));
      const movements = openingMovement
        ? [openingMovement, ...prev.stockMovements]
        : prev.stockMovements;
      return { ...prev, products, stockMovements: movements };
    });

    if (activeWorkspaceUid) {
      void fsSaveProduct(
        activeWorkspaceUid,
        product,
        isNew,
        openingMovement,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const handleDeleteProduct = (productId: string) => {
    setData((prev) => ({
      ...prev,
      products: prev.products.filter((p) => p.id !== productId),
    }));

    if (activeWorkspaceUid) {
      void fsDeleteProduct(activeWorkspaceUid, productId).catch(handleCloudWriteError);
    }
  };

  const handleAdjustStock = (
    productId: string,
    type: 'in' | 'out',
    quantity: number,
    reason: string
  ) => {
    const target = dataRef.current.products.find((p) => p.id === productId);
    if (!target) return;

    const today = new Date().toISOString().slice(0, 10);
    const nextQty =
      type === 'in' ? target.quantity + quantity : Math.max(0, target.quantity - quantity);
    const movement: StockMovement = {
      id: `mov-${Date.now()}`,
      productId: target.id,
      productName: target.name,
      type,
      quantity,
      reason,
      date: today,
    };

    setData((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === productId ? { ...p, quantity: nextQty, updatedAt: today } : p
      ),
      stockMovements: [movement, ...prev.stockMovements],
    }));

    if (activeWorkspaceUid) {
      void fsAdjustStock(
        activeWorkspaceUid,
        productId,
        nextQty,
        today,
        movement,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  // --- Ledger Handlers ---
  const handleSaveParty = (party: Party, isNew: boolean) => {
    setData((prev) => ({
      ...prev,
      parties: isNew
        ? [party, ...prev.parties]
        : prev.parties.map((p) => (p.id === party.id ? party : p)),
    }));

    if (activeWorkspaceUid) {
      void fsSaveParty(activeWorkspaceUid, party, isNew, workspaceMemberIdsRef.current).catch(
        handleCloudWriteError
      );
    }
  };

  const handleDeleteParty = (partyId: string) => {
    const partyEntries = dataRef.current.ledgerEntries.filter((e) => e.partyId === partyId);
    const entryIds = partyEntries.map((e) => e.id);
    const attachmentIds = partyEntries.flatMap((e) => (e.attachments || []).map((a) => a.id));

    if (attachmentIds.length > 0) {
      void deleteAttachmentsLocal(attachmentIds);
    }

    setData((prev) => ({
      ...prev,
      parties: prev.parties.filter((p) => p.id !== partyId),
      ledgerEntries: prev.ledgerEntries.filter((e) => e.partyId !== partyId),
    }));

    if (activeWorkspaceUid) {
      void fsDeleteParty(activeWorkspaceUid, partyId, entryIds, attachmentIds).catch(
        handleCloudWriteError
      );
    }
  };

  const handleAddLedgerEntry = (
    entry: LedgerEntry,
    attachmentPayloads: LedgerAttachmentPayload[] = []
  ) => {
    if (attachmentPayloads.length > 0) {
      void saveAttachmentsLocal(attachmentPayloads);
    }

    setData((prev) => ({
      ...prev,
      ledgerEntries: [...prev.ledgerEntries, entry],
    }));

    if (activeWorkspaceUid) {
      void fsAddLedgerEntry(
        activeWorkspaceUid,
        entry,
        attachmentPayloads,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const handleUpdateLedgerEntryAttachments = async (
    entryId: string,
    partyId: string,
    nextMeta: LedgerAttachmentMeta[],
    addedPayloads: LedgerAttachmentPayload[],
    removedIds: string[]
  ) => {
    if (addedPayloads.length > 0) {
      await saveAttachmentsLocal(addedPayloads);
    }
    if (removedIds.length > 0) {
      await deleteAttachmentsLocal(removedIds);
    }

    setData((prev) => ({
      ...prev,
      ledgerEntries: prev.ledgerEntries.map((e) =>
        e.id === entryId
          ? { ...e, attachments: nextMeta.length > 0 ? nextMeta : undefined }
          : e
      ),
    }));

    if (activeWorkspaceUid) {
      try {
        await fsUpdateLedgerEntryAttachments(
          activeWorkspaceUid,
          entryId,
          partyId,
          nextMeta,
          addedPayloads,
          removedIds,
          workspaceMemberIdsRef.current
        );
      } catch (err) {
        handleCloudWriteError(err);
      }
    }
  };

  const handleLoadAttachment = useCallback(
    async (meta: LedgerAttachmentMeta): Promise<LedgerAttachmentPayload | null> => {
      const local = await getAttachmentLocal(meta.id);
      if (local && local.dataUrl) {
        return local;
      }
      if (activeWorkspaceUid) {
        try {
          const remote = await fsGetLedgerAttachment(activeWorkspaceUid, meta.id);
          if (remote && remote.dataUrl) {
            await saveAttachmentLocal(remote);
            return remote;
          }
        } catch (err) {
          handleCloudWriteError(err);
        }
      }
      return null;
    },
    [activeWorkspaceUid, handleCloudWriteError]
  );

  const handleDeleteLedgerEntry = (entryId: string) => {
    const target = dataRef.current.ledgerEntries.find((e) => e.id === entryId);
    const attachmentIds = (target?.attachments || []).map((a) => a.id);

    if (attachmentIds.length > 0) {
      void deleteAttachmentsLocal(attachmentIds);
    }

    setData((prev) => ({
      ...prev,
      ledgerEntries: prev.ledgerEntries.filter((e) => e.id !== entryId),
    }));

    if (activeWorkspaceUid) {
      void fsDeleteLedgerEntry(activeWorkspaceUid, entryId, attachmentIds).catch(
        handleCloudWriteError
      );
    }
  };

  // --- Invoice Handlers (auto-sync Stock + Ledger atomically) ---
  const handleCreateInvoice = (invoice: Invoice) => {
    const nowTs = Date.now();
    const currentProducts = [...dataRef.current.products];
    const productQtyUpdates: Array<{ productId: string; nextQty: number; date: string }> = [];
    const newMovements: StockMovement[] = [];
    const newLedgerEntries: LedgerEntry[] = [];

    for (const item of invoice.items) {
      if (!item.productId) continue;
      const idx = currentProducts.findIndex((p) => p.id === item.productId);
      if (idx === -1) continue;
      const prod = currentProducts[idx];
      const delta = invoice.type === 'sale' ? -item.quantity : item.quantity;
      const nextQty = Math.max(0, Math.round((prod.quantity + delta) * 100) / 100);
      currentProducts[idx] = {
        ...prod,
        quantity: nextQty,
        updatedAt: invoice.date,
      };
      productQtyUpdates.push({ productId: prod.id, nextQty, date: invoice.date });
      newMovements.push({
        id: `mov-${nowTs}-${item.id}`,
        productId: prod.id,
        productName: prod.name,
        type: invoice.type === 'sale' ? 'out' : 'in',
        quantity: item.quantity,
        reason: `${invoice.type === 'sale' ? t.invoices.saleInvoice : t.invoices.purchaseBill} ${invoice.invoiceNumber}`,
        date: invoice.date,
      });
    }

    if (invoice.partyId) {
      if (invoice.type === 'sale') {
        newLedgerEntries.push({
          id: `led-${nowTs}-1`,
          partyId: invoice.partyId,
          type: 'given',
          amount: invoice.grandTotal,
          date: invoice.date,
          method: invoice.paymentMethod,
          note: `${t.invoices.saleInvoice} ${invoice.invoiceNumber}`,
          invoiceId: invoice.id,
        });
        if (invoice.paidAmount > 0) {
          newLedgerEntries.push({
            id: `led-${nowTs}-2`,
            partyId: invoice.partyId,
            type: 'received',
            amount: invoice.paidAmount,
            date: invoice.date,
            method: invoice.paymentMethod,
            note: `${invoice.invoiceNumber} (${t.invoices.paidAmount})`,
            invoiceId: invoice.id,
          });
        }
      } else {
        newLedgerEntries.push({
          id: `led-${nowTs}-1`,
          partyId: invoice.partyId,
          type: 'received',
          amount: invoice.grandTotal,
          date: invoice.date,
          method: invoice.paymentMethod,
          note: `${t.invoices.purchaseBill} ${invoice.invoiceNumber}`,
          invoiceId: invoice.id,
        });
        if (invoice.paidAmount > 0) {
          newLedgerEntries.push({
            id: `led-${nowTs}-2`,
            partyId: invoice.partyId,
            type: 'given',
            amount: invoice.paidAmount,
            date: invoice.date,
            method: invoice.paymentMethod,
            note: `${invoice.invoiceNumber} (${t.invoices.paidAmount})`,
            invoiceId: invoice.id,
          });
        }
      }
    }

    setData((prev) => ({
      ...prev,
      products: currentProducts,
      stockMovements: [...newMovements, ...prev.stockMovements],
      ledgerEntries: [...prev.ledgerEntries, ...newLedgerEntries],
      invoices: [invoice, ...prev.invoices],
    }));

    if (activeWorkspaceUid) {
      void fsCreateInvoiceAtomic(
        activeWorkspaceUid,
        invoice,
        productQtyUpdates,
        newMovements,
        newLedgerEntries,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const handleRecordInvoicePayment = (
    invoiceId: string,
    amount: number,
    method: PaymentMethod,
    attachmentPayloads: LedgerAttachmentPayload[] = []
  ) => {
    const target = dataRef.current.invoices.find((i) => i.id === invoiceId);
    if (!target) return;

    const nextPaid = Math.min(target.grandTotal, target.paidAmount + amount);
    const attachmentMeta: LedgerAttachmentMeta[] = attachmentPayloads.map(
      ({ dataUrl: _, ...meta }) => meta
    );

    if (target.partyId && attachmentPayloads.length > 0) {
      void saveAttachmentsLocal(attachmentPayloads);
    }

    const paymentEntry: LedgerEntry | undefined = target.partyId
      ? {
          id: `led-${Date.now()}`,
          partyId: target.partyId,
          type: target.type === 'sale' ? 'received' : 'given',
          amount,
          date: new Date().toISOString().slice(0, 10),
          method,
          note: `${target.invoiceNumber} — ${t.invoices.receivePayment}`,
          invoiceId: target.id,
          ...(attachmentMeta.length > 0 ? { attachments: attachmentMeta } : {}),
        }
      : undefined;

    setData((prev) => ({
      ...prev,
      invoices: prev.invoices.map((i) =>
        i.id === invoiceId ? { ...i, paidAmount: nextPaid } : i
      ),
      ledgerEntries: paymentEntry
        ? [...prev.ledgerEntries, paymentEntry]
        : prev.ledgerEntries,
    }));

    if (activeWorkspaceUid) {
      void fsRecordInvoicePayment(
        activeWorkspaceUid,
        invoiceId,
        nextPaid,
        paymentEntry,
        paymentEntry ? attachmentPayloads : [],
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const handleDeleteInvoice = (invoiceId: string) => {
    setData((prev) => ({
      ...prev,
      invoices: prev.invoices.filter((i) => i.id !== invoiceId),
    }));

    if (activeWorkspaceUid) {
      void fsDeleteInvoice(activeWorkspaceUid, invoiceId).catch(handleCloudWriteError);
    }
  };

  // --- Settings & Backup Handlers ---
  const handleUpdateSettings = (settings: BusinessSettings) => {
    setData((prev) => ({ ...prev, settings }));
    if (cloudUser && !isSharedWorkspace) {
      void fsSaveSettings(cloudUser.uid, settings).catch(handleCloudWriteError);
    }
  };

  const handleUpdateThreshold = (lowStockThreshold: number) => {
    const nextSettings: BusinessSettings = {
      ...dataRef.current.settings,
      lowStockThreshold: Math.max(1, lowStockThreshold),
    };
    setData((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
    if (cloudUser && !isSharedWorkspace) {
      void fsSaveSettings(cloudUser.uid, nextSettings).catch(handleCloudWriteError);
    }
  };

  const handleRestoreData = (restored: AppData) => {
    setData(restored);
    if (cloudUser && !isSharedWorkspace) {
      void fsReplaceAllWorkspaceData(
        cloudUser.uid,
        restored,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const handleResetAllData = () => {
    const empty = createEmptyData(dataRef.current.settings);
    void clearAllAttachmentsLocal();
    setData(empty);
    if (cloudUser && !isSharedWorkspace) {
      void fsReplaceAllWorkspaceData(
        cloudUser.uid,
        empty,
        workspaceMemberIdsRef.current
      ).catch(handleCloudWriteError);
    }
  };

  const toggleLanguage = useCallback(() => {
    const current = dataRef.current.settings;
    const nextSettings: BusinessSettings = {
      ...current,
      language: getNextLanguage(current.language),
    };
    setData((prev) => ({ ...prev, settings: nextSettings }));
    if (cloudUser && !isSharedWorkspace) {
      void fsSaveSettings(cloudUser.uid, nextSettings).catch(handleCloudWriteError);
    }
  }, [cloudUser, isSharedWorkspace, handleCloudWriteError]);

  // Chromebook & Desktop physical keyboard shortcuts (safe with Urdu & English layouts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.tagName === 'SELECT' ||
          target?.isContentEditable === true);

      if (e.key === 'Escape') {
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        if (confirmDialog?.open) {
          setConfirmDialog(null);
          return;
        }
        if (qrModalOpen) {
          setQrModalOpen(false);
          setPendingPairingId(null);
          return;
        }
        if (isAuthModalOpen) {
          setIsAuthModalOpen(false);
          resumeQrAfterAuthRef.current = null;
          return;
        }
        return;
      }

      if (isEditable) return;

      // '?' opens keyboard shortcuts cheatsheet
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
        return;
      }

      // '/' focuses active view search field
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const searchEl = document.querySelector<HTMLInputElement>('[data-global-search="true"]');
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
          searchEl.select();
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const tabMap: Record<string, NavTab> = {
          Digit1: 'dashboard',
          Digit2: 'stock',
          Digit3: 'ledger',
          Digit4: 'contacts',
          Digit5: 'invoices',
          Digit6: 'backup',
        };
        if (tabMap[e.code]) {
          e.preventDefault();
          setActiveTab(tabMap[e.code]);
          return;
        }
        if (e.code === 'KeyN') {
          e.preventDefault();
          setActiveTab('invoices');
          setOpenCreateInvoiceSignal((n) => n + 1);
          return;
        }
        if (e.code === 'KeyB') {
          e.preventDefault();
          toggleSidebarCollapsed();
          return;
        }
        if (e.code === 'KeyD') {
          e.preventDefault();
          toggleTheme();
          return;
        }
        if (e.code === 'KeyL') {
          e.preventDefault();
          toggleLanguage();
          return;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isShortcutsOpen,
    confirmDialog,
    qrModalOpen,
    isAuthModalOpen,
    toggleSidebarCollapsed,
    toggleTheme,
    toggleLanguage,
  ]);

  const desktopNavItems: {
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
    shortcut: string;
  }[] = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard, shortcut: 'Alt+1' },
    { id: 'stock', label: t.nav.stock, icon: Package, shortcut: 'Alt+2' },
    { id: 'ledger', label: t.nav.ledger, icon: BookOpen, shortcut: 'Alt+3' },
    { id: 'contacts', label: t.nav.contacts, icon: Users, shortcut: 'Alt+4' },
    { id: 'invoices', label: t.nav.invoices, icon: FileText, shortcut: 'Alt+5' },
    { id: 'backup', label: t.nav.backup, icon: Settings, shortcut: 'Alt+6' },
  ];

  // Keep mobile bottom navigation strictly to 5 core tabs
  const mobileNavItems: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'stock', label: t.nav.stock, icon: Package },
    { id: 'ledger', label: t.nav.ledger, icon: BookOpen },
    { id: 'invoices', label: t.nav.invoices, icon: FileText },
    { id: 'backup', label: t.nav.backup, icon: Settings },
  ];

  const activeNavMeta =
    desktopNavItems.find((item) => item.id === activeTab) || desktopNavItems[0];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F7] dark:bg-[#0C110F] text-[#141A17] dark:text-[#EEF3F0] transition-colors">
      <OfflineIndicator lang={lang} />

      <div className="flex-1 flex min-w-0">
        {/* Chromebook & Large-Screen Collapsible Workspace Sidebar (lg+) */}
        <aside
          aria-label="Primary Workspace Navigation"
          className={`no-print hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-white dark:bg-[#111714] border-e border-[#E4E7E4] dark:border-[#222D28] transition-[width] duration-200 z-30 ${
            sidebarCollapsed ? 'w-[76px]' : 'w-[248px]'
          }`}
        >
          {/* Sidebar Brand + Collapse Toggle */}
          <div
            className={`h-[60px] flex items-center border-b border-[#EEF0EE] dark:border-[#1F2925] shrink-0 ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="text-base font-bold tracking-tight text-[#0F6B4A] dark:text-[#34D399] whitespace-nowrap flex items-center gap-2.5 min-w-0 min-h-[40px]"
              >
                <img
                  src="/assets/aistudio/launchericon-192x192_c33b88fd.png"
                  alt={t.appName}
                  className="w-7 h-7 rounded-lg object-cover shrink-0"
                  referrerPolicy="no-referrer"
                />
                <span className="truncate">{t.appName}</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label={
                sidebarCollapsed ? t.largeScreen.expandSidebar : t.largeScreen.collapseSidebar
              }
              title={
                sidebarCollapsed ? t.largeScreen.expandSidebar : t.largeScreen.collapseSidebar
              }
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Sidebar Primary Navigation Links */}
          <nav aria-label="Primary" className="flex-1 overflow-y-auto p-3 space-y-1">
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={`${item.label} (${item.shortcut})`}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-[44px] rounded-xl text-sm font-semibold transition flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2.5 px-3'
                  } ${
                    active
                      ? 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]'
                      : 'text-[#4A5550] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] hover:bg-[#F4F6F4] dark:hover:bg-[#1A2420]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-[19px] h-[19px] shrink-0" strokeWidth={active ? 2.3 : 1.9} />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && (
                    <span
                      dir="ltr"
                      className={`font-num text-[10px] font-medium shrink-0 ${
                        active
                          ? 'text-[#0F6B4A]/70 dark:text-[#34D399]/70'
                          : 'text-[#8C9892] dark:text-[#63756D]'
                      }`}
                    >
                      {item.shortcut}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sidebar Footer Utilities (Shortcuts) */}
          <div className="p-3 border-t border-[#EEF0EE] dark:border-[#1F2925] space-y-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              title={`${t.largeScreen.keyboardShortcuts} (?)`}
              aria-label={t.largeScreen.keyboardShortcuts}
              className={`w-full min-h-[40px] rounded-xl text-xs font-semibold text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition flex items-center ${
                sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Keyboard className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="truncate">{t.largeScreen.keyboardShortcuts}</span>
                )}
              </span>
              {!sidebarCollapsed && (
                <kbd className="font-num text-[10px] px-1.5 py-0.5 rounded bg-[#F2F5F3] dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36]">
                  ?
                </kbd>
              )}
            </button>
          </div>
        </aside>

        {/* Right / Main Application Shell */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Mobile / Tablet Compact App Bar (< lg) */}
          <header className="no-print lg:hidden sticky top-0 z-30 bg-white/95 dark:bg-[#111714]/95 backdrop-blur-md border-b border-[#E4E7E4] dark:border-[#222D28]">
            <div className="px-4 sm:px-6 h-[54px] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="text-lg font-bold tracking-tight text-[#0F6B4A] dark:text-[#34D399] whitespace-nowrap shrink-0 flex items-center gap-2 min-h-[44px]"
              >
                <img
                  src="/assets/aistudio/launchericon-192x192_c33b88fd.png"
                  alt={t.appName}
                  className="w-7 h-7 rounded-lg object-cover shrink-0"
                  referrerPolicy="no-referrer"
                />
                <span>{t.appName}</span>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('contacts')}
                  className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    activeTab === 'contacts'
                      ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white border-[#0F6B4A] dark:border-[#15845C]'
                      : 'border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]'
                  }`}
                  aria-label={t.nav.contacts}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{t.nav.contacts}</span>
                </button>
                {cloudUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsSection('sync');
                      setActiveTab('backup');
                    }}
                    title={
                      cloudUser.displayName || cloudUser.phoneNumber || cloudUser.email || t.nav.backup
                    }
                    className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] inline-flex items-center gap-2 transition shrink-0"
                  >
                    {cloudUser.photoURL ? (
                      <img
                        src={cloudUser.photoURL}
                        alt={cloudUser.displayName || 'Account'}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover shrink-0"
                      />
                    ) : cloudUser.phoneNumber ? (
                      <span className="w-6 h-6 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
                        <Phone className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-bold flex items-center justify-center shrink-0">
                        {(cloudUser.displayName || cloudUser.email || 'U')[0].toUpperCase()}
                      </span>
                    )}
                    <span className="hidden sm:inline text-xs font-semibold max-w-[110px] truncate font-num">
                      {cloudUser.displayName || cloudUser.phoneNumber || cloudUser.email}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(true)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#0F6B4A] dark:border-[#34D399] bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-semibold hover:bg-[#D9ECE4] dark:hover:bg-[#16382B] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                  >
                    <LogIn className="w-4 h-4 shrink-0" />
                    <span>{t.auth.signIn}</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          {/* Chromebook & Large-Screen Contextual Top Header (lg+) */}
          <header className="no-print hidden lg:flex sticky top-0 z-20 h-[60px] bg-white/95 dark:bg-[#111714]/95 backdrop-blur-md border-b border-[#E4E7E4] dark:border-[#222D28] px-6 xl:px-8 items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0] whitespace-nowrap">
                {activeNavMeta.label}
              </span>
              {data.settings.businessName && (
                <>
                  <span aria-hidden="true" className="text-[#C7D0CB] dark:text-[#34443D]">
                    /
                  </span>
                  <span className="text-sm font-medium text-[#5A6660] dark:text-[#97A8A0] truncate">
                    {data.settings.businessName}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {cloudUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsSection('sync');
                    setActiveTab('backup');
                  }}
                  title={
                    cloudUser.displayName || cloudUser.phoneNumber || cloudUser.email || t.nav.backup
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] inline-flex items-center gap-2 transition shrink-0"
                >
                  {cloudUser.photoURL ? (
                    <img
                      src={cloudUser.photoURL}
                      alt={cloudUser.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                  ) : cloudUser.phoneNumber ? (
                    <span className="w-6 h-6 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
                      <Phone className="w-3.5 h-3.5" />
                    </span>
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-bold flex items-center justify-center shrink-0">
                      {(cloudUser.displayName || cloudUser.email || 'U')[0].toUpperCase()}
                    </span>
                  )}
                  <span className="text-xs font-semibold max-w-[150px] truncate font-num">
                    {cloudUser.displayName || cloudUser.phoneNumber || cloudUser.email}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#0F6B4A] dark:border-[#34D399] bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-sm font-semibold hover:bg-[#D9ECE4] dark:hover:bg-[#16382B] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>{t.auth.signIn}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setActiveTab('invoices');
                  setOpenCreateInvoiceSignal((n) => n + 1);
                }}
                title={`${t.dashboard.newInvoice} (Alt+N)`}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{t.dashboard.newInvoice}</span>
              </button>
            </div>
          </header>

          {/* Main Scrollable Content (Expansive width for Chromebooks & Large Monitors) */}
          <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 pt-5 pb-24 lg:pb-10">
        {activeTab === 'dashboard' && (
          <DashboardView
            data={data}
            syncStatus={syncStatus}
            syncedDevicesCount={syncedDevices.length}
            onNavigate={setActiveTab}
            onOpenSyncSettings={() => {
              setSettingsSection('sync');
              setActiveTab('backup');
            }}
            onOpenBackupSettings={() => {
              setSettingsSection('backup');
              setActiveTab('backup');
            }}
            onOpenLowStockView={() => {
              setStockInitialFilter('low');
              setActiveTab('stock');
            }}
            onQuickRestockProduct={(productId) => {
              setRestockProductId(productId);
              setActiveTab('stock');
            }}
            onUpdateThreshold={handleUpdateThreshold}
            onQuickCreateInvoice={() => {
              setActiveTab('invoices');
              setOpenCreateInvoiceSignal((n) => n + 1);
            }}
            onQuickAddProduct={() => {
              setActiveTab('stock');
              setOpenAddProductSignal((n) => n + 1);
            }}
            onQuickAddParty={() => {
              setActiveTab('ledger');
              setOpenAddPartySignal((n) => n + 1);
            }}
            onOpenInvoice={(id) => {
              setPreviewInvoiceId(id);
              setActiveTab('invoices');
            }}
          />
        )}

        {activeTab === 'stock' && (
          <StockView
            data={data}
            openAddSignal={openAddProductSignal}
            initialFilter={stockInitialFilter}
            restockProductId={restockProductId}
            onClearInitialFilter={() => setStockInitialFilter(null)}
            onClearRestockProduct={() => setRestockProductId(null)}
            onUpdateThreshold={handleUpdateThreshold}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onAdjustStock={handleAdjustStock}
            onRequestConfirm={requestConfirm}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'ledger' && (
          <LedgerView
            data={data}
            openAddPartySignal={openAddPartySignal}
            initialPartyId={selectedLedgerPartyId}
            onClearInitialParty={() => setSelectedLedgerPartyId(null)}
            onOpenContacts={() => setActiveTab('contacts')}
            onSaveParty={handleSaveParty}
            onDeleteParty={handleDeleteParty}
            onAddLedgerEntry={handleAddLedgerEntry}
            onUpdateLedgerEntryAttachments={handleUpdateLedgerEntryAttachments}
            onLoadAttachment={handleLoadAttachment}
            onDeleteLedgerEntry={handleDeleteLedgerEntry}
            onRequestConfirm={requestConfirm}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'contacts' && (
          <ContactsView
            data={data}
            onSaveParty={handleSaveParty}
            onDeleteParty={handleDeleteParty}
            onOpenPartyLedger={(partyId) => {
              setSelectedLedgerPartyId(partyId);
              setActiveTab('ledger');
            }}
            onRequestConfirm={requestConfirm}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'invoices' && (
          <InvoicesView
            data={data}
            openCreateSignal={openCreateInvoiceSignal}
            initialPreviewInvoiceId={previewInvoiceId}
            onClearInitialPreview={() => setPreviewInvoiceId(null)}
            onCreateInvoice={handleCreateInvoice}
            onRecordInvoicePayment={handleRecordInvoicePayment}
            onDeleteInvoice={handleDeleteInvoice}
            onRequestConfirm={requestConfirm}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'backup' && (
          <BackupSettingsView
            data={data}
            activeSection={settingsSection}
            onChangeSection={setSettingsSection}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            cloudUser={cloudUser}
            isSharedWorkspace={isSharedWorkspace}
            syncStatus={syncStatus}
            syncedDevices={syncedDevices}
            currentDeviceId={currentDeviceIdRef.current}
            syncError={syncError}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onOpenQrPairModal={handleOpenQrPairModal}
            onLeaveSharedWorkspace={handleLeaveSharedWorkspace}
            onRenameDevice={handleRenameDevice}
            onRemoveDevice={handleRemoveDevice}
            onRetrySync={() => setSyncRetryNonce((n) => n + 1)}
            onUpdateSettings={handleUpdateSettings}
            onRestoreData={handleRestoreData}
            onResetAllData={handleResetAllData}
            onRequestConfirm={requestConfirm}
            onShowToast={showToast}
          />
        )}
          </main>
        </div>
      </div>

      {/* Fixed Android Bottom Tab Bar (Mobile / Tablet Thumb Zone) */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111714]/95 backdrop-blur-md border-t border-[#E4E7E4] dark:border-[#222D28] pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-[60px] max-w-2xl mx-auto">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#0F6B4A] dark:text-[#34D399]'
                    : 'text-[#66736C] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[11px] font-semibold leading-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl text-sm font-semibold shadow-lg max-w-[90vw] text-center border ${
            toast.tone === 'error'
              ? 'bg-[#C23B2B] text-white border-[#A63123]'
              : 'bg-[#141A17] dark:bg-[#EEF3F0] text-white dark:text-[#0C110F] border-transparent dark:border-[#D4DBD7]'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Global Sign-In Modal (Phone Number OTP + Google) */}
      <AuthModal
        open={isAuthModalOpen}
        lang={lang}
        onClose={() => {
          setIsAuthModalOpen(false);
          resumeQrAfterAuthRef.current = null;
        }}
        onAuthenticated={() => {
          showToast(t.auth.signedInSuccess, 'success');
          const pendingResume = resumeQrAfterAuthRef.current;
          if (pendingResume) {
            resumeQrAfterAuthRef.current = null;
            setPendingPairingId(pendingResume.pairingId);
            setQrModalTab(pendingResume.tab);
            setQrModalOpen(true);
          }
        }}
      />

      {/* Multi-Device QR Code Pairing Modal */}
      <DeviceQrPairModal
        open={qrModalOpen}
        initialTab={qrModalTab}
        pendingPairingId={pendingPairingId}
        lang={lang}
        cloudUser={cloudUser}
        businessName={data.settings.businessName}
        isSharedWorkspace={isSharedWorkspace}
        onClose={() => {
          setQrModalOpen(false);
          setPendingPairingId(null);
        }}
        onRequireSignInForPairing={handleRequireSignInForPairing}
        onWorkspaceLinked={handleWorkspaceLinked}
        onDeviceApproved={(nextMemberIds) => setWorkspaceMemberIds(nextMemberIds)}
        onShowToast={showToast}
      />

      {/* Chromebook & Desktop Keyboard Shortcuts Guide */}
      <KeyboardShortcutsModal
        open={isShortcutsOpen}
        lang={lang}
        onClose={() => setIsShortcutsOpen(false)}
      />

      {/* Global Confirmation Dialog */}
      <ConfirmModal
        dialog={confirmDialog}
        defaultCancelLabel={t.common.cancel}
        onClose={() => setConfirmDialog(null)}
      />
    </div>
  );
}
