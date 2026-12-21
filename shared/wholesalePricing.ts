/**
 * Centralized Wholesale & Bulk Tier Pricing Engine (Single Source of Truth).
 *
 * Used by:
 * - Client UI (Shop, ProductDetails, Wholesale, Cart, Checkout, Admin)
 * - Server API (/api/orders, /api/wholesale/settings, email templates)
 *
 * All monetary calculations are performed in integer minor units (cents) to avoid
 * floating-point rounding drift.
 */

export type WholesaleTierRule = {
  id: string;
  label: string;
  minQty: number;
  maxQty: number | null; // null = unbounded (e.g. 100+)
  discountPercent: number; // e.g. 0, 5, 10, 15
  fixedUnitPriceCents?: number | null; // optional per-product fixed unit price in cents
};

export type ProductWholesaleOverride = {
  optOut?: boolean;
  moq?: number | null;
  tiers?: WholesaleTierRule[];
};

export type CategoryWholesaleRule = {
  optOut?: boolean;
  moq?: number | null;
  tiers?: WholesaleTierRule[];
};

export type TierCountingMode = 'perProduct' | 'perCategory' | 'wholeCart';

export type WholesaleInvoiceSettings = {
  enabled: boolean;
  legalName: string;
  tradingName: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  taxId: string;
  bankInstructions: string;
  numberPrefix: string;
  startingNumber: number;
  validityDays: number;
  paperSize: 'A4' | 'LETTER';
  showImages: boolean;
  showSku: boolean;
  showDescription: boolean;
  allowSpreadsheetExport: boolean;
  copyStoreDefault: boolean;
  leadNotificationEmail: string;
  emailRateLimitPerHour: number;
  retentionDays: number;
  termsText: string;
  footerText: string;
};

export type WholesaleConfig = {
  enabled: boolean;
  currency: string;
  globalMoq: number;
  tierCountingMode: TierCountingMode;
  bulkFreeShippingMinUnits: number;
  marginFloorPercent: number;
  stackWithSale: boolean;
  stackPromoWithBulk: boolean;
  countAcrossVariants: boolean;
  inquiryNotificationEmail: string;
  whatsappNumber: string;
  defaultTiers: WholesaleTierRule[];
  categoryRules: Record<string, CategoryWholesaleRule>;
  productOverrides: Record<string, ProductWholesaleOverride>;
  invoice: WholesaleInvoiceSettings;
};

export type WholesaleProductLike = {
  id?: string | null;
  slug?: string | null;
  title?: string | null;
  price?: number | null;
  compare_at_price?: number | null;
  compare_at?: number | null;
  inventory?: number | null;
  categories?: string[] | null;
  wholesale_opt_out?: boolean | null;
  wholesale_tiers?: WholesaleTierRule[] | null;
  variants?: Array<{
    variation_id?: string;
    display_name?: string;
    display_price?: number;
    original_price?: number;
    regular_price?: number;
    attributes?: { attribute_pa_peptides?: string };
  }> | null;
};

export type ResolvedTier = WholesaleTierRule & {
  unitPriceCents: number;
  unitPrice: number;
  regularUnitPriceCents: number;
  regularUnitPrice: number;
  savingsPerUnitCents: number;
  savingsPerUnit: number;
  effectiveDiscountPercent: number;
  isBulkTier: boolean;
};

export type UnitPriceResult = {
  quantity: number;
  effectiveQuantity: number;
  unitPriceCents: number;
  unitPrice: number;
  baseUnitPriceCents: number;
  baseUnitPrice: number;
  regularUnitPriceCents: number;
  regularUnitPrice: number;
  tier: ResolvedTier;
  savingsPerUnitCents: number;
  savingsPerUnit: number;
  effectiveDiscountPercent: number;
  isBulkApplied: boolean;
  exceedsStock: boolean;
  availableStock: number | null;
  optedOut: boolean;
};

export type NextTierResult = {
  nextTier: ResolvedTier;
  unitsNeeded: number;
  potentialSavingsPercent: number;
  potentialUnitPriceCents: number;
  potentialUnitPrice: number;
} | null;

export type LineTotalResult = UnitPriceResult & {
  lineTotalCents: number;
  lineTotal: number;
  lineRetailTotalCents: number;
  lineRetailTotal: number;
  lineSavingsCents: number;
  lineSavings: number;
};

export const DEFAULT_WHOLESALE_TIERS: WholesaleTierRule[] = [
  { id: 'retail', label: 'Retail', minQty: 1, maxQty: 5, discountPercent: 0 },
  { id: 'bulk-1', label: 'Bulk 1', minQty: 6, maxQty: 11, discountPercent: 10 },
  { id: 'bulk-2', label: 'Bulk 2', minQty: 12, maxQty: 24, discountPercent: 15 },
  { id: 'bulk-3', label: 'Bulk 3', minQty: 25, maxQty: 49, discountPercent: 20 },
  { id: 'bulk-4', label: 'Bulk 4', minQty: 50, maxQty: 99, discountPercent: 25 },
  { id: 'bulk-5', label: 'Bulk 5', minQty: 100, maxQty: null, discountPercent: 30 },
];

export const DEFAULT_WHOLESALE_INVOICE_SETTINGS: WholesaleInvoiceSettings = {
  enabled: true,
  legalName: 'Research Peptides EU B.V.',
  tradingName: 'Research Peptides EU',
  address: 'Vivaldistraat 19, 5283 KP Boxtel, North Brabant, Netherlands',
  email: 'info@researchpeptide.eu',
  phone: '',
  website: 'https://www.researchpeptide.eu',
  taxId: '',
  bankInstructions: '',
  numberPrefix: 'PI',
  startingNumber: 1001,
  validityDays: 7,
  paperSize: 'A4',
  showImages: true,
  showSku: true,
  showDescription: false,
  allowSpreadsheetExport: true,
  copyStoreDefault: false,
  leadNotificationEmail: 'info@researchpeptide.eu',
  emailRateLimitPerHour: 3,
  retentionDays: 90,
  termsText:
    'This document is a Proforma Invoice (price quotation and order summary), not a receipt or tax invoice. Prices remain indicative until payment is received and are subject to live stock verification and the EUR/GBP €100 / £100 minimum order requirement. Accepted payment methods: Cryptocurrency (-10% merchandise discount) or Bank Transfer. All products are strictly for in-vitro laboratory research use only.',
  footerText:
    'Research Peptides EU · Vivaldistraat 19, 5283 KP Boxtel, Netherlands · info@researchpeptide.eu · https://www.researchpeptide.eu',
};

export const DEFAULT_WHOLESALE_CONFIG: WholesaleConfig = {
  enabled: true,
  currency: 'EUR',
  globalMoq: 6,
  tierCountingMode: 'wholeCart',
  bulkFreeShippingMinUnits: 25,
  marginFloorPercent: 10,
  stackWithSale: false,
  stackPromoWithBulk: false,
  countAcrossVariants: true,
  inquiryNotificationEmail: 'info@researchpeptide.eu',
  whatsappNumber: '+447456046099',
  defaultTiers: DEFAULT_WHOLESALE_TIERS,
  categoryRules: {},
  productOverrides: {},
  invoice: DEFAULT_WHOLESALE_INVOICE_SETTINGS,
};

export function toCents(amount: number | string | null | undefined): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export function formatMinorUnits(
  cents: number,
  currency = 'EUR',
  locale = 'en-IE',
): string {
  const amount = fromCents(cents);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function normalizeTierRules(tiers: WholesaleTierRule[] | null | undefined): WholesaleTierRule[] {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return DEFAULT_WHOLESALE_TIERS.map((t) => ({ ...t }));
  }

  const cleaned: WholesaleTierRule[] = tiers
    .filter((t) => t && Number.isFinite(Number(t.minQty)) && Number(t.minQty) >= 1)
    .map((t, index) => ({
      id: String(t.id || `tier-${index + 1}`),
      label: String(t.label || `Tier ${index + 1}`),
      minQty: Math.max(1, Math.floor(Number(t.minQty))),
      maxQty:
        t.maxQty == null || t.maxQty === ('' as unknown)
          ? null
          : Math.max(Math.floor(Number(t.minQty)), Math.floor(Number(t.maxQty))),
      discountPercent: Math.min(95, Math.max(0, Number(t.discountPercent) || 0)),
      fixedUnitPriceCents:
        t.fixedUnitPriceCents != null && Number.isFinite(Number(t.fixedUnitPriceCents))
          ? Math.max(0, Math.round(Number(t.fixedUnitPriceCents)))
          : null,
    }))
    .sort((a, b) => a.minQty - b.minQty);

  if (cleaned.length === 0) {
    return DEFAULT_WHOLESALE_TIERS.map((t) => ({ ...t }));
  }

  // Ensure a retail floor at qty 1 exists.
  if (cleaned[0].minQty > 1) {
    cleaned.unshift({
      id: 'retail',
      label: 'Retail',
      minQty: 1,
      maxQty: cleaned[0].minQty - 1,
      discountPercent: 0,
    });
  }

  // Normalize contiguous maxQty bounds so no gaps exist.
  for (let i = 0; i < cleaned.length; i += 1) {
    const next = cleaned[i + 1];
    if (next) {
      cleaned[i].maxQty = Math.max(cleaned[i].minQty, next.minQty - 1);
    } else {
      cleaned[i].maxQty = null;
    }
  }

  return cleaned;
}

function sanitizeInvoiceSettings(
  raw: Partial<WholesaleInvoiceSettings> | null | undefined,
): WholesaleInvoiceSettings {
  const base = DEFAULT_WHOLESALE_INVOICE_SETTINGS;
  if (!raw || typeof raw !== 'object') return { ...base };
  const cleanStr = (v: unknown, fallback: string, maxLen = 600) =>
    typeof v === 'string' ? v.trim().slice(0, maxLen) : fallback;
  const cleanPrefix = cleanStr(raw.numberPrefix, base.numberPrefix, 12)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    legalName: cleanStr(raw.legalName, base.legalName, 160),
    tradingName: cleanStr(raw.tradingName, base.tradingName, 160),
    address: cleanStr(raw.address, base.address, 300),
    email: cleanStr(raw.email, base.email, 160),
    phone: cleanStr(raw.phone, base.phone, 60),
    website: cleanStr(raw.website, base.website, 200),
    taxId: cleanStr(raw.taxId, base.taxId, 80),
    bankInstructions: cleanStr(raw.bankInstructions, base.bankInstructions, 800),
    numberPrefix: cleanPrefix || base.numberPrefix,
    startingNumber:
      raw.startingNumber != null && Number.isFinite(Number(raw.startingNumber))
        ? Math.max(1, Math.floor(Number(raw.startingNumber)))
        : base.startingNumber,
    validityDays:
      raw.validityDays != null && Number.isFinite(Number(raw.validityDays))
        ? Math.min(90, Math.max(1, Math.floor(Number(raw.validityDays))))
        : base.validityDays,
    paperSize: raw.paperSize === 'LETTER' ? 'LETTER' : 'A4',
    showImages: raw.showImages !== undefined ? Boolean(raw.showImages) : base.showImages,
    showSku: raw.showSku !== undefined ? Boolean(raw.showSku) : base.showSku,
    showDescription:
      raw.showDescription !== undefined ? Boolean(raw.showDescription) : base.showDescription,
    allowSpreadsheetExport:
      raw.allowSpreadsheetExport !== undefined
        ? Boolean(raw.allowSpreadsheetExport)
        : base.allowSpreadsheetExport,
    copyStoreDefault:
      raw.copyStoreDefault !== undefined ? Boolean(raw.copyStoreDefault) : base.copyStoreDefault,
    leadNotificationEmail: cleanStr(raw.leadNotificationEmail, base.leadNotificationEmail, 160),
    emailRateLimitPerHour:
      raw.emailRateLimitPerHour != null && Number.isFinite(Number(raw.emailRateLimitPerHour))
        ? Math.min(30, Math.max(1, Math.floor(Number(raw.emailRateLimitPerHour))))
        : base.emailRateLimitPerHour,
    retentionDays:
      raw.retentionDays != null && Number.isFinite(Number(raw.retentionDays))
        ? Math.min(3650, Math.max(7, Math.floor(Number(raw.retentionDays))))
        : base.retentionDays,
    termsText: cleanStr(raw.termsText, base.termsText, 1200),
    footerText: cleanStr(raw.footerText, base.footerText, 400),
  };
}

export function sanitizeWholesaleConfig(
  raw: Partial<WholesaleConfig> | null | undefined,
): WholesaleConfig {
  const base = DEFAULT_WHOLESALE_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return { ...base, invoice: { ...base.invoice } };
  }

  const globalMoq =
    raw.globalMoq != null && Number.isFinite(Number(raw.globalMoq))
      ? Math.max(2, Math.floor(Number(raw.globalMoq)))
      : base.globalMoq;

  const tierCountingMode: TierCountingMode =
    raw.tierCountingMode === 'perProduct' ||
    raw.tierCountingMode === 'perCategory' ||
    raw.tierCountingMode === 'wholeCart'
      ? raw.tierCountingMode
      : base.tierCountingMode;

  const bulkFreeShippingMinUnits =
    raw.bulkFreeShippingMinUnits != null && Number.isFinite(Number(raw.bulkFreeShippingMinUnits))
      ? Math.max(0, Math.floor(Number(raw.bulkFreeShippingMinUnits)))
      : base.bulkFreeShippingMinUnits;

  const marginFloorPercent =
    raw.marginFloorPercent != null && Number.isFinite(Number(raw.marginFloorPercent))
      ? Math.min(80, Math.max(0, Number(raw.marginFloorPercent)))
      : base.marginFloorPercent;

  const defaultTiers = normalizeTierRules(raw.defaultTiers);

  const categoryRules: Record<string, CategoryWholesaleRule> = {};
  if (raw.categoryRules && typeof raw.categoryRules === 'object') {
    for (const [slug, rule] of Object.entries(raw.categoryRules)) {
      if (!slug || !rule || typeof rule !== 'object') continue;
      categoryRules[slug.toLowerCase()] = {
        optOut: Boolean(rule.optOut),
        moq:
          rule.moq != null && Number.isFinite(Number(rule.moq))
            ? Math.max(2, Math.floor(Number(rule.moq)))
            : null,
        tiers: rule.tiers ? normalizeTierRules(rule.tiers) : undefined,
      };
    }
  }

  const productOverrides: Record<string, ProductWholesaleOverride> = {};
  if (raw.productOverrides && typeof raw.productOverrides === 'object') {
    for (const [key, rule] of Object.entries(raw.productOverrides)) {
      if (!key || !rule || typeof rule !== 'object') continue;
      productOverrides[key] = {
        optOut: Boolean(rule.optOut),
        moq:
          rule.moq != null && Number.isFinite(Number(rule.moq))
            ? Math.max(2, Math.floor(Number(rule.moq)))
            : null,
        tiers: rule.tiers ? normalizeTierRules(rule.tiers) : undefined,
      };
    }
  }

  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim().toUpperCase() : base.currency,
    globalMoq,
    tierCountingMode,
    bulkFreeShippingMinUnits,
    marginFloorPercent,
    stackWithSale: raw.stackWithSale !== undefined ? Boolean(raw.stackWithSale) : base.stackWithSale,
    stackPromoWithBulk:
      raw.stackPromoWithBulk !== undefined ? Boolean(raw.stackPromoWithBulk) : base.stackPromoWithBulk,
    countAcrossVariants:
      raw.countAcrossVariants !== undefined ? Boolean(raw.countAcrossVariants) : base.countAcrossVariants,
    inquiryNotificationEmail:
      typeof raw.inquiryNotificationEmail === 'string' && raw.inquiryNotificationEmail.trim()
        ? raw.inquiryNotificationEmail.trim()
        : base.inquiryNotificationEmail,
    whatsappNumber: (() => {
      const candidate = typeof raw.whatsappNumber === 'string' ? raw.whatsappNumber.trim() : '';
      const digits = candidate.replace(/[^\d]/g, '');
      if (!candidate || digits === '447447412559') return base.whatsappNumber;
      return candidate;
    })(),
    defaultTiers,
    categoryRules,
    productOverrides,
    invoice: sanitizeInvoiceSettings(raw.invoice),
  };
}

function findProductOverride(
  product: WholesaleProductLike,
  config: WholesaleConfig,
): ProductWholesaleOverride | null {
  const idKey = product.id ? String(product.id) : '';
  const slugKey = product.slug ? String(product.slug) : '';
  if (idKey && config.productOverrides[idKey]) return config.productOverrides[idKey];
  if (slugKey && config.productOverrides[slugKey]) return config.productOverrides[slugKey];
  return null;
}

function findCategoryRule(
  product: WholesaleProductLike,
  config: WholesaleConfig,
): CategoryWholesaleRule | null {
  const cats = Array.isArray(product.categories) ? product.categories : [];
  for (const cat of cats) {
    const key = String(cat || '').trim().toLowerCase();
    if (key && config.categoryRules[key]) {
      return config.categoryRules[key];
    }
  }
  return null;
}

export function isProductWholesaleEligible(
  product: WholesaleProductLike,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
): boolean {
  if (!config.enabled) return false;
  if (product.wholesale_opt_out) return false;
  const prodOverride = findProductOverride(product, config);
  if (prodOverride?.optOut) return false;
  const catRule = findCategoryRule(product, config);
  if (catRule?.optOut && !prodOverride?.tiers?.length) return false;
  const tiers = getTiers(product, config);
  return tiers.some((t) => t.isBulkTier && (t.discountPercent > 0 || t.unitPriceCents < t.regularUnitPriceCents));
}

function resolvePricePairCents(
  product: WholesaleProductLike,
  overrideUnitPrice?: number | null,
  overrideCompareAtPrice?: number | null,
): { sellingCents: number; regularCents: number; isOnSale: boolean } {
  const sellingCents = toCents(
    overrideUnitPrice != null ? overrideUnitPrice : product.price,
  );
  const compareRaw =
    overrideCompareAtPrice != null
      ? overrideCompareAtPrice
      : (product.compare_at_price ?? product.compare_at);
  const compareCents = toCents(compareRaw);
  const isOnSale = compareCents > sellingCents && sellingCents > 0;
  const regularCents = isOnSale ? compareCents : sellingCents;
  return { sellingCents, regularCents, isOnSale };
}

function applyPercentageDiscountCents(baseCents: number, discountPercent: number): number {
  if (baseCents <= 0 || discountPercent <= 0) return baseCents;
  const bps = Math.round(discountPercent * 100);
  const discounted = Math.round((baseCents * (10000 - bps)) / 10000);
  return Math.max(0, discounted);
}

function resolveRuleSet(
  product: WholesaleProductLike,
  config: WholesaleConfig,
): { tiers: WholesaleTierRule[]; moq: number; optedOut: boolean } {
  if (!config.enabled || product.wholesale_opt_out) {
    return {
      tiers: [{ id: 'retail', label: 'Retail', minQty: 1, maxQty: null, discountPercent: 0 }],
      moq: 1,
      optedOut: true,
    };
  }

  const prodOverride = findProductOverride(product, config);
  if (prodOverride?.optOut) {
    return {
      tiers: [{ id: 'retail', label: 'Retail', minQty: 1, maxQty: null, discountPercent: 0 }],
      moq: 1,
      optedOut: true,
    };
  }

  if (Array.isArray(product.wholesale_tiers) && product.wholesale_tiers.length > 0) {
    const tiers = normalizeTierRules(product.wholesale_tiers);
    const firstBulk = tiers.find((t) => t.discountPercent > 0 || t.fixedUnitPriceCents != null);
    return { tiers, moq: firstBulk?.minQty ?? config.globalMoq, optedOut: false };
  }

  if (prodOverride?.tiers && prodOverride.tiers.length > 0) {
    const tiers = normalizeTierRules(prodOverride.tiers);
    const firstBulk = tiers.find((t) => t.discountPercent > 0 || t.fixedUnitPriceCents != null);
    return {
      tiers,
      moq: prodOverride.moq ?? firstBulk?.minQty ?? config.globalMoq,
      optedOut: false,
    };
  }

  const catRule = findCategoryRule(product, config);
  if (catRule?.optOut) {
    return {
      tiers: [{ id: 'retail', label: 'Retail', minQty: 1, maxQty: null, discountPercent: 0 }],
      moq: 1,
      optedOut: true,
    };
  }
  if (catRule?.tiers && catRule.tiers.length > 0) {
    const tiers = normalizeTierRules(catRule.tiers);
    const firstBulk = tiers.find((t) => t.discountPercent > 0 || t.fixedUnitPriceCents != null);
    return {
      tiers,
      moq: catRule.moq ?? firstBulk?.minQty ?? config.globalMoq,
      optedOut: false,
    };
  }

  // Apply global MOQ to the first bulk tier if customized.
  const baseTiers = normalizeTierRules(config.defaultTiers).map((t) => ({ ...t }));
  const moq = prodOverride?.moq ?? catRule?.moq ?? config.globalMoq;
  if (baseTiers.length > 1 && moq >= 2 && baseTiers[1].minQty !== moq) {
    baseTiers[1].minQty = moq;
    // Keep tiers sorted & contiguous if MOQ shifts.
    const renormalized = normalizeTierRules(baseTiers);
    return { tiers: renormalized, moq, optedOut: false };
  }

  return { tiers: baseTiers, moq, optedOut: false };
}

/**
 * Resolve all effective pricing tiers for a product (and optional variant/base price).
 */
export function getTiers(
  product: WholesaleProductLike,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
  options?: { unitPrice?: number | null; compareAtPrice?: number | null },
): ResolvedTier[] {
  const { tiers } = resolveRuleSet(product, config);
  const { sellingCents, regularCents, isOnSale } = resolvePricePairCents(
    product,
    options?.unitPrice,
    options?.compareAtPrice,
  );

  return tiers.map((tier) => {
    let unitPriceCents: number;
    if (tier.fixedUnitPriceCents != null) {
      unitPriceCents =
        !config.stackWithSale && isOnSale
          ? Math.min(sellingCents, tier.fixedUnitPriceCents)
          : tier.fixedUnitPriceCents;
    } else if (tier.discountPercent <= 0) {
      unitPriceCents = sellingCents;
    } else if (config.stackWithSale) {
      unitPriceCents = applyPercentageDiscountCents(sellingCents, tier.discountPercent);
    } else if (isOnSale) {
      // Not stacking: compare tier discount off regular price vs sale price; pick whichever is lower.
      const fromRegular = applyPercentageDiscountCents(regularCents, tier.discountPercent);
      unitPriceCents = Math.min(sellingCents, fromRegular);
    } else {
      unitPriceCents = applyPercentageDiscountCents(sellingCents, tier.discountPercent);
    }

    const savingsPerUnitCents = Math.max(0, sellingCents - unitPriceCents);
    const effectiveDiscountPercent =
      sellingCents > 0
        ? Math.round(((sellingCents - unitPriceCents) / sellingCents) * 1000) / 10
        : 0;
    const isBulkTier = tier.minQty > 1 && (tier.discountPercent > 0 || tier.fixedUnitPriceCents != null);

    return {
      ...tier,
      unitPriceCents,
      unitPrice: fromCents(unitPriceCents),
      regularUnitPriceCents: sellingCents,
      regularUnitPrice: fromCents(sellingCents),
      savingsPerUnitCents,
      savingsPerUnit: fromCents(savingsPerUnitCents),
      effectiveDiscountPercent,
      isBulkTier,
    };
  });
}

/**
 * Compute unit price for a given product and quantity.
 * `options.aggregateQty` allows counting quantity across variants of the same product.
 */
export function getUnitPrice(
  product: WholesaleProductLike,
  qty: number,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
  options?: {
    unitPrice?: number | null;
    compareAtPrice?: number | null;
    aggregateQty?: number | null;
  },
): UnitPriceResult {
  const safeQty = Math.max(1, Math.floor(Number(qty) || 1));
  const effectiveQuantity =
    config.countAcrossVariants && options?.aggregateQty != null
      ? Math.max(safeQty, Math.floor(Number(options.aggregateQty) || safeQty))
      : safeQty;

  const { optedOut } = resolveRuleSet(product, config);
  const resolvedTiers = getTiers(product, config, {
    unitPrice: options?.unitPrice,
    compareAtPrice: options?.compareAtPrice,
  });

  let matched = resolvedTiers[0];
  for (const tier of resolvedTiers) {
    if (effectiveQuantity >= tier.minQty && (tier.maxQty == null || effectiveQuantity <= tier.maxQty)) {
      matched = tier;
      break;
    }
    if (effectiveQuantity >= tier.minQty) {
      matched = tier;
    }
  }

  const availableStock =
    product.inventory != null && Number.isFinite(Number(product.inventory))
      ? Math.max(0, Math.floor(Number(product.inventory)))
      : null;
  const exceedsStock = false;

  return {
    quantity: safeQty,
    effectiveQuantity,
    unitPriceCents: matched.unitPriceCents,
    unitPrice: matched.unitPrice,
    baseUnitPriceCents: matched.regularUnitPriceCents,
    baseUnitPrice: matched.regularUnitPrice,
    regularUnitPriceCents: matched.regularUnitPriceCents,
    regularUnitPrice: matched.regularUnitPrice,
    tier: matched,
    savingsPerUnitCents: matched.savingsPerUnitCents,
    savingsPerUnit: matched.savingsPerUnit,
    effectiveDiscountPercent: matched.effectiveDiscountPercent,
    isBulkApplied: matched.isBulkTier && matched.savingsPerUnitCents > 0,
    exceedsStock,
    availableStock,
    optedOut,
  };
}

/**
 * Return the next higher savings tier and how many units are needed to unlock it.
 */
export function getNextTier(
  product: WholesaleProductLike,
  qty: number,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
  options?: {
    unitPrice?: number | null;
    compareAtPrice?: number | null;
    aggregateQty?: number | null;
  },
): NextTierResult {
  const current = getUnitPrice(product, qty, config, options);
  const resolvedTiers = getTiers(product, config, {
    unitPrice: options?.unitPrice,
    compareAtPrice: options?.compareAtPrice,
  });

  const next = resolvedTiers.find(
    (t) => t.minQty > current.effectiveQuantity && t.unitPriceCents < current.unitPriceCents,
  );
  if (!next) return null;

  return {
    nextTier: next,
    unitsNeeded: Math.max(1, next.minQty - current.effectiveQuantity),
    potentialSavingsPercent: next.effectiveDiscountPercent,
    potentialUnitPriceCents: next.unitPriceCents,
    potentialUnitPrice: next.unitPrice,
  };
}

/**
 * Compute full line-item pricing (unit price, total, retail total, savings).
 */
export function getLineTotal(
  product: WholesaleProductLike,
  qty: number,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
  options?: {
    unitPrice?: number | null;
    compareAtPrice?: number | null;
    aggregateQty?: number | null;
  },
): LineTotalResult {
  const unit = getUnitPrice(product, qty, config, options);
  const lineTotalCents = unit.unitPriceCents * unit.quantity;
  const lineRetailTotalCents = unit.regularUnitPriceCents * unit.quantity;
  const lineSavingsCents = Math.max(0, lineRetailTotalCents - lineTotalCents);

  return {
    ...unit,
    lineTotalCents,
    lineTotal: fromCents(lineTotalCents),
    lineRetailTotalCents,
    lineRetailTotal: fromCents(lineRetailTotalCents),
    lineSavingsCents,
    lineSavings: fromCents(lineSavingsCents),
  };
}

/**
 * Lowest available bulk unit price for a product ("From €XX.XX").
 */
export function getLowestBulkPrice(
  product: WholesaleProductLike,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
): { lowestUnitPriceCents: number; lowestUnitPrice: number; maxDiscountPercent: number } {
  const baseCandidates: number[] = [];
  if (product.price != null && Number.isFinite(Number(product.price))) {
    baseCandidates.push(Number(product.price));
  }
  if (Array.isArray(product.variants)) {
    for (const v of product.variants) {
      if (v?.display_price != null && Number.isFinite(Number(v.display_price))) {
        baseCandidates.push(Number(v.display_price));
      }
    }
  }
  const minBase = baseCandidates.length ? Math.min(...baseCandidates) : 0;
  const tiers = getTiers(product, config, { unitPrice: minBase });
  const lowest = tiers.reduce(
    (best, t) => (t.unitPriceCents < best.unitPriceCents ? t : best),
    tiers[0],
  );
  return {
    lowestUnitPriceCents: lowest?.unitPriceCents ?? toCents(minBase),
    lowestUnitPrice: lowest?.unitPrice ?? minBase,
    maxDiscountPercent: lowest?.effectiveDiscountPercent ?? 0,
  };
}

/**
 * Maximum wholesale savings percent configured for a product (for badges).
 */
export function getMaxBulkDiscountPercent(
  product: WholesaleProductLike,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
): number {
  const tiers = getTiers(product, config);
  return tiers.reduce((max, t) => Math.max(max, t.effectiveDiscountPercent), 0);
}

/**
 * Resolve variant base price + compare_at_price by specification label.
 */
export function resolveProductVariantPricing(
  product: WholesaleProductLike,
  specification?: string | null,
): { unitPrice: number; compareAtPrice: number | null; variantLabel?: string } {
  const basePrice = Number(product.price) || 0;
  const baseCompare =
    product.compare_at_price != null && Number.isFinite(Number(product.compare_at_price))
      ? Number(product.compare_at_price)
      : product.compare_at != null && Number.isFinite(Number(product.compare_at))
        ? Number(product.compare_at)
        : null;

  if (!specification || !Array.isArray(product.variants) || product.variants.length === 0) {
    return { unitPrice: basePrice, compareAtPrice: baseCompare };
  }

  const target = specification.trim().toLowerCase();
  const match = product.variants.find((v) => {
    const attr = v?.attributes?.attribute_pa_peptides?.trim().toLowerCase();
    const name = v?.display_name?.trim().toLowerCase();
    const vid = v?.variation_id != null ? String(v.variation_id).trim().toLowerCase() : '';
    return attr === target || name === target || vid === target;
  });

  if (!match) {
    return { unitPrice: basePrice, compareAtPrice: baseCompare };
  }

  const vPrice =
    match.display_price != null && Number.isFinite(Number(match.display_price))
      ? Number(match.display_price)
      : basePrice;
  const vCompareRaw = match.original_price ?? match.regular_price;
  const vCompare =
    vCompareRaw != null && Number.isFinite(Number(vCompareRaw)) && Number(vCompareRaw) > vPrice
      ? Number(vCompareRaw)
      : baseCompare;

  return {
    unitPrice: vPrice,
    compareAtPrice: vCompare,
    variantLabel: match.attributes?.attribute_pa_peptides || match.display_name,
  };
}

export type CartItemLike = {
  productId: string;
  title?: string;
  price?: number;
  quantity: number;
  imageUrl?: string;
  specification?: string;
};

export type PricedCartLine = {
  productId: string;
  specification?: string;
  quantity: number;
  effectiveQuantity: number;
  retailUnitPriceCents: number;
  retailUnitPrice: number;
  unitPriceCents: number;
  unitPrice: number;
  lineTotalCents: number;
  lineTotal: number;
  lineSavingsCents: number;
  lineSavings: number;
  tierId: string;
  tierLabel: string;
  discountPercent: number;
  isBulkApplied: boolean;
  exceedsStock: boolean;
  availableStock: number | null;
  nextTier: NextTierResult;
};

export type CartWholesaleSummary = {
  lines: PricedCartLine[];
  retailSubtotalCents: number;
  retailSubtotal: number;
  subtotalCents: number;
  subtotal: number;
  wholesaleSavingsCents: number;
  wholesaleSavings: number;
  retailEligibleSubtotalCents: number;
  retailEligibleSubtotal: number;
  hasBulkItems: boolean;
  totalUnits: number;
  eligibleTotalUnits: number;
  nextCartTier: {
    tierLabel: string;
    minQty: number;
    unitsNeeded: number;
    discountPercent: number;
  } | null;
};

/**
 * Recompute every cart line using the centralized tier pricing engine,
 * honoring `tierCountingMode` (wholeCart | perCategory | perProduct) and
 * `countAcrossVariants`.
 */
export function priceCartLines(
  items: CartItemLike[],
  productsById: Record<string, WholesaleProductLike>,
  config: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
): CartWholesaleSummary {
  const mode: TierCountingMode = config.tierCountingMode ?? 'wholeCart';
  const qtyByProduct: Record<string, number> = {};
  const qtyByCategory: Record<string, number> = {};
  let eligibleTotalUnits = 0;

  for (const item of items) {
    const pid = String(item.productId);
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const product: WholesaleProductLike = productsById[pid] ?? {
      id: pid,
      title: item.title,
      price: item.price ?? 0,
    };
    qtyByProduct[pid] = (qtyByProduct[pid] || 0) + qty;
    if (isProductWholesaleEligible(product, config)) {
      eligibleTotalUnits += qty;
      const primaryCat = String(product.categories?.[0] || '').trim().toLowerCase() || `__prod_${pid}`;
      qtyByCategory[primaryCat] = (qtyByCategory[primaryCat] || 0) + qty;
    }
  }

  let retailSubtotalCents = 0;
  let subtotalCents = 0;
  let retailEligibleSubtotalCents = 0;
  let hasBulkItems = false;
  let totalUnits = 0;

  const lines: PricedCartLine[] = items.map((item) => {
    const pid = String(item.productId);
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    totalUnits += qty;

    const product: WholesaleProductLike = productsById[pid] ?? {
      id: pid,
      title: item.title,
      price: item.price ?? 0,
    };

    const variantPricing = resolveProductVariantPricing(product, item.specification);
    const eligible = isProductWholesaleEligible(product, config);
    const primaryCat = String(product.categories?.[0] || '').trim().toLowerCase() || `__prod_${pid}`;
    let aggregateQty = qty;
    if (eligible) {
      if (mode === 'wholeCart') {
        aggregateQty = Math.max(qty, eligibleTotalUnits);
      } else if (mode === 'perCategory') {
        aggregateQty = Math.max(qty, qtyByCategory[primaryCat] || qty);
      } else {
        aggregateQty = config.countAcrossVariants ? qtyByProduct[pid] : qty;
      }
    }

    const line = getLineTotal(product, qty, config, {
      unitPrice: variantPricing.unitPrice,
      compareAtPrice: variantPricing.compareAtPrice,
      aggregateQty,
    });
    const nextTier = getNextTier(product, qty, config, {
      unitPrice: variantPricing.unitPrice,
      compareAtPrice: variantPricing.compareAtPrice,
      aggregateQty,
    });

    retailSubtotalCents += line.lineRetailTotalCents;
    subtotalCents += line.lineTotalCents;
    if (line.isBulkApplied) {
      hasBulkItems = true;
    } else {
      retailEligibleSubtotalCents += line.lineTotalCents;
    }

    return {
      productId: pid,
      specification: item.specification,
      quantity: qty,
      effectiveQuantity: line.effectiveQuantity,
      retailUnitPriceCents: line.regularUnitPriceCents,
      retailUnitPrice: line.regularUnitPrice,
      unitPriceCents: line.unitPriceCents,
      unitPrice: line.unitPrice,
      lineTotalCents: line.lineTotalCents,
      lineTotal: line.lineTotal,
      lineSavingsCents: line.lineSavingsCents,
      lineSavings: line.lineSavings,
      tierId: line.tier.id,
      tierLabel: line.tier.label,
      discountPercent: line.effectiveDiscountPercent,
      isBulkApplied: line.isBulkApplied,
      exceedsStock: line.exceedsStock,
      availableStock: line.availableStock,
      nextTier,
    };
  });

  const wholesaleSavingsCents = Math.max(0, retailSubtotalCents - subtotalCents);

  let nextCartTier: CartWholesaleSummary['nextCartTier'] = null;
  if (config.enabled && mode === 'wholeCart' && eligibleTotalUnits > 0) {
    const sortedTiers = normalizeTierRules(config.defaultTiers);
    const nextRule = sortedTiers.find(
      (t) => t.minQty > eligibleTotalUnits && t.discountPercent > 0,
    );
    if (nextRule) {
      nextCartTier = {
        tierLabel: nextRule.label,
        minQty: nextRule.minQty,
        unitsNeeded: nextRule.minQty - eligibleTotalUnits,
        discountPercent: nextRule.discountPercent,
      };
    }
  }

  return {
    lines,
    retailSubtotalCents,
    retailSubtotal: fromCents(retailSubtotalCents),
    subtotalCents,
    subtotal: fromCents(subtotalCents),
    wholesaleSavingsCents,
    wholesaleSavings: fromCents(wholesaleSavingsCents),
    retailEligibleSubtotalCents,
    retailEligibleSubtotal: fromCents(retailEligibleSubtotalCents),
    hasBulkItems,
    totalUnits,
    eligibleTotalUnits,
    nextCartTier,
  };
}
