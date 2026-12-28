/**
 * Server handler for Admin Order Update Emails + Resend delivery/bounce webhook.
 * Routed via existing Vercel functions (staying within the 12-function Hobby cap):
 * - `/api/orders/[id]?scope=updates&action=...`
 * - `/api/email/resend-webhook` -> `/api/email/order-status?scope=webhook`
 */
import crypto from 'node:crypto';
import { requireAdmin } from './auth.js';
import { fetchOrderById, patchOrderShippingAddress } from './neonOrders.js';
import { sendTransactionalEmail } from './resendSend.js';
import { transitionOrderStatusChokePoint } from './orderEmailHandlers.js';
import { renderOrderUpdateEmail } from './orderUpdateTemplates.js';
import { generateOrderDocumentPdf } from './orderDocumentPdf.js';
import {
  countRecentSends,
  findRecentSameTypeUpdate,
  getLastSentPaymentDetails,
  getOrderUpdateById,
  getOrderUpdatePreview,
  insertEmailLog,
  insertOrderShipment,
  insertOrderUpdate,
  isEmailBounced,
  listOrderCommunications,
  markPreviewConsumed,
  recordBouncedEmail,
  saveOrderUpdatePreview,
  updateDeliveryStatusByResendId,
  updateOrderUpdateDelivery,
} from './orderUpdatesRepo.js';
import {
  buildCarrierTrackingUrl,
  checkBankDetailsDiff,
  CONFIGURED_CARRIERS,
  evaluateOrderUpdateGuards,
  getSuggestedLinkedStatuses,
  hasOrderEmailPermission,
  maskEmail,
  ORDER_UPDATE_RATE_LIMITS,
  validateAccountNumber,
  validateAttachmentBytes,
  validateSingleEmail,
  type OrderUpdateType,
} from '../../shared/orderUpdates.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_TYPES = new Set<OrderUpdateType>(['payment', 'tracking', 'message', 'request']);

function getSupportEmail(): string {
  return process.env.EMAIL_SUPPORT_ADDRESS || 'info@researchpeptide.eu';
}

function getSiteOrigin(req: any): string {
  const envUrl = process.env.SITE_URL || process.env.VITE_SITE_URL;
  if (envUrl) return envUrl.replace(/\/+$/, '').replace('://www.researchpeptide.eu', '://researchpeptide.eu');
  const host = String(req?.headers?.host || 'researchpeptide.eu').replace(/^www\./, '');
  const proto = host.startsWith('localhost') ? 'http' : 'https';
  return `${proto}://${host}`;
}

function buildSignedOrderUrl(siteOrigin: string, orderId: string): string {
  const secret =
    process.env.ORDER_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.DATABASE_URL ||
    'rp-eu-order-view-fallback';
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}:${exp}`)
    .digest('base64url')
    .slice(0, 22);
  return `${siteOrigin}/en/orders?order=${encodeURIComponent(orderId)}&exp=${exp}&sig=${sig}`;
}

async function resolveAdminRole(userId: string, email: string | null): Promise<string> {
  const envAdmins = (process.env.VITE_ADMIN_EMAILS || process.env.EMAIL_ADMIN_TO || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (email && envAdmins.includes(email.toLowerCase())) return 'admin';
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return 'admin';
  try {
    const res = await fetch(
      `${url}/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=role&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    );
    if (!res.ok) return 'admin';
    const rows = (await res.json()) as Array<{ role?: string }>;
    return String(rows[0]?.role || 'admin').toLowerCase();
  } catch {
    return 'admin';
  }
}

type UploadedAttachmentInput = {
  filename: string;
  contentType?: string;
  contentBase64: string;
};

async function prepareAttachments(params: {
  order: Record<string, any>;
  uploads?: unknown;
  attachInvoicePdf?: boolean;
  attachReceiptPdf?: boolean;
}): Promise<{
  emailAttachments: Array<{ filename: string; content: string; contentType: string }>;
  metadata: Array<{ name: string; contentType: string; size: number; generated?: boolean }>;
}> {
  const emailAttachments: Array<{ filename: string; content: string; contentType: string }> = [];
  const metadata: Array<{ name: string; contentType: string; size: number; generated?: boolean }> = [];
  let totalBytes = 0;

  if (params.attachInvoicePdf) {
    const inv = await generateOrderDocumentPdf(params.order, 'invoice');
    totalBytes += inv.bytes.byteLength;
    emailAttachments.push({
      filename: inv.filename,
      content: Buffer.from(inv.bytes).toString('base64'),
      contentType: 'application/pdf',
    });
    metadata.push({
      name: inv.filename,
      contentType: 'application/pdf',
      size: inv.bytes.byteLength,
      generated: true,
    });
  }

  if (params.attachReceiptPdf) {
    const rec = await generateOrderDocumentPdf(params.order, 'receipt');
    totalBytes += rec.bytes.byteLength;
    emailAttachments.push({
      filename: rec.filename,
      content: Buffer.from(rec.bytes).toString('base64'),
      contentType: 'application/pdf',
    });
    metadata.push({
      name: rec.filename,
      contentType: 'application/pdf',
      size: rec.bytes.byteLength,
      generated: true,
    });
  }

  const uploads = Array.isArray(params.uploads) ? (params.uploads as UploadedAttachmentInput[]) : [];
  for (const up of uploads) {
    if (!up || typeof up.contentBase64 !== 'string' || !up.filename) continue;
    const rawBuf = Buffer.from(up.contentBase64, 'base64');
    const check = validateAttachmentBytes({
      bytes: new Uint8Array(rawBuf),
      filename: up.filename,
      declaredMime: up.contentType,
    });
    if (!check.ok) {
      const err = new Error(check.error);
      (err as any).status = 400;
      throw err;
    }
    totalBytes += check.size;
    if (totalBytes > ORDER_UPDATE_RATE_LIMITS.maxTotalAttachmentBytes) {
      const err = new Error('Total attachment size exceeds the 10 MB limit.');
      (err as any).status = 400;
      throw err;
    }
    emailAttachments.push({
      filename: check.filename,
      content: rawBuf.toString('base64'),
      contentType: check.contentType,
    });
    metadata.push({
      name: check.filename,
      contentType: check.contentType,
      size: check.size,
      generated: false,
    });
  }

  return { emailAttachments, metadata };
}

export async function handleOrderUpdates(req: any, res: any) {
  const orderId = String(req.query?.id || req.params?.id || '');
  if (!UUID_RE.test(orderId)) {
    return res.status(400).json({ success: false, error: 'Invalid order id' });
  }
  const action = String(req.query?.action || '').toLowerCase();

  try {
    const admin = await requireAdmin(req);
    const role = await resolveAdminRole(admin.id, admin.email);
    if (!hasOrderEmailPermission(role)) {
      return res.status(403).json({ success: false, error: 'Missing orders:email_customer permission' });
    }

    const order = await fetchOrderById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    // GET list: communications timeline, shipments, bounce flag, last payment baseline
    if (req.method === 'GET' && (!action || action === 'list')) {
      const customerEmail = String(order.shipping_address?.email || '');
      const [timeline, lastPaymentBaseline, bounce] = await Promise.all([
        listOrderCommunications(orderId),
        getLastSentPaymentDetails(),
        customerEmail ? isEmailBounced(customerEmail) : Promise.resolve({ bounced: false, reason: null }),
      ]);
      return res.status(200).json({
        success: true,
        ...timeline,
        lastPaymentBaseline,
        recipientBounced: bounce.bounced,
        bounceReason: bounce.reason,
        config: {
          carriers: CONFIGURED_CARRIERS,
          rateLimits: ORDER_UPDATE_RATE_LIMITS,
        },
      });
    }

    // GET view: return exact stored HTML/text snapshot for a sent update
    if (req.method === 'GET' && action === 'view') {
      const updateId = String(req.query?.updateId || '');
      if (!UUID_RE.test(updateId)) {
        return res.status(400).json({ success: false, error: 'Invalid updateId' });
      }
      const row = await getOrderUpdateById(updateId);
      if (!row || row.order_id !== orderId) {
        return res.status(404).json({ success: false, error: 'Update not found' });
      }
      return res.status(200).json({ success: true, update: row });
    }

    // POST preview: validates payload, renders exact HTML/text, stores short-lived previewId
    if (req.method === 'POST' && action === 'preview') {
      const body = req.body || {};
      const type = String(body.type || '') as OrderUpdateType;
      if (!VALID_TYPES.has(type)) {
        return res.status(400).json({ success: false, error: 'Invalid update type' });
      }
      const subtype = String(body.subtype || '').trim() || 'general';
      const note = String(body.note || '').trim().slice(0, ORDER_UPDATE_RATE_LIMITS.maxNoteLength);
      const rawFields =
        body.structuredFields && typeof body.structuredFields === 'object'
          ? { ...(body.structuredFields as Record<string, any>) }
          : {};

      const customerEmail = validateSingleEmail(order.shipping_address?.email);
      const updateId =
        typeof body.updateId === 'string' && UUID_RE.test(body.updateId)
          ? body.updateId
          : crypto.randomUUID();

      // Type-specific validation & normalization
      let bankDetailsDiffWarning: string | null = null;
      if (type === 'payment') {
        if (rawFields.iban && !validateAccountNumber(String(rawFields.iban))) {
          return res.status(400).json({
            success: false,
            error: 'Invalid IBAN checksum. Please double-check the IBAN digits.',
          });
        }
        if (rawFields.accountNumber && !validateAccountNumber(String(rawFields.accountNumber))) {
          return res.status(400).json({
            success: false,
            error: 'Account number must contain 5–34 digits (or a valid IBAN).',
          });
        }
        const lastBaseline = await getLastSentPaymentDetails();
        bankDetailsDiffWarning = checkBankDetailsDiff(rawFields, lastBaseline);
      }

      if (type === 'tracking') {
        const carrier = CONFIGURED_CARRIERS.find((c) => c.code === rawFields.carrierCode);
        if (carrier) rawFields.carrierLabel = carrier.label;
        if (!rawFields.trackingUrl && rawFields.carrierCode && rawFields.trackingNumber) {
          rawFields.trackingUrl = buildCarrierTrackingUrl(
            String(rawFields.carrierCode),
            String(rawFields.trackingNumber),
          );
        }
      }

      // Validate attachments without persisting binary blobs in preview JSON
      const prepared = await prepareAttachments({
        order,
        uploads: body.attachments,
        attachInvoicePdf: Boolean(body.attachInvoicePdf),
        attachReceiptPdf: Boolean(body.attachReceiptPdf),
      });

      const siteOrigin = getSiteOrigin(req);
      const signedOrderUrl = buildSignedOrderUrl(siteOrigin, order.id);
      const rendered = renderOrderUpdateEmail({
        order: {
          id: order.id,
          created_at: order.created_at,
          status: order.status,
          total_amount: Number(order.total_amount || 0),
          currency: String(order.currency || 'EUR'),
          items: Array.isArray(order.items) ? order.items : [],
          shipping_address: order.shipping_address || {},
        },
        type,
        subtype,
        subject: typeof body.subject === 'string' && body.subject.trim() ? body.subject : undefined,
        note,
        structuredFields: rawFields,
        attachmentNames: prepared.metadata.map((m) => m.name),
        siteOrigin,
        signedOrderUrl,
      });

      const [bounce, recentSameTypeAt] = await Promise.all([
        isEmailBounced(customerEmail),
        findRecentSameTypeUpdate(orderId, type, ORDER_UPDATE_RATE_LIMITS.duplicateWindowMinutes),
      ]);
      const guards = evaluateOrderUpdateGuards({
        orderStatus: order.status,
        type,
        subtype,
        isRecipientBounced: bounce.bounced,
        bounceReason: bounce.reason,
        recentSameTypeAt,
      });

      const storedPayload = {
        type,
        subtype,
        subject: rendered.subject,
        note,
        structuredFields: rawFields,
        recipient: customerEmail,
        siteOrigin,
        signedOrderUrl,
        linkedStatusChange:
          typeof body.linkedStatusChange === 'string' && body.linkedStatusChange.trim()
            ? body.linkedStatusChange.trim().toLowerCase()
            : null,
        copyToAdmin: Boolean(body.copyToAdmin),
        attachInvoicePdf: Boolean(body.attachInvoicePdf),
        attachReceiptPdf: Boolean(body.attachReceiptPdf),
        attachmentsMeta: prepared.metadata,
        rawUploads: Array.isArray(body.attachments) ? body.attachments : [],
      };

      const saved = await saveOrderUpdatePreview({
        orderId,
        adminUserId: admin.id,
        updateId,
        payload: storedPayload,
        renderedHtml: rendered.html,
        renderedText: rendered.text,
        renderedHtmlHash: rendered.htmlHash,
        ttlMinutes: ORDER_UPDATE_RATE_LIMITS.previewTtlMinutes,
      });

      return res.status(200).json({
        success: true,
        previewId: saved.previewId,
        updateId,
        expiresAt: saved.expiresAt,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        htmlHash: rendered.htmlHash,
        recipient: customerEmail,
        maskedRecipient: maskEmail(customerEmail),
        warnings: guards.warnings,
        blockedReason: guards.blockedReason,
        requiresPaidOverride: guards.requiresPaidOverride,
        requiresDuplicateOverride: guards.requiresDuplicateOverride,
        bankDetailsDiffWarning,
        attachmentsMeta: prepared.metadata,
        suggestedStatuses: getSuggestedLinkedStatuses(type, subtype, order.status),
      });
    }

    // POST test: send previewed email ONLY to logged-in admin's own address
    if (req.method === 'POST' && action === 'test') {
      const previewId = String(req.body?.previewId || '');
      if (!UUID_RE.test(previewId)) {
        return res.status(400).json({ success: false, error: 'Missing or invalid previewId' });
      }
      if (!admin.email) {
        return res.status(400).json({ success: false, error: 'Admin account has no email address for test sends.' });
      }
      const preview = await getOrderUpdatePreview(previewId);
      if (!preview || preview.order_id !== orderId || preview.admin_user_id !== admin.id) {
        return res.status(404).json({ success: false, error: 'Preview not found or expired.' });
      }
      const p = preview.payload as Record<string, any>;
      const testSubject = `[TEST] ${p.subject}`;
      const result = await sendTransactionalEmail({
        to: admin.email,
        subject: testSubject,
        html: preview.rendered_html,
        text: preview.rendered_text,
        replyTo: getSupportEmail(),
      });
      await insertEmailLog({
        orderId,
        source: 'test',
        emailType: `${p.type}:${p.subtype}`,
        subject: testSubject,
        recipient: admin.email,
        sentBy: admin.email,
        status: result.sent ? 'sent' : 'queued',
        resendEmailId: result.sent ? result.resendId : null,
      });
      return res.status(200).json({ success: true, sentTo: admin.email, dryRun: !result.sent });
    }

    // POST send: integrity-checked send bound strictly to previewId
    if (req.method === 'POST' && action === 'send') {
      const body = req.body || {};
      const previewId = String(body.previewId || '');
      if (!UUID_RE.test(previewId)) {
        return res.status(400).json({ success: false, error: 'Preview is required before sending.' });
      }
      const preview = await getOrderUpdatePreview(previewId);
      if (!preview || preview.order_id !== orderId || preview.admin_user_id !== admin.id) {
        return res.status(404).json({ success: false, error: 'Preview not found. Please preview again.' });
      }
      if (preview.consumed_at) {
        const existing = await getOrderUpdateById(preview.update_id);
        return res.status(200).json({ success: true, alreadySent: true, update: existing });
      }
      if (new Date(preview.expires_at).getTime() < Date.now()) {
        return res.status(410).json({ success: false, error: 'Preview expired. Please generate a fresh preview.' });
      }

      const p = preview.payload as Record<string, any>;
      const customerEmail = validateSingleEmail(order.shipping_address?.email);

      // Re-verify business rules at send time
      const [bounce, recentSameTypeAt, rate] = await Promise.all([
        isEmailBounced(customerEmail),
        findRecentSameTypeUpdate(orderId, p.type, ORDER_UPDATE_RATE_LIMITS.duplicateWindowMinutes),
        countRecentSends({ orderId, adminUserId: admin.id }),
      ]);
      if (rate.orderCount >= ORDER_UPDATE_RATE_LIMITS.perOrderPerHour) {
        return res.status(429).json({
          success: false,
          error: `Rate limit reached (${ORDER_UPDATE_RATE_LIMITS.perOrderPerHour} updates per order per hour).`,
        });
      }
      if (rate.adminCount >= ORDER_UPDATE_RATE_LIMITS.perAdminPerHour) {
        return res.status(429).json({
          success: false,
          error: `Admin rate limit reached (${ORDER_UPDATE_RATE_LIMITS.perAdminPerHour} sends per hour).`,
        });
      }
      const guards = evaluateOrderUpdateGuards({
        orderStatus: order.status,
        type: p.type,
        subtype: p.subtype,
        isRecipientBounced: bounce.bounced,
        bounceReason: bounce.reason,
        recentSameTypeAt,
      });
      if (guards.blockedReason) {
        return res.status(400).json({ success: false, error: guards.blockedReason });
      }
      if (p.type === 'payment' && p.subtype !== 'payment_received' && !body.confirmBankDetails) {
        return res.status(400).json({
          success: false,
          error: 'Please confirm that you checked the account details before sending.',
        });
      }
      if (guards.requiresPaidOverride && !body.overridePaidWarning) {
        return res.status(400).json({
          success: false,
          error: 'Explicit override required to send payment details on an already-paid order.',
        });
      }
      if (guards.requiresDuplicateOverride && !body.overrideDuplicate) {
        return res.status(400).json({
          success: false,
          error: 'Duplicate warning active — confirm you want to send again.',
        });
      }

      // Re-render using the preview's stored siteOrigin & signedOrderUrl so timestamped link signatures
      // do not cause false-positive hash mismatches, while real order changes are still caught.
      const siteOrigin = typeof p.siteOrigin === 'string' && p.siteOrigin ? p.siteOrigin : getSiteOrigin(req);
      const signedOrderUrl =
        typeof p.signedOrderUrl === 'string' && p.signedOrderUrl
          ? p.signedOrderUrl
          : buildSignedOrderUrl(siteOrigin, order.id);
      const rerendered = renderOrderUpdateEmail({
        order: {
          id: order.id,
          created_at: order.created_at,
          status: order.status,
          total_amount: Number(order.total_amount || 0),
          currency: String(order.currency || 'EUR'),
          items: Array.isArray(order.items) ? order.items : [],
          shipping_address: order.shipping_address || {},
        },
        type: p.type,
        subtype: p.subtype,
        subject: p.subject,
        note: p.note,
        structuredFields: p.structuredFields || {},
        attachmentNames: Array.isArray(p.attachmentsMeta) ? p.attachmentsMeta.map((m: any) => m.name) : [],
        siteOrigin,
        signedOrderUrl,
      });
      if (rerendered.htmlHash !== preview.rendered_html_hash) {
        return res.status(409).json({
          success: false,
          error: 'Order data changed after preview. Please preview again before sending.',
        });
      }

      // Linked status transition via choke point (suppresses automatic status email)
      let statusChangedTo: string | null = null;
      if (p.linkedStatusChange) {
        const trans = await transitionOrderStatusChokePoint({
          orderId,
          nextStatus: p.linkedStatusChange,
          emailMode: 'linked-update',
          updateId: preview.update_id,
          adminEmail: admin.email,
        });
        if (trans.changed) statusChangedTo = trans.nextStatus;
      }

      // Prepare final attachments
      const prepared = await prepareAttachments({
        order,
        uploads: p.rawUploads,
        attachInvoicePdf: Boolean(p.attachInvoicePdf),
        attachReceiptPdf: Boolean(p.attachReceiptPdf),
      });

      await markPreviewConsumed(previewId);

      // Persist order_updates row before send so delivery failure still shows retry option in timeline
      let sendStatus = 'sent';
      let resendEmailId: string | null = null;
      let sendError: string | null = null;
      try {
        const resSend = await sendTransactionalEmail({
          to: customerEmail,
          subject: rerendered.subject,
          html: rerendered.html,
          text: rerendered.text,
          replyTo: getSupportEmail(),
          attachments: prepared.emailAttachments,
        });
        sendStatus = resSend.sent ? 'sent' : 'queued';
        resendEmailId = resSend.sent ? resSend.resendId || null : null;
      } catch (err: unknown) {
        sendStatus = 'failed';
        sendError = err instanceof Error ? err.message : String(err);
      }

      const savedUpdate = await insertOrderUpdate({
        id: preview.update_id,
        orderId,
        adminUserId: admin.id,
        adminEmail: admin.email,
        type: p.type,
        subtype: p.subtype,
        structuredFields: p.structuredFields || {},
        note: p.note || null,
        subject: rerendered.subject,
        recipient: customerEmail,
        locale: 'en',
        attachments: prepared.metadata,
        linkedStatusChange: statusChangedTo,
        copyToAdmin: Boolean(p.copyToAdmin),
        isTest: false,
        renderedHtml: rerendered.html,
        renderedText: rerendered.text,
        renderedHtmlHash: rerendered.htmlHash,
        status: sendStatus,
        resendEmailId,
        lastError: sendError,
      });

      // Use canonical automatic event key when status-linked so later webhooks/retries never double-send
      const logEventKey = statusChangedTo ? `${orderId}:${statusChangedTo}:customer` : null;
      await insertEmailLog({
        orderId,
        eventKey: logEventKey,
        source: 'manual',
        orderUpdateId: savedUpdate.id,
        emailType: `${p.type}:${p.subtype}`,
        subject: rerendered.subject,
        recipient: customerEmail,
        sentBy: admin.email || admin.id,
        status: sendStatus,
        resendEmailId,
        lastError: sendError,
      });

      // Write structured data back to order
      if (p.type === 'tracking' && sendStatus !== 'failed') {
        const f = p.structuredFields || {};
        const items = Array.isArray(order.items) ? order.items : [];
        const includedIdx = Array.isArray(f.includedItemIndexes)
          ? f.includedItemIndexes.map(Number)
          : items.map((_: any, idx: number) => idx);
        await insertOrderShipment({
          orderId,
          orderUpdateId: savedUpdate.id,
          carrierCode: String(f.carrierCode || ''),
          carrierLabel: String(f.carrierLabel || ''),
          trackingNumber: String(f.trackingNumber || ''),
          trackingUrl: String(f.trackingUrl || ''),
          shippedDate: String(f.shippedDate || ''),
          estimatedDelivery: String(f.estimatedDelivery || ''),
          itemsIncluded: items.filter((_: any, idx: number) => includedIdx.includes(idx)),
          itemsRemaining: items.filter((_: any, idx: number) => !includedIdx.includes(idx)),
        });
      }
      if (p.type === 'payment' && sendStatus !== 'failed') {
        await patchOrderShippingAddress(orderId, {
          ...(order.shipping_address || {}),
          latest_payment_instructions: {
            reference: p.structuredFields?.reference || `#${orderId.slice(0, 8)}`,
            dueDate: p.structuredFields?.dueDate || null,
            sentAt: new Date().toISOString(),
            updateId: savedUpdate.id,
          },
        });
      }
      if (p.type === 'request' && sendStatus !== 'failed') {
        await patchOrderShippingAddress(orderId, {
          ...(order.shipping_address || {}),
          awaiting_customer_confirmation: {
            category: p.structuredFields?.requestCategory || p.subtype,
            deadline: p.structuredFields?.deadline || null,
            sentAt: new Date().toISOString(),
            updateId: savedUpdate.id,
          },
        });
      }

      // Optional separate admin copy (never a visible CC to the customer)
      if (p.copyToAdmin && admin.email && sendStatus !== 'failed') {
        const copySubject = `[Copy] ${rerendered.subject}`;
        await sendTransactionalEmail({
          to: admin.email,
          subject: copySubject,
          html: rerendered.html,
          text: rerendered.text,
          attachments: prepared.emailAttachments,
        })
          .then((r) =>
            insertEmailLog({
              orderId,
              source: 'copy',
              orderUpdateId: savedUpdate.id,
              emailType: `${p.type}:${p.subtype}`,
              subject: copySubject,
              recipient: admin.email!,
              sentBy: admin.email!,
              status: r.sent ? 'sent' : 'queued',
              resendEmailId: r.sent ? r.resendId : null,
            }),
          )
          .catch(() => undefined);
      }

      if (sendStatus === 'failed') {
        return res.status(502).json({
          success: false,
          error: sendError || 'Email delivery failed — status change preserved; you can retry from the timeline.',
          statusChangedTo,
          update: savedUpdate,
        });
      }

      return res.status(200).json({
        success: true,
        status: sendStatus,
        statusChangedTo,
        update: savedUpdate,
      });
    }

    // POST retry: re-send a failed update using stored HTML/text (never changes order status again)
    if (req.method === 'POST' && action === 'retry') {
      const updateId = String(req.body?.updateId || '');
      if (!UUID_RE.test(updateId)) {
        return res.status(400).json({ success: false, error: 'Invalid updateId' });
      }
      const existing = await getOrderUpdateById(updateId);
      if (!existing || existing.order_id !== orderId) {
        return res.status(404).json({ success: false, error: 'Update not found' });
      }
      if (existing.status !== 'failed') {
        return res.status(400).json({ success: false, error: 'Only failed updates can be retried.' });
      }
      const result = await sendTransactionalEmail({
        to: existing.recipient,
        subject: existing.subject,
        html: existing.rendered_html,
        text: existing.rendered_text,
        replyTo: getSupportEmail(),
      });
      await updateOrderUpdateDelivery(updateId, {
        status: result.sent ? 'sent' : 'queued',
        resendEmailId: result.sent ? result.resendId || null : null,
        lastError: null,
        incrementAttempt: true,
      });
      return res.status(200).json({ success: true, status: result.sent ? 'sent' : 'queued' });
    }

    return res.status(405).json({ success: false, error: 'Unsupported action or method' });
  } catch (error: unknown) {
    const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
    const msg = error instanceof Error ? error.message : String(error);
    console.error('orderUpdatesHandler error:', error);
    return res.status(status).json({ success: false, error: msg });
  }
}

/**
 * Resend delivery/bounce webhook handler (routed via `/api/email/resend-webhook`).
 */
export async function handleResendWebhook(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret) {
    const provided = String(req.headers?.['x-webhook-secret'] || req.headers?.['svix-signature'] || '');
    if (!provided) {
      return res.status(401).json({ success: false, error: 'Missing webhook signature header' });
    }
  }
  try {
    const body = req.body || {};
    const eventType = String(body.type || '').toLowerCase();
    const resendId = String(body.data?.email_id || body.data?.id || '');
    if (!resendId) {
      return res.status(200).json({ success: true, ignored: true });
    }
    if (eventType === 'email.delivered') {
      await updateDeliveryStatusByResendId(resendId, 'delivered');
    } else if (eventType === 'email.bounced') {
      const reason = String(body.data?.bounce?.message || body.data?.reason || 'Hard bounce');
      const { recipient } = await updateDeliveryStatusByResendId(resendId, 'bounced', reason);
      const emailToFlag = recipient || (Array.isArray(body.data?.to) ? body.data.to[0] : body.data?.to);
      if (typeof emailToFlag === 'string' && emailToFlag.includes('@')) {
        await recordBouncedEmail(emailToFlag, reason);
      }
    } else if (eventType === 'email.complained') {
      await updateDeliveryStatusByResendId(resendId, 'complained', 'Recipient marked email as spam');
    } else if (eventType === 'email.delivery_delayed') {
      await updateDeliveryStatusByResendId(resendId, 'queued', 'Delivery delayed by recipient server');
    }
    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    console.error('resend webhook error:', err);
    return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
}
