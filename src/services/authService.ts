import { PaymentKind } from '../../shared/paymentValidation';
import { AppState } from '../types';
import { apiFetch, setAuthToken } from './apiClient';

export interface OtpSendResult {
  success: boolean;
  otpSessionId?: string;
  authMode: 'development' | 'external_adapter';
  expiresInSeconds: number;
  resendAfterSeconds: number;
  message: string;
  devOtp?: string;
  code?: string;
}

export interface OtpVerifyResult {
  verified: boolean;
  message: string;
  remainingAttempts?: number;
  accountExists?: boolean;
  memberFirstName?: string | null;
  signupTicket?: string;
  signupTicketExpiresInSeconds?: number;
}

export interface WebAuthnResult {
  supported: boolean;
  ok: boolean;
  credentialId?: string;
  cancelled?: boolean;
  message: string;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(str: string): Uint8Array {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const bin = atob(base64 + pad);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

export const authService = {
  async sendOtp(
    mobile: string,
    purpose: 'login' | 'signup' | 'card_control' | 'mpin_change' | 'mpin_reset' | 'card_remove' = 'login'
  ): Promise<OtpSendResult> {
    try {
      return await apiFetch<OtpSendResult>('/api/auth/otp/send', {
        method: 'POST',
        body: { mobile, purpose },
      });
    } catch (err) {
      const e = err as Error & { payload?: Partial<OtpSendResult> };
      return {
        success: false,
        authMode: e.payload?.authMode ?? 'external_adapter',
        expiresInSeconds: 0,
        resendAfterSeconds: e.payload?.resendAfterSeconds ?? 0,
        message: e.message || 'Unable to generate verification OTP.',
        code: e.payload?.code,
      };
    }
  },

  async verifyOtp(params: {
    otpSessionId: string;
    mobile: string;
    purpose: 'login' | 'signup' | 'card_control' | 'mpin_change' | 'mpin_reset' | 'card_remove';
    otp: string;
  }): Promise<OtpVerifyResult> {
    try {
      return await apiFetch<OtpVerifyResult>('/api/auth/otp/verify', {
        method: 'POST',
        body: params,
      });
    } catch (err) {
      const e = err as Error & { payload?: Partial<OtpVerifyResult> };
      return {
        verified: false,
        message: e.message || 'OTP verification failed.',
        remainingAttempts: e.payload?.remainingAttempts,
      };
    }
  },

  async loginWithMpin(mobile: string, mpin: string): Promise<{ token: string; state: AppState }> {
    const res = await apiFetch<{ token: string; state: AppState }>('/api/auth/login-mpin', {
      method: 'POST',
      body: { mobile, mpin },
    });
    setAuthToken(res.token);
    return res;
  },

  async completeSignup(params: {
    mobile: string;
    fullName: string;
    email: string;
    pan: string;
    mpin: string;
    confirmMpin: string;
    biometricEnabled: boolean;
    forceLowScore?: boolean;
    signupTicket: string;
  }): Promise<{ token: string; state: AppState }> {
    const res = await apiFetch<{ token: string; state: AppState }>('/api/auth/signup-complete', {
      method: 'POST',
      body: params,
    });
    setAuthToken(res.token);
    return res;
  },

  async updateEmail(email: string): Promise<{ state: AppState; message: string }> {
    return apiFetch<{ state: AppState; message: string }>('/api/profile/email', {
      method: 'PUT',
      body: { email },
    });
  },

  async updateFullName(fullName: string): Promise<{ ok: boolean; message: string; state: AppState }> {
    return apiFetch<{ ok: boolean; message: string; state: AppState }>('/api/profile/name', {
      method: 'PUT',
      body: { fullName },
    });
  },

  async revokeOtherSessions(): Promise<{ ok: boolean; revokedCount: number; state: AppState }> {
    return apiFetch<{ ok: boolean; revokedCount: number; state: AppState }>('/api/auth/sessions/revoke-others', {
      method: 'POST',
    });
  },

  async exportMyData(): Promise<Record<string, unknown>> {
    return apiFetch<Record<string, unknown>>('/api/account/export', {
      method: 'GET',
    });
  },

  async deleteAccount(params: {
    mpin: string;
    confirmation: string;
  }): Promise<{
    ok: boolean;
    summary: {
      personalDataRemoved: boolean;
      sessionsRevoked: boolean;
      mandatesCancelledCount: number;
      retainedRecordsNote: string;
    };
  }> {
    return apiFetch('/api/account', {
      method: 'DELETE',
      body: params,
    });
  },

  async sendEmailOtp(): Promise<
    OtpSendResult & { maskedEmail?: string; providerConfigured?: boolean; state?: AppState }
  > {
    try {
      return await apiFetch<
        OtpSendResult & { maskedEmail?: string; providerConfigured?: boolean; state?: AppState }
      >('/api/auth/email-otp/send', {
        method: 'POST',
      });
    } catch (err) {
      const e = err as Error & {
        payload?: Partial<OtpSendResult & { maskedEmail?: string; providerConfigured?: boolean }>;
      };
      return {
        success: false,
        authMode: e.payload?.authMode ?? 'external_adapter',
        providerConfigured: e.payload?.providerConfigured,
        expiresInSeconds: 0,
        resendAfterSeconds: e.payload?.resendAfterSeconds ?? 0,
        maskedEmail: e.payload?.maskedEmail,
        message: e.message || 'Unable to generate email verification OTP.',
      };
    }
  },

  async verifyEmailOtp(params: {
    otpSessionId: string;
    otp: string;
  }): Promise<OtpVerifyResult & { state?: AppState }> {
    try {
      return await apiFetch<OtpVerifyResult & { state?: AppState }>('/api/auth/email-otp/verify', {
        method: 'POST',
        body: params,
      });
    } catch (err) {
      const e = err as Error & { payload?: Partial<OtpVerifyResult> };
      return {
        verified: false,
        message: e.message || 'Email OTP verification failed.',
        remainingAttempts: e.payload?.remainingAttempts,
      };
    }
  },

  async quickAccessMember(mobile = '9820451930'): Promise<{ token: string; state: AppState }> {
    const res = await apiFetch<{ token: string; state: AppState }>('/api/auth/quick-access', {
      method: 'POST',
      body: { mobile },
    });
    setAuthToken(res.token);
    return res;
  },

  async verifyMpin(mpin: string): Promise<{ verified: boolean; message?: string }> {
    try {
      const res = await apiFetch<{ verified: boolean }>('/api/auth/verify-mpin', {
        method: 'POST',
        body: { mpin },
      });
      return { verified: res.verified };
    } catch (err) {
      return { verified: false, message: err instanceof Error ? err.message : 'Incorrect MPIN.' };
    }
  },

  async authorizePayment(params: {
    method: 'mpin' | 'biometric' | 'debit_otp' | 'netbanking';
    paymentKind: PaymentKind;
    amount: number;
    purpose?: string;
    mpin?: string;
    cardLast4?: string;
    simulatedOtp?: string;
    bankName?: string;
    confirmed?: boolean;
  }): Promise<{ authorized: boolean; authGrantId?: string; paymentKind?: PaymentKind; message?: string; code?: string }> {
    try {
      const res = await apiFetch<{ authorized: boolean; authGrantId: string; paymentKind?: PaymentKind }>('/api/auth/authorize-payment', {
        method: 'POST',
        body: params,
      });
      return { authorized: res.authorized, authGrantId: res.authGrantId, paymentKind: res.paymentKind };
    } catch (err) {
      const e = err as Error & { payload?: { code?: string; error?: string } };
      return {
        authorized: false,
        code: e.payload?.code,
        message: e.payload?.error || e.message || 'Authorization failed.',
      };
    }
  },

  async verifyCurrentMpin(
    currentMpin: string
  ): Promise<{ verified: boolean; changeTicket?: string; expiresInSeconds?: number; error?: string }> {
    return apiFetch<{ verified: boolean; changeTicket: string; expiresInSeconds: number }>(
      '/api/auth/mpin/change/verify-current',
      {
        method: 'POST',
        body: { currentMpin },
      }
    );
  },

  async completeMpinChange(params: {
    changeTicket: string;
    newMpin: string;
    confirmMpin: string;
    otpSessionId: string;
    otp: string;
  }): Promise<{ ok: boolean; message: string; state: AppState }> {
    return apiFetch<{ ok: boolean; message: string; state: AppState }>('/api/auth/mpin/change/complete', {
      method: 'POST',
      body: params,
    });
  },

  async completeForgotMpin(params: {
    mobile?: string;
    otpSessionId: string;
    otp: string;
    newMpin: string;
    confirmMpin: string;
  }): Promise<{ ok: boolean; message: string; token?: string; state: AppState }> {
    const res = await apiFetch<{ ok: boolean; message: string; token?: string; state: AppState }>(
      '/api/auth/mpin/forgot/complete',
      {
        method: 'POST',
        body: params,
      }
    );
    if (res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async isPlatformBiometricSupported(): Promise<boolean> {
    if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
      return false;
    }
    try {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      return false;
    }
  },

  async registerDeviceBiometric(mobile: string, fullName: string): Promise<WebAuthnResult> {
    const supported = await this.isPlatformBiometricSupported();
    if (!supported) {
      return {
        supported: false,
        ok: false,
        message: 'Platform biometric authenticator is unavailable on this browser/device. Use your 4-digit MPIN instead.',
      };
    }

    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userIdBytes = new TextEncoder().encode(mobile);
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'RUPYO FinTech', id: window.location.hostname },
          user: {
            id: userIdBytes,
            name: `+91${mobile}`,
            displayName: fullName || 'RUPYO Member',
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 45000,
        },
      })) as PublicKeyCredential | null;

      if (!cred) {
        return { supported: true, ok: false, cancelled: true, message: 'Biometric setup was cancelled.' };
      }

      const credentialId = bufferToBase64Url(cred.rawId);
      await apiFetch('/api/auth/webauthn/register', {
        method: 'POST',
        body: { credentialId },
      });
      return { supported: true, ok: true, credentialId, message: 'Device biometric enrolled securely.' };
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        return {
          supported: true,
          ok: false,
          cancelled: true,
          message: 'Biometric prompt was cancelled or timed out. Use MPIN fallback.',
        };
      }
      return {
        supported: true,
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to register device biometric in this environment.',
      };
    }
  },

  async verifyDeviceBiometric(credentialHint?: string): Promise<WebAuthnResult> {
    const supported = await this.isPlatformBiometricSupported();
    if (!supported) {
      return {
        supported: false,
        ok: false,
        message: 'Device biometric hardware not available in this browser — enter 4-digit MPIN.',
      };
    }

    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const allowCredentials: PublicKeyCredentialDescriptor[] | undefined = credentialHint
        ? [{ type: 'public-key', id: base64UrlToUint8Array(credentialHint) as BufferSource }]
        : undefined;

      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge,
          userVerification: 'required',
          timeout: 45000,
          ...(allowCredentials ? { allowCredentials } : {}),
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        return { supported: true, ok: false, cancelled: true, message: 'Biometric check cancelled.' };
      }
      return {
        supported: true,
        ok: true,
        credentialId: bufferToBase64Url(assertion.rawId),
        message: 'Device biometric verified.',
      };
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        return {
          supported: true,
          ok: false,
          cancelled: true,
          message: 'Biometric prompt cancelled or failed. Authorize with MPIN.',
        };
      }
      return {
        supported: true,
        ok: false,
        message: 'Device biometric verification unavailable here. Authorize with MPIN.',
      };
    }
  },
};
