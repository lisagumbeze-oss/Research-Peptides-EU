import {
  DEFAULT_WHOLESALE_CONFIG,
  fromCents,
  priceCartLines,
  toCents,
  type CartItemLike,
  type CartWholesaleSummary,
  type WholesaleConfig,
  type WholesaleProductLike,
} from './wholesalePricing.js';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  evaluateSeasonalPromo,
  getEffectiveFreeShippingThreshold,
  isLegacyPromoCode,
  isValidAnyPromoCode,
  normalizePromoCodeInput,
  type SeasonalCampaignConfig,
  type SeasonalPromoEvaluation,
} from './seasonalPromo.js';

export const EUROPEAN_COUNTRIES = [
  'Albania',
  'Andorra',
  'Armenia',
  'Austria',
  'Azerbaijan',
  'Belarus',
  'Belgium',
  'Bosnia and Herzegovina',
  'Bulgaria',
  'Croatia',
  'Cyprus',
  'Czech Republic',
  'Denmark',
  'Estonia',
  'Finland',
  'France',
  'Georgia',
  'Germany',
  'Greece',
  'Hungary',
  'Iceland',
  'Ireland',
  'Italy',
  'Kosovo',
  'Latvia',
  'Liechtenstein',
  'Lithuania',
  'Luxembourg',
  'Malta',
  'Moldova',
  'Monaco',
  'Montenegro',
  'Netherlands',
  'North Macedonia',
  'Norway',
  'Poland',
  'Portugal',
  'Romania',
  'Russia',
  'San Marino',
  'Serbia',
  'Slovakia',
  'Slovenia',
  'Spain',
  'Sweden',
  'Switzerland',
  'Turkey',
  'Ukraine',
  'United Kingdom',
  'Vatican City',
] as const;

export function isEuropeanCountry(country: string): boolean {
  return (EUROPEAN_COUNTRIES as readonly string[]).includes(country);
}

export type ShippingMethodOption = {
  id: string;
  name: string;
  subtext: string;
  price: number;
};

export const SHIPPING_METHODS = {
  EUROPE: [
    { id: 'intl_eu', name: 'EU Standard (PostNL / DPD)', subtext: '3–7 business days', price: 18.14 },
    { id: 'eu_express', name: 'EU Express', subtext: '2–4 business days', price: 28.5 },
  ],
  UK: [
    { id: 'rm24', name: 'Royal Mail 24', subtext: '1–2 working days', price: 5.27 },
    { id: 'rm_special', name: 'Royal Mail Special', subtext: '1 working day', price: 8.78 },
    { id: 'dpd_uk', name: 'DPD UK', subtext: '1–2 working days', price: 8.07 },
  ],
  INTL: [
    { id: 'intl_row', name: 'International', subtext: '5–14 business days', price: 29.84 },
  ],
} as const;

export const MIN_ORDER_AMOUNT_EUR = 100;
export const MIN_ORDER_AMOUNT_GBP = 100;
export const MIN_ORDER_AMOUNT_CENTS = 10000;
export const BANK_TRANSFER_MIN_EUR = MIN_ORDER_AMOUNT_EUR;
export const CRYPTO_PAYMENT_DISCOUNT_PERCENT = 10;
export const PRIMARY_PROMO_CODE = 'PEPTIDE10';
export const PROMO_DISCOUNT_PERCENT = 10;

export function getMinimumOrderAmount(currency?: string | null): number {
  return String(currency || 'EUR').trim().toUpperCase() === 'GBP'
    ? MIN_ORDER_AMOUNT_GBP
    : MIN_ORDER_AMOUNT_EUR;
}

export function getMinimumOrderCurrencySymbol(currency?: string | null): string {
  return String(currency || 'EUR').trim().toUpperCase() === 'GBP' ? '£' : '€';
}

export function normalizePromoCode(input: string): string {
  return normalizePromoCodeInput(input);
}

export function isValidPromoCode(input: string): boolean {
  return isLegacyPromoCode(input) || isValidAnyPromoCode(input);
}

export function getFreeShippingThresholdForCountry(
  country: string,
  now: Date = new Date(),
  campaign: SeasonalCampaignConfig = ACTIVE_SEASONAL_CAMPAIGN,
): number {
  return getEffectiveFreeShippingThreshold(
    country,
    now,
    campaign,
    (c) => isEuropeanCountry(c) || c === 'United Kingdom',
  );
}

export function getAvailableShippingMethods(
  country: string,
  subtotal: number,
  options?: {
    now?: Date;
    campaign?: SeasonalCampaignConfig;
    totalUnits?: number;
    bulkFreeShippingMinUnits?: number;
  },
): ShippingMethodOption[] {
  let baseMethods: readonly ShippingMethodOption[] = SHIPPING_METHODS.INTL;
  const isEuOrUk = isEuropeanCountry(country) || country === 'United Kingdom';
  if (country === 'United Kingdom') {
    baseMethods = SHIPPING_METHODS.UK;
  } else if (isEuropeanCountry(country)) {
    baseMethods = SHIPPING_METHODS.EUROPE;
  }

  const threshold = getFreeShippingThresholdForCountry(
    country,
    options?.now,
    options?.campaign,
  );

  const bulkMinUnits = Number(options?.bulkFreeShippingMinUnits ?? 0);
  const unlocksBulkFreeShipping =
    isEuOrUk && bulkMinUnits > 0 && Number(options?.totalUnits ?? 0) >= bulkMinUnits;

  if (subtotal >= threshold || unlocksBulkFreeShipping) {
    return [
      {
        id: 'free',
        name: 'Free Shipping',
        subtext:
          subtotal >= threshold
            ? 'Complimentary Delivery'
            : `Complimentary Bulk Delivery (${bulkMinUnits}+ units)`,
        price: 0,
      },
      ...baseMethods,
    ];
  }
  return [...baseMethods];
}

export type OrderPricingCalculation = {
  cart: CartWholesaleSummary;
  shippingMethod: ShippingMethodOption;
  shippingCostCents: number;
  shippingCost: number;
  promoCodeApplied: string | null;
  promoBlockedByBulk: boolean;
  promoDiscountCents: number;
  promoDiscount: number;
  seasonalPromo: SeasonalPromoEvaluation;
  merchandiseNetCents: number;
  merchandiseNet: number;
  minimumOrderAmount: number;
  minimumOrderCents: number;
  meetsMinimumOrder: boolean;
  amountToMinimumOrderCents: number;
  amountToMinimumOrder: number;
  cryptoDiscountCents: number;
  cryptoDiscount: number;
  finalTotalCents: number;
  finalTotal: number;
};

export function calculateOrderPricing(params: {
  items: CartItemLike[];
  productsById: Record<string, WholesaleProductLike>;
  wholesaleConfig?: WholesaleConfig;
  country: string;
  shippingMethodId?: string | null;
  promoCode?: string | null;
  paymentMethod: 'crypto' | 'bank' | string;
  currency?: string | null;
  now?: Date;
  seasonalCampaign?: SeasonalCampaignConfig;
}): OrderPricingCalculation {
  const config = params.wholesaleConfig ?? DEFAULT_WHOLESALE_CONFIG;
  const now = params.now ?? new Date();
  const campaign = params.seasonalCampaign ?? ACTIVE_SEASONAL_CAMPAIGN;
  const cart = priceCartLines(params.items, params.productsById, config);

  const seasonalPromo = evaluateSeasonalPromo({
    cart,
    productsById: params.productsById,
    wholesaleConfig: config,
    promoCode: params.promoCode,
    now,
    campaign,
  });

  const promoCodeApplied = seasonalPromo.promoCodeApplied;
  const promoDiscountCents = Math.min(seasonalPromo.promoDiscountCents, cart.subtotalCents);
  const promoBlockedByBulk = seasonalPromo.promoBlockedByBulk;

  const merchandiseNetCents = Math.max(0, cart.subtotalCents - promoDiscountCents);

  const effectiveCurrency = String(params.currency || config.currency || 'EUR')
    .trim()
    .toUpperCase();
  const minimumOrderAmount = getMinimumOrderAmount(effectiveCurrency);
  const minimumOrderCents = toCents(minimumOrderAmount);
  const meetsMinimumOrder = merchandiseNetCents >= minimumOrderCents;
  const amountToMinimumOrderCents = Math.max(0, minimumOrderCents - merchandiseNetCents);
  const amountToMinimumOrder = fromCents(amountToMinimumOrderCents);

  const available = getAvailableShippingMethods(params.country, cart.subtotal, {
    now,
    campaign,
    totalUnits: cart.totalUnits,
    bulkFreeShippingMinUnits: config.bulkFreeShippingMinUnits,
  });
  const selectedMethod =
    available.find(
      (m) =>
        m.id === params.shippingMethodId ||
        m.name.toLowerCase() === String(params.shippingMethodId || '').trim().toLowerCase(),
    ) ?? available[0];

  const shippingCostCents = toCents(selectedMethod.price);

  const isCrypto = String(params.paymentMethod || '').toLowerCase().trim() === 'crypto';
  const cryptoDiscountCents = isCrypto
    ? Math.round((merchandiseNetCents * CRYPTO_PAYMENT_DISCOUNT_PERCENT) / 100)
    : 0;

  const finalTotalCents = Math.max(0, merchandiseNetCents - cryptoDiscountCents + shippingCostCents);

  return {
    cart,
    shippingMethod: selectedMethod,
    shippingCostCents,
    shippingCost: fromCents(shippingCostCents),
    promoCodeApplied,
    promoBlockedByBulk,
    promoDiscountCents,
    promoDiscount: fromCents(promoDiscountCents),
    seasonalPromo,
    merchandiseNetCents,
    merchandiseNet: fromCents(merchandiseNetCents),
    minimumOrderAmount,
    minimumOrderCents,
    meetsMinimumOrder,
    amountToMinimumOrderCents,
    amountToMinimumOrder,
    cryptoDiscountCents,
    cryptoDiscount: fromCents(cryptoDiscountCents),
    finalTotalCents,
    finalTotal: fromCents(finalTotalCents),
  };
}
