import React, { useEffect, useState } from 'react';
import { Building2, CreditCard, Fingerprint, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { BIOMETRIC_PAYMENT_LIMIT_RUPEES } from '../../../shared/financeCatalog';
import { formatCardNumberInput } from '../../../shared/cardCatalog';
import { PaymentKind } from '../../../shared/paymentValidation';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { formatINR } from '../../utils/formatters';
import { AcademicDemoNotice } from './AcademicDemoNotice';
import { BottomSheet } from './BottomSheet';
import { PinInput } from './PinInput';

export type PaymentRailMethod = 'UPI' | 'Debit Card' | 'NetBanking';

export interface AuthorizedGrantPayload {
  authGrantId: string;
  authMethod: 'mpin' | 'biometric' | 'debit_otp' | 'netbanking';
}

interface AuthorizationSheetProps {
  open: boolean;
  onClose: () => void;
  amount: number;
  title: string;
  subtitle: string;
  paymentKind: PaymentKind;
  paymentMethod?: PaymentRailMethod;
  bankLabel?: string;
  beneficiaryName?: string;
  onAuthorized: (grant?: AuthorizedGrantPayload) => Promise<void> | void;
}

const NETBANKING_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Federal Bank',
  'IDFC FIRST Bank',
];

export const AuthorizationSheet: React.FC<AuthorizationSheetProps> = ({
  open,
  onClose,
  amount,
  title,
  subtitle,
  paymentKind,
  paymentMethod = 'UPI',
  bankLabel,
  beneficiaryName,
  onAuthorized,
}) => {
  const { state } = useApp();
  const [mpin, setMpin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Debit card simulated authorization (CVV is NEVER collected or stored)
  const [debitNumber, setDebitNumber] = useState('');
  const [debitExpiry, setDebitExpiry] = useState('');
  const [debitName, setDebitName] = useState('');
  const [debitStep, setDebitStep] = useState<'card' | 'otp'>('card');
  const [debitOtp, setDebitOtp] = useState('');

  // Net Banking simulated authorization (never asks for bank password/login)
  const [nbBank, setNbBank] = useState(NETBANKING_BANKS[0]);
  const [nbAccount, setNbAccount] = useState('');
  const [nbIfsc, setNbIfsc] = useState('');
  const [nbConfirmed, setNbConfirmed] = useState(false);

  const bioLimit = state.biometricPaymentLimit ?? BIOMETRIC_PAYMENT_LIMIT_RUPEES;
  const biometricAllowedByAmount = amount <= bioLimit;
  const canUseBiometric = state.authState.biometricEnabled && biometricAllowedByAmount;

  useEffect(() => {
    if (!open) {
      setMpin('');
      setError('');
      setDebitStep('card');
      setDebitOtp('');
      setNbConfirmed(false);
    }
  }, [open, paymentMethod]);

  const resetAndClose = () => {
    if (busy) return;
    setMpin('');
    setError('');
    setDebitStep('card');
    setDebitOtp('');
    setNbConfirmed(false);
    onClose();
  };

  const handleConfirmMpin = async () => {
    if (busy) return;
    if (mpin.length !== 4) {
      setError('Enter your 4-digit RUPYO MPIN.');
      return;
    }
    setBusy(true);
    setError('');
    const authRes = await authService.authorizePayment({
      method: 'mpin',
      paymentKind,
      amount,
      purpose: paymentMethod,
      mpin,
    });
    if (!authRes.authorized || !authRes.authGrantId) {
      setBusy(false);
      setError(authRes.message || 'Incorrect 4-digit MPIN.');
      return;
    }
    try {
      await onAuthorized({ authGrantId: authRes.authGrantId, authMethod: 'mpin' });
    } finally {
      setBusy(false);
      setMpin('');
    }
  };

  const handleBiometric = async () => {
    if (busy) return;
    if (!biometricAllowedByAmount) {
      setError(`Device biometric approval is available only up to ${formatINR(bioLimit)}. Enter your MPIN.`);
      return;
    }
    setBusy(true);
    setError('');
    const bioRes = await authService.verifyDeviceBiometric();
    if (!bioRes.ok) {
      setBusy(false);
      setError(bioRes.message);
      return;
    }
    const authRes = await authService.authorizePayment({
      method: 'biometric',
      paymentKind,
      amount,
      purpose: paymentMethod,
    });
    if (!authRes.authorized || !authRes.authGrantId) {
      setBusy(false);
      setError(authRes.message || 'Biometric authorization was declined. Use your MPIN.');
      return;
    }
    try {
      await onAuthorized({ authGrantId: authRes.authGrantId, authMethod: 'biometric' });
    } finally {
      setBusy(false);
      setMpin('');
    }
  };

  const handleDebitContinue = () => {
    const digits = debitNumber.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) {
      setError('Enter a valid debit card number.');
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(debitExpiry.trim())) {
      setError('Enter expiry as MM/YY.');
      return;
    }
    if (debitName.trim().length < 2) {
      setError('Enter cardholder name.');
      return;
    }
    setError('');
    setDebitStep('otp');
  };

  const handleDebitAuthorize = async () => {
    if (busy) return;
    if (debitOtp.length !== 6) {
      setError('Enter the 6-digit simulated verification code.');
      return;
    }
    if (mpin.length !== 4) {
      setError('Enter your 4-digit RUPYO MPIN.');
      return;
    }
    setBusy(true);
    setError('');
    const digits = debitNumber.replace(/\D/g, '');
    const authRes = await authService.authorizePayment({
      method: 'debit_otp',
      paymentKind,
      amount,
      purpose: 'Debit Card',
      mpin,
      cardLast4: digits.slice(-4),
      simulatedOtp: debitOtp,
    });
    if (!authRes.authorized || !authRes.authGrantId) {
      setBusy(false);
      setError(authRes.message || 'Simulated card authorization failed.');
      return;
    }
    try {
      await onAuthorized({ authGrantId: authRes.authGrantId, authMethod: 'debit_otp' });
    } finally {
      setBusy(false);
      setDebitOtp('');
      setMpin('');
      setDebitStep('card');
    }
  };

  const handleNetBankingAuthorize = async () => {
    if (busy) return;
    if (mpin.length !== 4) {
      setError('Enter your 4-digit RUPYO MPIN.');
      return;
    }
    if (!nbConfirmed) {
      setError('Confirm the simulated net banking instruction to proceed.');
      return;
    }
    setBusy(true);
    setError('');
    const authRes = await authService.authorizePayment({
      method: 'netbanking',
      paymentKind,
      amount,
      purpose: 'NetBanking',
      mpin,
      bankName: nbBank,
      confirmed: true,
    });
    if (!authRes.authorized || !authRes.authGrantId) {
      setBusy(false);
      setError(authRes.message || 'Unable to authorize net banking request.');
      return;
    }
    try {
      await onAuthorized({ authGrantId: authRes.authGrantId, authMethod: 'netbanking' });
    } finally {
      setBusy(false);
      setMpin('');
      setNbConfirmed(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={resetAndClose} title={title} subtitle={subtitle}>
      <div className="space-y-5">
        <div className="p-4 rounded-2xl neo-inset flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--rupyo-muted)]">Authorizing Amount</p>
            <p className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">{formatINR(amount)}</p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--rupyo-success)] shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span>{paymentMethod === 'NetBanking' ? 'Net Banking' : paymentMethod}</span>
          </div>
        </div>

        <AcademicDemoNotice compact />

        {/* Distinct UI 1: UPI */}
        {paymentMethod === 'UPI' && (
          <div className="space-y-4">
            {bankLabel && (
              <div className="flex items-center gap-2 text-xs text-[var(--rupyo-muted)] px-1">
                <Smartphone className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0" />
                <span className="truncate">{bankLabel}</span>
              </div>
            )}

            <div className="space-y-3">
              <label className="text-sm font-medium text-[var(--rupyo-text)] flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[var(--rupyo-muted)]" />
                  <span>Enter 4-Digit RUPYO MPIN</span>
                </span>
                {state.demoVaultActive && (
                  <span className="text-[11px] font-medium text-[var(--rupyo-muted)] tabular-nums">
                    Demo Vault: 0000
                  </span>
                )}
              </label>
              <PinInput
                length={4}
                value={mpin}
                onChange={(next) => {
                  setMpin(next);
                  if (error) setError('');
                }}
                masked
                label="4-digit MPIN"
              />
              <p className="text-[11px] text-[var(--rupyo-muted)]">
                Simulated authorization using your RUPYO MPIN. Your bank UPI PIN is never requested.
              </p>
              {error && <p className="text-xs text-[var(--rupyo-crimson)] leading-relaxed">{error}</p>}
            </div>

            {!biometricAllowedByAmount && (
              <p className="text-[11px] text-[var(--rupyo-amber)] px-3 py-2 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/25">
                Device biometric approval is available only for payments up to {formatINR(bioLimit)}. Enter your MPIN to continue.
              </p>
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={busy || mpin.length !== 4}
                onClick={handleConfirmMpin}
                className="w-full btn-primary flex items-center justify-center disabled:opacity-45 transition-opacity"
              >
                {busy ? 'Processing payment...' : `Authorize & Pay ${formatINR(amount)}`}
              </button>

              {canUseBiometric && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBiometric}
                  className="w-full btn-secondary flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
                  <span>Device Biometric Approval</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Distinct UI 2: Debit Card (no CVV collected) */}
        {paymentMethod === 'Debit Card' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[var(--rupyo-muted)]">
              <CreditCard className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
              <span>Simulated card checkout · CVV is never requested or stored.</span>
            </div>

            {debitStep === 'card' ? (
              <>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="dc-num">
                      Debit Card Number
                    </label>
                    <input
                      id="dc-num"
                      type="tel"
                      inputMode="numeric"
                      value={debitNumber}
                      onChange={(e) => {
                        setDebitNumber(formatCardNumberInput(e.target.value));
                        if (error) setError('');
                      }}
                      placeholder="4111 1111 1111 1111"
                      className="rupyo-input w-full text-sm tabular-nums"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="dc-exp">
                        Expiry (MM/YY)
                      </label>
                      <input
                        id="dc-exp"
                        type="text"
                        maxLength={5}
                        value={debitExpiry}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
                          setDebitExpiry(raw.length > 2 ? `${raw.slice(0, 2)}/${raw.slice(2)}` : raw);
                          if (error) setError('');
                        }}
                        placeholder="08/29"
                        className="rupyo-input w-full text-sm tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="dc-name">
                        Cardholder Name
                      </label>
                      <input
                        id="dc-name"
                        type="text"
                        value={debitName}
                        onChange={(e) => {
                          setDebitName(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="Name on card"
                        className="rupyo-input w-full text-sm"
                      />
                    </div>
                  </div>
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button type="button" onClick={handleDebitContinue} className="w-full btn-primary">
                  Continue to Verification
                </button>
              </>
            ) : (
              <>
                <div className="space-y-3">
                  <p className="text-xs text-[var(--rupyo-muted)]">
                    Enter a 6-digit simulated verification code for card ending{' '}
                    <span className="font-mono-tabular text-[var(--rupyo-text)]">
                      {debitNumber.replace(/\D/g, '').slice(-4)}
                    </span>
                    . This is simulated and not sent by your bank.
                  </p>
                  <PinInput
                    length={6}
                    value={debitOtp}
                    onChange={(next) => {
                      setDebitOtp(next);
                      if (error) setError('');
                    }}
                    label="6-digit simulated code"
                  />
                  <div className="space-y-2.5 pt-2">
                    <label className="text-sm font-medium text-[var(--rupyo-text)] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-[var(--rupyo-muted)]" />
                        <span>Enter 4-Digit RUPYO MPIN</span>
                      </span>
                      {state.demoVaultActive && (
                        <span className="text-[11px] font-medium text-[var(--rupyo-muted)] tabular-nums">
                          Demo Vault: 0000
                        </span>
                      )}
                    </label>
                    <PinInput
                      length={4}
                      value={mpin}
                      onChange={(next) => {
                        setMpin(next);
                        if (error) setError('');
                      }}
                      masked
                      label="4-digit MPIN"
                    />
                  </div>
                  {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                </div>
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMpin('');
                      setError('');
                      setDebitStep('card');
                    }}
                    className="btn-secondary px-4"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busy || debitOtp.length !== 6 || mpin.length !== 4}
                    onClick={handleDebitAuthorize}
                    className="flex-1 btn-primary disabled:opacity-45"
                  >
                    {busy ? 'Processing payment...' : `Pay ${formatINR(amount)}`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Distinct UI 3: Net Banking (never requests bank passwords/OTPs) */}
        {paymentMethod === 'NetBanking' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[var(--rupyo-muted)]">
              <Building2 className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
              <span>Simulated bank transfer confirmation · Passwords are never requested.</span>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="nb-bank">
                  Select Bank
                </label>
                <select
                  id="nb-bank"
                  value={nbBank}
                  onChange={(e) => setNbBank(e.target.value)}
                  className="rupyo-input w-full text-sm"
                >
                  {NETBANKING_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="nb-acct">
                    Account (Optional)
                  </label>
                  <input
                    id="nb-acct"
                    type="text"
                    value={nbAccount}
                    onChange={(e) => setNbAccount(e.target.value)}
                    placeholder="•••• 4021"
                    className="rupyo-input w-full text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="nb-ifsc">
                    IFSC (Optional)
                  </label>
                  <input
                    id="nb-ifsc"
                    type="text"
                    value={nbIfsc}
                    onChange={(e) => setNbIfsc(e.target.value.toUpperCase())}
                    placeholder="HDFC0000123"
                    className="rupyo-input w-full text-sm uppercase"
                  />
                </div>
              </div>
              {beneficiaryName && (
                <p className="text-xs text-[var(--rupyo-muted)]">
                  Beneficiary: <span className="text-[var(--rupyo-text)] font-medium">{beneficiaryName}</span>
                </p>
              )}
              <div className="space-y-2.5 pt-2">
                <label className="text-sm font-medium text-[var(--rupyo-text)] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[var(--rupyo-muted)]" />
                    <span>Enter 4-Digit RUPYO MPIN</span>
                  </span>
                  {state.demoVaultActive && (
                    <span className="text-[11px] font-medium text-[var(--rupyo-muted)] tabular-nums">
                      Demo Vault: 0000
                    </span>
                  )}
                </label>
                <PinInput
                  length={4}
                  value={mpin}
                  onChange={(next) => {
                    setMpin(next);
                    if (error) setError('');
                  }}
                  masked
                  label="4-digit MPIN"
                />
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[var(--rupyo-muted)] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={nbConfirmed}
                  onChange={(e) => {
                    setNbConfirmed(e.target.checked);
                    if (error) setError('');
                  }}
                  className="mt-0.5 accent-[var(--rupyo-accent)]"
                />
                <span>I confirm this simulated net banking payment of {formatINR(amount)}. No real bank login is used.</span>
              </label>
              {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
            </div>

            <button
              type="button"
              disabled={busy || !nbConfirmed || mpin.length !== 4}
              onClick={handleNetBankingAuthorize}
              className="w-full btn-primary disabled:opacity-45"
            >
              {busy ? 'Processing payment...' : `Confirm & Pay ${formatINR(amount)}`}
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
