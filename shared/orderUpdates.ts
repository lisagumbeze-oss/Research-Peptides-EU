/**
 * Shared domain types, carriers, permissions, validation, sanitization, and
 * business-rule guardrails for Admin Order Update Emails.
 *
 * Used by:
 * - Client UI (`OrderUpdateComposerModal`, `OrderCommunicationsPanel`, `AdminDashboard`)
 * - Server API (`orderUpdatesHandler`, `orderUpdateTemplates`, `orderEmailHandlers`)
 * - Unit tests (`tests/orderUpdates.test.ts`)
 */

export type OrderUpdateType = 'payment' | 'tracking' | 'message' | 'request';

export type PaymentSubtype =
  | 'payment_instructions'
  | 'payment_reminder'
  | 'payment_link'
  | 'payment_received';

export type TrackingSubtype =
  | 'shipped'
  | 'out_for_delivery'
  | 'pickup_ready'
  | 'delivery_delay'
  | 'delivered';

export type MessageSubtype = 'general' | 'stock_issue' | 'substitution' | 'goodwill';

export type RequestSubtype =
  | 'address_confirm'
  | 'phone_confirm'
  | 'variant_confirm'
  | 'document_request'
  | 'option_decision';

export type OrderUpdateSubtype =
  | PaymentSubtype
  | TrackingSubtype
  | MessageSubtype
  | RequestSubtype;

export type OrderUpdateDeliveryStatus =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'bounced'
  | 'complained'
  | 'failed';

export type CarrierConfig = {
  code: string;
  label: string;
  trackingUrlPattern: string | null; // {tracking} placeholder
};

export const CONFIGURED_CARRIERS: readonly CarrierConfig[] = [
  { code: 'postnl', label: 'PostNL', trackingUrlPattern: 'https://postnl.nl/tracktrace/?B={tracking}' },
  { code: 'dpd', label: 'DPD EU / UK', trackingUrlPattern: 'https://tracking.dpd.de/status/en_US/parcel/{tracking}' },
  { code: 'dhl', label: 'DHL Express', trackingUrlPattern: 'https://www.dhl.com/en/express/tracking.html?AWB={tracking}' },
  { code: 'royalmail', label: 'Royal Mail', trackingUrlPattern: 'https://www.royalmail.com/track-your-item#/tracking-results/{tracking}' },
  { code: 'ups', label: 'UPS', trackingUrlPattern: 'https://www.ups.com/track?tracknum={tracking}' },
  { code: 'fedex', label: 'FedEx', trackingUrlPattern: 'https://www.fedex.com/fedextrack/?trknbr={tracking}' },
  { code: 'other', label: 'Other carrier', trackingUrlPattern: null },
] as const;

export const ORDER_UPDATE_RATE_LIMITS = {
  perOrderPerHour: 10,
  perAdminPerHour: 60,
  duplicateWindowMinutes: 10,
  previewTtlMinutes: 30,
  maxNoteLength: 1000,
  maxFileBytes: 5 * 1024 * 1024, // 5 MB per file
  maxTotalAttachmentBytes: 10 * 1024 * 1024, // 10 MB total
} as const;

export const ALLOWED_EMAIL_ROLES = new Set(['admin', 'owner', 'manager', 'support']);

export const ALLOWED_LINK_HOSTS = [
  'researchpeptide.eu',
  'www.researchpeptide.eu',
  'postnl.nl',
  'www.postnl.nl',
  'tracking.dpd.de',
  'www.dhl.com',
  'www.royalmail.com',
  'www.ups.com',
  'www.fedex.com',
];

export const ALLOWED_PAYMENT_LINK_HOSTS = [
  'checkout.stripe.com',
  'pay.stripe.com',
  'paystack.com',
  'checkout.paystack.com',
  'checkout.flutterwave.com',
  'researchpeptide.eu',
  'www.researchpeptide.eu',
];

export function isAdminOrderUpdatesEnabled(): boolean {
  try {
    const viteFlag = (import.meta as any)?.env?.VITE_ADMIN_ORDER_UPDATES_ENABLED;
    if (String(viteFlag || '').toLowerCase() === 'false') return false;
  } catch {
    // non-vite runtime
  }
  return true;
}

export function hasOrderEmailPermission(role?: string | null): boolean {
  if (!role) return false;
  return ALLOWED_EMAIL_ROLES.has(String(role).trim().toLowerCase());
}

export function buildCarrierTrackingUrl(carrierCode: string, trackingNumber: string): string {
  const cleanNum = String(trackingNumber || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '');
  if (!cleanNum) return '';
  const carrier = CONFIGURED_CARRIERS.find((c) => c.code === carrierCode);
  if (!carrier?.trackingUrlPattern) return '';
  return carrier.trackingUrlPattern.replace('{tracking}', encodeURIComponent(cleanNum));
}

export const ORDER_STATUS_LIST = [
  'pending',
  'processing',
  'paid',
  'shipped',
  'delivered',
  'canceled',
  'refunded',
] as const;

export const VALID_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ['processing', 'paid', 'canceled'],
  processing: ['paid', 'shipped', 'canceled', 'refunded'],
  paid: ['processing', 'shipped', 'delivered', 'refunded', 'canceled'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  canceled: [],
  refunded: [],
};

export function canTransitionOrderStatus(fromStatus: string, toStatus: string): boolean {
  const from = String(fromStatus || 'pending').trim().toLowerCase();
  const to = String(toStatus || '').trim().toLowerCase();
  if (!to || from === to) return false;
  const allowed = VALID_STATUS_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function getSuggestedLinkedStatuses(
  type: OrderUpdateType,
  subtype: string,
  currentStatus: string,
): string[] {
  const cur = String(currentStatus || 'pending').trim().toLowerCase();
  let candidates: string[] = [];
  if (type === 'tracking') {
    if (subtype === 'shipped' || subtype === 'out_for_delivery') {
      candidates = ['shipped'];
    } else if (subtype === 'delivered') {
      candidates = ['delivered'];
    }
  } else if (type === 'payment' && subtype === 'payment_received') {
    candidates = ['paid'];
  }
  return candidates.filter((next) => canTransitionOrderStatus(cur, next));
}

export function defaultSubjectForUpdate(type: OrderUpdateType, shortOrderId: string): string {
  const ref = String(shortOrderId || '').slice(0, 8);
  if (type === 'payment') return `Payment details for your order #${ref}`;
  if (type === 'tracking') return `Your order #${ref} has shipped: tracking inside`;
  if (type === 'request') return `Action needed: please confirm your details for order #${ref}`;
  return `An update on your order #${ref}`;
}

export const UPDATE_TYPE_LABELS: Record<OrderUpdateType, { title: string; description: string }> = {
  payment: {
    title: 'Payment details',
    description: 'Bank transfer info, payment reminder, link, or receipt confirmation.',
  },
  tracking: {
    title: 'Tracking & delivery',
    description: 'Carrier, tracking number, partial shipment, pickup, or delay notice.',
  },
  message: {
    title: 'Custom message',
    description: 'Stock notice, substitution, apology, or direct customer update.',
  },
  request: {
    title: 'Request information',
    description: 'Address, phone, variant, document, or order decision confirmation.',
  },
};

export const UPDATE_SUBTYPES: Record<OrderUpdateType, Array<{ id: OrderUpdateSubtype; label: string }>> = {
  payment: [
    { id: 'payment_instructions', label: 'Payment instructions' },
    { id: 'payment_reminder', label: 'Payment reminder' },
    { id: 'payment_link', label: 'Payment link' },
    { id: 'payment_received', label: 'Payment received' },
  ],
  tracking: [
    { id: 'shipped', label: 'Shipped' },
    { id: 'out_for_delivery', label: 'Out for delivery' },
    { id: 'pickup_ready', label: 'Pickup ready' },
    { id: 'delivery_delay', label: 'Delivery delay' },
    { id: 'delivered', label: 'Delivered with proof' },
  ],
  message: [
    { id: 'general', label: 'General update' },
    { id: 'stock_issue', label: 'Stock issue' },
    { id: 'substitution', label: 'Substitution offer' },
    { id: 'goodwill', label: 'Apology / goodwill' },
  ],
  request: [
    { id: 'address_confirm', label: 'Address confirmation' },
    { id: 'phone_confirm', label: 'Phone number' },
    { id: 'variant_confirm', label: 'Strength / variant choice' },
    { id: 'document_request', label: 'ID or document' },
    { id: 'option_decision', label: 'Decision between options' },
  ],
};

const SINGLE_EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export function validateSingleEmail(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 160) {
    throw new Error('Recipient email address is invalid.');
  }
  if (/[\r\n,;<>()\\"\s]/.test(s)) {
    throw new Error('Only a single valid recipient email address is allowed (no CC/BCC or line breaks).');
  }
  if (!SINGLE_EMAIL_RE.test(s)) {
    throw new Error('Recipient email address is invalid.');
  }
  return s.toLowerCase();
}

export function maskEmail(email: string): string {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return '***';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, local.length - 2)))}@${domain}`;
}

export function validateSafeHttpsUrl(
  raw: unknown,
  allowedHosts?: readonly string[],
): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error('URL must be a valid HTTPS link.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS links are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (allowedHosts && allowedHosts.length > 0) {
    const host = parsed.hostname.toLowerCase();
    const ok = allowedHosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));
    if (!ok) {
      throw new Error(`Link domain "${host}" is not on the allowed domain list.`);
    }
  }
  return parsed.toString();
}

/** ISO 13616 mod-97 IBAN checksum validator. */
export function validateIbanChecksum(raw: string): boolean {
  const iban = String(raw || '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let numeric = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numeric += String(code - 55);
    } else {
      numeric += ch;
    }
  }
  let remainder = 0;
  for (let i = 0; i < numeric.length; i += 7) {
    const chunk = `${remainder}${numeric.slice(i, i + 7)}`;
    remainder = Number(chunk) % 97;
  }
  return remainder === 1;
}

export function validateAccountNumber(raw: string): boolean {
  const clean = String(raw || '').replace(/[\s-]+/g, '');
  if (!clean) return true;
  if (/^[A-Za-z]{2}\d{2}/.test(clean)) return validateIbanChecksum(clean);
  return /^\d{5,34}$/.test(clean);
}

export function escapeHtmlBasic(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strict allowlist sanitizer for custom-message rich text body.
 * Allows only: p, br, strong, b, em, i, ul, ol, li, a[href=https://...].
 * Neutralizes scripts, styles, iframes, forms, inline event handlers, and javascript: URLs.
 */
export function sanitizeCustomRichText(rawInput: string): string {
  let s = String(rawInput ?? '');
  if (!s.trim()) return '';

  // Remove high-risk paired tags completely including contents.
  s = s.replace(/<(script|style|iframe|object|embed|form|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<(script|style|iframe|object|embed|form|input|button|select|textarea)[^>]*\/?>/gi, '');
  // Remove HTML comments
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  const hasHtmlTags = /<\/?(p|br|strong|b|em|i|ul|ol|li|a)\b/i.test(s);
  if (!hasHtmlTags) {
    // Plain text input -> safe HTML paragraphs
    const escaped = escapeHtmlBasic(s);
    return escaped
      .split(/\r?\n\s*\r?\n/)
      .map((para) => `<p style="margin:0 0 12px;">${para.replace(/\r?\n/g, '<br />')}</p>`)
      .join('');
  }

  // Tokenize tags and escape everything outside the strict allowlist.
  const ALLOWED = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'a']);
  const tokens = s.split(/(<[^>]+>)/g);
  return tokens
    .map((tok) => {
      if (!tok.startsWith('<') || !tok.endsWith('>')) {
        return escapeHtmlBasic(tok);
      }
      const match = tok.match(/^<\s*(\/?)\s*([a-z0-9]+)([^>]*)>$/i);
      if (!match) return '';
      const isClose = match[1] === '/';
      const tag = match[2].toLowerCase();
      const attrs = match[3] || '';
      if (!ALLOWED.has(tag)) return '';
      if (tag === 'br') return '<br />';
      if (isClose) return `</${tag}>`;
      if (tag === 'a') {
        const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawHref = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
        try {
          const safeHref = validateSafeHttpsUrl(rawHref);
          if (!safeHref) return '';
          return `<a href="${escapeHtmlBasic(safeHref)}" target="_blank" rel="noopener noreferrer" style="color:#1b8f80;text-decoration:underline;">`;
        } catch {
          return '';
        }
      }
      if (tag === 'p') return '<p style="margin:0 0 12px;">';
      if (tag === 'ul' || tag === 'ol') return `<${tag} style="margin:0 0 12px;padding-left:20px;">`;
      if (tag === 'li') return '<li style="margin:0 0 4px;">';
      return `<${tag}>`;
    })
    .join('');
}

export function stripHtmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|tr|div|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type BankDetailsFields = {
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  iban?: string;
  swift?: string;
};

export function checkBankDetailsDiff(
  submitted: BankDetailsFields,
  baseline: BankDetailsFields | null | undefined,
): string | null {
  if (!baseline) return null;
  const norm = (v?: string) => String(v || '').replace(/\s+/g, '').toLowerCase();
  const diffs: string[] = [];
  if (baseline.accountName && norm(submitted.accountName) !== norm(baseline.accountName)) {
    diffs.push('account name');
  }
  if (baseline.accountNumber && norm(submitted.accountNumber) !== norm(baseline.accountNumber)) {
    diffs.push('account number');
  }
  if (baseline.iban && norm(submitted.iban) !== norm(baseline.iban)) {
    diffs.push('IBAN');
  }
  if (baseline.swift && norm(submitted.swift) !== norm(baseline.swift)) {
    diffs.push('SWIFT/BIC');
  }
  if (diffs.length === 0) return null;
  return `Details differ from your usual payment details (${diffs.join(', ')} changed). Double-check before sending.`;
}

export function sanitizeAttachmentFilename(raw: string): string {
  const cleaned = String(raw || 'attachment.pdf')
    .replace(/[/\\]/g, '_')
    .replace(/[^A-Za-z0-9._ -]/g, '')
    .trim()
    .slice(0, 90);
  return cleaned || 'attachment.pdf';
}

export function validateAttachmentBytes(params: {
  bytes: Uint8Array;
  filename: string;
  declaredMime?: string;
}): { ok: true; filename: string; contentType: string; size: number } | { ok: false; error: string } {
  const { bytes, declaredMime } = params;
  const filename = sanitizeAttachmentFilename(params.filename);
  const size = bytes.byteLength;

  if (size <= 0) return { ok: false, error: `Attachment "${filename}" is empty.` };
  if (size > ORDER_UPDATE_RATE_LIMITS.maxFileBytes) {
    return { ok: false, error: `Attachment "${filename}" exceeds the 5 MB per-file limit.` };
  }

  // Magic-byte inspection (never trust file extension or declared MIME alone).
  const isPdf =
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d; // -
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isJpg =
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff;

  const ext = filename.toLowerCase().split('.').pop() || '';
  if (isPdf && (ext === 'pdf' || !declaredMime || declaredMime.includes('pdf'))) {
    return { ok: true, filename: filename.endsWith('.pdf') ? filename : `${filename}.pdf`, contentType: 'application/pdf', size };
  }
  if (isPng && (ext === 'png' || !declaredMime || declaredMime.includes('png'))) {
    return { ok: true, filename: filename.endsWith('.png') ? filename : `${filename}.png`, contentType: 'image/png', size };
  }
  if (isJpg && (ext === 'jpg' || ext === 'jpeg' || !declaredMime || declaredMime.includes('jpeg') || declaredMime.includes('jpg'))) {
    return { ok: true, filename, contentType: 'image/jpeg', size };
  }

  return {
    ok: false,
    error: `Attachment "${filename}" rejected: file content must be a valid PDF, PNG, or JPG (magic-byte check failed).`,
  };
}

export function evaluateOrderUpdateGuards(params: {
  orderStatus: string;
  type: OrderUpdateType;
  subtype: string;
  isRecipientBounced?: boolean;
  bounceReason?: string | null;
  recentSameTypeAt?: string | null;
}): {
  blockedReason: string | null;
  warnings: string[];
  requiresPaidOverride: boolean;
  requiresDuplicateOverride: boolean;
} {
  const status = String(params.orderStatus || 'pending').trim().toLowerCase();
  const warnings: string[] = [];
  let blockedReason: string | null = null;
  let requiresPaidOverride = false;
  let requiresDuplicateOverride = false;

  if (params.isRecipientBounced) {
    blockedReason = `Recipient email is flagged as bounced${params.bounceReason ? ` (${params.bounceReason})` : ''}. Contact the customer by phone or WhatsApp instead.`;
  }

  if (
    params.type === 'tracking' &&
    (status === 'canceled' || status === 'cancelled' || status === 'refunded')
  ) {
    blockedReason =
      blockedReason ||
      `Tracking updates are blocked for ${status} orders. Reopen or inspect the order first.`;
  }

  if (params.type === 'tracking' && status === 'pending') {
    warnings.push('This order is still Pending (unpaid). Confirm payment before dispatching.');
  }

  if (
    params.type === 'payment' &&
    (params.subtype === 'payment_instructions' || params.subtype === 'payment_reminder' || params.subtype === 'payment_link') &&
    (status === 'paid' || status === 'shipped' || status === 'delivered')
  ) {
    requiresPaidOverride = true;
    warnings.push(`This order is already marked "${status}". Tick the override box if you still want to send payment details.`);
  }

  if (params.recentSameTypeAt) {
    const msAgo = Date.now() - new Date(params.recentSameTypeAt).getTime();
    if (msAgo >= 0 && msAgo <= ORDER_UPDATE_RATE_LIMITS.duplicateWindowMinutes * 60 * 1000) {
      requiresDuplicateOverride = true;
      const timeStr = new Date(params.recentSameTypeAt).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });
      warnings.push(`You already sent a ${params.type} update at ${timeStr}. Send again?`);
    }
  }

  return {
    blockedReason,
    warnings,
    requiresPaidOverride,
    requiresDuplicateOverride,
  };
}
