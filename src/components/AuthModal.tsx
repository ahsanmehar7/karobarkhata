import React, { useEffect, useId, useState } from 'react';
import type { ConfirmationResult, User } from 'firebase/auth';
import {
  X,
  Phone,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowLeft,
  RefreshCw,
} from 'lucide-react';
import { Language } from '../types';
import { getT } from '../i18n';
import {
  clearRecaptchaVerifier,
  googleSignIn,
  mapAuthErrorMessage,
  normalizePhoneToE164,
  sendPhoneOtp,
  verifyPhoneOtp,
} from '../services/googleAuth';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onAuthenticated: (user: User) => void;
}

const COUNTRY_CODES = [
  { code: '+92', label: 'PK +92' },
  { code: '+971', label: 'UAE +971' },
  { code: '+966', label: 'SA +966' },
  { code: '+91', label: 'IN +91' },
  { code: '+44', label: 'UK +44' },
  { code: '+1', label: 'US/CA +1' },
  { code: '+974', label: 'QA +974' },
  { code: '+968', label: 'OM +968' },
  { code: '+965', label: 'KW +965' },
  { code: '+61', label: 'AU +61' },
  { code: '+49', label: 'DE +49' },
] as const;

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  lang,
  onClose,
  onAuthenticated,
}) => {
  const t = getT(lang);
  const rawId = useId();
  const recaptchaContainerId = `recaptcha-phone-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const [countryCode, setCountryCode] = useState<string>('+92');
  const [phoneInput, setPhoneInput] = useState('');
  const [formattedPhone, setFormattedPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Clean up reCAPTCHA and reset transient state when modal closes
  useEffect(() => {
    if (!open) {
      clearRecaptchaVerifier();
      setConfirmation(null);
      setOtpCode('');
      setErrorMsg(null);
      setResendCooldown(0);
      setIsSendingOtp(false);
      setIsVerifyingOtp(false);
      setIsGoogleLoading(false);
    }
    return () => {
      clearRecaptchaVerifier();
    };
  }, [open]);

  // Countdown timer for resending SMS code
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const isBusy = isSendingOtp || isVerifyingOtp || isGoogleLoading;

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);

    const e164 = normalizePhoneToE164(countryCode, phoneInput);
    if (!e164) {
      setErrorMsg(t.auth.invalidPhoneError);
      return;
    }

    setIsSendingOtp(true);
    try {
      const result = await sendPhoneOtp(e164, recaptchaContainerId, lang);
      setConfirmation(result);
      setFormattedPhone(e164);
      setOtpCode('');
      setResendCooldown(60);
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err, lang));
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    setErrorMsg(null);

    const cleanCode = otpCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setErrorMsg(t.auth.invalidOtpError);
      return;
    }

    setIsVerifyingOtp(true);
    try {
      const user = await verifyPhoneOtp(confirmation, cleanCode);
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err, lang));
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setIsGoogleLoading(true);
    try {
      const result = await googleSignIn();
      if (result) {
        onAuthenticated(result.user);
        onClose();
      }
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err, lang));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleChangeNumber = () => {
    clearRecaptchaVerifier();
    setConfirmation(null);
    setOtpCode('');
    setErrorMsg(null);
    setResendCooldown(0);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141B18] p-5 sm:p-6 shadow-2xl border border-[#E4E7E4] dark:border-[#25312C]">
        <div className="w-10 h-1.5 bg-[#D4DBD7] dark:bg-[#34443D] rounded-full mx-auto mb-4 sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/launchericon-192x192_c33b88fd.png"
              alt={t.appName}
              className="w-10 h-10 rounded-xl object-cover shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="min-w-0">
              <h2
                id="auth-modal-title"
                className="text-lg font-bold text-[#141A17] dark:text-[#EEF3F0] leading-snug"
              >
                {t.auth.signInTitle}
              </h2>
              <p className="text-xs text-[#5A6660] dark:text-[#97A8A0] mt-0.5 leading-relaxed">
                {t.auth.signInSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label={t.common.close}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6660] dark:text-[#97A8A0] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2924] transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Inline Error Alert */}
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] border border-[#F4C7C3] dark:border-[#5C2629] text-[#C23B2B] dark:text-[#F87171] text-xs font-medium flex items-start gap-2 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Phone Number OTP Flow */}
        {!confirmation ? (
          <form onSubmit={handleSendOtp} className="space-y-3.5">
            <div>
              <label
                htmlFor="auth-phone-input"
                className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5"
              >
                {t.auth.phoneLoginTitle}
              </label>
              <div className="flex items-stretch gap-2" dir="ltr">
                <select
                  aria-label="Country code"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  disabled={isBusy}
                  className="min-h-[46px] px-2.5 py-2 rounded-xl border border-[#D4DBD7] dark:border-[#2E3C36] bg-white dark:bg-[#1B2420] text-sm font-num font-semibold text-[#141A17] dark:text-[#EEF3F0] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399] shrink-0"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <div className="relative flex-1 min-w-0">
                  <Phone className="w-4 h-4 text-[#6B7670] dark:text-[#869790] absolute top-1/2 -translate-y-1/2 left-3.5 pointer-events-none" />
                  <input
                    id="auth-phone-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    required
                    disabled={isBusy}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder={t.auth.phonePlaceholder}
                    className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-sm font-num text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#7A8680] dark:placeholder:text-[#7E9088] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#5A6660] dark:text-[#97A8A0] mt-1.5 leading-relaxed">
                {t.auth.phoneHint}
              </p>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 flex items-center justify-center gap-2 transition"
            >
              {isSendingOtp ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{t.auth.sendingCode}</span>
                </>
              ) : (
                <>
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>{t.auth.sendCode}</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#18211D] border border-[#E4E7E4] dark:border-[#25312C] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-[#5A6660] dark:text-[#97A8A0]">{t.auth.otpSentTo}</p>
                <p
                  className="text-sm font-bold font-num text-[#141A17] dark:text-[#EEF3F0] mt-0.5"
                  dir="ltr"
                >
                  {formattedPhone}
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleChangeNumber}
                className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:bg-[#ECF5F1] dark:hover:bg-[#102920] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.auth.changeNumber}</span>
              </button>
            </div>

            <div>
              <label
                htmlFor="auth-otp-input"
                className="block text-xs font-semibold text-[#4A5550] dark:text-[#B6C4BD] mb-1.5"
              >
                {t.auth.otpLabel}
              </label>
              <input
                id="auth-otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                required
                disabled={isBusy}
                dir="ltr"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="• • • • • •"
                className="w-full min-h-[52px] px-4 py-2.5 rounded-xl bg-white dark:bg-[#1B2420] border border-[#D4DBD7] dark:border-[#2E3C36] text-center text-xl font-bold font-num tracking-[0.35em] text-[#141A17] dark:text-[#EEF3F0] placeholder:text-[#9AA59F] dark:placeholder:text-[#5B6B63] focus:outline-none focus:border-[#0F6B4A] dark:focus:border-[#34D399]"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy || otpCode.length < 6}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] disabled:opacity-60 flex items-center justify-center gap-2 transition"
            >
              {isVerifyingOtp ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{t.auth.verifying}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{t.auth.verifyAndSignIn}</span>
                </>
              )}
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                disabled={isBusy || resendCooldown > 0}
                onClick={() => void handleSendOtp()}
                className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F6B4A] dark:text-[#34D399] hover:underline disabled:text-[#7A8680] dark:disabled:text-[#7E9088] disabled:no-underline inline-flex items-center gap-1.5 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSendingOtp ? 'animate-spin' : ''}`} />
                <span>
                  {resendCooldown > 0
                    ? `${t.auth.resendIn} ${resendCooldown}s`
                    : t.auth.resendCode}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Invisible Firebase reCAPTCHA Anchor */}
        <div id={recaptchaContainerId} />

        {/* Divider */}
        <div className="my-5 flex items-center gap-3">
          <div className="flex-1 h-px bg-[#E4E7E4] dark:bg-[#25312C]" />
          <span className="text-xs font-medium text-[#6B7670] dark:text-[#869790]">
            {t.auth.orDivider}
          </span>
          <div className="flex-1 h-px bg-[#E4E7E4] dark:bg-[#25312C]" />
        </div>

        {/* Google Sign-In Option */}
        <GoogleSignInButton
          onClick={handleGoogleLogin}
          disabled={isBusy}
          label={isGoogleLoading ? t.common.loading : t.auth.continueWithGoogle}
          className="w-full"
        />

        {/* Offline Continue Escape Hatch */}
        <div className="mt-4 pt-3 border-t border-[#EEF0EE] dark:border-[#1F2925] text-center">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="min-h-[38px] px-3 py-1 text-xs font-medium text-[#5A6660] dark:text-[#97A8A0] hover:text-[#141A17] dark:hover:text-[#EEF3F0] transition"
          >
            {t.auth.continueOffline}
          </button>
        </div>
      </div>
    </div>
  );
};
