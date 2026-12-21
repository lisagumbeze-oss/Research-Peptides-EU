import crypto from 'crypto';
import { requireAdmin } from '../_lib/auth.js';
import { safeHtml } from '../_lib/safeHtml.js';
import { sendTransactionalEmail } from '../_lib/resendSend.js';
import { handleWholesaleInvoices } from '../_lib/wholesaleInvoicesHandler.js';
import {
  countRecentInquiriesByIpHash,
  getWholesaleConfig,
  insertWholesaleInquiry,
  listWholesaleInquiries,
  updateWholesaleInquiryStatus,
} from '../_lib/wholesaleRepo.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getClientIp(req: any): string {
  const fwd = String(req?.headers?.['x-forwarded-for'] || '');
  if (fwd) return fwd.split(',')[0].trim();
  return String(req?.socket?.remoteAddress || 'unknown');
}

function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

function sanitizeText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export default async function handler(req: any, res: any) {
  if (req.query?.scope === 'invoices') {
    return handleWholesaleInvoices(req, res);
  }
  if (req.method === 'GET') {
    try {
      await requireAdmin(req);
      const inquiries = await listWholesaleInquiries();
      return res.status(200).json({ success: true, inquiries });
    } catch (error: unknown) {
      const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(status).json({ success: false, error: msg });
    }
  }

  if (req.method === 'PATCH') {
    try {
      await requireAdmin(req);
      const body = req.body || {};
      const id = String(body.id || '');
      const status = String(body.status || '');
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ success: false, error: 'Invalid inquiry id' });
      }
      if (!['new', 'contacted', 'quoted', 'archived'].includes(status)) {
        return res.status(400).json({ success: false, error: 'Invalid inquiry status' });
      }
      const updated = await updateWholesaleInquiryStatus(
        id,
        status as 'new' | 'contacted' | 'quoted' | 'archived',
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Inquiry not found' });
      }
      return res.status(200).json({ success: true, inquiry: updated });
    } catch (error: unknown) {
      const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(status).json({ success: false, error: msg });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = req.body || {};

      // Honeypot check: bots fill hidden website/company field. Silently accept without storing or emailing.
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        return res.status(200).json({ success: true, accepted: true });
      }

      const name = sanitizeText(body.name, 120);
      const email = sanitizeText(body.email, 160);
      const phone = sanitizeText(body.phone, 60);
      const productInterest = sanitizeText(body.productInterest || body.product_interest, 200);
      const message = sanitizeText(body.message, 2500);
      const locale = sanitizeText(body.locale || 'en', 10) || 'en';
      const estimatedQuantity = Math.floor(
        Number(body.estimatedQuantity ?? body.estimated_quantity ?? 0),
      );

      if (!name || name.length < 2) {
        return res.status(400).json({ success: false, error: 'Please enter your name or institution.' });
      }
      if (!email || !EMAIL_RE.test(email)) {
        return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
      }
      if (!productInterest) {
        return res.status(400).json({ success: false, error: 'Please specify the compound(s) of interest.' });
      }
      if (!Number.isFinite(estimatedQuantity) || estimatedQuantity < 1) {
        return res.status(400).json({ success: false, error: 'Please enter a valid estimated quantity.' });
      }
      if (!message || message.length < 10) {
        return res.status(400).json({ success: false, error: 'Please include brief details about your bulk inquiry.' });
      }

      const ipHash = hashIp(getClientIp(req));
      const recentCount = await countRecentInquiriesByIpHash(ipHash, 15);
      if (recentCount >= 5) {
        return res.status(429).json({
          success: false,
          error: 'Too many wholesale inquiries submitted recently. Please try again in 15 minutes.',
        });
      }

      const inquiry = await insertWholesaleInquiry({
        name,
        email,
        phone: phone || null,
        product_interest: productInterest,
        estimated_quantity: estimatedQuantity,
        message,
        locale,
        ip_hash: ipHash,
      });

      const config = await getWholesaleConfig();
      const adminEmail =
        config.inquiryNotificationEmail ||
        process.env.EMAIL_ADMIN_TO ||
        process.env.EMAIL_SUPPORT_ADDRESS ||
        'info@researchpeptide.eu';

      const adminHtml = `
        <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:600px;margin:0 auto;">
          <h2 style="color:#0f2744;">New Wholesale / Bulk Order Inquiry</h2>
          <p><strong>Reference ID:</strong> ${safeHtml(inquiry.id)}</p>
          <p><strong>Name / Lab:</strong> ${safeHtml(name)}</p>
          <p><strong>Email:</strong> ${safeHtml(email)}</p>
          <p><strong>Phone:</strong> ${safeHtml(phone || 'Not provided')}</p>
          <p><strong>Product Interest:</strong> ${safeHtml(productInterest)}</p>
          <p><strong>Estimated Quantity:</strong> ${estimatedQuantity} units</p>
          <p><strong>Locale:</strong> ${safeHtml(locale)}</p>
          <div style="margin-top:16px;padding:14px;background:#f4faf9;border:1px solid #c8f2eb;border-radius:10px;">
            <p style="margin:0 0 6px;font-weight:700;">Message:</p>
            <p style="margin:0;white-space:pre-wrap;">${safeHtml(message)}</p>
          </div>
        </div>
      `;

      const customerHtml = `
        <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:600px;margin:0 auto;">
          <h2 style="color:#0f2744;">Research Peptides EU — Wholesale Inquiry Received</h2>
          <p>Hi ${safeHtml(name)},</p>
          <p>Thank you for contacting our institutional &amp; bulk supply desk regarding <strong>${safeHtml(productInterest)}</strong> (${estimatedQuantity} units).</p>
          <p>Our Netherlands fulfillment team will review stock allocation, batch COA availability, and custom volume pricing and reply within 1 business day.</p>
          <p style="font-size:12px;color:#4a6170;">Reference ID: ${safeHtml(inquiry.id)}</p>
        </div>
      `;

      await Promise.allSettled([
        sendTransactionalEmail({
          to: adminEmail,
          subject: `Wholesale Inquiry (${estimatedQuantity} units) · ${productInterest}`,
          html: adminHtml,
          text: `Wholesale inquiry from ${name} (${email}) for ${productInterest} (${estimatedQuantity} units): ${message}`,
          replyTo: email,
        }),
        sendTransactionalEmail({
          to: email,
          subject: 'Wholesale Inquiry Received — Research Peptides EU',
          html: customerHtml,
          text: `Hi ${name}, we received your wholesale inquiry for ${productInterest} (${estimatedQuantity} units). Ref: ${inquiry.id}`,
        }),
      ]);

      return res.status(201).json({ success: true, inquiry });
    } catch (error: unknown) {
      console.error('wholesale/inquiries POST:', error);
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ success: false, error: msg });
    }
  }

  res.setHeader('Allow', 'GET, POST, PATCH');
  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
