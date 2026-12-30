import crypto from 'node:crypto';
import type Database from 'better-sqlite3';

export type ExportDocType = 'credit-report' | 'data-export';

export interface EmailDeliveryResult {
  sent: boolean;
  providerConfigured: boolean;
  maskedEmail: string;
  providerName?: string;
  message: string;
  statusCode: number;
  downloadToken?: string;
  expiresAt?: number;
}

const EXPORT_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes temporary expiry

export function maskEmailForDisplay(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  if (local.length <= 2) return `${local[0] || ''}****${domain}`;
  return `${local.slice(0, 1)}****${domain}`;
}

function getEmailProviderConfig() {
  const apiKey = (process.env.RESEND_API_KEY || process.env.EMAIL_PROVIDER_API_KEY || '').trim();
  const from = (process.env.EMAIL_FROM || '').trim();
  if (apiKey && from) {
    return { configured: true, providerName: 'Resend API', apiKey, from };
  }
  return { configured: false, providerName: undefined, apiKey: '', from: '' };
}

export function isTransactionalEmailConfigured(): boolean {
  return getEmailProviderConfig().configured;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function cleanupExpiredDocumentExports(db: Database.Database): void {
  db.prepare(`DELETE FROM document_exports WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at < ?)`).run(
    Date.now(),
    Date.now() - 5 * 60 * 1000
  );
}

export function createTemporaryDocumentExport(
  db: Database.Database,
  params: {
    userId: string;
    docType: ExportDocType;
    filename: string;
    contentType: string;
    payloadText: string;
  }
): { rawToken: string; expiresAt: number } {
  cleanupExpiredDocumentExports(db);
  const rawToken = `rdx_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + EXPORT_TOKEN_TTL_MS;

  db.prepare(
    `INSERT INTO document_exports (token_hash, user_id, doc_type, filename, content_type, payload_text, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ).run(tokenHash, params.userId, params.docType, params.filename, params.contentType, params.payloadText, expiresAt, now);

  return { rawToken, expiresAt };
}

export function consumeTemporaryDocumentExport(
  db: Database.Database,
  rawToken: string
): { ok: true; filename: string; contentType: string; payloadText: string } | { ok: false; error: string } {
  cleanupExpiredDocumentExports(db);
  if (!rawToken || !rawToken.startsWith('rdx_')) {
    return { ok: false, error: 'Invalid or expired download link.' };
  }
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT token_hash, filename, content_type, payload_text, expires_at, used_at
       FROM document_exports WHERE token_hash = ?`
    )
    .get(tokenHash) as
    | {
        token_hash: string;
        filename: string;
        content_type: string;
        payload_text: string;
        expires_at: number;
        used_at: number | null;
      }
    | undefined;

  if (!row || row.expires_at <= Date.now()) {
    return { ok: false, error: 'This secure document link has expired. Please request a fresh copy.' };
  }
  if (row.used_at) {
    return { ok: false, error: 'This single-use download link has already been opened.' };
  }

  db.prepare(`UPDATE document_exports SET used_at = ? WHERE token_hash = ?`).run(Date.now(), tokenHash);
  return {
    ok: true,
    filename: row.filename,
    contentType: row.content_type,
    payloadText: row.payload_text,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildCreditReportHtml(params: {
  fullName: string;
  bureau: string;
  score: number;
  rating: string;
  utilizationPct: number;
  onTimeStatus: string;
  sourceMode: 'live' | 'demo';
  generatedAt: string;
  downloadUrl?: string;
}): string {
  const safeName = escapeHtml(params.fullName);
  const safeBureau = escapeHtml(params.bureau);
  const safeRating = escapeHtml(params.rating);
  const safeOnTime = escapeHtml(params.onTimeStatus);
  const disclaimer =
    params.sourceMode === 'live'
      ? 'Bureau summary generated securely from your authenticated RUPYO profile.'
      : 'Educational demonstration summary only — not an official bureau-verified credit report.';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>RUPYO ${safeBureau} Credit Summary</title></head>
<body style="margin:0;padding:24px;background:#0f0f10;color:#f5f3ef;font-family:Inter,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#19191b;border:1px solid #2e2a21;border-radius:16px;padding:28px;">
    <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;color:#d6c28a;text-transform:uppercase;">RUPYO</p>
    <h1 style="margin:0 0 8px;font-size:24px;font-weight:600;color:#f5f3ef;">${safeBureau} Credit Summary</h1>
    <p style="margin:0 0 20px;font-size:13px;color:#a5a097;">Prepared for ${safeName} · ${escapeHtml(params.generatedAt)}</p>
    <div style="background:#121213;border:1px solid #2e2a21;border-radius:12px;padding:18px;margin-bottom:18px;">
      <p style="margin:0;font-size:12px;color:#a5a097;">${params.sourceMode === 'live' ? 'Credit Score' : 'Indicative Demo Score'}</p>
      <p style="margin:6px 0 4px;font-size:36px;font-weight:700;color:#d6c28a;">${params.score} <span style="font-size:14px;font-weight:500;color:#f5f3ef;">/ 900 (${safeRating})</span></p>
      <p style="margin:8px 0 0;font-size:13px;color:#c9c5bd;">Utilization: ${params.utilizationPct}% · Payment Record: ${safeOnTime}</p>
    </div>
    ${
      params.downloadUrl
        ? `<p style="margin:0 0 18px;"><a href="${escapeHtml(params.downloadUrl)}" style="display:inline-block;padding:12px 20px;background:#d6c28a;color:#121213;text-decoration:none;border-radius:10px;font-weight:600;font-size:13px;">Open Temporary Summary (Expires in 15 min)</a></p>`
        : ''
    }
    <p style="margin:0;font-size:11px;line-height:1.5;color:#8c877f;">${disclaimer}</p>
  </div>
</body>
</html>`;
}

/**
 * Attempts real server-side email delivery via configured provider (Resend API).
 * Strictly honest: NEVER claims an email was sent when unconfigured or when delivery fails.
 */
export async function sendDocumentEmail(params: {
  toEmail: string;
  subject: string;
  htmlBody: string;
  textBody: string;
  attachmentFilename: string;
  attachmentContent: string;
  attachmentMimeType: string;
}): Promise<EmailDeliveryResult> {
  const maskedEmail = maskEmailForDisplay(params.toEmail);
  const cfg = getEmailProviderConfig();

  if (!cfg.configured) {
    return {
      sent: false,
      providerConfigured: false,
      maskedEmail,
      statusCode: 503,
      message:
        'Email delivery service is not configured on the server yet. Your document was not sent. Please configure RESEND_API_KEY and EMAIL_FROM to enable verified email delivery.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [params.toEmail],
        subject: params.subject,
        html: params.htmlBody,
        text: params.textBody,
        attachments: [
          {
            filename: params.attachmentFilename,
            content: Buffer.from(params.attachmentContent, 'utf-8').toString('base64'),
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        sent: false,
        providerConfigured: true,
        providerName: cfg.providerName,
        maskedEmail,
        statusCode: 502,
        message: 'Email delivery failed with the mail provider. Please try again later.',
      };
    }

    return {
      sent: true,
      providerConfigured: true,
      providerName: cfg.providerName,
      maskedEmail,
      statusCode: 200,
      message: 'Your report has been sent to your registered email address.',
    };
  } catch {
    return {
      sent: false,
      providerConfigured: true,
      providerName: cfg.providerName,
      maskedEmail,
      statusCode: 504,
      message: 'Email delivery timed out before the provider confirmed receipt. Please try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendOtpEmail(params: {
  toEmail: string;
  otp: string;
  expiresMinutes: number;
}): Promise<{
  sent: boolean;
  providerConfigured: boolean;
  providerName?: string;
  statusCode: number;
  message: string;
}> {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured) {
    return {
      sent: false,
      providerConfigured: false,
      statusCode: 503,
      message:
        'Production email delivery provider is not configured. Configure RESEND_API_KEY (or EMAIL_PROVIDER_API_KEY) and EMAIL_FROM.',
    };
  }

  const safeOtp = escapeHtml(params.otp);
  const safeMins = Math.max(1, Math.round(params.expiresMinutes));
  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>RUPYO Verification Code</title></head>
<body style="margin:0;padding:24px;background:#0f0f10;color:#f5f3ef;font-family:Inter,Arial,sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#19191b;border:1px solid #2e2a21;border-radius:16px;padding:28px;">
    <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;color:#d6c28a;text-transform:uppercase;">RUPYO</p>
    <h1 style="margin:0 0 10px;font-size:20px;font-weight:600;color:#f5f3ef;">Email Verification Code</h1>
    <p style="margin:0 0 18px;font-size:13px;color:#c9c5bd;">Enter this one-time code to verify your email address. It expires in ${safeMins} minutes.</p>
    <div style="background:#121213;border:1px solid #2e2a21;border-radius:12px;padding:18px;text-align:center;margin-bottom:18px;">
      <span style="font-size:30px;font-weight:700;letter-spacing:0.28em;color:#d6c28a;">${safeOtp}</span>
    </div>
    <p style="margin:0;font-size:11px;line-height:1.5;color:#8c877f;">If you did not request this code, you can ignore this email. Never share verification codes with anyone.</p>
  </div>
</body>
</html>`;
  const textBody = `Your RUPYO email verification code is ${params.otp}. It expires in ${safeMins} minutes. Do not share this code with anyone.`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [params.toEmail],
        subject: 'Your RUPYO email verification code',
        html: htmlBody,
        text: textBody,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        sent: false,
        providerConfigured: true,
        providerName: cfg.providerName,
        statusCode: 502,
        message: 'Email provider rejected the verification code request. Please try again later.',
      };
    }
    return {
      sent: true,
      providerConfigured: true,
      providerName: cfg.providerName,
      statusCode: 200,
      message: 'Verification code sent to your email address.',
    };
  } catch {
    return {
      sent: false,
      providerConfigured: true,
      providerName: cfg.providerName,
      statusCode: 504,
      message: 'Email delivery timed out before provider confirmation. Please try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
