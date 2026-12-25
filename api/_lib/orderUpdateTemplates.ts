/**
 * Branded Admin Order Update email renderer (reuses `renderBrandLayout` from emailTemplates.ts).
 * Produces HTML, plain-text, and deterministic SHA-256 hash for preview-to-send integrity.
 */
import crypto from 'node:crypto';
import { renderBrandLayout } from './emailTemplates.js';
import {
  ALLOWED_LINK_HOSTS,
  ALLOWED_PAYMENT_LINK_HOSTS,
  defaultSubjectForUpdate,
  escapeHtmlBasic,
  sanitizeCustomRichText,
  stripHtmlToPlainText,
  validateSafeHttpsUrl,
  type OrderUpdateType,
} from '../../shared/orderUpdates.js';

export type OrderUpdateTemplateOrder = {
  id: string;
  created_at?: string;
  status: string;
  total_amount: number;
  currency: string;
  items: Array<{
    title?: string;
    name?: string;
    quantity?: number;
    price?: number;
    specification?: string;
    sku?: string;
  }>;
  shipping_address: Record<string, any>;
};

export type OrderUpdateRenderInput = {
  order: OrderUpdateTemplateOrder;
  type: OrderUpdateType;
  subtype: string;
  subject?: string;
  note?: string;
  structuredFields: Record<string, any>;
  attachmentNames?: string[];
  recipientOverrideWarning?: boolean;
  siteOrigin?: string;
  signedOrderUrl?: string;
};

function money(amount: number, currency: string): string {
  const c = String(currency || 'EUR').toUpperCase();
  const sym = c === 'GBP' ? '£' : c === 'EUR' ? '€' : `${c} `;
  return `${sym}${Number(amount || 0).toFixed(2)}`;
}

function rowPair(label: string, value: string): string {
  if (!value) return '';
  return `<tr>
    <td style="padding:6px 0;font-size:13px;color:#475569;width:38%;vertical-align:top;"><strong>${escapeHtmlBasic(label)}</strong></td>
    <td style="padding:6px 0;font-size:13px;color:#0f172a;vertical-align:top;">${escapeHtmlBasic(value)}</td>
  </tr>`;
}

export function renderOrderUpdateEmail(input: OrderUpdateRenderInput): {
  subject: string;
  html: string;
  text: string;
  htmlHash: string;
} {
  const { order, type, subtype, structuredFields: f } = input;
  const shortId = String(order.id || '').slice(0, 8);
  const addr = order.shipping_address || {};
  const customerName = String(addr.fullName || 'Customer');
  const currency = String(order.currency || 'EUR').toUpperCase();
  const supportEmail = process.env.EMAIL_SUPPORT_ADDRESS || 'info@researchpeptide.eu';
  const brandName = process.env.EMAIL_BRAND_NAME || 'Research Peptides EU';
  const siteOrigin = String(
    input.siteOrigin || process.env.SITE_URL || process.env.VITE_SITE_URL || 'https://researchpeptide.eu',
  )
    .replace(/\/+$/, '')
    .replace('://www.researchpeptide.eu', '://researchpeptide.eu');
  const viewOrderUrl = input.signedOrderUrl || `${siteOrigin}/en/orders`;

  const subject = String(input.subject || defaultSubjectForUpdate(type, shortId))
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, 180);

  let typeBadge = 'Order Update';
  let headline = `Update for order #${shortId}`;
  let sectionHtml = '';

  if (type === 'payment') {
    const isReceived = subtype === 'payment_received';
    const isLink = subtype === 'payment_link';
    typeBadge = isReceived
      ? 'Payment Confirmed'
      : subtype === 'payment_reminder'
        ? 'Payment Reminder'
        : isLink
          ? 'Payment Link'
          : 'Payment Details';
    headline = isReceived
      ? `Payment received for order #${shortId}`
      : subtype === 'payment_reminder'
        ? `Friendly payment reminder — order #${shortId}`
        : `Payment details for order #${shortId}`;

    let safePaymentLink = '';
    if (isLink && f.paymentLink) {
      safePaymentLink = validateSafeHttpsUrl(f.paymentLink, ALLOWED_PAYMENT_LINK_HOSTS);
    }

    const detailRows = [
      rowPair('Order number', `#${shortId}`),
      rowPair(isReceived ? 'Amount received' : 'Amount due', `${money(order.total_amount, currency)} (${currency})`),
      rowPair('Payment method', String(f.paymentMethod || addr.payment_method || 'Bank transfer')),
      !isReceived ? rowPair('Bank name', String(f.bankName || '')) : '',
      !isReceived ? rowPair('Account name', String(f.accountName || '')) : '',
      !isReceived ? rowPair('Account number', String(f.accountNumber || '')) : '',
      !isReceived ? rowPair('IBAN', String(f.iban || '')) : '',
      !isReceived ? rowPair('SWIFT / BIC', String(f.swift || '')) : '',
      rowPair('Payment reference', String(f.reference || `#${shortId}`)),
      !isReceived ? rowPair('Due date', String(f.dueDate || '')) : '',
    ]
      .filter(Boolean)
      .join('');

    sectionHtml = `
      <div style="margin:18px 0;padding:18px;border:1px solid #d0e8e4;background:#f4faf9;border-radius:12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${detailRows}</table>
        ${f.instructions ? `<p style="margin:12px 0 0;font-size:13px;color:#0f172a;line-height:1.6;">${escapeHtmlBasic(f.instructions).replace(/\n/g, '<br />')}</p>` : ''}
        ${
          !isReceived && safePaymentLink
            ? `<p style="margin:16px 0 0;"><a href="${escapeHtmlBasic(safePaymentLink)}" style="display:inline-block;background:#2db5a3;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;font-size:14px;">Pay ${escapeHtmlBasic(money(order.total_amount, currency))} securely</a></p>`
            : ''
        }
      </div>
      ${
        !isReceived && f.proofOfPayment
          ? `<p style="font-size:13px;color:#475569;line-height:1.6;"><strong>Proof of payment:</strong> ${escapeHtmlBasic(f.proofOfPayment)}</p>`
          : !isReceived
            ? `<p style="font-size:13px;color:#475569;line-height:1.6;"><strong>Proof of payment:</strong> Reply to this email with your transfer reference or receipt once sent.</p>`
            : ''
      }
      <p style="font-size:12px;color:#64748b;line-height:1.5;">For your security, please verify the payment reference before sending funds. ${escapeHtmlBasic(brandName)} will never ask you to change account details based on an unverified message.</p>
    `;
  } else if (type === 'tracking') {
    const isDelay = subtype === 'delivery_delay';
    const isPickup = subtype === 'pickup_ready';
    const isDelivered = subtype === 'delivered';
    typeBadge = isDelay
      ? 'Delivery Delay'
      : isPickup
        ? 'Ready for Pickup'
        : isDelivered
          ? 'Delivered'
          : subtype === 'out_for_delivery'
            ? 'Out for Delivery'
            : 'Shipment Tracking';
    headline = isDelay
      ? `Delivery update for order #${shortId}`
      : isPickup
        ? `Your order #${shortId} is ready for pickup`
        : isDelivered
          ? `Order #${shortId} has been delivered`
          : `Order #${shortId} is on the way`;

    const safeTrackUrl = f.trackingUrl ? validateSafeHttpsUrl(f.trackingUrl) : '';
    const includedIdx = Array.isArray(f.includedItemIndexes)
      ? f.includedItemIndexes.map(Number)
      : order.items.map((_, idx) => idx);
    const includedItems = order.items.filter((_, idx) => includedIdx.includes(idx));
    const remainingItems = order.items.filter((_, idx) => !includedIdx.includes(idx));

    const shipRows = [
      rowPair('Carrier', String(f.carrierLabel || f.carrierCode || '')),
      rowPair('Tracking number', String(f.trackingNumber || '')),
      rowPair('Shipped date', String(f.shippedDate || '')),
      rowPair('Estimated delivery', String(f.estimatedDelivery || '')),
      isPickup ? rowPair('Pickup location', String(f.pickupLocation || '')) : '',
      isPickup ? rowPair('Pickup hours', String(f.pickupHours || '')) : '',
      isDelay ? rowPair('Delay reason', String(f.delayReason || '')) : '',
    ]
      .filter(Boolean)
      .join('');

    const addrText = [addr.address, addr.postalCode, addr.city, addr.country].filter(Boolean).join(', ');
    sectionHtml = `
      <div style="margin:18px 0;padding:18px;border:1px solid #d0e8e4;background:#f4faf9;border-radius:12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${shipRows}</table>
        ${
          safeTrackUrl
            ? `<p style="margin:16px 0 0;"><a href="${escapeHtmlBasic(safeTrackUrl)}" style="display:inline-block;background:#0f2744;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;font-size:14px;">Track your parcel</a></p>`
            : ''
        }
      </div>
      ${
        includedItems.length > 0 && remainingItems.length > 0
          ? `<div style="margin:16px 0;font-size:13px;color:#0f172a;">
              <p style="margin:0 0 6px;font-weight:700;">Included in this shipment:</p>
              <ul style="margin:0 0 12px;padding-left:20px;">
                ${includedItems.map((i) => `<li>${escapeHtmlBasic(i.title || i.name || 'Item')}${i.specification ? ` (${escapeHtmlBasic(i.specification)})` : ''} × ${Number(i.quantity || 1)}</li>`).join('')}
              </ul>
              <p style="margin:0 0 6px;font-weight:700;color:#b45309;">Still to come in a follow-up shipment:</p>
              <ul style="margin:0;padding-left:20px;color:#475569;">
                ${remainingItems.map((i) => `<li>${escapeHtmlBasic(i.title || i.name || 'Item')}${i.specification ? ` (${escapeHtmlBasic(i.specification)})` : ''} × ${Number(i.quantity || 1)}</li>`).join('')}
              </ul>
            </div>`
          : ''
      }
      ${addrText ? `<p style="font-size:12px;color:#475569;margin:12px 0;"><strong>Delivery address:</strong> ${escapeHtmlBasic(addrText)}</p>` : ''}
    `;
  } else if (type === 'message') {
    typeBadge = 'Order Message';
    headline = String(f.headline || `An update on your order #${shortId}`).trim();
    const safeBody = sanitizeCustomRichText(String(f.body || ''));
    let safeCtaUrl = '';
    if (f.ctaUrl) {
      safeCtaUrl = validateSafeHttpsUrl(f.ctaUrl, ALLOWED_LINK_HOSTS);
    }
    sectionHtml = `
      <div style="margin:16px 0;font-size:14px;color:#0f172a;line-height:1.65;">${safeBody}</div>
      ${
        safeCtaUrl && f.ctaLabel
          ? `<p style="margin:18px 0;"><a href="${escapeHtmlBasic(safeCtaUrl)}" style="display:inline-block;background:#2db5a3;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;font-size:14px;">${escapeHtmlBasic(String(f.ctaLabel))}</a></p>`
          : ''
      }
    `;
  } else {
    typeBadge = 'Action Needed';
    headline = `Confirmation needed for order #${shortId}`;
    sectionHtml = `
      <div style="margin:18px 0;padding:18px;border:1px solid #fde68a;background:#fffbeb;border-radius:12px;">
        <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#b45309;font-weight:800;">
          Requested: ${escapeHtmlBasic(String(f.requestCategory || subtype.replace(/_/g, ' ')))}
        </p>
        <p style="margin:0;font-size:14px;color:#0f172a;line-height:1.6;">${escapeHtmlBasic(String(f.question || '')).replace(/\n/g, '<br />')}</p>
        ${f.deadline ? `<p style="margin:10px 0 0;font-size:12px;color:#92400e;"><strong>Please reply by:</strong> ${escapeHtmlBasic(String(f.deadline))}</p>` : ''}
      </div>
      <p style="font-size:13px;color:#475569;line-height:1.6;">
        Please reply directly to this email (${escapeHtmlBasic(supportEmail)}) so we can keep your order moving.
      </p>
      <p style="font-size:12px;color:#64748b;padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">
        <strong>Security notice:</strong> We will never ask for your password, wallet seed phrase, or full card number by email.
      </p>
    `;
  }

  const noteHtml = input.note
    ? `<div style="margin:18px 0;padding:14px 16px;border-left:3px solid #2db5a3;background:#f8fafc;border-radius:0 10px 10px 0;">
        <p style="margin:0 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#475569;font-weight:700;">Note from our team</p>
        <p style="margin:0;font-size:13px;color:#0f172a;line-height:1.6;">${escapeHtmlBasic(input.note).replace(/\n/g, '<br />')}</p>
      </div>`
    : '';

  const attachmentNames = (input.attachmentNames ?? []).filter(Boolean);
  const attachmentsHtml =
    attachmentNames.length > 0
      ? `<p style="font-size:13px;color:#0f2744;margin:14px 0;padding:10px 14px;background:#f0fdf9;border:1px solid #c8f2eb;border-radius:10px;">
          <strong>Attached document${attachmentNames.length === 1 ? '' : 's'}:</strong> ${attachmentNames.map(escapeHtmlBasic).join(', ')}
        </p>`
      : '';

  const itemRowsHtml = order.items
    .map(
      (item) => `<tr>
        <td style="padding:7px 0;border-bottom:1px solid #e2e8f0;font-size:12px;color:#0f172a;">
          ${escapeHtmlBasic(item.title || item.name || 'Item')}${item.specification ? ` <span style="color:#64748b;">(${escapeHtmlBasic(item.specification)})</span>` : ''}
        </td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;text-align:center;">× ${Number(item.quantity || 1)}</td>
        <td style="padding:7px 0;border-bottom:1px solid #e2e8f0;font-size:12px;color:#0f172a;text-align:right;font-weight:700;">${escapeHtmlBasic(money(Number(item.price || 0) * Number(item.quantity || 1), currency))}</td>
      </tr>`,
    )
    .join('');

  const bodyHtml = `
    <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#1b8f80;font-weight:800;">${escapeHtmlBasic(typeBadge)}</p>
    <h2 style="margin:0 0 12px;font-size:22px;color:#0f2744;line-height:1.25;">${escapeHtmlBasic(headline)}</h2>
    <p style="margin:0 0 12px;font-size:14px;color:#334155;">Hi ${escapeHtmlBasic(customerName)},</p>
    ${sectionHtml}
    ${noteHtml}
    ${attachmentsHtml}
    <div style="margin:24px 0 0;padding-top:18px;border-top:1px solid #e2e8f0;">
      <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#64748b;font-weight:800;">Order summary · #${escapeHtmlBasic(shortId)}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tbody>${itemRowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="2" style="padding:10px 0 0;font-size:13px;font-weight:700;color:#0f2744;">Order total (${escapeHtmlBasic(currency)})</td>
            <td style="padding:10px 0 0;font-size:15px;font-weight:800;color:#0f2744;text-align:right;">${escapeHtmlBasic(money(order.total_amount, currency))}</td>
          </tr>
        </tfoot>
      </table>
      <p style="margin:18px 0 0;">
        <a href="${escapeHtmlBasic(viewOrderUrl)}" style="display:inline-block;border:1px solid #2db5a3;color:#0f2744;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:13px;">View your order</a>
      </p>
    </div>
  `;

  const html = renderBrandLayout({
    title: subject,
    preheader: `${typeBadge} for order #${shortId}`,
    bodyHtml,
  });

  const text = stripHtmlToPlainText(bodyHtml) + `\n\nNeed help? Contact ${supportEmail}.`;
  const htmlHash = crypto.createHash('sha256').update(html).digest('hex');

  return { subject, html, text, htmlHash };
}
