export type RedactedDataType =
  | 'OTP'
  | 'MPIN'
  | 'CARD_NUMBER'
  | 'CVV'
  | 'BANK_ACCOUNT';

export interface RedactionResult {
  redactedText: string;
  redactedTypes: RedactedDataType[];
}

function addType(types: Set<RedactedDataType>, type: RedactedDataType) {
  types.add(type);
}

function isLikelyCardNumber(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 13 && digits.length <= 19;
}

/**
 * Redacts sensitive customer details (OTPs, MPINs, full card numbers, CVVs,
 * and full bank account numbers) server-side before forwarding text to Gemini
 * or persisting customer messages in support ticket history.
 *
 * Preserves ordinary currency amounts (₹1,450), dates, ticket IDs (SUP-123456),
 * and alphanumeric UPI reference tokens (e.g. UPI634109823411).
 */
export function redactSensitiveText(input: string): RedactionResult {
  let text = String(input ?? '');
  const found = new Set<RedactedDataType>();

  // 1. Explicit CVV / CVC / security code mentions (3–4 digits)
  text = text.replace(
    /\b(cvv2?|cvc2?|security\s+code|card\s+code)(\s*(?:is|was|:|=|-|#)?\s*)(\d{3,4})\b/gi,
    (_m, label: string, sep: string) => {
      addType(found, 'CVV');
      return `${label}${sep}[REDACTED_CVV]`;
    }
  );

  // 2. Explicit MPIN / PIN mentions (4–6 digits)
  text = text.replace(
    /\b(m-?pin|atm\s*pin|upi\s*pin|debit\s*pin|transaction\s*pin|security\s*pin|pin)(\s*(?:is|was|:|=|-|number\s+is|code\s+is)?\s*)(\d{4,6})\b/gi,
    (_m, label: string, sep: string) => {
      addType(found, 'MPIN');
      return `${label}${sep}[REDACTED_MPIN]`;
    }
  );

  // 3. Explicit OTP / verification code mentions (4–8 digits)
  text = text.replace(
    /\b(otp|one[\s-]?time\s+password|verification\s+code|auth(?:entication)?\s+code|security\s+code|passcode|sms\s+code)(\s*(?:is|was|:|=|-|code\s+is|number\s+is)?\s*)(\d{4,8})\b/gi,
    (_m, label: string, sep: string) => {
      addType(found, 'OTP');
      return `${label}${sep}[REDACTED_OTP]`;
    }
  );

  // Reverse phrasing: "567890 is my OTP" / "1234 is the MPIN"
  text = text.replace(
    /\b(\d{4,8})(\s+(?:is|was)\s+(?:my|the|our)?\s*)(otp|one[\s-]?time\s+password|verification\s+code)\b/gi,
    (_m, _digits: string, mid: string, label: string) => {
      addType(found, 'OTP');
      return `[REDACTED_OTP]${mid}${label}`;
    }
  );
  text = text.replace(
    /\b(\d{4,6})(\s+(?:is|was)\s+(?:my|the|our)?\s*)(m-?pin|upi\s*pin|atm\s*pin|pin)\b/gi,
    (_m, _digits: string, mid: string, label: string) => {
      addType(found, 'MPIN');
      return `[REDACTED_MPIN]${mid}${label}`;
    }
  );
  text = text.replace(
    /\b(\d{3,4})(\s+(?:is|was)\s+(?:my|the|our)?\s*)(cvv2?|cvc2?)\b/gi,
    (_m, _digits: string, mid: string, label: string) => {
      addType(found, 'CVV');
      return `[REDACTED_CVV]${mid}${label}`;
    }
  );

  // 4. Explicit bank account number mentions (9–18 digits, allowing spaces/hyphens)
  text = text.replace(
    /\b(bank\s+account(?:\s+no\.?|\s+number)?|account\s+(?:no\.?|number|#)|a\/c(?:\s+no\.?)?|acct(?:\s+no\.?)?|acc(?:\s+no\.?))(\s*(?:is|was|:|=|-)?\s*)(\d[\d\s-]{7,20}\d)\b/gi,
    (_m, label: string, sep: string, candidate: string) => {
      const digits = candidate.replace(/\D/g, '');
      if (digits.length >= 9 && digits.length <= 18) {
        addType(found, 'BANK_ACCOUNT');
        return `${label}${sep}[REDACTED_ACCOUNT]`;
      }
      return _m;
    }
  );

  // 5. Full card numbers (13–19 digits, spaced/hyphenated or continuous)
  // Negative lookbehind avoids mangling prefixed tokens like UPI634109823411 or SUP-123456
  text = text.replace(
    /(?<![A-Za-z0-9₹])(?:\d[\s-]?){13,19}(?![A-Za-z0-9])/g,
    (candidate: string) => {
      const trimmed = candidate.trim();
      const leading = candidate.slice(0, candidate.indexOf(trimmed));
      const trailing = candidate.slice(candidate.indexOf(trimmed) + trimmed.length);
      if (isLikelyCardNumber(trimmed)) {
        addType(found, 'CARD_NUMBER');
        return `${leading}[REDACTED_CARD]${trailing}`;
      }
      return candidate;
    }
  );

  // 6. Unlabeled standalone 10–18 digit bank account-like strings (not currency, not prefixed ref IDs)
  text = text.replace(
    /(?<![A-Za-z0-9₹,])\d{11,18}(?![A-Za-z0-9])/g,
    () => {
      addType(found, 'BANK_ACCOUNT');
      return '[REDACTED_ACCOUNT]';
    }
  );

  return {
    redactedText: text,
    redactedTypes: Array.from(found),
  };
}
