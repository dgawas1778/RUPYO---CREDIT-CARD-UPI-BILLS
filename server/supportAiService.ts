import { GoogleGenAI } from '@google/genai';
import type Database from 'better-sqlite3';

export type SupportEngine = 'gemini' | 'guided_fallback';

export type GrievanceCategory =
  | 'Failed Payment'
  | 'Cashback Not Received'
  | 'Incorrect Transaction'
  | 'Bill Discrepancy'
  | 'OTP Issue'
  | 'MPIN Issue'
  | 'Login & Registration'
  | 'Bank Account Linking'
  | 'Rewards & Vouchers'
  | 'QR Payment'
  | 'General Support';

export interface SupportMessageRecord {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  body: string;
  engine?: SupportEngine | null;
  redactedTypes?: string[];
  createdAt: number;
}

export interface SupportReplyResult {
  reply: string;
  category: GrievanceCategory;
  needsEscalation: boolean;
  referencedTxnIds: string[];
  engine: SupportEngine;
  modelUsed?: string;
}

export const SUPPORT_WELCOME_MESSAGE =
  'Your support ticket has been generated successfully. Please describe your concern. Our support assistant will guide you through the resolution process here.';

export const SUPPORT_ESCALATION_PROMPT =
  'This issue requires additional assistance. Would you like us to escalate your ticket to Tier-2 support?';

export function getSupportModelName(): string {
  return (process.env.GEMINI_SUPPORT_MODEL || '').trim() || 'gemini-helium';
}

export function classifyGrievance(text: string): GrievanceCategory {
  const lower = text.toLowerCase();
  if (/(failed|declined|timeout|stuck|pending|not\s+settled|deducted\s+twice|double\s+debit|charged\s+twice)/.test(lower)) {
    return 'Failed Payment';
  }
  if (/(cashback|reward\s+cash|cb\s+not|missing\s+cashback)/.test(lower)) {
    return 'Cashback Not Received';
  }
  if (/(wrong\s+entry|incorrect\s+transaction|unknown\s+charge|dispute|unauthorized|fraud|duplicate)/.test(lower)) {
    return 'Incorrect Transaction';
  }
  if (/(bill\s+amount|wrong\s+bill|discrepancy|overcharg|electricity\s+bill|card\s+bill|statement|due\s+amount)/.test(lower)) {
    return 'Bill Discrepancy';
  }
  if (/(otp|verification\s+code|resend|expired\s+code|sms)/.test(lower)) {
    return 'OTP Issue';
  }
  if (/(mpin|m-pin|forgot\s+pin|reset\s+pin|locked\s+pin|change\s+pin)/.test(lower)) {
    return 'MPIN Issue';
  }
  if (/(login|sign\s*in|sign\s*up|register|onboarding|biometric|session|logout)/.test(lower)) {
    return 'Login & Registration';
  }
  if (/(bank\s+account|link\s+bank|ifsc|balance\s+check|primary\s+bank)/.test(lower)) {
    return 'Bank Account Linking';
  }
  if (/(reward|coin|spin|scratch|voucher|promo\s+code|redeem)/.test(lower)) {
    return 'Rewards & Vouchers';
  }
  if (/(qr|scan|vpa|upi\s+id|merchant\s+code)/.test(lower)) {
    return 'QR Payment';
  }
  return 'General Support';
}

function buildMinimalScopedContext(
  db: Database.Database,
  userId: string,
  category: GrievanceCategory
): { contextText: string; referencedTxnIds: string[] } {
  const referencedTxnIds: string[] = [];
  const lines: string[] = [`Category: ${category}`];

  // Never include MPINs, OTPs, CVVs, full card numbers, or full bank account numbers.
  if (
    category === 'Failed Payment' ||
    category === 'Cashback Not Received' ||
    category === 'Incorrect Transaction' ||
    category === 'Bill Discrepancy'
  ) {
    const txns = db
      .prepare(
        `SELECT id, title, kind, category, amount, direction, status, timestamp, reference_id, cashback_earned
         FROM transactions
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 6`
      )
      .all(userId) as Array<{
      id: string;
      title: string;
      kind: string;
      category: string;
      amount: number;
      direction: string;
      status: string;
      timestamp: string;
      reference_id: string;
      cashback_earned: number;
    }>;

    if (txns.length > 0) {
      lines.push('Recent authorized transaction summaries (masked):');
      for (const t of txns) {
        const refMatch =
          category === 'Failed Payment'
            ? t.status === 'Failed' || t.status === 'Pending'
            : category === 'Cashback Not Received'
            ? t.status === 'Success'
            : true;
        if (refMatch && referencedTxnIds.length < 3) {
          referencedTxnIds.push(t.reference_id);
        }
        lines.push(
          `- ${t.title} | ₹${t.amount} | ${t.status} | ${t.kind} | Ref ${t.reference_id} | ${t.timestamp}` +
            (t.cashback_earned ? ` | Cashback ₹${t.cashback_earned}` : '')
        );
      }
    }
  }

  if (category === 'Bill Discrepancy') {
    const cards = db
      .prepare(`SELECT bank_name, card_name, last_four, current_due FROM credit_cards WHERE user_id = ?`)
      .all(userId) as Array<{
      bank_name: string;
      card_name: string;
      last_four: string;
      current_due: number;
    }>;
    if (cards.length > 0) {
      lines.push(
        'Linked cards (masked last 4 only): ' +
          cards.map((c) => `${c.bank_name} ${c.card_name} •••• ${c.last_four} (Due ₹${c.current_due})`).join('; ')
      );
    }
  }

  if (category === 'Bank Account Linking') {
    const banks = db
      .prepare(`SELECT bank_name, account_type, masked_account, is_primary FROM bank_accounts WHERE user_id = ?`)
      .all(userId) as Array<{
      bank_name: string;
      account_type: string;
      masked_account: string;
      is_primary: number;
    }>;
    if (banks.length > 0) {
      lines.push(
        'Linked bank accounts (masked only): ' +
          banks.map((b) => `${b.bank_name} ${b.account_type} ${b.masked_account}${b.is_primary ? ' (Primary)' : ''}`).join('; ')
      );
    }
  }

  if (category === 'Rewards & Vouchers') {
    const user = db
      .prepare(`SELECT rewards_balance, cashback_balance, spin_remaining, scratch_available FROM users WHERE id = ?`)
      .get(userId) as
      | { rewards_balance: number; cashback_balance: number; spin_remaining: number; scratch_available: number }
      | undefined;
    if (user) {
      lines.push(
        `Balances: ${user.rewards_balance} Coins, ₹${user.cashback_balance} cashback, ${user.spin_remaining} spins left, scratch available: ${Boolean(user.scratch_available)}`
      );
    }
  }

  return {
    contextText: lines.join('\n'),
    referencedTxnIds,
  };
}

function buildGuidedFallbackReply(
  category: GrievanceCategory,
  userMessage: string,
  referencedTxnIds: string[]
): SupportReplyResult {
  const lower = userMessage.toLowerCase();
  const asksHuman = /(human|agent|tier[\s-]?2|escalat|unresolved|still\s+not|manager|complaint|refund\s+now)/.test(lower);
  const refNote = referencedTxnIds.length > 0 ? ` Relevant references: ${referencedTxnIds.join(', ')}.` : '';

  const guidanceMap: Record<GrievanceCategory, { reply: string; escalate: boolean }> = {
    'Failed Payment': {
      reply:
        'For failed payments, no permanent debit is kept; any temporary hold clears automatically. For pending payments, open Transactions and wait for settlement confirmation before retrying.' +
        refNote,
      escalate: asksHuman || /(twice|double|not\s+refunded|days)/.test(lower),
    },
    'Cashback Not Received': {
      reply:
        'Cashback applies only when the transaction meets the exact campaign merchant/category, minimum spend, validity date, and monthly cap. Check Rewards → Cashback Ledger for credited entries.' +
        refNote,
      escalate: asksHuman,
    },
    'Incorrect Transaction': {
      reply:
        'If a transaction looks unfamiliar or duplicated, freeze the linked card under Cards → Card Controls and review Ryo AI Shield for flagged items.' +
        refNote,
      escalate: true,
    },
    'Bill Discrepancy': {
      reply:
        'Compare the biller consumer number and billing period in Pay Bills with your latest statement. If the billed amount still looks wrong, escalate this ticket so it can be reviewed.' +
        refNote,
      escalate: asksHuman || /(wrong|overcharg|still)/.test(lower),
    },
    'OTP Issue': {
      reply:
        'OTP codes expire after 5 minutes and allow up to 5 attempts. Wait for the 60-second resend timer before requesting a fresh code. Never share your OTP in chat.',
      escalate: asksHuman,
    },
    'MPIN Issue': {
      reply:
        'Use Profile → Security → Change MPIN if you remember your current 4-digit MPIN, or choose Forgot MPIN? to reset with OTP verification. After 5 wrong attempts, MPIN locks for 15 minutes.',
      escalate: asksHuman,
    },
    'Login & Registration': {
      reply:
        'Confirm your 10-digit Indian mobile number, complete OTP verification, and sign in with your 4-digit MPIN or Biometric Login if enabled on this device.',
      escalate: asksHuman,
    },
    'Bank Account Linking': {
      reply:
        'View your linked bank accounts under Profile → Linked Accounts → Bank Accounts. Each Check Balance request requires fresh MPIN verification and clears immediately when you close the screen.',
      escalate: asksHuman,
    },
    'Rewards & Vouchers': {
      reply:
        'Earned Coins and redeemed voucher codes appear in the Rewards tab. Utility and card bill payments earn Coins; UPI payments show cashback only when an active campaign matches.',
      escalate: asksHuman,
    },
    'QR Payment': {
      reply:
        'Open Pay → Scan QR to parse supported UPI QR codes, then double-check the merchant name, VPA, and amount before confirming with your MPIN.',
      escalate: asksHuman,
    },
    'General Support': {
      reply:
        'Share a brief description of the issue — for example, a failed payment, cashback question, OTP/MPIN issue, or bill discrepancy — so I can guide you to the right step. Do not share OTPs, MPINs, CVVs, or full card/account numbers.',
      escalate: asksHuman,
    },
  };

  const entry = guidanceMap[category];
  return {
    reply: `${entry.reply}\n\n${entry.escalate ? SUPPORT_ESCALATION_PROMPT : 'Tell me if this resolved your concern or if you would like to escalate to Tier-2 support.'}`,
    category,
    needsEscalation: entry.escalate,
    referencedTxnIds,
    engine: 'guided_fallback',
  };
}

export async function generateSupportReply(params: {
  db: Database.Database;
  userId: string;
  ticketId: string;
  previousCategory?: string;
  history: SupportMessageRecord[];
  redactedUserMessage: string;
}): Promise<SupportReplyResult> {
  const { db, userId, history, redactedUserMessage, previousCategory } = params;
  const detected = classifyGrievance(redactedUserMessage);
  const category: GrievanceCategory =
    detected === 'General Support' && previousCategory && previousCategory !== 'General Support'
      ? (previousCategory as GrievanceCategory)
      : detected;

  const { contextText, referencedTxnIds } = buildMinimalScopedContext(db, userId, category);
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const modelName = getSupportModelName();

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return buildGuidedFallbackReply(category, redactedUserMessage, referencedTxnIds);
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const transcript = history
      .slice(-8)
      .filter((m) => m.sender === 'user' || m.sender === 'assistant')
      .map((m) => `${m.sender === 'user' ? 'Customer' : 'Assistant'}: ${m.body}`)
      .join('\n');

    const systemInstruction = [
      `You are RUPYO Tier-1 Support Assistant inside an educational fintech MVP.`,
      `Rules:`,
      `- Be calm, concise (2-4 short sentences), and practical.`,
      `- Never claim to be a human agent or promise live bank reversals/refunds.`,
      `- Never ask for MPIN, OTP, CVV, full card number, or full bank account number.`,
      `- If the customer message contains [REDACTED_*] tokens, gently remind them never to share sensitive credentials.`,
      `- If the issue is unresolved, involves fraud/unauthorized charges, or requires manual review, set needsEscalation to true and mention Tier-2 escalation.`,
    ].join('\n');

    const prompt = [
      `Minimal authorized account context:`,
      contextText,
      ``,
      transcript ? `Conversation so far:\n${transcript}\n` : '',
      `Latest customer message (redacted):`,
      redactedUserMessage,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create(
      {
        model: modelName,
        input: prompt,
        system_instruction: systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              needsEscalation: { type: 'boolean' },
            },
            required: ['reply', 'needsEscalation'],
          },
        },
        store: false,
      },
      { timeout_ms: 12_000 }
    );

    const rawText = String(interaction.output_text || '').trim();
    if (!rawText) {
      return buildGuidedFallbackReply(category, redactedUserMessage, referencedTxnIds);
    }

    let parsedReply = rawText;
    let needsEscalation = /(escalat|tier[\s-]?2|unauthorized|duplicate|fraud)/i.test(redactedUserMessage);

    try {
      const obj = JSON.parse(rawText) as { reply?: string; needsEscalation?: boolean };
      if (typeof obj.reply === 'string' && obj.reply.trim()) {
        parsedReply = obj.reply.trim();
      }
      if (typeof obj.needsEscalation === 'boolean') {
        needsEscalation = obj.needsEscalation;
      }
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const obj = JSON.parse(jsonMatch[0]) as { reply?: string; needsEscalation?: boolean };
          if (typeof obj.reply === 'string' && obj.reply.trim()) {
            parsedReply = obj.reply.trim();
          }
          if (typeof obj.needsEscalation === 'boolean') {
            needsEscalation = obj.needsEscalation;
          }
        } catch {
          // Use plain output text if JSON parsing fails
        }
      }
    }

    if (needsEscalation && !parsedReply.includes(SUPPORT_ESCALATION_PROMPT)) {
      parsedReply = `${parsedReply}\n\n${SUPPORT_ESCALATION_PROMPT}`;
    }

    return {
      reply: parsedReply,
      category,
      needsEscalation,
      referencedTxnIds,
      engine: 'gemini',
      modelUsed: modelName,
    };
  } catch (err) {
    console.warn(
      `[RUPYO Support AI] Model '${modelName}' unavailable, using honest guided fallback:`,
      err instanceof Error ? err.message : err
    );
    return buildGuidedFallbackReply(category, redactedUserMessage, referencedTxnIds);
  }
}
