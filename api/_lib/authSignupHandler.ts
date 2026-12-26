import { safeHtml } from './safeHtml.js';
import { attachOrdersByEmailToUser } from './neonOrders.js';
import { sendTransactionalEmail, type TransactionalSendResult } from './resendSend.js';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;

const ipAttempts = new Map<string, number[]>();

export function resetSignupRateLimiter(): void {
  ipAttempts.clear();
}

function getClientIp(req: any): string {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || req?.headers?.['X-Forwarded-For'] || '');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim();
  if (realIp) return realIp;
  return String(req?.socket?.remoteAddress || 'unknown');
}

function isRateLimited(ip: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (ipAttempts.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    ipAttempts.set(ip, recent);
    return true;
  }
  recent.push(nowMs);
  ipAttempts.set(ip, recent);
  return false;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function configuredAdminEmails(): string[] {
  return (process.env.VITE_ADMIN_EMAILS || process.env.EMAIL_ADMIN_TO || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function renderWelcomeEmail(email: string): { subject: string; html: string; text: string } {
  const siteUrl = (process.env.SITE_URL || process.env.VITE_SITE_URL || 'https://researchpeptide.eu')
    .replace(/\/+$/, '')
    .replace('://www.researchpeptide.eu', '://researchpeptide.eu');
  const profileUrl = `${siteUrl}/en/profile`;
  const shopUrl = `${siteUrl}/en/shop`;

  const subject = 'Welcome to Research Peptides EU';
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:#0b1f33;padding:28px 32px;text-align:center;">
                <p style="margin:0;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:#5eead4;font-weight:700;">Research Peptides EU</p>
                <h1 style="margin:10px 0 0;font-size:22px;line-height:1.3;color:#ffffff;font-weight:700;">Welcome to your researcher account</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">
                  Your account for <strong>${safeHtml(email)}</strong> is active and ready to use. You can now track orders, save laboratory favorites, and manage wholesale requests.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                  <tr>
                    <td style="padding-right:12px;">
                      <a href="${safeHtml(profileUrl)}" style="display:inline-block;padding:12px 20px;background:#0d9488;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">Open My Account</a>
                    </td>
                    <td>
                      <a href="${safeHtml(shopUrl)}" style="display:inline-block;padding:12px 20px;background:#f1f5f9;color:#0f172a;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">Browse Catalog</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#64748b;">
                  <strong>Research use only:</strong> All products supplied by Research Peptides EU B.V. are strictly for controlled laboratory and analytical research, not for human or veterinary consumption.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;text-align:center;">
                Research Peptides EU B.V. &middot; Vivaldistraat 19, 5283 KP Boxtel, Netherlands &middot; info@researchpeptide.eu
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    'Welcome to Research Peptides EU',
    '',
    `Your researcher account for ${email} is active and ready to use.`,
    '',
    `Open your account: ${profileUrl}`,
    `Browse catalog: ${shopUrl}`,
    '',
    'Research use only: All products supplied by Research Peptides EU B.V. are strictly for controlled laboratory and analytical research, not for human or veterinary consumption.',
    '',
    'Research Peptides EU B.V. — Vivaldistraat 19, 5283 KP Boxtel, Netherlands · info@researchpeptide.eu',
  ].join('\n');

  return { subject, html, text };
}

export interface AuthSignupDeps {
  fetchImpl?: typeof fetch;
  sendEmail?: (params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
  }) => Promise<TransactionalSendResult>;
  nowMs?: number;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  attachOrdersByEmail?: (userId: string, email: string) => Promise<number>;
}

export async function handleAuthSignup(req: any, res: any, deps?: AuthSignupDeps) {
  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !isValidEmail(email)) {
    return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
  }
  if (password.length > 128) {
    return res.status(400).json({ success: false, error: 'Password must be 128 characters or fewer.' });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip, deps?.nowMs ?? Date.now())) {
    return res.status(429).json({
      success: false,
      error: 'Too many signup attempts from this connection. Please try again in 15 minutes.',
    });
  }

  const supabaseUrl = (deps?.supabaseUrl ?? (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')).replace(
    /\/+$/,
    '',
  );
  const serviceKey = deps?.serviceRoleKey ?? (process.env.SUPABASE_SERVICE_ROLE_KEY || '');

  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({
      success: false,
      fallbackToClient: true,
      error: 'Server signup is not configured.',
    });
  }

  const fetchImpl = deps?.fetchImpl ?? fetch;
  const sendEmail = deps?.sendEmail ?? sendTransactionalEmail;
  const attachOrders = deps?.attachOrdersByEmail ?? attachOrdersByEmailToUser;

  try {
    const createRes = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
      }),
    });

    const rawBody = await createRes.text();
    let parsed: any = {};
    try {
      parsed = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      parsed = {};
    }

    if (!createRes.ok) {
      const errorMsg = String(parsed?.msg || parsed?.message || parsed?.error_description || parsed?.error || '');
      const isDuplicate =
        createRes.status === 422 ||
        /already been registered|already exists|email_exists|duplicate/i.test(errorMsg);

      if (isDuplicate) {
        return res.status(409).json({
          success: false,
          code: 'already_registered',
          error: 'An account with this email already exists. Please sign in instead.',
        });
      }

      const status = createRes.status >= 400 && createRes.status < 500 ? 400 : 502;
      return res.status(status).json({
        success: false,
        error: errorMsg || 'Unable to create account right now. Please try again.',
      });
    }

    const userId = String(parsed?.id || parsed?.user?.id || '').trim();
    if (!userId) {
      return res.status(502).json({
        success: false,
        error: 'Account creation returned an unexpected response.',
      });
    }

    // Non-blocking profile seed in public.users
    try {
      const role = configuredAdminEmails().includes(email) ? 'admin' : 'customer';
      await fetchImpl(`${supabaseUrl}/rest/v1/users?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          id: userId,
          email,
          display_name: null,
          photo_url: null,
          role,
        }),
      });
    } catch (profileErr) {
      console.warn('auth-signup profile seed skipped:', profileErr instanceof Error ? profileErr.message : String(profileErr));
    }

    // Non-blocking attachment of any existing guest orders placed with this email
    let linkedOrdersCount = 0;
    try {
      linkedOrdersCount = await attachOrders(userId, email);
    } catch (linkErr) {
      console.warn('auth-signup order attachment skipped:', linkErr instanceof Error ? linkErr.message : String(linkErr));
    }

    // Non-blocking Resend welcome email
    let emailSent = false;
    try {
      const tpl = renderWelcomeEmail(email);
      const result = await sendEmail({
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
      });
      emailSent = Boolean('sent' in result && result.sent);
    } catch (emailErr) {
      console.warn('auth-signup welcome email skipped:', emailErr instanceof Error ? emailErr.message : String(emailErr));
    }

    return res.status(200).json({
      success: true,
      user: { id: userId, email },
      emailSent,
      linkedOrdersCount,
    });
  } catch (err: unknown) {
    console.error('auth-signup handler error:', err);
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Sign up failed. Please try again.',
    });
  }
}
