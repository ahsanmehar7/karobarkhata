import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ImageUp,
  Link2,
  Loader2,
  LogIn,
  Monitor,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Tablet,
  X,
  XCircle,
} from 'lucide-react';
import { DevicePairingSession, Language } from '../types';
import { getT } from '../i18n';
import {
  extractPairingIdFromScan,
  fsApproveDevicePairing,
  fsCreateDevicePairing,
  fsRejectOrExpirePairing,
  fsRequestDevicePairing,
  subscribeDevicePairing,
} from '../services/firebaseDb';

export type QrPairModalTab = 'show' | 'scan';

interface DeviceQrPairModalProps {
  open: boolean;
  initialTab: QrPairModalTab;
  pendingPairingId: string | null;
  lang: Language;
  cloudUser: User | null;
  businessName: string;
  isSharedWorkspace: boolean;
  onClose: () => void;
  onRequireSignInForPairing: (pairingId: string | null, resumeTab: QrPairModalTab) => void;
  onWorkspaceLinked: (ownerUid: string, workspaceName: string) => void;
  onDeviceApproved: (nextMemberIds: string[]) => void;
  onShowToast: (msg: string, tone?: 'success' | 'error') => void;
}

async function createQrScannerInstance(elementId: string): Promise<Html5Qrcode> {
  const { Html5Qrcode: Html5QrcodeCtor, Html5QrcodeSupportedFormats } = await import(
    'html5-qrcode'
  );
  return new Html5QrcodeCtor(elementId, {
    formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
    verbose: false,
  });
}

function playPairBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.07, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Ignore audio errors
  }
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function PlatformIcon({ platform }: { platform?: string }) {
  const lower = (platform || '').toLowerCase();
  if (lower.includes('ipad') || lower.includes('tablet')) {
    return <Tablet className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
  }
  if (lower.includes('windows') || lower.includes('mac') || lower.includes('linux')) {
    return <Monitor className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
  }
  return <Smartphone className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />;
}

export const DeviceQrPairModal: React.FC<DeviceQrPairModalProps> = ({
  open,
  initialTab,
  pendingPairingId,
  lang,
  cloudUser,
  businessName,
  isSharedWorkspace,
  onClose,
  onRequireSignInForPairing,
  onWorkspaceLinked,
  onDeviceApproved,
  onShowToast,
}) => {
  const t = getT(lang);
  const rawId = useId();
  const readerElementId = `device-qr-scanner-${rawId.replace(/:/g, '')}`;

  const [activeTab, setActiveTab] = useState<QrPairModalTab>(initialTab);

  // --- Show QR (Owner) State ---
  const [hostPairingId, setHostPairingId] = useState<string | null>(null);
  const [hostPairUrl, setHostPairUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [hostExpiresAtMs, setHostExpiresAtMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [hostSession, setHostSession] = useState<DevicePairingSession | null>(null);
  const [isCreatingQr, setIsCreatingQr] = useState(false);
  const [isDecidingRequest, setIsDecidingRequest] = useState(false);
  const [hostError, setHostError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'link' | 'code' | null>(null);

  // --- Scan QR (Companion) State ---
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isRunningRef = useRef(false);
  const handledScanRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRestartNonce, setCameraRestartNonce] = useState(0);

  const [manualInput, setManualInput] = useState('');
  const [capturedPairingId, setCapturedPairingId] = useState<string | null>(null);
  const [scanPhase, setScanPhase] = useState<
    'scan' | 'auth_needed' | 'submitting' | 'waiting' | 'approved' | 'rejected' | 'error'
  >('scan');
  const [scanError, setScanError] = useState<string | null>(null);
  const [activeScanSession, setActiveScanSession] = useState<DevicePairingSession | null>(null);
  const linkedNotifiedRef = useRef(false);
  const autoProcessedPendingRef = useRef<string | null>(null);

  // Reset tab when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveTab(pendingPairingId ? 'scan' : initialTab);
    setHostError(null);
    setScanError(null);
    linkedNotifiedRef.current = false;
    autoProcessedPendingRef.current = null;
    if (!pendingPairingId) {
      setCapturedPairingId(null);
      setActiveScanSession(null);
      setScanPhase('scan');
      setManualInput('');
    }
  }, [open, initialTab, pendingPairingId]);

  // Live 1-second clock while modal is open for countdown timers
  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  // --- Stop Camera Helper ---
  const stopCameraSafely = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) return;
    try {
      if (isRunningRef.current) {
        await instance.stop();
        isRunningRef.current = false;
      }
    } catch {
      isRunningRef.current = false;
    }
    try {
      instance.clear();
    } catch {
      // Ignore cleanup errors when DOM node is unmounted
    }
  }, []);

  // --- Show QR Tab: Create Session & Render QR ---
  const createNewHostQr = useCallback(async () => {
    if (!cloudUser || isSharedWorkspace) return;
    setIsCreatingQr(true);
    setHostError(null);
    setHostSession(null);
    setQrDataUrl('');

    try {
      const created = await fsCreateDevicePairing(cloudUser.uid, businessName);
      const dataUrl = await QRCode.toDataURL(created.pairUrl, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#141A17',
          light: '#FFFFFF',
        },
      });
      setHostPairingId(created.pairingId);
      setHostPairUrl(created.pairUrl);
      setHostExpiresAtMs(created.expiresAtMs);
      setQrDataUrl(dataUrl);
    } catch (err) {
      setHostError(err instanceof Error ? err.message : t.sync.statusError);
    } finally {
      setIsCreatingQr(false);
    }
  }, [cloudUser, isSharedWorkspace, businessName, t.sync.statusError]);

  // Trigger QR generation when opening Show QR tab as an owner
  useEffect(() => {
    if (!open || activeTab !== 'show' || !cloudUser || isSharedWorkspace) return;
    if (!hostPairingId) {
      void createNewHostQr();
    }
  }, [open, activeTab, cloudUser, isSharedWorkspace, hostPairingId, createNewHostQr]);

  // Clear host pairing ID when modal closes so next open generates a fresh secure token
  useEffect(() => {
    if (open) return;
    setHostPairingId(null);
    setHostSession(null);
    setQrDataUrl('');
    setHostPairUrl('');
    setHostExpiresAtMs(0);
    setActiveScanSession(null);
    setCapturedPairingId(null);
    setScanPhase('scan');
  }, [open]);

  // Subscribe to live host pairing document
  useEffect(() => {
    if (!open || !hostPairingId) return;
    const unsub = subscribeDevicePairing(
      hostPairingId,
      (session) => {
        setHostSession(session);
      },
      (err) => {
        setHostError(err instanceof Error ? err.message : t.sync.statusError);
      }
    );
    return () => unsub();
  }, [open, hostPairingId, t.sync.statusError]);

  const handleApproveIncoming = async () => {
    if (!cloudUser || !hostSession) return;
    setIsDecidingRequest(true);
    setHostError(null);
    try {
      const nextMemberIds = await fsApproveDevicePairing(cloudUser.uid, hostSession);
      onDeviceApproved(nextMemberIds);
      onShowToast(t.qrSync.deviceApprovedTitle, 'success');
    } catch (err) {
      const msg =
        err instanceof Error && err.message === 'MAX_MEMBERS_REACHED'
          ? t.qrSync.maxMembersReachedError
          : err instanceof Error
            ? err.message
            : t.sync.statusError;
      setHostError(msg);
      onShowToast(msg, 'error');
    } finally {
      setIsDecidingRequest(false);
    }
  };

  const handleRejectIncoming = async () => {
    if (!hostSession) return;
    setIsDecidingRequest(true);
    setHostError(null);
    try {
      await fsRejectOrExpirePairing(hostSession.id, 'rejected');
    } catch (err) {
      setHostError(err instanceof Error ? err.message : t.sync.statusError);
    } finally {
      setIsDecidingRequest(false);
    }
  };

  const handleCopyText = async (value: string, type: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      onShowToast(type === 'link' ? t.qrSync.linkCopied : t.qrSync.codeCopied, 'success');
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      onShowToast(t.sync.statusError, 'error');
    }
  };

  // --- Scan QR Tab: Submit Pairing ID ---
  const submitPairingId = useCallback(
    async (pairingId: string) => {
      await stopCameraSafely();
      setCapturedPairingId(pairingId);
      setScanError(null);

      if (!cloudUser) {
        setScanPhase('auth_needed');
        return;
      }

      setScanPhase('submitting');
      try {
        const result = await fsRequestDevicePairing(pairingId, cloudUser.uid);
        if (result.outcome === 'not_found') {
          setScanError(t.qrSync.pairingNotFoundError);
          setScanPhase('error');
          return;
        }
        if (result.outcome === 'expired') {
          setScanError(t.qrSync.expiredQrError);
          setScanPhase('error');
          return;
        }
        if (result.outcome === 'already_used') {
          setScanError(t.qrSync.alreadyUsedQrError);
          setScanPhase('error');
          return;
        }
        if (result.outcome === 'approved_same_account') {
          setActiveScanSession(result.session);
          setScanPhase('approved');
          if (!linkedNotifiedRef.current) {
            linkedNotifiedRef.current = true;
            onWorkspaceLinked(result.session.ownerId, result.session.workspaceName);
          }
          return;
        }
        // Waiting for owner approval
        setActiveScanSession(result.session);
        setScanPhase('waiting');
      } catch (err) {
        setScanError(err instanceof Error ? err.message : t.sync.statusError);
        setScanPhase('error');
      }
    },
    [
      cloudUser,
      onWorkspaceLinked,
      stopCameraSafely,
      t.qrSync.alreadyUsedQrError,
      t.qrSync.expiredQrError,
      t.qrSync.pairingNotFoundError,
      t.sync.statusError,
    ]
  );

  // Auto-process pendingPairingId from deep link or post-login resume
  useEffect(() => {
    if (!open || activeTab !== 'scan' || !pendingPairingId) return;
    const key = `${pendingPairingId}:${cloudUser?.uid || 'anon'}`;
    if (autoProcessedPendingRef.current === key) return;
    autoProcessedPendingRef.current = key;
    void submitPairingId(pendingPairingId);
  }, [open, activeTab, pendingPairingId, cloudUser?.uid, submitPairingId]);

  // If user signs in while sitting on auth_needed inside this modal, auto-resume!
  useEffect(() => {
    if (!open || !cloudUser || scanPhase !== 'auth_needed' || !capturedPairingId) return;
    void submitPairingId(capturedPairingId);
  }, [open, cloudUser, scanPhase, capturedPairingId, submitPairingId]);

  // Listen in real time while waiting for owner approval
  useEffect(() => {
    if (!open || scanPhase !== 'waiting' || !activeScanSession?.id) return;
    const unsub = subscribeDevicePairing(
      activeScanSession.id,
      (session) => {
        if (!session) {
          setScanError(t.qrSync.pairingNotFoundError);
          setScanPhase('error');
          return;
        }
        setActiveScanSession(session);
        if (session.status === 'approved') {
          setScanPhase('approved');
          if (!linkedNotifiedRef.current) {
            linkedNotifiedRef.current = true;
            onWorkspaceLinked(session.ownerId, session.workspaceName);
          }
        } else if (session.status === 'rejected') {
          setScanPhase('rejected');
        } else if (session.status === 'expired') {
          setScanError(t.qrSync.expiredQrError);
          setScanPhase('error');
        }
      },
      (err) => {
        setScanError(err instanceof Error ? err.message : t.sync.statusError);
        setScanPhase('error');
      }
    );
    return () => unsub();
  }, [
    open,
    scanPhase,
    activeScanSession?.id,
    onWorkspaceLinked,
    t.qrSync.expiredQrError,
    t.qrSync.pairingNotFoundError,
    t.sync.statusError,
  ]);

  const handleDecodedPayload = useCallback(
    async (rawText: string) => {
      if (handledScanRef.current) return;
      const extracted = extractPairingIdFromScan(rawText);
      if (!extracted) {
        handledScanRef.current = true;
        await stopCameraSafely();
        setScanError(t.qrSync.invalidQrError);
        setScanPhase('error');
        return;
      }
      handledScanRef.current = true;
      playPairBeep();
      await submitPairingId(extracted);
    },
    [stopCameraSafely, submitPairingId, t.qrSync.invalidQrError]
  );

  // Manage camera lifecycle exclusively when modal is open on Scan tab & in 'scan' phase
  useEffect(() => {
    const shouldRunCamera = open && activeTab === 'scan' && scanPhase === 'scan';
    if (!shouldRunCamera) {
      void stopCameraSafely();
      setCameraStatus('idle');
      return;
    }

    let cancelled = false;
    handledScanRef.current = false;
    setCameraError(null);
    setCameraStatus('starting');

    const startCamera = async () => {
      await new Promise((r) => setTimeout(r, 80));
      if (cancelled) return;
      const node = document.getElementById(readerElementId);
      if (!node) return;

      try {
        await stopCameraSafely();
        const instance = await createQrScannerInstance(readerElementId);
        if (cancelled) return;
        scannerRef.current = instance;

        await instance.start(
          { facingMode: cameraFacing },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1,
          },
          (decodedText) => {
            void handleDecodedPayload(decodedText);
          },
          () => {
            // Frame had no QR code yet
          }
        );

        if (cancelled) {
          await stopCameraSafely();
          return;
        }
        isRunningRef.current = true;
        setCameraStatus('scanning');
      } catch (err) {
        if (cancelled) return;
        isRunningRef.current = false;
        const rawMsg = err instanceof Error ? err.message : String(err);
        const denied = /permission|notallowed|denied/i.test(rawMsg);
        setCameraError(denied ? t.stock.cameraPermissionDenied : t.stock.cameraUnavailable);
        setCameraStatus('error');
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      void stopCameraSafely();
    };
  }, [
    open,
    activeTab,
    scanPhase,
    cameraFacing,
    cameraRestartNonce,
    readerElementId,
    stopCameraSafely,
    handleDecodedPayload,
    t.stock.cameraPermissionDenied,
    t.stock.cameraUnavailable,
  ]);

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    setScanError(null);
    try {
      await stopCameraSafely();
      const instance = scannerRef.current || (await createQrScannerInstance(readerElementId));
      scannerRef.current = instance;
      const decoded = await instance.scanFile(file, false);
      handledScanRef.current = false;
      await handleDecodedPayload(decoded);
    } catch {
      setScanError(t.stock.scanImageFailed);
      setScanPhase('error');
    }
  };

  const handleManualConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractPairingIdFromScan(manualInput);
    if (!extracted) {
      setScanError(t.qrSync.invalidQrError);
      return;
    }
    setScanError(null);
    void submitPairingId(extracted);
  };

  const resetScanner = () => {
    setScanError(null);
    setCapturedPairingId(null);
    setActiveScanSession(null);
    setScanPhase('scan');
    setCameraRestartNonce((n) => n + 1);
  };

  if (!open) return null;

  const hostMsLeft = hostExpiresAtMs > 0 ? Math.max(0, hostExpiresAtMs - nowMs) : 0;
  const isHostExpired =
    Boolean(hostPairingId) &&
    (hostSession?.status === 'expired' ||
      (hostMsLeft === 0 && (!hostSession || hostSession.status === 'pending')));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-pair-modal-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-5 sm:p-6 shadow-2xl border border-[#E4E7E4] dark:border-[#25312C] space-y-5">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto -mt-1 mb-1 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <h2
              id="qr-pair-modal-title"
              className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0] truncate"
            >
              {t.qrSync.modalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          role="tablist"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F2F5F3] dark:bg-[#1B2420] border border-[#E4E7E4] dark:border-[#25312C]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'show'}
            onClick={() => setActiveTab('show')}
            className={`min-h-[42px] px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition whitespace-nowrap ${
              activeTab === 'show'
                ? 'bg-white dark:bg-[#141B18] text-[#0F6B4A] dark:text-[#34D399] shadow-xs border border-[#E4E7E4] dark:border-[#2E3C36]'
                : 'text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>{t.qrSync.showQrTab}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'scan'}
            onClick={() => setActiveTab('scan')}
            className={`min-h-[42px] px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition whitespace-nowrap ${
              activeTab === 'scan'
                ? 'bg-white dark:bg-[#141B18] text-[#0F6B4A] dark:text-[#34D399] shadow-xs border border-[#E4E7E4] dark:border-[#2E3C36]'
                : 'text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0]'
            }`}
          >
            <ScanLine className="w-4 h-4 shrink-0" />
            <span>{t.qrSync.scanQrTab}</span>
          </button>
        </div>

        {/* ===================== TAB 1: SHOW QR CODE ===================== */}
        {activeTab === 'show' && (
          <div className="space-y-4">
            {!cloudUser ? (
              <div className="rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] bg-[#FAFBF9] dark:bg-[#18211D] p-5 text-center space-y-4">
                <p className="text-sm text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed">
                  {t.qrSync.signInRequiredForShow}
                </p>
                <button
                  type="button"
                  onClick={() => onRequireSignInForPairing(null, 'show')}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center justify-center gap-2 transition"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{t.qrSync.signInToContinue}</span>
                </button>
              </div>
            ) : isSharedWorkspace ? (
              <div className="rounded-2xl border border-[#F0D99B] dark:border-[#57431A] bg-[#FFFDF4] dark:bg-[#231D11] p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" />
                <p className="text-sm text-[#4A5550] dark:text-[#E5D3A3] leading-relaxed">
                  {t.qrSync.cannotPairWhileCompanion}
                </p>
              </div>
            ) : (
              <>
                {hostError && (
                  <div className="p-3.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] border border-[#F4C7C3] dark:border-[#5C2629] text-[#C23B2B] dark:text-[#F87171] text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{hostError}</span>
                  </div>
                )}

                {/* Incoming Companion Request Approval Card */}
                {hostSession?.status === 'requested' ? (
                  <div className="rounded-2xl border-2 border-[#0F6B4A] dark:border-[#34D399] bg-[#F4FAF7] dark:bg-[#102920] p-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#141B18] border border-[#CBE4D8] dark:border-[#1E4B3A] flex items-center justify-center shrink-0">
                        <PlatformIcon platform={hostSession.requesterPlatform} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F6B4A] dark:text-[#34D399]">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>{t.qrSync.incomingRequestTitle}</span>
                        </div>
                        <p className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0] mt-1 truncate">
                          {hostSession.requesterDeviceName || 'New Device'}
                        </p>
                        <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">
                          {hostSession.requesterPlatform || 'Web'}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed">
                      {t.qrSync.incomingRequestDesc}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isDecidingRequest}
                        onClick={handleRejectIncoming}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#E5B4AF] dark:border-[#6B2D30] bg-white dark:bg-[#1B2420] text-[#C23B2B] dark:text-[#F87171] text-sm font-semibold hover:bg-[#FDF2F2] dark:hover:bg-[#2A1617] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                      >
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{t.qrSync.rejectDevice}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDecidingRequest}
                        onClick={handleApproveIncoming}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 flex items-center justify-center gap-2 transition"
                      >
                        {isDecidingRequest ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {isDecidingRequest ? t.qrSync.approvingDevice : t.qrSync.approveDevice}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : hostSession?.status === 'approved' ? (
                  <div className="rounded-2xl border border-[#CBE4D8] dark:border-[#1E4B3A] bg-[#F4FAF7] dark:bg-[#102920] p-5 text-center space-y-3">
                    <CheckCircle2 className="w-10 h-10 text-[#0F6B4A] dark:text-[#34D399] mx-auto" />
                    <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.qrSync.deviceApprovedTitle}
                    </h3>
                    <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed">
                      {t.qrSync.deviceApprovedDesc}
                    </p>
                    {hostSession.requesterDeviceName && (
                      <p className="text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399]">
                        {hostSession.requesterDeviceName}
                        {hostSession.requesterPlatform ? ` · ${hostSession.requesterPlatform}` : ''}
                      </p>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => void createNewHostQr()}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-sm font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] transition"
                      >
                        {t.qrSync.generateNewQr}
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                      >
                        {t.common.close}
                      </button>
                    </div>
                  </div>
                ) : hostSession?.status === 'rejected' ? (
                  <div className="rounded-2xl border border-[#F4C7C3] dark:border-[#5C2629] bg-[#FDF2F2] dark:bg-[#2A1617] p-5 text-center space-y-3">
                    <XCircle className="w-9 h-9 text-[#C23B2B] dark:text-[#F87171] mx-auto" />
                    <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                      {t.qrSync.deviceRejectedTitle}
                    </h3>
                    <p className="text-xs text-[#5A6660] dark:text-[#D5A3A6]">
                      {t.qrSync.deviceRejectedDesc}
                    </p>
                    <button
                      type="button"
                      onClick={() => void createNewHostQr()}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center gap-2 transition"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t.qrSync.generateNewQr}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] leading-relaxed">
                      {t.qrSync.showQrDesc}
                    </p>

                    {/* QR Display Box — always crisp white quiet-zone for reliable scanning */}
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] bg-[#FAFBF9] dark:bg-[#18211D] p-5 space-y-3">
                      {isCreatingQr ? (
                        <div className="w-[228px] h-[228px] rounded-2xl bg-white dark:bg-[#141B18] border border-[#E4E7E4] dark:border-[#25312C] flex flex-col items-center justify-center gap-2.5 text-xs font-medium text-[#5A6660] dark:text-[#97A8A0]">
                          <Loader2 className="w-6 h-6 text-[#0F6B4A] dark:text-[#34D399] animate-spin" />
                          <span>{t.qrSync.generatingQr}</span>
                        </div>
                      ) : isHostExpired ? (
                        <div className="w-[228px] h-[228px] rounded-2xl bg-white dark:bg-[#141B18] border border-dashed border-[#D4DBD7] dark:border-[#2E3C36] flex flex-col items-center justify-center gap-3 p-4 text-center">
                          <Clock className="w-7 h-7 text-[#B45309] dark:text-[#FBBF24]" />
                          <p className="text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                            {t.qrSync.qrExpired}
                          </p>
                          <button
                            type="button"
                            onClick={() => void createNewHostQr()}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center gap-1.5 transition"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{t.qrSync.generateNewQr}</span>
                          </button>
                        </div>
                      ) : qrDataUrl ? (
                        <>
                          <div className="p-3.5 rounded-2xl bg-white border border-[#E4E7E4] shadow-xs">
                            <img
                              src={qrDataUrl}
                              alt={t.qrSync.modalTitle}
                              className="w-[216px] h-[216px] block"
                            />
                          </div>
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#5A6660] dark:text-[#97A8A0]">
                            <Clock className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                            <span>
                              {t.qrSync.expiresIn}:{' '}
                              <span className="font-num text-[#141A17] dark:text-[#EEF3F0]">
                                {formatCountdown(hostMsLeft)}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => void createNewHostQr()}
                              className="text-[#0F6B4A] dark:text-[#34D399] hover:underline ms-2"
                            >
                              {t.qrSync.generateNewQr}
                            </button>
                          </div>
                        </>
                      ) : null}

                      {/* Copy Link & Code Controls */}
                      {hostPairingId && !isHostExpired && (
                        <div className="w-full grid grid-cols-2 gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyText(hostPairUrl, 'link')}
                            className="min-h-[42px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                          >
                            {copiedType === 'link' ? (
                              <Check className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                            )}
                            <span>{t.qrSync.copyPairLink}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(hostPairingId, 'code')}
                            className="min-h-[42px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#141B18] text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                          >
                            {copiedType === 'code' ? (
                              <Check className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                            )}
                            <span>{t.qrSync.copyPairCode}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Concise 3-step guide */}
                    <ol className="space-y-2 text-xs text-[#4A5550] dark:text-[#B6C4BD] px-1">
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-md bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] font-num font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <span className="pt-0.5 leading-relaxed">{t.qrSync.step1}</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-md bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] font-num font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <span className="pt-0.5 leading-relaxed">{t.qrSync.step2}</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-md bg-[#ECF5F1] dark:bg-[#102920] text-[#0F6B4A] dark:text-[#34D399] font-num font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span className="pt-0.5 leading-relaxed">{t.qrSync.step3}</span>
                      </li>
                    </ol>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* ===================== TAB 2: SCAN QR CODE ===================== */}
        {activeTab === 'scan' && (
          <div className="space-y-4">
            {/* Phase: Sign-in needed before completing pairing */}
            {scanPhase === 'auth_needed' && (
              <div className="rounded-2xl border border-[#CBE4D8] dark:border-[#1E4B3A] bg-[#F4FAF7] dark:bg-[#102920] p-5 text-center space-y-4">
                <ShieldCheck className="w-9 h-9 text-[#0F6B4A] dark:text-[#34D399] mx-auto" />
                <p className="text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] leading-relaxed">
                  {t.qrSync.signInRequiredForScan}
                </p>
                <button
                  type="button"
                  onClick={() => onRequireSignInForPairing(capturedPairingId, 'scan')}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center justify-center gap-2 transition"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{t.qrSync.signInToContinue}</span>
                </button>
              </div>
            )}

            {/* Phase: Submitting request */}
            {scanPhase === 'submitting' && (
              <div className="rounded-2xl border border-[#E4E7E4] dark:border-[#25312C] bg-[#FAFBF9] dark:bg-[#18211D] p-8 flex flex-col items-center justify-center gap-3 text-center">
                <Loader2 className="w-8 h-8 text-[#0F6B4A] dark:text-[#34D399] animate-spin" />
                <p className="text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                  {t.qrSync.connecting}
                </p>
              </div>
            )}

            {/* Phase: Waiting for Owner Approval */}
            {scanPhase === 'waiting' && activeScanSession && (
              <div className="rounded-2xl border border-[#CBE4D8] dark:border-[#1E4B3A] bg-[#F4FAF7] dark:bg-[#102920] p-5 text-center space-y-3.5">
                <Loader2 className="w-9 h-9 text-[#0F6B4A] dark:text-[#34D399] animate-spin mx-auto" />
                <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                  {t.qrSync.waitingApprovalTitle}
                </h3>
                <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed">
                  {t.qrSync.waitingApprovalDesc}
                </p>
                <div className="py-2 px-3 rounded-xl bg-white dark:bg-[#141B18] border border-[#E4E7E4] dark:border-[#25312C] inline-block text-xs font-semibold text-[#141A17] dark:text-[#EEF3F0]">
                  {activeScanSession.workspaceName} · {activeScanSession.hostDeviceName}
                </div>
                <div>
                  <button
                    type="button"
                    onClick={resetScanner}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] transition"
                  >
                    {t.common.cancel}
                  </button>
                </div>
              </div>
            )}

            {/* Phase: Linked Success */}
            {scanPhase === 'approved' && (
              <div className="rounded-2xl border border-[#CBE4D8] dark:border-[#1E4B3A] bg-[#F4FAF7] dark:bg-[#102920] p-6 text-center space-y-3.5">
                <CheckCircle2 className="w-10 h-10 text-[#0F6B4A] dark:text-[#34D399] mx-auto" />
                <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                  {t.qrSync.linkedSuccessTitle}
                </h3>
                <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] leading-relaxed">
                  {t.qrSync.linkedSuccessDesc}
                </p>
                {activeScanSession?.workspaceName && (
                  <p className="text-sm font-bold text-[#0F6B4A] dark:text-[#34D399]">
                    {activeScanSession.workspaceName}
                  </p>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                >
                  {t.common.close}
                </button>
              </div>
            )}

            {/* Phase: Rejected by Owner */}
            {scanPhase === 'rejected' && (
              <div className="rounded-2xl border border-[#F4C7C3] dark:border-[#5C2629] bg-[#FDF2F2] dark:bg-[#2A1617] p-5 text-center space-y-3">
                <XCircle className="w-9 h-9 text-[#C23B2B] dark:text-[#F87171] mx-auto" />
                <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                  {t.qrSync.rejectedByOwnerTitle}
                </h3>
                <p className="text-xs text-[#5A6660] dark:text-[#D5A3A6]">
                  {t.qrSync.rejectedByOwnerDesc}
                </p>
                <button
                  type="button"
                  onClick={resetScanner}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] transition"
                >
                  {t.stock.scanAgain}
                </button>
              </div>
            )}

            {/* Phase: Error */}
            {scanPhase === 'error' && (
              <div className="rounded-2xl border border-[#F4C7C3] dark:border-[#5C2629] bg-[#FDF2F2] dark:bg-[#2A1617] p-5 text-center space-y-3.5">
                <AlertCircle className="w-8 h-8 text-[#C23B2B] dark:text-[#F87171] mx-auto" />
                <p className="text-sm font-medium text-[#141A17] dark:text-[#EEF3F0] leading-relaxed">
                  {scanError || t.qrSync.invalidQrError}
                </p>
                <button
                  type="button"
                  onClick={resetScanner}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] inline-flex items-center gap-2 transition"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t.stock.scanAgain}</span>
                </button>
              </div>
            )}

            {/* Phase: Live Camera Scanner + Manual Link/Code Fallback */}
            {scanPhase === 'scan' && (
              <div className="space-y-4">
                <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] leading-relaxed">
                  {t.qrSync.scanQrDesc}
                </p>

                {scanError && (
                  <div className="p-3 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] border border-[#F4C7C3] dark:border-[#5C2629] text-[#C23B2B] dark:text-[#F87171] text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{scanError}</span>
                  </div>
                )}

                <div className="relative rounded-2xl overflow-hidden bg-[#101613] min-h-[240px] flex items-center justify-center border border-[#232D28]">
                  <div
                    id={readerElementId}
                    className="w-full [&_video]:w-full [&_video]:object-cover"
                  />

                  {cameraStatus === 'starting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#101613]/90 text-white text-xs font-medium px-4 text-center">
                      <Camera className="w-6 h-6 text-[#34D399]" />
                      <span>{t.stock.startingCamera}</span>
                    </div>
                  )}

                  {cameraStatus === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#101613] text-white px-6 text-center">
                      <AlertCircle className="w-7 h-7 text-[#FBBF24]" />
                      <p className="text-xs sm:text-sm font-medium leading-relaxed">
                        {cameraError}
                      </p>
                      <button
                        type="button"
                        onClick={() => setCameraRestartNonce((n) => n + 1)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-[#141A17] text-xs font-semibold hover:bg-[#F2F5F3] transition flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.stock.retryCamera}</span>
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] text-center">
                  {t.qrSync.scanCameraHint}
                </p>

                {/* Camera Switch & Scan Image */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))
                    }
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.stock.switchCamera}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    <ImageUp className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
                    <span>{t.stock.scanFromImage}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleScanImageFile}
                    className="hidden"
                  />
                </div>

                {/* Manual Paste Pairing Link / Code Fallback */}
                <form
                  onSubmit={handleManualConnect}
                  className="pt-3 border-t border-[#EEF0EE] dark:border-[#1F2925] space-y-2"
                >
                  <label className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD]">
                    {t.qrSync.pasteCodeLabel}
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder={t.qrSync.pasteCodePlaceholder}
                      className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-xs sm:text-sm font-num text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                    />
                    <button
                      type="submit"
                      disabled={!manualInput.trim()}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-50 whitespace-nowrap transition"
                    >
                      {t.qrSync.connectByCode}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
