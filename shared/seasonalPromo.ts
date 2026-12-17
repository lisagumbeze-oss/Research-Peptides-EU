/**
 * Centralized Seasonal Promo Engine (Single Source of Truth for Client UI + Server API).
 *
 * All money values operate in integer minor units (cents) to avoid floating-point drift.
 */

import {
  DEFAULT_WHOLESALE_CONFIG,
  fromCents,
  toCents,
  type CartWholesaleSummary,
  type WholesaleConfig,
  type WholesaleProductLike,
} from './wholesalePricing.js';

export type CampaignPhase = 'teaser' | 'active' | 'last-chance' | 'ended' | 'disabled';

export type SeasonalSpendTier = {
  id: string;
  label: string;
  minSpendCents: number;
  minSpendEur: number;
  discountPercent: number;
};

export type SeasonalCampaignConfig = {
  id: string;
  name: string;
  shortLabel: string;
  badgeText: string;
  enabled: boolean;
  code: string;
  teaserStartsAt: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  lastChanceHours: number;
  maxDiscountPercent: number;
  excludeSaleItems: boolean;
  stackWithBulk: boolean;
  autoApply: boolean;
  spendTiers: SeasonalSpendTier[];
  freeShippingEuEur: number;
  freeShippingIntlEur: number;
  totalBudgetEur: number;
};

export const NORMAL_FREE_SHIPPING_EU_EUR = 500;
export const NORMAL_FREE_SHIPPING_INTL_EUR = 1000;

export const LEGACY_PROMO_CODES = ['PEPTIDE10', 'PEPTI10'] as const;
export const LEGACY_PROMO_DISCOUNT_PERCENT = 10;

export const ACTIVE_SEASONAL_CAMPAIGN: SeasonalCampaignConfig = {
  id: 'winter-lab-2026',
  name: 'Year-End Winter Lab Dispatch',
  shortLabel: 'Winter Lab Dispatch',
  badgeText: 'Winter Tier Deal',
  enabled: true,
  code: 'WINTER26',
  teaserStartsAt: '2026-12-10T00:00:00+01:00',
  startsAt: '2026-12-17T00:00:00+01:00',
  endsAt: '2026-12-31T23:59:59+01:00',
  timezone: 'Europe/Amsterdam',
  lastChanceHours: 48,
  maxDiscountPercent: 20,
  excludeSaleItems: true,
  stackWithBulk: false,
  autoApply: true,
  spendTiers: [
    {
      id: 'tier-150',
      label: 'Winter Tier 1',
      minSpendCents: 15000,
      minSpendEur: 150,
      discountPercent: 10,
    },
    {
      id: 'tier-300',
      label: 'Winter Tier 2',
      minSpendCents: 30000,
      minSpendEur: 300,
      discountPercent: 15,
    },
  ],
  freeShippingEuEur: 250,
  freeShippingIntlEur: 750,
  totalBudgetEur: 25000,
};

function readKillSwitchDisabled(): boolean {
  try {
    if (typeof process !== 'undefined' && process.env?.SEASONAL_PROMO_ENABLED === 'false') {
      return true;
    }
  } catch {
    // ignore in non-Node runtimes
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv?.VITE_SEASONAL_PROMO_ENABLED === 'false') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function isCampaignEnabled(campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN): boolean {
  return Boolean(campaign.enabled) && !readKillSwitchDisabled();
}

export function getCampaignPhase(
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
  now: Date = new Date(),
): CampaignPhase {
  if (!isCampaignEnabled(campaign)) return 'disabled';
  const nowMs = now.getTime();
  const teaserMs = Date.parse(campaign.teaserStartsAt);
  const startMs = Date.parse(campaign.startsAt);
  const endMs = Date.parse(campaign.endsAt);

  if (Number.isFinite(endMs) && nowMs > endMs) return 'ended';
  if (Number.isFinite(startMs) && nowMs < startMs) {
    return Number.isFinite(teaserMs) && nowMs >= teaserMs ? 'teaser' : 'disabled';
  }
  if (Number.isFinite(endMs)) {
    const hoursLeft = (endMs - nowMs) / 3600000;
    if (hoursLeft >= 0 && hoursLeft <= campaign.lastChanceHours) {
      return 'last-chance';
    }
  }
  return 'active';
}

export function isCampaignLive(
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
  now: Date = new Date(),
): boolean {
  const phase = getCampaignPhase(campaign, now);
  return phase === 'active' || phase === 'last-chance';
}

export function getEffectiveFreeShippingThreshold(
  country: string,
  now: Date = new Date(),
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
  isEuropeOrUk: (c: string) => boolean = defaultIsEuOrUk,
): number {
  const live = isCampaignLive(campaign, now);
  if (isEuropeOrUk(country)) {
    return live ? campaign.freeShippingEuEur : NORMAL_FREE_SHIPPING_EU_EUR;
  }
  return live ? campaign.freeShippingIntlEur : NORMAL_FREE_SHIPPING_INTL_EUR;
}

function defaultIsEuOrUk(country: string): boolean {
  return country.trim().toLowerCase() === 'united kingdom' || country.trim().toLowerCase() === 'netherlands';
}

export function normalizePromoCodeInput(input: string): string {
  return String(input || '').trim().toUpperCase();
}

export function isSeasonalCode(
  input: string,
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
): boolean {
  return normalizePromoCodeInput(input) === normalizePromoCodeInput(campaign.code);
}

export function isLegacyPromoCode(input: string): boolean {
  const norm = normalizePromoCodeInput(input);
  return (LEGACY_PROMO_CODES as readonly string[]).includes(norm);
}

export function isValidAnyPromoCode(
  input: string,
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
  now: Date = new Date(),
): boolean {
  if (isLegacyPromoCode(input)) return true;
  if (isCampaignLive(campaign, now) && isSeasonalCode(input, campaign)) return true;
  return false;
}

export type SeasonalPromoSnapshot = {
  campaignId: string;
  campaignName: string;
  phase: CampaignPhase;
  tierId: string | null;
  tierLabel: string | null;
  appliedCode: string | null;
  discountPercent: number;
  discountAmount: number;
  eligibleSubtotal: number;
  excludedSaleSubtotal: number;
  excludedBulkSubtotal: number;
  freeShippingThresholdEur: number;
};

export type SeasonalPromoNextTier = {
  tierId: string;
  tierLabel: string;
  minSpendEur: number;
  discountPercent: number;
  amountNeededCents: number;
  amountNeeded: number;
} | null;

export type SeasonalPromoEvaluation = {
  phase: CampaignPhase;
  live: boolean;
  eligibleRetailCents: number;
  eligibleRetail: number;
  excludedSaleCents: number;
  excludedSale: number;
  excludedBulkCents: number;
  promoCodeApplied: string | null;
  promoDiscountPercent: number;
  promoDiscountCents: number;
  promoDiscount: number;
  promoBlockedByBulk: boolean;
  promoBlockedByMinSpend: boolean;
  appliedSource: 'seasonal' | 'legacy' | 'none';
  matchedTier: SeasonalSpendTier | null;
  nextTier: SeasonalPromoNextTier;
  snapshot: SeasonalPromoSnapshot;
};

function isLineOnSale(
  productId: string,
  unitPriceCents: number,
  productsById: Record<string, WholesaleProductLike>,
  specification?: string,
): boolean {
  const prod = productsById[productId];
  if (!prod) return false;
  let compareVal = prod.compare_at_price ?? prod.compare_at ?? null;
  if (specification && Array.isArray(prod.variants)) {
    const matchedVar = prod.variants.find(
      (v) =>
        v.display_name === specification ||
        v.variation_id === specification ||
        v.attributes?.attribute_pa_peptides === specification,
    );
    if (matchedVar?.regular_price != null) {
      compareVal = matchedVar.regular_price;
    } else if (matchedVar?.original_price != null) {
      compareVal = matchedVar.original_price;
    }
  }
  const compareCents = toCents(compareVal);
  return compareCents > unitPriceCents;
}

/**
 * Computes seasonal spend-and-save vs explicit promo codes without stacking.
 * - Excludes bulk-discounted lines unless wholesaleConfig.stackPromoWithBulk is enabled for legacy codes.
 * - Excludes already-discounted sale items (`compare_at_price > price`) from seasonal discounts.
 * - Caps maximum seasonal percentage to `campaign.maxDiscountPercent` (guardrail <= 20%).
 */
export function evaluateSeasonalPromo(params: {
  cart: CartWholesaleSummary;
  productsById: Record<string, WholesaleProductLike>;
  wholesaleConfig?: WholesaleConfig;
  promoCode?: string | null;
  now?: Date;
  campaign?: SeasonalCampaignConfig;
}): SeasonalPromoEvaluation {
  const campaign = params.campaign ?? ACTIVE_SEASONAL_CAMPAIGN;
  const wholesaleConfig = params.wholesaleConfig ?? DEFAULT_WHOLESALE_CONFIG;
  const now = params.now ?? new Date();
  const phase = getCampaignPhase(campaign, now);
  const live = phase === 'active' || phase === 'last-chance';

  let eligibleRetailCents = 0;
  let excludedSaleCents = 0;
  let excludedBulkCents = 0;

  for (const line of params.cart.lines) {
    if (line.isBulkApplied) {
      excludedBulkCents += line.lineTotalCents;
      continue;
    }
    if (
      campaign.excludeSaleItems &&
      isLineOnSale(line.productId, line.unitPriceCents, params.productsById, line.specification)
    ) {
      excludedSaleCents += line.lineTotalCents;
      continue;
    }
    eligibleRetailCents += line.lineTotalCents;
  }

  const normalizedInput = normalizePromoCodeInput(params.promoCode || '');
  const enteredLegacy = isLegacyPromoCode(normalizedInput);
  const enteredSeasonal = isSeasonalCode(normalizedInput, campaign);

  // 1) Seasonal spend-and-save evaluation (auto-applied when live or via WINTER26)
  const sortedTiers = [...campaign.spendTiers].sort((a, b) => a.minSpendCents - b.minSpendCents);
  let matchedTier: SeasonalSpendTier | null = null;
  if (live && (campaign.autoApply || enteredSeasonal)) {
    for (const tier of sortedTiers) {
      if (eligibleRetailCents >= tier.minSpendCents) {
        matchedTier = tier;
      }
    }
  }

  const seasonalPct = matchedTier
    ? Math.min(campaign.maxDiscountPercent, Math.max(0, matchedTier.discountPercent))
    : 0;
  const seasonalDiscountCents =
    seasonalPct > 0 ? Math.min(eligibleRetailCents, Math.round((eligibleRetailCents * seasonalPct) / 100)) : 0;

  // 2) Legacy code evaluation (e.g. PEPTIDE10 = 10% off retail eligible subtotal, or subtotal if stackPromoWithBulk)
  let legacyDiscountCents = 0;
  let legacyBlockedByBulk = false;
  if (enteredLegacy) {
    const legacyBaseCents = wholesaleConfig.stackPromoWithBulk
      ? params.cart.subtotalCents
      : params.cart.retailEligibleSubtotalCents;
    if (legacyBaseCents > 0) {
      legacyDiscountCents = Math.min(
        params.cart.subtotalCents,
        Math.round((legacyBaseCents * LEGACY_PROMO_DISCOUNT_PERCENT) / 100),
      );
    } else if (params.cart.hasBulkItems) {
      legacyBlockedByBulk = true;
    }
  }

  // 3) Choose best-of without stacking codes
  let promoDiscountCents = 0;
  let promoDiscountPercent = 0;
  let promoCodeApplied: string | null = null;
  let appliedSource: 'seasonal' | 'legacy' | 'none' = 'none';
  let activeTier: SeasonalSpendTier | null = null;

  if (seasonalDiscountCents > legacyDiscountCents) {
    promoDiscountCents = seasonalDiscountCents;
    promoDiscountPercent = seasonalPct;
    promoCodeApplied = campaign.code;
    appliedSource = 'seasonal';
    activeTier = matchedTier;
  } else if (legacyDiscountCents > 0) {
    // If equal (e.g. 10% both) and user explicitly entered WINTER26 -> credit seasonal; otherwise legacy PEPTIDE10
    if (enteredSeasonal && seasonalDiscountCents === legacyDiscountCents) {
      promoDiscountCents = seasonalDiscountCents;
      promoDiscountPercent = seasonalPct;
      promoCodeApplied = campaign.code;
      appliedSource = 'seasonal';
      activeTier = matchedTier;
    } else {
      promoDiscountCents = legacyDiscountCents;
      promoDiscountPercent = LEGACY_PROMO_DISCOUNT_PERCENT;
      promoCodeApplied = 'PEPTIDE10';
      appliedSource = 'legacy';
    }
  }

  const nextTierRaw = live
    ? sortedTiers.find((t) => eligibleRetailCents < t.minSpendCents) ?? null
    : null;

  const nextTier: SeasonalPromoNextTier = nextTierRaw
    ? {
        tierId: nextTierRaw.id,
        tierLabel: nextTierRaw.label,
        minSpendEur: nextTierRaw.minSpendEur,
        discountPercent: nextTierRaw.discountPercent,
        amountNeededCents: Math.max(0, nextTierRaw.minSpendCents - eligibleRetailCents),
        amountNeeded: fromCents(Math.max(0, nextTierRaw.minSpendCents - eligibleRetailCents)),
      }
    : null;

  const promoBlockedByBulk =
    (enteredLegacy && legacyBlockedByBulk && promoDiscountCents === 0) ||
    (enteredSeasonal && live && eligibleRetailCents === 0 && params.cart.hasBulkItems);

  const promoBlockedByMinSpend =
    enteredSeasonal && live && eligibleRetailCents > 0 && !matchedTier;

  return {
    phase,
    live,
    eligibleRetailCents,
    eligibleRetail: fromCents(eligibleRetailCents),
    excludedSaleCents,
    excludedSale: fromCents(excludedSaleCents),
    excludedBulkCents,
    promoCodeApplied,
    promoDiscountPercent,
    promoDiscountCents,
    promoDiscount: fromCents(promoDiscountCents),
    promoBlockedByBulk,
    promoBlockedByMinSpend,
    appliedSource,
    matchedTier: activeTier,
    nextTier,
    snapshot: {
      campaignId: campaign.id,
      campaignName: campaign.name,
      phase,
      tierId: activeTier?.id ?? null,
      tierLabel: activeTier?.label ?? null,
      appliedCode: promoCodeApplied,
      discountPercent: promoDiscountPercent,
      discountAmount: fromCents(promoDiscountCents),
      eligibleSubtotal: fromCents(eligibleRetailCents),
      excludedSaleSubtotal: fromCents(excludedSaleCents),
      excludedBulkSubtotal: fromCents(excludedBulkCents),
      freeShippingThresholdEur: live ? campaign.freeShippingEuEur : NORMAL_FREE_SHIPPING_EU_EUR,
    },
  };
}
