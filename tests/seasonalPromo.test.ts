import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateOrderPricing, getAvailableShippingMethods } from '../shared/checkoutPricing';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  getCampaignPhase,
  NORMAL_FREE_SHIPPING_EU_EUR,
  NORMAL_FREE_SHIPPING_INTL_EUR,
} from '../shared/seasonalPromo';
import { DEFAULT_WHOLESALE_CONFIG, type WholesaleProductLike } from '../shared/wholesalePricing';

const ACTIVE_TIME = new Date('2026-12-20T12:00:00+01:00');
const LAST_CHANCE_TIME = new Date('2026-12-30T18:00:00+01:00');
const TEASER_TIME = new Date('2026-12-12T12:00:00+01:00');
const ENDED_TIME = new Date('2027-01-01T00:00:01+01:00');

const products: Record<string, WholesaleProductLike> = {
  reg: { id: 'reg', title: 'BPC-157 5mg', price: 100 },
  penny: { id: 'penny', title: 'Reference Vial', price: 149.99 },
  add: { id: 'add', title: 'Cent Calibration Item', price: 0.01 },
  sale: { id: 'sale', title: 'On Sale Item', price: 80, compare_at_price: 110 },
};

test('Spend-and-save boundaries: 149.99 (0%), 150.00 (10%), 299.99 (10%), 300.00 (15%)', () => {
  const below = calculateOrderPricing({
    items: [{ productId: 'penny', quantity: 1 }],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
  });
  assert.equal(below.promoDiscount, 0);
  assert.equal(below.promoCodeApplied, null);
  assert.equal(below.seasonalPromo.nextTier?.minSpendEur, 150);
  assert.equal(below.seasonalPromo.nextTier?.amountNeeded, 0.01);

  const exact150 = calculateOrderPricing({
    items: [
      { productId: 'penny', quantity: 1 },
      { productId: 'add', quantity: 1 },
    ],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
  });
  assert.equal(exact150.promoCodeApplied, 'WINTER26');
  assert.equal(exact150.seasonalPromo.promoDiscountPercent, 10);
  assert.equal(exact150.promoDiscount, 15);
  assert.equal(exact150.merchandiseNet, 135);
  assert.equal(exact150.shippingCost, 18.14);
  assert.equal(exact150.finalTotal, 153.14);

  const tier300 = calculateOrderPricing({
    items: [{ productId: 'reg', quantity: 3 }],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'crypto',
    now: ACTIVE_TIME,
  });
  assert.equal(tier300.promoCodeApplied, 'WINTER26');
  assert.equal(tier300.seasonalPromo.promoDiscountPercent, 15);
  assert.equal(tier300.promoDiscount, 45);
  assert.equal(tier300.merchandiseNet, 255);
  assert.equal(tier300.shippingCost, 0); // Free EU shipping at >= €250
  assert.equal(tier300.cryptoDiscount, 25.5); // 10% of 255
  assert.equal(tier300.finalTotal, 229.5);
});

test('Already-discounted sale items (compare_at_price > price) are excluded from seasonal tiers', () => {
  // €160 in sale items + €100 regular item = €260 subtotal -> eligibleRetail = €100 (< €150 -> 0% seasonal)
  // Still unlocks €250 Free EU Shipping based on cart subtotal!
  const mixed = calculateOrderPricing({
    items: [
      { productId: 'sale', quantity: 2 },
      { productId: 'reg', quantity: 1 },
    ],
    productsById: products,
    country: 'Germany',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
  });
  assert.equal(mixed.cart.subtotal, 260);
  assert.equal(mixed.seasonalPromo.excludedSale, 160);
  assert.equal(mixed.seasonalPromo.eligibleRetail, 100);
  assert.equal(mixed.promoDiscount, 0);
  assert.equal(mixed.shippingCost, 0);
  assert.equal(mixed.finalTotal, 260);
});

test('Best-of non-stacking rules: WINTER26 (15%) beats PEPTIDE10 (10%); bulk items excluded', () => {
  const bestOf = calculateOrderPricing({
    items: [{ productId: 'reg', quantity: 3 }],
    productsById: products,
    country: 'United Kingdom',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
  });
  // Seasonal 15% (€45) beats explicit PEPTIDE10 10% (€30) — never stacks to 25%
  assert.equal(bestOf.promoDiscount, 45);
  assert.equal(bestOf.promoCodeApplied, 'WINTER26');
  assert.equal(bestOf.shippingCost, 0); // UK free shipping >= €250

  // 10 units triggers Bulk 1 (-10%), so bulk line is excluded from seasonal spend tier
  const bulkOrder = calculateOrderPricing({
    items: [{ productId: 'reg', quantity: 10 }],
    productsById: products,
    wholesaleConfig: { ...DEFAULT_WHOLESALE_CONFIG, stackPromoWithBulk: false },
    country: 'Netherlands',
    promoCode: 'WINTER26',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
  });
  assert.equal(bulkOrder.cart.wholesaleSavings, 100);
  assert.equal(bulkOrder.seasonalPromo.eligibleRetail, 0);
  assert.equal(bulkOrder.promoDiscount, 0);
  assert.equal(bulkOrder.promoBlockedByBulk, true);
  assert.equal(bulkOrder.finalTotal, 900);
});

test('Schedule lifecycle transitions and automatic threshold revert after Dec 31', () => {
  assert.equal(getCampaignPhase(ACTIVE_SEASONAL_CAMPAIGN, TEASER_TIME), 'teaser');
  assert.equal(getCampaignPhase(ACTIVE_SEASONAL_CAMPAIGN, ACTIVE_TIME), 'active');
  assert.equal(getCampaignPhase(ACTIVE_SEASONAL_CAMPAIGN, LAST_CHANCE_TIME), 'last-chance');
  assert.equal(getCampaignPhase(ACTIVE_SEASONAL_CAMPAIGN, ENDED_TIME), 'ended');

  // While active: €300 EU order gets Free Shipping (€250 threshold) and 15% off
  const activeMethods = getAvailableShippingMethods('France', 250, { now: ACTIVE_TIME });
  assert.equal(activeMethods[0].id, 'free');

  // After Dec 31: €300 EU order no longer gets free shipping (€500 normal) or 15% seasonal discount
  const endedOrder = calculateOrderPricing({
    items: [{ productId: 'reg', quantity: 3 }],
    productsById: products,
    country: 'France',
    paymentMethod: 'bank',
    now: ENDED_TIME,
  });
  assert.equal(endedOrder.promoDiscount, 0);
  assert.equal(endedOrder.shippingCost, 18.14);
  assert.equal(endedOrder.finalTotal, 318.14);

  const normalIntl = getAvailableShippingMethods('United States', 800, { now: ENDED_TIME });
  assert.notEqual(normalIntl[0].id, 'free');
  assert.equal(NORMAL_FREE_SHIPPING_EU_EUR, 500);
  assert.equal(NORMAL_FREE_SHIPPING_INTL_EUR, 1000);
});

test('Kill switch disables seasonal promo and restores normal shipping thresholds', () => {
  const disabledCampaign = { ...ACTIVE_SEASONAL_CAMPAIGN, enabled: false };
  assert.equal(getCampaignPhase(disabledCampaign, ACTIVE_TIME), 'disabled');

  const disabledOrder = calculateOrderPricing({
    items: [{ productId: 'reg', quantity: 3 }],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'bank',
    now: ACTIVE_TIME,
    seasonalCampaign: disabledCampaign,
  });
  assert.equal(disabledOrder.promoDiscount, 0);
  assert.equal(disabledOrder.shippingCost, 18.14);
  assert.equal(disabledOrder.finalTotal, 318.14);
});
