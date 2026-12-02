import React, { useEffect, useId, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  ImageUp,
  RefreshCw,
  ScanLine,
  X,
  AlertCircle,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { Language, Product } from '../types';
import { normalizeSku } from '../data/seedData';
import { formatMoney, getT } from '../i18n';

interface BarcodeScannerModalProps {
  open: boolean;
  mode: 'lookup' | 'fill-sku';
  lang: Language;
  currency: string;
  products: Product[];
  onClose: () => void;
  onSelectMatchedProduct: (product: Product) => void;
  onCreateWithScannedSku: (sku: string) => void;
  onFillSku?: (sku: string) => void;
}

async function createScannerInstance(elementId: string): Promise<Html5Qrcode> {
  const { Html5Qrcode: Html5QrcodeCtor, Html5QrcodeSupportedFormats } = await import(
    'html5-qrcode'
  );
  return new Html5QrcodeCtor(elementId, {
    formatsToSupport: [
      Html5QrcodeSupportedFormats.QR_CODE,
      Html5QrcodeSupportedFormats.CODE_128,
      Html5QrcodeSupportedFormats.CODE_39,
      Html5QrcodeSupportedFormats.EAN_13,
      Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A,
      Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.ITF,
    ],
    verbose: false,
  });
}

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 920;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Ignore audio errors if blocked by autoplay policy
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  mode,
  lang,
  currency,
  products,
  onClose,
  onSelectMatchedProduct,
  onCreateWithScannedSku,
  onFillSku,
}) => {
  const t = getT(lang);
  const rawId = useId();
  const readerElementId = `sku-scanner-reader-${rawId.replace(/:/g, '')}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isRunningRef = useRef(false);
  const handledScanRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'starting' | 'scanning' | 'scanned' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scannedSku, setScannedSku] = useState<string | null>(null);
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [restartCounter, setRestartCounter] = useState(0);

  const stopCameraSafely = async () => {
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
      // Ignore cleanup errors when DOM is already removed
    }
  };

  const processDecodedText = async (decodedText: string) => {
    if (handledScanRef.current) return;
    handledScanRef.current = true;

    const normalized = normalizeSku(decodedText);
    playScanBeep();
    await stopCameraSafely();

    if (mode === 'fill-sku' && onFillSku) {
      onFillSku(normalized);
      onClose();
      return;
    }

    const exactMatch =
      products.find((p) => normalizeSku(p.sku) === normalized) ||
      products.find((p) => normalizeSku(p.sku).includes(normalized));

    setScannedSku(normalized);
    setMatchedProduct(exactMatch || null);
    setStatus('scanned');
  };

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    handledScanRef.current = false;
    setScannedSku(null);
    setMatchedProduct(null);
    setErrorMessage(null);
    setStatus('starting');

    const startScanner = async () => {
      // Wait a tick for the modal DOM node to mount
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled) return;

      const container = document.getElementById(readerElementId);
      if (!container) return;

      try {
        await stopCameraSafely();
        const instance = await createScannerInstance(readerElementId);
        if (cancelled) return;
        scannerRef.current = instance;

        await instance.start(
          { facingMode: cameraFacing },
          {
            fps: 10,
            qrbox: { width: 240, height: 150 },
            aspectRatio: 4 / 3,
          },
          (decodedText) => {
            void processDecodedText(decodedText);
          },
          () => {
            // Frame had no readable barcode yet — ignore silently
          }
        );

        if (cancelled) {
          await stopCameraSafely();
          return;
        }
        isRunningRef.current = true;
        setStatus('scanning');
      } catch (err) {
        if (cancelled) return;
        isRunningRef.current = false;
        const rawMsg = err instanceof Error ? err.message : String(err);
        const denied = /permission|notallowed|denied/i.test(rawMsg);
        setErrorMessage(denied ? t.stock.cameraPermissionDenied : t.stock.cameraUnavailable);
        setStatus('error');
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      void stopCameraSafely();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cameraFacing, restartCounter]);

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    try {
      await stopCameraSafely();
      const instance =
        scannerRef.current || (await createScannerInstance(readerElementId));
      scannerRef.current = instance;
      const decoded = await instance.scanFile(file, false);
      handledScanRef.current = false;
      await processDecodedText(decoded);
    } catch {
      setErrorMessage(t.stock.scanImageFailed);
      setStatus('error');
    }
  };

  const handleScanAgain = () => {
    setRestartCounter((c) => c + 1);
  };

  const handleSwitchCamera = () => {
    setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-scanner-title"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-5 sm:p-6 shadow-2xl border border-[#E4E7E4] dark:border-[#25312C]">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <ScanLine className="w-5 h-5 text-[#0F6B4A] dark:text-[#34D399] shrink-0" />
            <h2 id="barcode-scanner-title" className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0] truncate">
              {mode === 'fill-sku' ? t.stock.scanToFillSku : t.stock.scannerTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924]"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Viewport (mounted whenever not showing result card) */}
        <div className={status === 'scanned' ? 'hidden' : 'space-y-3'}>
          <div className="relative rounded-2xl overflow-hidden bg-[#101613] min-h-[250px] flex items-center justify-center border border-[#232D28]">
            <div id={readerElementId} className="w-full [&_video]:w-full [&_video]:object-cover" />

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#101613]/90 text-white text-xs font-medium px-4 text-center">
                <Camera className="w-6 h-6 text-[#34D399]" />
                <span>{t.stock.startingCamera}</span>
              </div>
            )}

            {status === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#101613] text-white px-6 text-center">
                <AlertCircle className="w-7 h-7 text-[#FBBF24]" />
                <p className="text-sm font-medium leading-relaxed">{errorMessage}</p>
                <button
                  type="button"
                  onClick={handleScanAgain}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-[#141A17] text-xs font-semibold hover:bg-[#F2F5F3] transition flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t.stock.retryCamera}</span>
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] text-center">{t.stock.scannerHint}</p>

          {/* Secondary Camera Controls */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
              <span>{t.stock.switchCamera}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-[#141A17] dark:text-[#EEF3F0] text-xs font-semibold hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A] flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ImageUp className="w-3.5 h-3.5 text-[#0F6B4A] dark:text-[#34D399]" />
              <span>{t.stock.scanFromImage}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageFileScan}
              className="hidden"
            />
          </div>
        </div>

        {/* Scanned Result Panel (Lookup Mode) */}
        {status === 'scanned' && scannedSku && (
          <div className="space-y-4">
            {matchedProduct ? (
              <div className="rounded-2xl border border-[#CBE4D8] dark:border-[#1E4B3A] bg-[#F4FAF7] dark:bg-[#102920] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{t.stock.scanMatchedTitle}</span>
                </div>
                <div>
                  <p className="font-num text-xs font-bold text-[#0F6B4A] dark:text-[#34D399]">{matchedProduct.sku}</p>
                  <h3 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0] mt-0.5">
                    {matchedProduct.name}
                  </h3>
                  <p className="text-xs text-[#4A5550] dark:text-[#B6C4BD] mt-1 font-num">
                    {t.stock.quantity}: <strong>{matchedProduct.quantity}</strong> {matchedProduct.unit} ·{' '}
                    {t.stock.salePrice}:{' '}
                    <strong>{formatMoney(matchedProduct.salePrice, currency)}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleScanAgain}
                    className="flex-1 min-h-[44px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-xs sm:text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A]"
                  >
                    {t.stock.scanAgain}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectMatchedProduct(matchedProduct);
                      onClose();
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D]"
                  >
                    {t.stock.viewProductRecord}
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#F0D99B] dark:border-[#57431A] bg-[#FFFDF4] dark:bg-[#231D11] p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#141A17] dark:text-[#EEF3F0]">{t.stock.scanNotFoundTitle}</p>
                    <p className="text-xs text-[#5A6660] dark:text-[#B6C4BD] mt-1">
                      {t.stock.scannedCodeLabel}:{' '}
                      <span className="font-num font-bold text-[#141A17] dark:text-[#EEF3F0]">{scannedSku}</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleScanAgain}
                    className="flex-1 min-h-[44px] rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-semibold text-[#141A17] dark:text-[#EEF3F0] hover:bg-[#F2F5F3] dark:hover:bg-[#232F2A]"
                  >
                    {t.stock.scanAgain}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCreateWithScannedSku(scannedSku);
                      onClose();
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{t.stock.addWithScannedSku}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
