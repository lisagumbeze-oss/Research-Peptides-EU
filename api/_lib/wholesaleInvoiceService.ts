import crypto from 'crypto';
import {
  fromCents,
  priceCartLines,
  resolveProductVariantPricing,
  type CartItemLike,
  type WholesaleConfig,
  type WholesaleProductLike,
} from '../../shared/wholesalePricing.js';
import {
  getAvailableShippingMethods,
  getMinimumOrderAmount,
  getMinimumOrderCurrencySymbol,
} from '../../shared/checkoutPricing.js';

export type InvoiceBuyerDetails = {
  name: string;
  company: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  poNumber: string;
  notes: string;
};

export type ProformaInvoiceLine = {
  lineNumber: number;
  productId: string;
  slug: string;
  sku: string;
  title: string;
  variantLabel: string;
  attributes: Array<{ key: string; value: string }>;
  imageUrl: string;
  description: string;
  availability: string;
  quantity: number;
  retailUnitPrice: number;
  unitPrice: number;
  unitSavings: number;
  tierId: string;
  tierLabel: string;
  discountPercent: number;
  lineTotal: number;
  lineRetailTotal: number;
  lineSavings: number;
};

export type ProformaInvoiceTotals = {
  currency: string;
  totalUnits: number;
  lineCount: number;
  retailSubtotal: number;
  wholesaleSavings: number;
  netSubtotal: number;
  shippingLabel: string;
  shippingCost: number | null;
  taxLabel: string;
  grandTotal: number;
  minimumOrderAmount: number;
  meetsMinimumOrder: boolean;
  amountToMinimumOrder: number;
};

export type ProformaInvoiceSnapshot = {
  invoiceNumber: string;
  issueDateIso: string;
  validUntilIso: string;
  validityDays: number;
  locale: string;
  resumeToken: string;
  resumeUrl: string;
  buyer: InvoiceBuyerDetails;
  items: ProformaInvoiceLine[];
  totals: ProformaInvoiceTotals;
};

export class InvoiceValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'InvoiceValidationError';
    this.statusCode = statusCode;
  }
}

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export function sanitizeSingleLine(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeMultiLine(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strict single-recipient email validator: rejects CRLF, commas, semicolons,
 * angle brackets, or multiple addresses to prevent header injection / relay abuse.
 */
export function validateRecipientEmail(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 160) {
    throw new InvoiceValidationError('Please enter a valid recipient email address.');
  }
  if (/[\r\n,;<>()\\"\s]/.test(s)) {
    throw new InvoiceValidationError('Only a single valid email address is allowed.');
  }
  if (!EMAIL_RE.test(s)) {
    throw new InvoiceValidationError('Please enter a valid recipient email address.');
  }
  return s.toLowerCase();
}

export function sanitizeInvoiceBuyer(raw: unknown): InvoiceBuyerDetails {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const emailRaw = sanitizeSingleLine(obj.email, 160);
  return {
    name: sanitizeSingleLine(obj.name, 120),
    company: sanitizeSingleLine(obj.company, 140),
    email: emailRaw && EMAIL_RE.test(emailRaw) ? emailRaw.toLowerCase() : '',
    phone: sanitizeSingleLine(obj.phone, 60),
    address: sanitizeMultiLine(obj.address, 300),
    taxId: sanitizeSingleLine(obj.taxId, 80),
    poNumber: sanitizeSingleLine(obj.poNumber, 80),
    notes: sanitizeMultiLine(obj.notes, 600),
  };
}

export function buildSafeInvoiceFilename(
  tradingName: string,
  invoiceNumber: string,
  issueDateIso: string,
): string {
  const brand = String(tradingName || 'Store')
    .replace(/[^A-Za-z0-9._ -]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 40);
  const inv = String(invoiceNumber || 'PI')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 40);
  const datePart = String(issueDateIso || new Date().toISOString()).slice(0, 10).replace(/[^0-9-]/g, '');
  return `Invoice-${brand || 'Store'}-${inv}-${datePart}.pdf`;
}

export function normalizeRawInvoiceItems(rawItems: unknown): CartItemLike[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new InvoiceValidationError('Select products to create your invoice.');
  }
  if (rawItems.length > 300) {
    throw new InvoiceValidationError('Maximum 300 distinct line items per proforma invoice.');
  }

  const normalized: CartItemLike[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const productId = sanitizeSingleLine(obj.productId || obj.id, 120);
    const quantity = Math.floor(Number(obj.quantity));
    // Exclude zero-quantity lines silently; reject negative or NaN.
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new InvoiceValidationError('Quantities must be positive whole numbers.');
    }
    if (quantity === 0) continue;
    if (!productId) {
      throw new InvoiceValidationError('Each selected item must include a valid productId.');
    }
    const spec = sanitizeSingleLine(obj.specification || obj.variantLabel, 120);
    // Intentionally ignore any client-supplied price, discount, or total!
    normalized.push({
      productId,
      quantity,
      specification: spec || undefined,
    });
  }

  if (normalized.length === 0) {
    throw new InvoiceValidationError('Select products to create your invoice.');
  }
  return normalized;
}

function extractVariantDetails(
  product: WholesaleProductLike & { description?: string | null; images?: string[] | null },
  specification?: string,
): {
  sku: string;
  variantLabel: string;
  attributes: Array<{ key: string; value: string }>;
} {
  const slug = String(product.slug || product.id || '').trim();
  const fallbackSku = slug || 'SKU';
  if (!specification || !Array.isArray(product.variants) || product.variants.length === 0) {
    return {
      sku: fallbackSku,
      variantLabel: specification || '',
      attributes: [],
    };
  }
  const target = specification.trim().toLowerCase();
  const matched = product.variants.find((v: any) => {
    const attr = String(v?.attributes?.attribute_pa_peptides || '').trim().toLowerCase();
    const name = String(v?.display_name || '').trim().toLowerCase();
    const vid = String(v?.variation_id || '').trim().toLowerCase();
    return attr === target || name === target || vid === target;
  }) as Record<string, any> | undefined;

  if (!matched) {
    return { sku: fallbackSku, variantLabel: specification, attributes: [] };
  }

  const attributes: Array<{ key: string; value: string }> = [];
  if (matched.attributes && typeof matched.attributes === 'object') {
    for (const [k, v] of Object.entries(matched.attributes)) {
      if (v == null || String(v).trim() === '') continue;
      const cleanKey = k
        .replace(/^attribute_pa_/, '')
        .replace(/^attribute_/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      attributes.push({ key: cleanKey || 'Variant', value: String(v).trim() });
    }
  }
  if (matched.pack_size) {
    attributes.push({ key: 'Pack size', value: String(matched.pack_size) });
  }
  if (matched.weight) {
    attributes.push({ key: 'Weight', value: String(matched.weight) });
  }
  const sku = String(matched.sku || matched.variation_id || fallbackSku).trim();
  const variantLabel = String(
    matched.display_name || matched.attributes?.attribute_pa_peptides || specification,
  ).trim();

  return { sku, variantLabel, attributes };
}

function stripHtmlAndTruncate(input: string | null | undefined, maxLen = 140): string {
  if (!input) return '';
  const plain = String(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trim()}…`;
}

export function generateResumeToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function generateFallbackInvoiceNumber(prefix = 'PI', now = new Date()): string {
  const safePrefix = String(prefix || 'PI').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'PI';
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${safePrefix}-${y}${m}${d}-${rand}`;
}

export function buildProformaInvoiceSnapshot(params: {
  rawItems: unknown;
  buyer?: unknown;
  country?: string;
  locale?: string;
  productsById: Record<string, WholesaleProductLike & { description?: string | null; images?: string[] | null }>;
  wholesaleConfig: WholesaleConfig;
  invoiceNumber: string;
  resumeToken: string;
  siteOrigin: string;
  now?: Date;
}): ProformaInvoiceSnapshot {
  const now = params.now ?? new Date();
  const items = normalizeRawInvoiceItems(params.rawItems);

  for (const item of items) {
    if (!params.productsById[item.productId]) {
      throw new InvoiceValidationError(`Product ${item.productId} not found in catalog.`);
    }
  }

  const cart = priceCartLines(items, params.productsById, params.wholesaleConfig);
  const currency = String(params.wholesaleConfig.currency || 'EUR').toUpperCase();
  const minimumOrderAmount = getMinimumOrderAmount(currency);
  const meetsMinimumOrder = cart.subtotal >= minimumOrderAmount;
  const amountToMinimumOrder = Math.max(
    0,
    Math.round((minimumOrderAmount - cart.subtotal) * 100) / 100,
  );

  const country = sanitizeSingleLine(params.country || 'Netherlands', 80) || 'Netherlands';
  const shippingMethods = getAvailableShippingMethods(country, cart.subtotal, {
    now,
    totalUnits: cart.totalUnits,
    bulkFreeShippingMinUnits: params.wholesaleConfig.bulkFreeShippingMinUnits,
  });
  const freeShipping = shippingMethods[0]?.id === 'free';
  const shippingLabel = freeShipping
    ? shippingMethods[0].subtext || 'Complimentary Delivery'
    : 'Calculated at checkout';
  const shippingCost = freeShipping ? 0 : null;

  const lines: ProformaInvoiceLine[] = items.map((item, idx) => {
    const priced = cart.lines[idx];
    const prod = params.productsById[item.productId];
    const varInfo = extractVariantDetails(prod, item.specification);
    const stock =
      prod.inventory != null && Number.isFinite(Number(prod.inventory))
        ? Math.floor(Number(prod.inventory))
        : null;
    const availability =
      stock == null
        ? 'Available (confirm dispatch)'
        : stock >= priced.quantity
          ? 'In stock'
          : stock > 0
            ? `In stock (${stock} ready · balance to order)`
            : 'Made / allocated to order';

    return {
      lineNumber: idx + 1,
      productId: item.productId,
      slug: String(prod.slug || item.productId),
      sku: varInfo.sku,
      title: String(prod.title || 'Product'),
      variantLabel: varInfo.variantLabel,
      attributes: varInfo.attributes,
      imageUrl: Array.isArray(prod.images) && prod.images[0] ? String(prod.images[0]) : '',
      description: stripHtmlAndTruncate(prod.description, 140),
      availability,
      quantity: priced.quantity,
      retailUnitPrice: priced.retailUnitPrice,
      unitPrice: priced.unitPrice,
      unitSavings: fromCents(Math.max(0, priced.retailUnitPriceCents - priced.unitPriceCents)),
      tierId: priced.tierId,
      tierLabel: priced.tierLabel,
      discountPercent: priced.discountPercent,
      lineTotal: priced.lineTotal,
      lineRetailTotal: fromCents(priced.retailUnitPriceCents * priced.quantity),
      lineSavings: priced.lineSavings,
    };
  });

  const validityDays = params.wholesaleConfig.invoice?.validityDays ?? 7;
  const issueDateIso = now.toISOString();
  const validUntil = new Date(now.getTime() + validityDays * 86400 * 1000);
  const validUntilIso = validUntil.toISOString();
  const locale = sanitizeSingleLine(params.locale || 'en', 10) || 'en';
  const origin = String(params.siteOrigin || 'https://www.researchpeptide.eu').replace(/\/+$/, '');
  const resumeUrl = `${origin}/${locale}/wholesale?invoice=${encodeURIComponent(params.resumeToken)}#bulk-builder`;

  return {
    invoiceNumber: params.invoiceNumber,
    issueDateIso,
    validUntilIso,
    validityDays,
    locale,
    resumeToken: params.resumeToken,
    resumeUrl,
    buyer: sanitizeInvoiceBuyer(params.buyer),
    items: lines,
    totals: {
      currency,
      totalUnits: cart.totalUnits,
      lineCount: lines.length,
      retailSubtotal: cart.retailSubtotal,
      wholesaleSavings: cart.wholesaleSavings,
      netSubtotal: cart.subtotal,
      shippingLabel,
      shippingCost,
      taxLabel: 'Calculated at checkout',
      grandTotal: cart.subtotal,
      minimumOrderAmount,
      meetsMinimumOrder,
      amountToMinimumOrder,
    },
  };
}

function getHmacSecret(): string {
  return (
    process.env.INVOICE_SIGNING_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEON_DATABASE_URL ||
    'rp-eu-invoice-dev-secret-change-me'
  );
}

export type FallbackTokenPayload = {
  inv: string;
  exp: number; // unix ms
  items: Array<{ p: string; q: number; s?: string }>;
};

export function signFallbackResumeToken(payload: FallbackTokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getHmacSecret()).update(data).digest('base64url');
  return `fb_${data}.${sig}`;
}

export function verifyFallbackResumeToken(token: string): FallbackTokenPayload | null {
  if (!token || !token.startsWith('fb_')) return null;
  const raw = token.slice(3);
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const data = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto.createHmac('sha256', getHmacSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as FallbackTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || !Array.isArray(parsed.items)) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function computeResumeDiff(params: {
  savedItems: Array<{ productId: string; specification?: string; quantity: number; unitPrice?: number }>;
  productsById: Record<string, WholesaleProductLike>;
  wholesaleConfig: WholesaleConfig;
}): {
  items: Array<{ productId: string; specification?: string; quantity: number }>;
  priceChanged: boolean;
  notices: string[];
} {
  const notices: string[] = [];
  const validItems: CartItemLike[] = [];
  const savedPriceByKey = new Map<string, number>();

  for (const s of params.savedItems) {
    const key = `${s.productId}::${s.specification || ''}`;
    if (!params.productsById[s.productId]) {
      notices.push(`Product "${s.productId}" is no longer in the catalog and was skipped.`);
      continue;
    }
    validItems.push({
      productId: s.productId,
      specification: s.specification || undefined,
      quantity: Math.max(1, Math.floor(Number(s.quantity) || 1)),
    });
    if (s.unitPrice != null && Number.isFinite(Number(s.unitPrice))) {
      savedPriceByKey.set(key, Number(s.unitPrice));
    }
  }

  let priceChanged = false;
  if (validItems.length > 0) {
    const liveCart = priceCartLines(validItems, params.productsById, params.wholesaleConfig);
    const sym = getMinimumOrderCurrencySymbol(params.wholesaleConfig.currency);
    liveCart.lines.forEach((line, idx) => {
      const key = `${line.productId}::${line.specification || ''}`;
      const oldPrice = savedPriceByKey.get(key);
      if (oldPrice != null && Math.abs(oldPrice - line.unitPrice) >= 0.01) {
        priceChanged = true;
        const prodTitle = params.productsById[line.productId]?.title || line.productId;
        notices.push(
          `${prodTitle}${line.specification ? ` (${line.specification})` : ''}: unit price updated from ${sym}${oldPrice.toFixed(2)} to ${sym}${line.unitPrice.toFixed(2)}.`,
        );
      }
      void resolveProductVariantPricing;
      void idx;
    });
  }

  return {
    items: validItems.map((i) => ({
      productId: i.productId,
      specification: i.specification,
      quantity: i.quantity,
    })),
    priceChanged,
    notices,
  };
}
