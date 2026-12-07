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

export const BANK_TRANSFER_MIN_EUR = 100;
export const CRYPTO_PAYMENT_DISCOUNT_PERCENT = 10;
export const PRIMARY_PROMO_CODE = 'PEPTIDE10';
export const PROMO_DISCOUNT_PERCENT = 10;

export function normalizePromoCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidPromoCode(input: string): boolean {
  const normalized = normalizePromoCode(input);
  return normalized === PRIMARY_PROMO_CODE || normalized === 'PEPTI10';
}

export function getAvailableShippingMethods(country: string, subtotal: number): ShippingMethodOption[] {
  let baseMethods: readonly ShippingMethodOption[] = SHIPPING_METHODS.INTL;
  let threshold = 1000;

  if (isEuropeanCountry(country)) {
    baseMethods = SHIPPING_METHODS.EUROPE;
    threshold = 500;
  } else if (country === 'United Kingdom') {
    baseMethods = SHIPPING_METHODS.UK;
    threshold = 500;
  }

  if (subtotal >= threshold) {
    return [
      { id: 'free', name: 'Free Shipping', subtext: 'Complimentary Delivery', price: 0 },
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
  merchandiseNetCents: number;
  merchandiseNet: number;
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
}): OrderPricingCalculation {
  const config = params.wholesaleConfig ?? DEFAULT_WHOLESALE_CONFIG;
  const cart = priceCartLines(params.items, params.productsById, config);

  const available = getAvailableShippingMethods(params.country, cart.subtotal);
  const selectedMethod =
    available.find(
      (m) =>
        m.id === params.shippingMethodId ||
        m.name.toLowerCase() === String(params.shippingMethodId || '').trim().toLowerCase(),
    ) ?? available[0];

  const shippingCostCents = toCents(selectedMethod.price);

  const promoRaw = String(params.promoCode || '').trim();
  const promoValid = promoRaw.length > 0 && isValidPromoCode(promoRaw);
  let promoDiscountCents = 0;
  let promoCodeApplied: string | null = null;
  let promoBlockedByBulk = false;

  if (promoValid) {
    if (config.stackPromoWithBulk) {
      promoDiscountCents = Math.round((cart.subtotalCents * PROMO_DISCOUNT_PERCENT) / 100);
      promoCodeApplied = PRIMARY_PROMO_CODE;
    } else if (cart.retailEligibleSubtotalCents > 0) {
      promoDiscountCents = Math.round((cart.retailEligibleSubtotalCents * PROMO_DISCOUNT_PERCENT) / 100);
      promoCodeApplied = PRIMARY_PROMO_CODE;
    } else {
      promoBlockedByBulk = cart.hasBulkItems;
    }
  }

  promoDiscountCents = Math.min(promoDiscountCents, cart.subtotalCents);
  const merchandiseNetCents = Math.max(0, cart.subtotalCents - promoDiscountCents);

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
    merchandiseNetCents,
    merchandiseNet: fromCents(merchandiseNetCents),
    cryptoDiscountCents,
    cryptoDiscount: fromCents(cryptoDiscountCents),
    finalTotalCents,
    finalTotal: fromCents(finalTotalCents),
  };
}
