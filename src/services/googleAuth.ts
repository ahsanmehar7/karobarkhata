import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  linkWithPopup,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  ConfirmationResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { Language } from '../types';
import { getT } from '../i18n';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SCOPES.forEach((scope) => provider.addScope(scope));
  return provider;
}

let isSigningIn = false;
// Strictly in-memory token cache (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let activeRecaptchaContainerId: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.(null);
    }
  });
};

export const subscribeFirebaseUser = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      cachedAccessToken = null;
    }
    callback(user);
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const provider = createGoogleProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Google Sign-In');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

/**
 * Links Google OAuth (including Drive scope) to an already signed-in Phone Auth user,
 * or re-authenticates Google to refresh the in-memory Drive access token.
 */
export const connectGoogleForCurrentUser = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  const current = auth.currentUser;
  const hasGoogleProvider = Boolean(
    current?.providerData.some((p) => p.providerId === 'google.com')
  );

  if (current && !hasGoogleProvider) {
    try {
      isSigningIn = true;
      const provider = createGoogleProvider();
      const result = await linkWithPopup(current, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Failed to get access token from Google account linking');
      }
      cachedAccessToken = credential.accessToken;
      return { user: result.user, accessToken: cachedAccessToken };
    } finally {
      isSigningIn = false;
    }
  }

  return googleSignIn();
};

/**
 * Normalizes a country dialing code and local phone number into strict E.164 format (+[1-9][0-9]{7,14}).
 */
export function normalizePhoneToE164(countryCode: string, localInput: string): string | null {
  const trimmed = localInput.trim();
  if (!trimmed) return null;

  // Allow user to paste a full international number starting with +
  if (trimmed.startsWith('+')) {
    const cleanedFull = '+' + trimmed.slice(1).replace(/\D/g, '');
    return /^\+[1-9]\d{7,14}$/.test(cleanedFull) ? cleanedFull : null;
  }

  const cleanCode = '+' + countryCode.replace(/\D/g, '');
  // Strip spaces, dashes, brackets, and leading trunk zeros (e.g. 0300... -> 300...)
  const cleanLocal = trimmed.replace(/\D/g, '').replace(/^0+/, '');
  if (!cleanLocal) return null;

  const combined = `${cleanCode}${cleanLocal}`;
  return /^\+[1-9]\d{7,14}$/.test(combined) ? combined : null;
}

export function clearRecaptchaVerifier(): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore already-cleared widget errors
    }
    activeRecaptchaVerifier = null;
    activeRecaptchaContainerId = null;
  }
}

export async function sendPhoneOtp(
  phoneE164: string,
  recaptchaContainerId: string,
  lang: Language
): Promise<ConfirmationResult> {
  if (!/^\+[1-9]\d{7,14}$/.test(phoneE164)) {
    throw new Error('auth/invalid-phone-number');
  }

  auth.languageCode = lang === 'ur' ? 'ur' : 'en';

  // Always recreate verifier if container changed or after an error
  if (activeRecaptchaVerifier && activeRecaptchaContainerId !== recaptchaContainerId) {
    clearRecaptchaVerifier();
  }

  const containerEl =
    typeof document !== 'undefined' ? document.getElementById(recaptchaContainerId) : null;
  if (!containerEl) {
    throw new Error('reCAPTCHA container not mounted');
  }

  if (!activeRecaptchaVerifier) {
    activeRecaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
      'expired-callback': () => {
        clearRecaptchaVerifier();
      },
    });
    activeRecaptchaContainerId = recaptchaContainerId;
  }

  try {
    isSigningIn = true;
    const confirmation = await signInWithPhoneNumber(auth, phoneE164, activeRecaptchaVerifier);
    return confirmation;
  } catch (err) {
    // Reset widget cleanly so subsequent retries render without duplicate-widget errors
    clearRecaptchaVerifier();
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function verifyPhoneOtp(
  confirmation: ConfirmationResult,
  otpCode: string
): Promise<User> {
  const cleanCode = otpCode.replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('auth/invalid-verification-code');
  }

  try {
    isSigningIn = true;
    const credential = await confirmation.confirm(cleanCode);
    clearRecaptchaVerifier();
    return credential.user;
  } finally {
    isSigningIn = false;
  }
}

export function mapAuthErrorMessage(error: unknown, lang: Language): string {
  const t = getT(lang);
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : error instanceof Error
        ? error.message
        : '';

  if (code.includes('auth/invalid-phone-number') || code.includes('auth/missing-phone-number')) {
    return t.auth.invalidPhoneError;
  }
  if (code.includes('auth/invalid-verification-code')) {
    return t.auth.wrongOtpError;
  }
  if (code.includes('auth/code-expired') || code.includes('auth/session-expired')) {
    return t.auth.otpExpiredError;
  }
  if (code.includes('auth/too-many-requests') || code.includes('auth/quota-exceeded')) {
    return t.auth.tooManyRequestsError;
  }
  if (code.includes('auth/operation-not-allowed')) {
    return t.auth.phoneProviderDisabledError;
  }
  if (code.includes('auth/billing-not-enabled')) {
    return t.auth.phoneBillingError;
  }
  if (code.includes('auth/popup-closed-by-user') || code.includes('auth/cancelled-popup-request')) {
    return t.auth.popupClosedError;
  }
  if (
    code.includes('auth/credential-already-in-use') ||
    code.includes('auth/email-already-in-use')
  ) {
    return t.auth.credentialInUseError;
  }
  if (code.includes('auth/network-request-failed')) {
    return t.auth.networkError;
  }

  return t.auth.genericAuthError;
}

export function isPhoneOnlyUser(user: User | null): boolean {
  if (!user) return false;
  const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');
  const hasPhone =
    Boolean(user.phoneNumber) || user.providerData.some((p) => p.providerId === 'phone');
  return hasPhone && !hasGoogle;
}

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  clearRecaptchaVerifier();
  await auth.signOut();
};
