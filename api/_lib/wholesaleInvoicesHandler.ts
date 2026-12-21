import crypto from 'crypto';
import { requireAdmin } from './auth.js';
import { safeHtml } from './safeHtml.js';
import { sendTransactionalEmail } from './resendSend.js';
import { fetchProductsByIds } from './supabaseProducts.js';
import {
  allocateInvoiceNumber,
  countRecentInvoiceEmails,
  getWholesaleConfig,
  getWholesaleInvoiceById,
  getWholesaleInvoiceByToken,
  insertWholesaleInquiry,
  insertWholesaleInvoice,
  listWholesaleInvoices,
  logInvoiceEmailDelivery,
  pruneExpiredInvoices,
  updateWholesaleInvoiceStatus,
} from './wholesaleRepo.js';
import {
  buildProformaInvoiceSnapshot,
  buildSafeInvoiceFilename,
  computeResumeDiff,
  generateFallbackInvoiceNumber,
  generateResumeToken,
  InvoiceValidationError,
  normalizeRawInvoiceItems,
  sanitizeInvoiceBuyer,
  sanitizeSingleLine,
  signFallbackResumeToken,
  validateRecipientEmail,
  verifyFallbackResumeToken,
  type ProformaInvoiceSnapshot,
} from './wholesaleInvoiceService.js';
import { generateProformaInvoicePdf } from './wholesaleInvoicePdf.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_EMAIL_ATTACHMENT_BYTES = 8 * 1024 * 1024;

function getClientIp(req: any): string {
  const fwd = String(req?.headers?.['x-forwarded-for'] || '');
  if (fwd) return fwd.split(',')[0].trim();
  return String(req?.socket?.remoteAddress || 'unknown');
}

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 24);
}

function resolveSiteOrigin(req: any): string {
  const envUrl = process.env.VITE_SITE_URL || process.env.SITE_URL;
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const host = String(req?.headers?.host || 'www.researchpeptide.eu');
  const proto = host.startsWith('localhost') ? 'http' : 'https';
  return `${proto}://${host}`;
}

function setNoIndexHeaders(res: any) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
}

function csvCell(val: unknown): string {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

function buildInvoiceEmailHtml(params: {
  snapshot: ProformaInvoiceSnapshot;
  tradingName: string;
  recipientName: string;
  note: string;
  fallbackAttachmentNote?: string;
}): string {
  const { snapshot, tradingName } = params;
  const currency = snapshot.totals.currency;
  const sym = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : `${currency} `;
  const rowsHtml = snapshot.items
    .slice(0, 60)
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">
          <strong>${safeHtml(item.title)}</strong>
          ${item.variantLabel ? `<br><span style="color:#4a6170;font-size:11px;">${safeHtml(item.variantLabel)}</span>` : ''}
        </td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;text-align:center;">${item.quantity}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;text-align:right;">${sym}${item.unitPrice.toFixed(2)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;text-align:right;"><strong>${sym}${item.lineTotal.toFixed(2)}</strong></td>
      </tr>`,
    )
    .join('');

  const moreNote =
    snapshot.items.length > 60
      ? `<p style="font-size:12px;color:#4a6170;">Showing first 60 of ${snapshot.items.length} line items — see the attached PDF for the complete list.</p>`
      : '';

  return `
    <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;line-height:1.5;">
      <div style="background:#0f2744;color:#ffffff;padding:24px;border-radius:12px 12px 0 0;">
        <p style="margin:0;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#2db5a3;font-weight:700;">Proforma Invoice</p>
        <h1 style="margin:6px 0 0;font-size:22px;">${safeHtml(snapshot.invoiceNumber)}</h1>
        <p style="margin:4px 0 0;font-size:12px;color:#cbd5e1;">${safeHtml(tradingName)} · Valid until ${safeHtml(snapshot.validUntilIso.slice(0, 10))}</p>
      </div>
      <div style="padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;">
        <p>Hi ${safeHtml(params.recipientName || 'there')},</p>
        <p>Attached is your proforma invoice from <strong>${safeHtml(tradingName)}</strong> for <strong>${snapshot.totals.totalUnits} units</strong> across ${snapshot.totals.lineCount} selected product${snapshot.totals.lineCount === 1 ? '' : 's'}.</p>
        ${params.note ? `<div style="background:#f4faf9;border-left:3px solid #2db5a3;padding:10px 14px;margin:14px 0;font-size:13px;">${safeHtml(params.note)}</div>` : ''}
        ${params.fallbackAttachmentNote ? `<p style="font-size:12px;color:#b45309;">${safeHtml(params.fallbackAttachmentNote)}</p>` : ''}
        <table style="width:100%;border-collapse:collapse;margin:18px 0;">
          <thead>
            <tr style="background:#f4faf9;">
              <th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;color:#4a6170;">Product</th>
              <th style="padding:8px 10px;text-align:center;font-size:11px;text-transform:uppercase;color:#4a6170;">Qty</th>
              <th style="padding:8px 10px;text-align:right;font-size:11px;text-transform:uppercase;color:#4a6170;">Unit</th>
              <th style="padding:8px 10px;text-align:right;font-size:11px;text-transform:uppercase;color:#4a6170;">Total</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${moreNote}
        <div style="text-align:right;margin:16px 0;font-size:14px;">
          ${snapshot.totals.wholesaleSavings > 0 ? `<p style="margin:4px 0;color:#057a55;"><strong>Wholesale savings:</strong> −${sym}${snapshot.totals.wholesaleSavings.toFixed(2)}</p>` : ''}
          <p style="margin:4px 0;font-size:18px;color:#0f2744;"><strong>Grand total:</strong> ${sym}${snapshot.totals.grandTotal.toFixed(2)}</p>
          <p style="margin:2px 0;font-size:11px;color:#4a6170;">Shipping &amp; taxes: ${safeHtml(snapshot.totals.shippingLabel)} / ${safeHtml(snapshot.totals.taxLabel)}</p>
        </div>
        <div style="margin:22px 0;text-align:center;">
          <a href="${safeHtml(snapshot.resumeUrl)}" style="display:inline-block;background:#2db5a3;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:10px;font-size:14px;">Resume your order &amp; checkout</a>
        </div>
        <p style="font-size:11px;color:#64748b;">This is a proforma invoice (price quote &amp; order summary), not a receipt or tax invoice. Prices remain subject to live stock verification and the €100 / £100 minimum order requirement.</p>
      </div>
    </div>
  `;
}

export async function handleWholesaleInvoices(req: any, res: any) {
  setNoIndexHeaders(res);
  const action = String(req.query?.action || '').toLowerCase();

  try {
    const config = await getWholesaleConfig();

    // --- Admin: list saved invoices ---
    if (req.method === 'GET' && action === 'list') {
      await requireAdmin(req);
      const invoices = await listWholesaleInvoices({
        search: typeof req.query?.search === 'string' ? req.query.search : undefined,
        status: typeof req.query?.status === 'string' ? req.query.status : undefined,
      });
      return res.status(200).json({ success: true, invoices });
    }

    // --- Admin: export saved invoices CSV ---
    if (req.method === 'GET' && action === 'export-csv') {
      await requireAdmin(req);
      const invoices = await listWholesaleInvoices({ limit: 500 });
      const header = ['Invoice Number', 'Date', 'Status', 'Buyer Name', 'Company', 'Email', 'Units', 'Currency', 'Total', 'Savings', 'Copy To Store'].join(',');
      const lines = invoices.map((inv) =>
        [
          csvCell(inv.invoice_number),
          csvCell(inv.created_at),
          csvCell(inv.status),
          csvCell(inv.buyer?.name || ''),
          csvCell(inv.buyer?.company || ''),
          csvCell(inv.email_sent_to || inv.buyer?.email || ''),
          csvCell(inv.totals?.totalUnits ?? ''),
          csvCell(inv.currency),
          csvCell(inv.totals?.grandTotal ?? ''),
          csvCell(inv.totals?.wholesaleSavings ?? ''),
          csvCell(inv.copy_sent_to_store ? 'Yes' : 'No'),
        ].join(','),
      );
      const csv = `\uFEFF${[header, ...lines].join('\r\n')}`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="wholesale-invoices.csv"');
      return res.status(200).send(csv);
    }

    // --- Admin: re-download saved invoice PDF ---
    if (req.method === 'GET' && action === 'download') {
      await requireAdmin(req);
      const id = String(req.query?.id || '');
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ success: false, error: 'Invalid invoice id.' });
      }
      const row = await getWholesaleInvoiceById(id);
      if (!row) {
        return res.status(404).json({ success: false, error: 'Invoice not found.' });
      }
      const siteOrigin = resolveSiteOrigin(req);
      const snapshot: ProformaInvoiceSnapshot = {
        invoiceNumber: row.invoice_number,
        issueDateIso: row.created_at,
        validUntilIso: row.expires_at,
        validityDays: config.invoice.validityDays,
        locale: 'en',
        resumeToken: row.resume_token,
        resumeUrl: `${siteOrigin}/en/wholesale?invoice=${encodeURIComponent(row.resume_token)}#bulk-builder`,
        buyer: sanitizeInvoiceBuyer(row.buyer),
        items: Array.isArray(row.items) ? row.items : [],
        totals: row.totals as any,
      };
      const pdfBytes = await generateProformaInvoicePdf(snapshot, config.invoice);
      const filename = buildSafeInvoiceFilename(
        config.invoice.tradingName,
        snapshot.invoiceNumber,
        snapshot.issueDateIso,
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(Buffer.from(pdfBytes));
    }

    // --- Admin: update invoice status ---
    if (req.method === 'PATCH') {
      await requireAdmin(req);
      const body = req.body || {};
      const id = String(body.id || '');
      const status = String(body.status || '');
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ success: false, error: 'Invalid invoice id.' });
      }
      if (!['generated', 'emailed', 'converted', 'expired'].includes(status)) {
        return res.status(400).json({ success: false, error: 'Invalid invoice status.' });
      }
      const updated = await updateWholesaleInvoiceStatus(
        id,
        status as 'generated' | 'emailed' | 'converted' | 'expired',
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Invoice not found.' });
      }
      return res.status(200).json({ success: true, invoice: updated });
    }

    // --- Public: resume order selection by token (NO buyer PII exposed) ---
    if (req.method === 'GET' && action === 'resume') {
      const token = sanitizeSingleLine(req.query?.token, 1200);
      if (!token) {
        return res.status(400).json({ success: false, error: 'Missing invoice resume token.' });
      }

      let savedItems: Array<{ productId: string; specification?: string; quantity: number; unitPrice?: number }> = [];
      let invoiceNumber = '';
      let validUntil = '';

      if (token.startsWith('fb_')) {
        const fb = verifyFallbackResumeToken(token);
        if (!fb) {
          return res.status(404).json({
            success: false,
            error: 'This invoice link is invalid or has expired.',
          });
        }
        invoiceNumber = fb.inv;
        validUntil = new Date(fb.exp).toISOString();
        savedItems = fb.items.map((i) => ({
          productId: i.p,
          quantity: i.q,
          specification: i.s,
        }));
      } else {
        const row = await getWholesaleInvoiceByToken(token);
        if (!row) {
          return res.status(404).json({
            success: false,
            error: 'This invoice link was not found or has been removed.',
          });
        }
        if (new Date(row.expires_at).getTime() < Date.now()) {
          return res.status(410).json({
            success: false,
            error: `Proforma invoice ${row.invoice_number} has expired. Please start a fresh selection.`,
          });
        }
        invoiceNumber = row.invoice_number;
        validUntil = row.expires_at;
        savedItems = (Array.isArray(row.items) ? row.items : []).map((it: any) => ({
          productId: String(it.productId || ''),
          specification: it.variantLabel || it.specification || undefined,
          quantity: Number(it.quantity) || 1,
          unitPrice: it.unitPrice != null ? Number(it.unitPrice) : undefined,
        }));
      }

      const productsById = await fetchProductsByIds(savedItems.map((i) => i.productId));
      const diff = computeResumeDiff({ savedItems, productsById, wholesaleConfig: config });
      return res.status(200).json({
        success: true,
        invoiceNumber,
        validUntil,
        items: diff.items,
        priceChanged: diff.priceChanged,
        notices: diff.notices,
      });
    }

    // --- Public POST actions: preview | generate | email ---
    if (req.method === 'POST') {
      if (!config.enabled || !config.invoice.enabled) {
        return res.status(403).json({
          success: false,
          error: 'Proforma invoices are currently disabled.',
        });
      }

      const body = req.body || {};

      // Honeypot check (primarily for email)
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        return res.status(200).json({ success: true, accepted: true });
      }

      const normalizedItems = normalizeRawInvoiceItems(body.items);
      const productsById = await fetchProductsByIds(normalizedItems.map((i) => i.productId));
      const siteOrigin = resolveSiteOrigin(req);

      if (action === 'preview') {
        const snapshot = buildProformaInvoiceSnapshot({
          rawItems: normalizedItems,
          buyer: body.buyer,
          country: typeof body.country === 'string' ? body.country : 'Netherlands',
          locale: typeof body.locale === 'string' ? body.locale : 'en',
          productsById,
          wholesaleConfig: config,
          invoiceNumber: 'PREVIEW',
          resumeToken: 'preview',
          siteOrigin,
        });
        return res.status(200).json({ success: true, snapshot });
      }

      const ipHash = sha256Short(getClientIp(req));
      const isEmailAction = action === 'email';

      let recipientEmail = '';
      let emailHash = '';
      let copyToStore = false;
      let emailNote = '';
      let emailName = '';

      if (isEmailAction) {
        recipientEmail = validateRecipientEmail(body.recipientEmail || body.email || body.buyer?.email);
        emailHash = sha256Short(recipientEmail);
        copyToStore = Boolean(body.copyToStore);
        emailNote = sanitizeSingleLine(body.note, 500);
        emailName = sanitizeSingleLine(body.name || body.buyer?.name, 120);

        const maxPerHour = config.invoice.emailRateLimitPerHour || 3;
        const recent = await countRecentInvoiceEmails({ ipHash, emailHash, windowMinutes: 60 }).catch(
          () => ({ ipCount: 0, emailCount: 0 }),
        );
        if (recent.ipCount >= maxPerHour || recent.emailCount >= maxPerHour) {
          return res.status(429).json({
            success: false,
            error: `Rate limit reached (${maxPerHour} invoice emails per hour). Please try again later.`,
          });
        }
      }

      // Allocate sequential invoice number from DB, or fallback cleanly if DB unavailable.
      let invoiceNumber: string;
      let resumeToken = generateResumeToken();
      let dbSavedId: string | null = null;

      try {
        invoiceNumber = await allocateInvoiceNumber(
          config.invoice.numberPrefix,
          config.invoice.startingNumber,
        );
      } catch {
        invoiceNumber = generateFallbackInvoiceNumber(config.invoice.numberPrefix);
        resumeToken = signFallbackResumeToken({
          inv: invoiceNumber,
          exp: Date.now() + config.invoice.validityDays * 86400 * 1000,
          items: normalizedItems.map((i) => ({
            p: i.productId,
            q: i.quantity,
            s: i.specification,
          })),
        });
      }

      const buyerObj = sanitizeInvoiceBuyer({
        ...(body.buyer && typeof body.buyer === 'object' ? body.buyer : {}),
        ...(isEmailAction && !body.buyer?.email ? { email: recipientEmail } : {}),
        ...(isEmailAction && emailName && !body.buyer?.name ? { name: emailName } : {}),
        ...(isEmailAction && emailNote && !body.buyer?.notes ? { notes: emailNote } : {}),
      });

      const snapshot = buildProformaInvoiceSnapshot({
        rawItems: normalizedItems,
        buyer: buyerObj,
        country: typeof body.country === 'string' ? body.country : 'Netherlands',
        locale: typeof body.locale === 'string' ? body.locale : 'en',
        productsById,
        wholesaleConfig: config,
        invoiceNumber,
        resumeToken,
        siteOrigin,
      });

      try {
        const saved = await insertWholesaleInvoice({
          invoice_number: snapshot.invoiceNumber,
          resume_token: snapshot.resumeToken,
          status: isEmailAction ? 'emailed' : 'generated',
          currency: snapshot.totals.currency,
          items: snapshot.items,
          totals: snapshot.totals as unknown as Record<string, unknown>,
          buyer: snapshot.buyer as unknown as Record<string, unknown>,
          copy_sent_to_store: copyToStore,
          email_sent_to: isEmailAction ? recipientEmail : null,
          ip_hash: ipHash,
          email_hash: emailHash || null,
          expires_at: snapshot.validUntilIso,
        });
        dbSavedId = saved.id;
        void pruneExpiredInvoices(config.invoice.retentionDays);
      } catch (dbErr) {
        console.warn('wholesale_invoices insert fallback:', dbErr);
      }

      const pdfBytes = await generateProformaInvoicePdf(snapshot, config.invoice);
      const filename = buildSafeInvoiceFilename(
        config.invoice.tradingName,
        snapshot.invoiceNumber,
        snapshot.issueDateIso,
      );

      if (action === 'generate') {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('X-Invoice-Number', snapshot.invoiceNumber);
        res.setHeader('X-Invoice-Resume-Url', snapshot.resumeUrl);
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Invoice-Number, X-Invoice-Resume-Url');
        return res.status(200).send(Buffer.from(pdfBytes));
      }

      if (isEmailAction) {
        const pdfBase64 = Buffer.from(pdfBytes).toString('base64');
        const attachPdf = pdfBytes.byteLength <= MAX_EMAIL_ATTACHMENT_BYTES;
        const subject = `Your proforma invoice ${snapshot.invoiceNumber} from ${config.invoice.tradingName}`;
        const html = buildInvoiceEmailHtml({
          snapshot,
          tradingName: config.invoice.tradingName,
          recipientName: emailName || snapshot.buyer.name,
          note: emailNote,
          fallbackAttachmentNote: attachPdf
            ? undefined
            : 'The PDF exceeded email attachment limits — use the Resume Your Order link below to reopen and download your invoice.',
        });
        const text = `Your proforma invoice ${snapshot.invoiceNumber} from ${config.invoice.tradingName} (${snapshot.totals.totalUnits} units, total ${snapshot.totals.currency} ${snapshot.totals.grandTotal.toFixed(2)}). Resume your order: ${snapshot.resumeUrl}`;

        let sendResult;
        try {
          sendResult = await sendTransactionalEmail({
            to: recipientEmail,
            subject,
            html,
            text,
            attachments: attachPdf
              ? [{ filename, content: pdfBase64, contentType: 'application/pdf' }]
              : undefined,
          });
          await logInvoiceEmailDelivery({
            invoice_id: dbSavedId,
            recipient_email_hash: emailHash,
            ip_hash: ipHash,
            status: sendResult.sent ? 'sent' : 'dry_run',
          });
        } catch (sendErr: unknown) {
          const errMsg = sendErr instanceof Error ? sendErr.message : String(sendErr);
          await logInvoiceEmailDelivery({
            invoice_id: dbSavedId,
            recipient_email_hash: emailHash,
            ip_hash: ipHash,
            status: 'failed',
            error_message: errMsg,
          });
          throw sendErr;
        }

        // Optional: save as wholesale lead & notify store ONLY when buyer explicitly ticked the box.
        if (copyToStore) {
          const summaryList = snapshot.items
            .slice(0, 10)
            .map((l) => `${l.title} ×${l.quantity}`)
            .join(', ');
          await insertWholesaleInquiry({
            name: emailName || snapshot.buyer.name || recipientEmail,
            email: recipientEmail,
            phone: snapshot.buyer.phone || null,
            product_interest: summaryList.slice(0, 200) || `Invoice ${snapshot.invoiceNumber}`,
            estimated_quantity: snapshot.totals.totalUnits,
            message: `Proforma Invoice ${snapshot.invoiceNumber} (${snapshot.totals.currency} ${snapshot.totals.grandTotal.toFixed(2)}). ${emailNote || 'Buyer requested store follow-up.'}`,
            locale: snapshot.locale,
            ip_hash: ipHash,
          }).catch(() => undefined);

          const adminTo =
            config.invoice.leadNotificationEmail ||
            config.inquiryNotificationEmail ||
            process.env.EMAIL_ADMIN_TO ||
            'info@researchpeptide.eu';
          await sendTransactionalEmail({
            to: adminTo,
            subject: `Proforma Invoice Lead ${snapshot.invoiceNumber} (${snapshot.totals.totalUnits} units)`,
            html,
            text,
            replyTo: recipientEmail,
            attachments: attachPdf
              ? [{ filename, content: pdfBase64, contentType: 'application/pdf' }]
              : undefined,
          }).catch(() => undefined);
        }

        return res.status(200).json({
          success: true,
          invoiceNumber: snapshot.invoiceNumber,
          resumeUrl: snapshot.resumeUrl,
          sentTo: recipientEmail,
          dryRun: !sendResult.sent,
        });
      }

      return res.status(400).json({ success: false, error: 'Unsupported invoice action.' });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (error: unknown) {
    if (error instanceof InvoiceValidationError) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
    const msg = error instanceof Error ? error.message : String(error);
    console.error('wholesale/invoices error:', error);
    return res.status(status).json({ success: false, error: msg });
  }
}
