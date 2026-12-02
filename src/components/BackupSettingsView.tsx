import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  CloudDownload,
  RefreshCw,
  Trash2,
  LogOut,
  Download,
  Upload,
  Store,
  Smartphone,
  Monitor,
  Tablet,
  Laptop,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  CloudOff,
  Pencil,
  Check,
  X,
  Sun,
  Moon,
  Phone,
  QrCode,
  ScanLine,
  Unlink,
  Languages,
  Palette,
  Keyboard,
} from 'lucide-react';
import {
  AppData,
  BusinessSettings,
  ConfirmDialogState,
  DriveBackupFile,
  Language,
  SyncedDevice,
  SyncStatus,
} from '../types';
import {
  clearAccessToken,
  connectGoogleForCurrentUser,
  getAccessToken,
  googleSignIn,
  isPhoneOnlyUser,
  logout,
  mapAuthErrorMessage,
} from '../services/googleAuth';
import {
  deleteDriveBackup,
  downloadDriveBackup,
  DriveAuthExpiredError,
  findLatestFile,
  listDriveBackups,
  uploadNewDriveBackup,
  upsertLatestDriveBackup,
} from '../services/googleDriveBackup';
import { getLowStockThreshold, validateAppData } from '../data/seedData';
import { formatDateTimeDisplay, getT, LANGUAGE_LABELS } from '../i18n';
import { exportStockInventoryCSV } from '../services/stockExport';
import { ThemeMode, useTheme } from '../context/ThemeContext';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { QrPairModalTab } from './DeviceQrPairModal';

export type SettingsSection = 'general' | 'sync' | 'backup' | 'business';

interface BackupSettingsViewProps {
  data: AppData;
  activeSection: SettingsSection;
  onChangeSection: (section: SettingsSection) => void;
  onOpenShortcuts: () => void;
  cloudUser: User | null;
  isSharedWorkspace: boolean;
  syncStatus: SyncStatus;
  syncedDevices: SyncedDevice[];
  currentDeviceId: string;
  syncError: string | null;
  onOpenAuthModal: () => void;
  onOpenQrPairModal: (tab: QrPairModalTab) => void;
  onLeaveSharedWorkspace: () => Promise<void>;
  onRenameDevice: (deviceId: string, newName: string) => Promise<void>;
  onRemoveDevice: (deviceId: string, memberUid?: string) => Promise<void>;
  onRetrySync: () => void;
  onUpdateSettings: (settings: BusinessSettings) => void;
  onRestoreData: (restored: AppData) => void;
  onResetAllData: () => void;
  onRequestConfirm: (dialog: Omit<ConfirmDialogState, 'open'>) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

function DevicePlatformIcon({ platform }: { platform: string }) {
  const lower = platform.toLowerCase();
  if (lower.includes('chromeos') || lower.includes('chromebook')) {
    return <Laptop className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
  }
  if (lower.includes('ipad') || lower.includes('tablet')) {
    return <Tablet className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
  }
  if (lower.includes('windows') || lower.includes('mac') || lower.includes('linux')) {
    return <Monitor className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
  }
  return <Smartphone className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
}

export const BackupSettingsView: React.FC<BackupSettingsViewProps> = ({
  data,
  activeSection,
  onChangeSection,
  onOpenShortcuts,
  cloudUser,
  isSharedWorkspace,
  syncStatus,
  syncedDevices,
  currentDeviceId,
  syncError,
  onOpenAuthModal,
  onOpenQrPairModal,
  onLeaveSharedWorkspace,
  onRenameDevice,
  onRemoveDevice,
  onRetrySync,
  onUpdateSettings,
  onRestoreData,
  onResetAllData,
  onRequestConfirm,
  onShowToast,
}) => {
  const lang = data.settings.language;
  const t = getT(lang);
  const { theme, setTheme } = useTheme();

  // Google Drive in-memory OAuth state
  const [hasDriveToken, setHasDriveToken] = useState<boolean>(() => Boolean(getAccessToken()));
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Device inline rename state
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [editingDeviceName, setEditingDeviceName] = useState('');
  const [isSavingDeviceName, setIsSavingDeviceName] = useState(false);

  // Business settings form state
  const [businessName, setBusinessName] = useState(data.settings.businessName);
  const [ownerName, setOwnerName] = useState(data.settings.ownerName);
  const [phone, setPhone] = useState(data.settings.phone);
  const [address, setAddress] = useState(data.settings.address);
  const [currency, setCurrency] = useState(data.settings.currency);
  const [defaultTaxPercent, setDefaultTaxPercent] = useState(
    String(data.settings.defaultTaxPercent || 0)
  );
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(getLowStockThreshold(data.settings))
  );
  const [selectedLang, setSelectedLang] = useState<Language>(data.settings.language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBusinessName(data.settings.businessName);
    setOwnerName(data.settings.ownerName);
    setPhone(data.settings.phone);
    setAddress(data.settings.address);
    setCurrency(data.settings.currency);
    setDefaultTaxPercent(String(data.settings.defaultTaxPercent || 0));
    setLowStockThreshold(String(getLowStockThreshold(data.settings)));
    setSelectedLang(data.settings.language);
  }, [data.settings]);

  const fetchBackupsList = async (tokenOverride?: string) => {
    const token = tokenOverride || getAccessToken();
    if (!token) {
      setHasDriveToken(false);
      return;
    }
    setHasDriveToken(true);
    setIsLoadingFiles(true);
    setDriveError(null);
    try {
      const files = await listDriveBackups(token);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearAccessToken();
        setHasDriveToken(false);
      }
      setDriveError(err instanceof Error ? err.message : 'Failed to load backups');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (!cloudUser) {
      setHasDriveToken(false);
      setDriveFiles([]);
      return;
    }
    const token = getAccessToken();
    if (token) {
      setHasDriveToken(true);
      void fetchBackupsList(token);
    } else {
      setHasDriveToken(false);
      setDriveFiles([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.uid]);

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setDriveError(null);
    try {
      const result = cloudUser ? await connectGoogleForCurrentUser() : await googleSignIn();
      if (result) {
        setHasDriveToken(true);
        await fetchBackupsList(result.accessToken);
      }
    } catch (err) {
      const msg = mapAuthErrorMessage(err, lang);
      setDriveError(msg);
      onShowToast(msg, 'error');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setHasDriveToken(false);
    setDriveFiles([]);
  };

  const startRenameDevice = (device: SyncedDevice) => {
    setEditingDeviceId(device.id);
    setEditingDeviceName(device.deviceName);
  };

  const commitRenameDevice = async (deviceId: string) => {
    const trimmed = editingDeviceName.trim();
    if (!trimmed) {
      setEditingDeviceId(null);
      return;
    }
    setIsSavingDeviceName(true);
    try {
      await onRenameDevice(deviceId, trimmed);
      setEditingDeviceId(null);
      onShowToast(t.sync.deviceRenamed, 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to rename device', 'error');
    } finally {
      setIsSavingDeviceName(false);
    }
  };

  const requestRemoveDevice = (device: SyncedDevice) => {
    onRequestConfirm({
      title: t.sync.removeDeviceTitle,
      message: `${t.sync.removeDeviceMsg}\n(${device.deviceName})`,
      confirmLabel: t.sync.removeDevice,
      variant: 'danger',
      onConfirm: async () => {
        try {
          await onRemoveDevice(device.id, device.memberUid);
          onShowToast(t.sync.deviceRemoved, 'success');
        } catch (err) {
          onShowToast(err instanceof Error ? err.message : 'Failed to remove device', 'error');
        }
      },
    });
  };

  const requestLeaveSharedWorkspace = () => {
    onRequestConfirm({
      title: t.qrSync.leaveWorkspaceConfirmTitle,
      message: t.qrSync.leaveWorkspaceConfirmMsg,
      confirmLabel: t.qrSync.leaveSharedWorkspace,
      variant: 'danger',
      onConfirm: async () => {
        try {
          await onLeaveSharedWorkspace();
        } catch (err) {
          onShowToast(err instanceof Error ? err.message : 'Failed to disconnect', 'error');
        }
      },
    });
  };

  const requestUploadNewBackup = () => {
    const token = getAccessToken();
    if (!token) {
      setHasDriveToken(false);
      onShowToast(t.backup.authRequired, 'error');
      return;
    }

    onRequestConfirm({
      title: t.backup.confirmUploadTitle,
      message: `${t.backup.confirmUploadMsg} (${data.products.length} ${t.nav.stock}, ${data.parties.length} ${t.nav.ledger}, ${data.invoices.length} ${t.nav.invoices})`,
      confirmLabel: t.common.confirm,
      variant: 'primary',
      onConfirm: async () => {
        setIsUploading(true);
        setDriveError(null);
        try {
          const updatedAt = new Date().toISOString();
          const snapshot: AppData = {
            ...data,
            exportedAt: updatedAt,
            settings: { ...data.settings, lastCloudBackupAt: updatedAt },
          };
          await uploadNewDriveBackup(token, snapshot);
          onUpdateSettings({ ...data.settings, lastCloudBackupAt: updatedAt });
          await fetchBackupsList(token);
          onShowToast(t.backup.backupSuccess, 'success');
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            clearAccessToken();
            setHasDriveToken(false);
          }
          const msg = err instanceof Error ? err.message : 'Backup upload failed';
          setDriveError(msg);
          onShowToast(msg, 'error');
        } finally {
          setIsUploading(false);
        }
      },
    });
  };

  const requestOverwriteLatestBackup = () => {
    const token = getAccessToken();
    if (!token) {
      setHasDriveToken(false);
      onShowToast(t.backup.authRequired, 'error');
      return;
    }
    const existingLatest = findLatestFile(driveFiles);
    onRequestConfirm({
      title: existingLatest ? t.backup.confirmOverwriteTitle : t.backup.confirmUploadTitle,
      message: existingLatest
        ? `${t.backup.confirmOverwriteMsg} (${existingLatest.name})`
        : t.backup.confirmUploadMsg,
      confirmLabel: t.common.confirm,
      variant: 'primary',
      onConfirm: async () => {
        setIsUploading(true);
        setDriveError(null);
        try {
          const updatedAt = new Date().toISOString();
          const snapshot: AppData = {
            ...data,
            exportedAt: updatedAt,
            settings: { ...data.settings, lastCloudBackupAt: updatedAt },
          };
          await upsertLatestDriveBackup(token, snapshot, existingLatest?.id);
          onUpdateSettings({ ...data.settings, lastCloudBackupAt: updatedAt });
          await fetchBackupsList(token);
          onShowToast(t.backup.backupSuccess, 'success');
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            clearAccessToken();
            setHasDriveToken(false);
          }
          const msg = err instanceof Error ? err.message : 'Backup update failed';
          setDriveError(msg);
          onShowToast(msg, 'error');
        } finally {
          setIsUploading(false);
        }
      },
    });
  };

  const requestRestoreBackup = (file: DriveBackupFile) => {
    const token = getAccessToken();
    if (!token) {
      setHasDriveToken(false);
      onShowToast(t.backup.authRequired, 'error');
      return;
    }
    onRequestConfirm({
      title: t.backup.confirmRestoreTitle,
      message: `${t.backup.confirmRestoreMsg}\n(${file.name})`,
      confirmLabel: t.backup.restore,
      variant: 'danger',
      onConfirm: async () => {
        setIsRestoring(true);
        setDriveError(null);
        try {
          const downloaded = await downloadDriveBackup(token, file.id);
          if (!validateAppData(downloaded)) {
            throw new Error(
              lang === 'ur'
                ? 'بیک اپ فائل درست فارمیٹ میں نہیں ہے۔'
                : lang === 'roman'
                  ? 'Backup file durust format mein nahi hai.'
                  : 'Invalid backup file format.'
            );
          }
          onRestoreData(downloaded);
          onShowToast(t.backup.restoreSuccess, 'success');
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            clearAccessToken();
            setHasDriveToken(false);
          }
          const msg = err instanceof Error ? err.message : 'Restore failed';
          setDriveError(msg);
          onShowToast(msg, 'error');
        } finally {
          setIsRestoring(false);
        }
      },
    });
  };

  const requestDeleteDriveFile = (file: DriveBackupFile) => {
    const token = getAccessToken();
    if (!token) {
      setHasDriveToken(false);
      onShowToast(t.backup.authRequired, 'error');
      return;
    }
    onRequestConfirm({
      title: t.backup.confirmDeleteDriveTitle,
      message: `${t.backup.confirmDeleteDriveMsg}\n(${file.name})`,
      confirmLabel: t.common.delete,
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDriveBackup(token, file.id);
          setDriveFiles((prev) => prev.filter((f) => f.id !== file.id));
          onShowToast(t.backup.deleteSuccess, 'success');
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            clearAccessToken();
            setHasDriveToken(false);
          }
          const msg = err instanceof Error ? err.message : 'Delete failed';
          setDriveError(msg);
          onShowToast(msg, 'error');
        }
      },
    });
  };

  const handleExportLocalJson = () => {
    const blob = new Blob(
      [JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `karobar-khata-local-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportLocalJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!validateAppData(parsed)) {
          onShowToast(
            lang === 'ur'
              ? 'غلط بیک اپ فائل ہے۔'
              : lang === 'roman'
                ? 'Ghalat backup file hai.'
                : 'Invalid backup file.',
            'error'
          );
          return;
        }
        onRequestConfirm({
          title: t.backup.confirmRestoreTitle,
          message: `${t.backup.confirmRestoreMsg} (${file.name})`,
          confirmLabel: t.backup.restore,
          variant: 'danger',
          onConfirm: () => {
            onRestoreData(parsed);
            onShowToast(t.backup.restoreSuccess, 'success');
          },
        });
      } catch {
        onShowToast(
          lang === 'ur'
            ? 'فائل پڑھی نہیں جا سکی۔'
            : lang === 'roman'
              ? 'File parhi nahi ja saki.'
              : 'Could not read JSON file.',
          'error'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveBusinessSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      ...data.settings,
      businessName: businessName.trim() || data.settings.businessName,
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      currency: currency.trim() || 'Rs.',
      defaultTaxPercent: Math.max(0, parseFloat(defaultTaxPercent) || 0),
      lowStockThreshold: Math.max(1, parseInt(lowStockThreshold, 10) || 10),
      language: selectedLang,
    });
    onShowToast(t.backup.settingsSaved, 'success');
  };

  const formatFileSize = (sizeStr?: string) => {
    const bytes = Number(sizeStr || 0);
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const themeLabel =
    theme === 'dark' ? t.theme.dark : theme === 'light' ? t.theme.light : t.theme.system;

  const syncSummary = cloudUser
    ? `${syncStatus === 'synced' ? t.sync.statusSynced : syncStatus === 'offline' ? t.sync.statusOffline : t.sync.statusConnecting}${
        syncedDevices.length > 0
          ? ` · ${syncedDevices.length} ${syncedDevices.length === 1 ? t.sync.deviceSingular : t.sync.devicesLabel}`
          : ''
      }`
    : t.sync.statusLocal;

  const backupSummary = data.settings.lastCloudBackupAt
    ? formatDateTimeDisplay(data.settings.lastCloudBackupAt, lang)
    : t.dashboard.neverBackedUp;

  const settingsTabs: {
    id: SettingsSection;
    label: string;
    summary: string;
    icon: typeof Palette;
  }[] = [
    {
      id: 'general',
      label: t.settings.tabGeneral,
      summary: `${LANGUAGE_LABELS[lang]} · ${themeLabel}`,
      icon: Palette,
    },
    {
      id: 'sync',
      label: t.settings.tabMultiDevice,
      summary: syncSummary,
      icon: Smartphone,
    },
    {
      id: 'backup',
      label: t.settings.tabBackup,
      summary: backupSummary,
      icon: CloudUpload,
    },
    {
      id: 'business',
      label: t.settings.tabBusiness,
      summary: data.settings.businessName || t.backup.businessSettings,
      icon: Store,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Settings Header */}
      <div>
        <h1 className="text-2xl font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.backup.title}</h1>
        <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1">{t.settings.subtitle}</p>
      </div>

      {/* Mobile / Tablet Horizontal Category Switcher (< lg) */}
      <div
        role="tablist"
        aria-label={t.backup.title}
        className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
      >
        {settingsTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeSection(tab.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition ${
                active
                  ? 'bg-[#0F6B4A] dark:bg-[#15845C] text-white border-[#0F6B4A] dark:border-[#15845C]'
                  : 'bg-white dark:bg-[#141B18] text-[#4A5550] dark:text-[#B6C4BD] border-[#E4E7E4] dark:border-[#25312C] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Responsive Settings Layout: Left Category Rail (lg+) + Right Active Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Desktop Vertical Settings Navigation Rail */}
        <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-[80px]">
          <nav
            role="tablist"
            aria-label={t.backup.title}
            className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-2 space-y-1"
          >
            {settingsTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeSection(tab.id)}
                  className={`w-full text-start p-3 rounded-xl transition flex items-start gap-3 ${
                    active
                      ? 'bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399]'
                      : 'text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F4F6F4] dark:hover:bg-[#1A2420]'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      active
                        ? 'text-[#0F6B4A] dark:text-[#34D399]'
                        : 'text-[#66736C] dark:text-[#8A9B93]'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-sm font-bold truncate ${
                        active
                          ? 'text-[#0F6B4A] dark:text-[#34D399]'
                          : 'text-[#141A17] dark:text-[#EEF3F0]'
                      }`}
                    >
                      {tab.label}
                    </span>
                    <span className="block text-xs text-[#5A6660] dark:text-[#97A8A0] truncate mt-0.5">
                      {tab.summary}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Settings Content Panel */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-5">
          {/* SECTION 1: Language, Appearance, App Install & Shortcuts */}
          {activeSection === 'general' && (
            <>
              {/* Language Selection */}
              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.backup.language}
                    </h2>
                    <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1">
                      {t.settings.languageDesc}
                    </p>
                  </div>
                  <Languages className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0 mt-0.5" />
                </div>

                <div
                  role="radiogroup"
                  aria-label={t.backup.language}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  {(
                    [
                      { id: 'ur' as Language, label: 'اردو', meta: t.settings.urduMeta },
                      { id: 'roman' as Language, label: 'Roman Urdu', meta: t.settings.romanMeta },
                      { id: 'en' as Language, label: 'English', meta: t.settings.englishMeta },
                    ] as const
                  ).map((option) => {
                    const active = selectedLang === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setSelectedLang(option.id);
                          onUpdateSettings({ ...data.settings, language: option.id });
                        }}
                        className={`min-h-[68px] p-4 rounded-xl border text-start flex items-center justify-between gap-3 transition ${
                          active
                            ? 'bg-[#ECF5F1] dark:bg-[#102920] border-[#0F6B4A] dark:border-[#34D399] text-[#0F6B4A] dark:text-[#34D399]'
                            : 'bg-white dark:bg-[#18211D] border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F7F9F8] dark:hover:bg-[#1E2924]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{option.label}</p>
                          <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5 truncate">
                            {option.meta}
                          </p>
                        </div>
                        {active && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Appearance / Theme Selection */}
              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.theme.label}
                    </h2>
                    <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1">
                      {t.settings.appearanceDesc}
                    </p>
                  </div>
                  <Palette className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0 mt-0.5" />
                </div>

                <div
                  role="radiogroup"
                  aria-label={t.theme.label}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  {(
                    [
                      { id: 'light' as ThemeMode, label: t.theme.light, Icon: Sun },
                      { id: 'dark' as ThemeMode, label: t.theme.dark, Icon: Moon },
                      { id: 'system' as ThemeMode, label: t.theme.system, Icon: Monitor },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setTheme(id)}
                        className={`min-h-[60px] p-4 rounded-xl border flex items-center justify-between gap-3 transition ${
                          active
                            ? 'bg-[#ECF5F1] dark:bg-[#102920] border-[#0F6B4A] dark:border-[#34D399] text-[#0F6B4A] dark:text-[#34D399]'
                            : 'bg-white dark:bg-[#18211D] border-[#D4DBD7] dark:border-[#2E3C36] text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F7F9F8] dark:hover:bg-[#1E2924]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="text-sm font-bold truncate">{label}</span>
                        </span>
                        {active && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Keyboard Shortcuts */}
              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399]" />
                    <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.largeScreen.keyboardShortcuts}
                    </h2>
                  </div>
                  <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1.5 leading-relaxed">
                    {t.settings.shortcutsDesc}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition"
                >
                  <Keyboard className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399]" />
                  <span>{t.settings.viewShortcutsBtn}</span>
                </button>
              </section>
            </>
          )}

          {/* SECTION 2: Multi-Device Support & QR Sync */}
          {activeSection === 'sync' && (
            <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                    {t.sync.cardTitle}
                  </h2>
                  <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1 leading-relaxed">
                    {t.sync.cardDesc}
                  </p>
                </div>
                <Smartphone className="w-6 h-6 text-[#0F6B4A] dark:text-[#34D399] shrink-0 mt-0.5" />
              </div>

              {syncError && (
                <div className="p-3.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] border border-[#F4C7C3] dark:border-[#5C2629] text-[#C23B2B] dark:text-[#F87171] text-xs font-medium flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{syncError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onRetrySync}
                    className="text-xs font-bold underline shrink-0"
                  >
                    {t.sync.retrySync}
                  </button>
                </div>
              )}

              {!cloudUser ? (
                <div className="pt-1 space-y-3">
                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
                    <button
                      type="button"
                      onClick={onOpenAuthModal}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center justify-center gap-2 transition whitespace-nowrap"
                    >
                      <Phone className="w-4 h-4 shrink-0" />
                      <span>{t.auth.continueWithPhone}</span>
                    </button>
                    <GoogleSignInButton
                      onClick={handleGoogleSignIn}
                      disabled={isLoggingIn}
                      label={isLoggingIn ? t.common.loading : t.backup.signInWithGoogle}
                      className="w-full sm:w-auto"
                    />
                    <button
                      type="button"
                      onClick={() => onOpenQrPairModal('scan')}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] inline-flex items-center justify-center gap-2 transition whitespace-nowrap"
                    >
                      <ScanLine className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                      <span>{t.qrSync.scanQrBtn}</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">{t.sync.statusLocal}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Connected Account & Sync Status Row */}
                  <div className="flex items-center justify-between gap-3 py-3 border-y border-[#EEF0EE] dark:border-[#1F2925]">
                    <div className="flex items-center gap-3 min-w-0">
                      {cloudUser.photoURL ? (
                        <img
                          src={cloudUser.photoURL}
                          alt={cloudUser.displayName || 'Account avatar'}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-[#E4E7E4] dark:border-[#25312C] shrink-0"
                        />
                      ) : cloudUser.phoneNumber ? (
                        <div className="w-10 h-10 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
                          <Phone className="w-5 h-5" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] font-bold flex items-center justify-center shrink-0">
                          {(cloudUser.displayName || cloudUser.email || 'U')[0].toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold flex items-center gap-1.5 flex-wrap">
                          {syncStatus === 'synced' ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0D7A52] dark:text-[#34D399] shrink-0" />
                              <span className="text-[#0D7A52] dark:text-[#34D399]">
                                {t.sync.statusSynced}
                              </span>
                            </>
                          ) : syncStatus === 'connecting' ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399] animate-spin shrink-0" />
                              <span className="text-[#0F6B4A] dark:text-[#34D399]">
                                {t.sync.statusConnecting}
                              </span>
                            </>
                          ) : syncStatus === 'offline' ? (
                            <>
                              <CloudOff className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                              <span className="text-[#B45309] dark:text-[#FBBF24]">
                                {t.sync.statusOffline}
                              </span>
                            </>
                          ) : (
                            <>
                              <AlertCircle className="w-3.5 h-3.5 text-[#C23B2B] dark:text-[#F87171] shrink-0" />
                              <span className="text-[#C23B2B] dark:text-[#F87171]">
                                {t.sync.statusError}
                              </span>
                            </>
                          )}
                          {syncedDevices.length > 0 && (
                            <span className="text-[#5A6660] dark:text-[#97A8A0] font-num">
                              · {syncedDevices.length}{' '}
                              {syncedDevices.length === 1
                                ? t.sync.deviceSingular
                                : t.sync.devicesLabel}
                            </span>
                          )}
                        </p>
                        <p className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0] truncate font-num">
                          {cloudUser.displayName || cloudUser.phoneNumber || cloudUser.email}
                        </p>
                        {(cloudUser.email || cloudUser.phoneNumber) && (
                          <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] truncate">
                            {cloudUser.email
                              ? cloudUser.phoneNumber
                                ? `${cloudUser.email} · ${cloudUser.phoneNumber}`
                                : cloudUser.email
                              : t.auth.phoneAccountLabel}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleLogout}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] flex items-center gap-1.5 shrink-0 transition"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t.backup.signOut}</span>
                    </button>
                  </div>

                  {/* Shared Workspace Banner */}
                  {isSharedWorkspace && (
                    <div className="p-3.5 rounded-xl bg-[#F4FAF7] dark:bg-[#102920] border border-[#CBE4D8] dark:border-[#1E4B3A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F6B4A] dark:text-[#34D399]">
                          {t.qrSync.sharedWorkspaceTitle} · {data.settings.businessName}
                        </p>
                        <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] mt-0.5 leading-relaxed">
                          {t.qrSync.sharedWorkspaceDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={requestLeaveSharedWorkspace}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5B4AF] dark:border-[#6B2D30] bg-white dark:bg-[#1B2420] text-[#C23B2B] dark:text-[#F87171] text-xs font-semibold hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap transition"
                      >
                        <Unlink className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.qrSync.leaveSharedWorkspace}</span>
                      </button>
                    </div>
                  )}

                  {/* QR Multi-Device Pairing Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {!isSharedWorkspace && (
                      <button
                        type="button"
                        onClick={() => onOpenQrPairModal('show')}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] flex items-center justify-center gap-2 transition whitespace-nowrap"
                      >
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>{t.qrSync.linkWithQrBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenQrPairModal('scan')}
                      className={`${isSharedWorkspace ? 'sm:col-span-2' : ''} min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] flex items-center justify-center gap-2 transition whitespace-nowrap`}
                    >
                      <ScanLine className="w-4 h-4 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
                      <span>{t.qrSync.scanQrBtn}</span>
                    </button>
                  </div>

                  {/* Connected Devices List */}
                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <h3 className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0]">
                        {t.sync.connectedDevicesTitle}
                      </h3>
                      <span className="text-xs font-num text-[#5A6660] dark:text-[#97A8A0]">
                        {syncedDevices.length}{' '}
                        {syncedDevices.length === 1 ? t.sync.deviceSingular : t.sync.devicesLabel}
                      </span>
                    </div>

                    {syncedDevices.length === 0 ? (
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] py-4 text-center border border-dashed border-[#D4DBD7] dark:border-[#2E3C36] rounded-xl">
                        {t.common.loading}
                      </p>
                    ) : (
                      <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925] border border-[#E4E7E4] dark:border-[#25312C] rounded-xl overflow-hidden">
                        {syncedDevices.map((device) => {
                          const isCurrent = device.id === currentDeviceId;
                          const isEditing = editingDeviceId === device.id;

                          return (
                            <div
                              key={device.id}
                              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-[#18211D]"
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <div className="w-9 h-9 rounded-xl bg-[#F2F6F4] dark:bg-[#102920] flex items-center justify-center shrink-0 mt-0.5">
                                  <DevicePlatformIcon platform={device.platform} />
                                </div>

                                <div className="min-w-0 flex-1">
                                  {isEditing ? (
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        value={editingDeviceName}
                                        onChange={(e) => setEditingDeviceName(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            void commitRenameDevice(device.id);
                                          } else if (e.key === 'Escape') {
                                            setEditingDeviceId(null);
                                          }
                                        }}
                                        placeholder={t.sync.deviceNamePlaceholder}
                                        maxLength={80}
                                        autoFocus
                                        className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1B2420] border border-[#0F6B4A] dark:border-[#34D399] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={isSavingDeviceName}
                                        onClick={() => void commitRenameDevice(device.id)}
                                        className="min-h-[38px] min-w-[38px] rounded-lg bg-[#0F6B4A] dark:bg-[#15845C] text-white flex items-center justify-center hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 transition"
                                        aria-label={t.common.save}
                                      >
                                        <Check className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingDeviceId(null)}
                                        className="min-h-[38px] min-w-[38px] rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] text-[#4A5550] dark:text-[#B6C4BD] flex items-center justify-center hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
                                        aria-label={t.common.cancel}
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <p className="text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] flex items-center gap-1.5 flex-wrap">
                                        <span className="truncate">{device.deviceName}</span>
                                        {isCurrent && (
                                          <span className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399]">
                                            ({t.sync.thisDevice})
                                          </span>
                                        )}
                                        {device.memberUid && (
                                          <span className="text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">
                                            · {t.qrSync.companionBadge}
                                          </span>
                                        )}
                                      </p>
                                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                                        {device.platform}
                                        {' · '}
                                        {t.sync.lastActive}:{' '}
                                        <span className="font-num">
                                          {formatDateTimeDisplay(device.lastSeenAt, lang)}
                                        </span>
                                      </p>
                                    </>
                                  )}
                                </div>
                              </div>

                              {!isEditing && (
                                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                                  <button
                                    type="button"
                                    onClick={() => startRenameDevice(device)}
                                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#D4DBD7] dark:border-[#2E3C36] text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center gap-1 transition"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>{t.sync.renameDevice}</span>
                                  </button>
                                  {!isCurrent && !isSharedWorkspace && (
                                    <button
                                      type="button"
                                      onClick={() => requestRemoveDevice(device)}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#C23B2B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                                      aria-label={t.sync.removeDevice}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* SECTION 3: Google Drive Cloud Backup & Local Offline Backup */}
          {activeSection === 'backup' && (
            <>
              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.backup.googleCardTitle}
                    </h2>
                    <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1 leading-relaxed">
                      {t.backup.googleCardDesc}
                    </p>
                  </div>
                  <CloudUpload className="w-6 h-6 text-[#0F6B4A] dark:text-[#34D399] shrink-0 mt-0.5" />
                </div>

                {driveError && (
                  <div className="p-3.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] border border-[#F4C7C3] dark:border-[#5C2629] text-[#C23B2B] dark:text-[#F87171] text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{driveError}</span>
                  </div>
                )}

                {!hasDriveToken ? (
                  <div className="pt-1 space-y-3">
                    {cloudUser && (
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] leading-relaxed">
                        {isPhoneOnlyUser(cloudUser)
                          ? t.auth.linkGoogleHint
                          : t.sync.reconnectDriveHint}
                      </p>
                    )}
                    <GoogleSignInButton
                      onClick={handleGoogleSignIn}
                      disabled={isLoggingIn}
                      label={
                        isLoggingIn
                          ? t.common.loading
                          : cloudUser
                            ? isPhoneOnlyUser(cloudUser)
                              ? t.auth.linkGoogleBtn
                              : t.sync.reconnectDriveBtn
                            : t.backup.signInWithGoogle
                      }
                      className="w-full sm:w-auto"
                    />
                    {data.settings.lastCloudBackupAt && (
                      <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">
                        {t.dashboard.lastBackup}:{' '}
                        <span className="font-medium text-[#141A17] dark:text-[#EEF3F0]">
                          {formatDateTimeDisplay(data.settings.lastCloudBackupAt, lang)}
                        </span>
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={isUploading || isRestoring}
                        onClick={requestUploadNewBackup}
                        className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                      >
                        <CloudUpload className="w-4 h-4 shrink-0" />
                        <span>{isUploading ? t.backup.uploading : t.backup.uploadNewBackup}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isUploading || isRestoring}
                        onClick={requestOverwriteLatestBackup}
                        className="min-h-[48px] px-4 py-3 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                      >
                        <RefreshCw
                          className={`w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399] ${isUploading ? 'animate-spin' : ''}`}
                        />
                        <span>{t.backup.updateLatestBackup}</span>
                      </button>
                    </div>

                    <div className="pt-1">
                      <div className="flex items-center justify-between mb-2.5">
                        <h3 className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0]">
                          {t.backup.cloudBackupsTitle}
                        </h3>
                        <button
                          type="button"
                          disabled={isLoadingFiles}
                          onClick={() => fetchBackupsList()}
                          className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline flex items-center gap-1 min-h-[36px]"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`}
                          />
                          <span>{t.backup.refreshList}</span>
                        </button>
                      </div>

                      {isLoadingFiles ? (
                        <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] py-6 text-center">
                          {t.common.loading}
                        </p>
                      ) : driveFiles.length === 0 ? (
                        <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] py-6 text-center border border-dashed border-[#D4DBD7] dark:border-[#2E3C36] rounded-xl px-4">
                          {t.backup.noCloudBackups}
                        </p>
                      ) : (
                        <div className="divide-y divide-[#EEF0EE] dark:divide-[#1F2925] border border-[#E4E7E4] dark:border-[#25312C] rounded-xl overflow-hidden">
                          {driveFiles.map((file) => (
                            <div
                              key={file.id}
                              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-[#18211D] hover:bg-[#FAFBF9] dark:hover:bg-[#1E2924] transition"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] font-num truncate">
                                  {file.name}
                                </p>
                                <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5">
                                  {formatDateTimeDisplay(file.modifiedTime, lang)}
                                  {file.size ? ` · ${formatFileSize(file.size)}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => requestRestoreBackup(file)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] text-xs font-semibold hover:bg-[#D9ECE4] dark:hover:bg-[#16382B] flex items-center gap-1.5 transition"
                                >
                                  <CloudDownload className="w-3.5 h-3.5" />
                                  <span>{t.backup.restore}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestDeleteDriveFile(file)}
                                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#C23B2B] dark:text-[#F87171] hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] transition"
                                  aria-label={t.common.delete}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>

              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-4">
                <h2 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                  {t.backup.localBackupTitle}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={handleExportLocalJson}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center justify-center gap-2 transition"
                  >
                    <Download className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.backup.exportJson}</span>
                  </button>
                  <button
                    type="button"
                    disabled={data.products.length === 0}
                    onClick={() => {
                      if (data.products.length === 0) {
                        onShowToast(t.stock.exportCsvEmpty, 'error');
                        return;
                      }
                      const fileName = exportStockInventoryCSV(data.products, data.settings, lang);
                      onShowToast(`${t.stock.exportCsvSuccess} (${fileName})`, 'success');
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition"
                  >
                    <Download className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.stock.exportCsvFull}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#222E29] flex items-center justify-center gap-2 transition"
                  >
                    <Upload className="w-4 h-4 shrink-0 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.backup.importJson}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportLocalJson}
                    className="hidden"
                  />
                </div>
              </section>
            </>
          )}

          {/* SECTION 4: Business Profile & Reset Data */}
          {activeSection === 'business' && (
            <>
              <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Store className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399]" />
                  <h2 className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0]">
                    {t.backup.businessSettings}
                  </h2>
                </div>

                <form onSubmit={handleSaveBusinessSettings} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                      {t.backup.businessName}
                    </label>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                        {t.backup.ownerName}
                      </label>
                      <input
                        type="text"
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                        {t.common.phone}
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                      {t.common.address}
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                        {t.backup.currency}
                      </label>
                      <input
                        type="text"
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5">
                        {t.backup.defaultTax}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={defaultTaxPercent}
                        onChange={(e) => setDefaultTaxPercent(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5 truncate">
                        {t.backup.lowStockThreshold}
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="9999"
                        value={lowStockThreshold}
                        onChange={(e) => setLowStockThreshold(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                      />
                    </div>
                  </div>

                  {isSharedWorkspace && (
                    <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] p-3 rounded-xl bg-[#FAFBF9] dark:bg-[#18211D] border border-[#E4E7E4] dark:border-[#25312C] leading-relaxed">
                      {t.qrSync.ownerOnlySettingsHint}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={isSharedWorkspace}
                    className="w-full sm:w-auto sm:min-w-[180px] min-h-[46px] px-6 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-50 transition"
                  >
                    {t.common.save}
                  </button>
                </form>
              </section>

              {!isSharedWorkspace && (
                <section className="bg-white dark:bg-[#141B18] rounded-2xl border border-[#F4C7C3] dark:border-[#5C2629] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#C23B2B] dark:text-[#F87171]">
                      {t.settings.dangerZone}
                    </h2>
                    <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-1 leading-relaxed">
                      {t.settings.dangerZoneDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        title: t.backup.resetDataTitle,
                        message: t.backup.resetDataMsg,
                        confirmLabel: t.backup.resetData,
                        variant: 'danger',
                        onConfirm: onResetAllData,
                      })
                    }
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#F4C7C3] dark:border-[#5C2629] bg-[#FDF2F2] dark:bg-[#2A1617] text-[#C23B2B] dark:text-[#F87171] text-sm font-semibold hover:bg-[#F9E1E1] dark:hover:bg-[#381C1E] inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap transition"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>{t.backup.resetData}</span>
                  </button>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
