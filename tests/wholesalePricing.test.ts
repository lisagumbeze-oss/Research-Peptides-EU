import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WHOLESALE_CONFIG,
  getLineTotal,
  getNextTier,
  getUnitPrice,
  isProductWholesaleEligible,
  priceCartLines,
  type WholesaleConfig,
  type WholesaleProductLike,
} from '../shared/wholesalePricing.js';
import { calculateOrderPricing, getAvailableShippingMethods } from '../shared/checkoutPricing.js';

const sampleProduct: WholesaleProductLike = {
  id: 'prod-1',
  slug: 'bpc-157',
  title: 'BPC-157 5mg',
  price: 50,
  inventory: 200,
  categories: ['peptides'],
};

test('calibrated 6-tier boundaries: 1, 5, 6, 11, 12, 24, 25, 49, 50, 99, 100, 500', () => {
  assert.equal(getUnitPrice(sampleProduct, 1).tier.id, 'retail');
  assert.equal(getUnitPrice(sampleProduct, 1).unitPrice, 50);

  assert.equal(getUnitPrice(sampleProduct, 5).tier.id, 'retail');
  assert.equal(getUnitPrice(sampleProduct, 5).isBulkApplied, false);

  const t6 = getUnitPrice(sampleProduct, 6);
  assert.equal(t6.tier.id, 'bulk-1');
  assert.equal(t6.effectiveDiscountPercent, 10);
  assert.equal(t6.unitPrice, 45);

  assert.equal(getUnitPrice(sampleProduct, 11).tier.id, 'bulk-1');

  const t12 = getUnitPrice(sampleProduct, 12);
  assert.equal(t12.tier.id, 'bulk-2');
  assert.equal(t12.effectiveDiscountPercent, 15);
  assert.equal(t12.unitPrice, 42.5);

  assert.equal(getUnitPrice(sampleProduct, 24).tier.id, 'bulk-2');

  const t25 = getUnitPrice(sampleProduct, 25);
  assert.equal(t25.tier.id, 'bulk-3');
  assert.equal(t25.effectiveDiscountPercent, 20);
  assert.equal(t25.unitPrice, 40);

  assert.equal(getUnitPrice(sampleProduct, 49).tier.id, 'bulk-3');

  const t50 = getUnitPrice(sampleProduct, 50);
  assert.equal(t50.tier.id, 'bulk-4');
  assert.equal(t50.effectiveDiscountPercent, 25);
  assert.equal(t50.unitPrice, 37.5);

  assert.equal(getUnitPrice(sampleProduct, 99).tier.id, 'bulk-4');

  const t100 = getUnitPrice(sampleProduct, 100);
  assert.equal(t100.tier.id, 'bulk-5');
  assert.equal(t100.effectiveDiscountPercent, 30);
  assert.equal(t100.unitPrice, 35);

  const t500 = getUnitPrice(sampleProduct, 500);
  assert.equal(t500.tier.id, 'bulk-5');
  assert.equal(t500.unitPrice, 35);
});

test('integer cents rounding avoids float drift', () => {
  const line = getLineTotal({ id: 'p2', price: 19.99 }, 6);
  // 1999 * 0.90 = 1799.1 -> 1799 cents
  assert.equal(line.unitPriceCents, 1799);
  assert.equal(line.lineTotalCents, 10794);
  assert.equal(line.lineTotal, 107.94);
  assert.equal(line.lineSavingsCents, 1200);
  assert.equal(line.lineSavings, 12);
});

test('sale price interaction: stackWithSale OFF uses lower of sale vs regular tier', () => {
  const onSale: WholesaleProductLike = {
    id: 'sale-1',
    price: 88, // sale price (12% off 100)
    compare_at_price: 100,
  };

  // stackWithSale = false: Bulk 1 (10% off 100 = 90) vs sale 88 -> 88 wins
  const b1Off = getUnitPrice(onSale, 6, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: false });
  assert.equal(b1Off.unitPrice, 88);

  // Bulk 2 (15% off 100 = 85) vs sale 88 -> 85 wins
  const b2Off = getUnitPrice(onSale, 12, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: false });
  assert.equal(b2Off.unitPrice, 85);

  // stackWithSale = true: Bulk 1 (10% off 88 = 79.20)
  const b1On = getUnitPrice(onSale, 6, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: true });
  assert.equal(b1On.unitPrice, 79.2);
});

test('resolution order: opt-out > product override > category rule > global default', () => {
  const config: WholesaleConfig = {
    ...DEFAULT_WHOLESALE_CONFIG,
    categoryRules: {
      peptides: {
        tiers: [
          { id: 'retail', label: 'Retail', minQty: 1, maxQty: 5, discountPercent: 0 },
          { id: 'cat-bulk', label: 'Cat Bulk', minQty: 6, maxQty: null, discountPercent: 18 },
        ],
      },
    },
    productOverrides: {
      'prod-override': {
        tiers: [
          { id: 'retail', label: 'Retail', minQty: 1, maxQty: 4, discountPercent: 0 },
          { id: 'vip', label: 'VIP Bulk', minQty: 5, maxQty: null, discountPercent: 25 },
        ],
      },
      'prod-optout': { optOut: true },
    },
  };

  const catProd: WholesaleProductLike = { id: 'p-cat', price: 100, categories: ['peptides'] };
  assert.equal(getUnitPrice(catProd, 6, config).unitPrice, 82);

  const overProd: WholesaleProductLike = { id: 'prod-override', price: 100, categories: ['peptides'] };
  assert.equal(getUnitPrice(overProd, 5, config).unitPrice, 75);

  const optOutProd: WholesaleProductLike = { id: 'prod-optout', price: 100, categories: ['peptides'] };
  assert.equal(isProductWholesaleEligible(optOutProd, config), false);
  assert.equal(getUnitPrice(optOutProd, 100, config).unitPrice, 100);
});

test('tierCountingMode: wholeCart vs perCategory vs perProduct', () => {
  const pA: WholesaleProductLike = { id: 'a', price: 100, categories: ['peptides'] };
  const pB: WholesaleProductLike = { id: 'b', price: 100, categories: ['sarms'] };
  const items = [
    { productId: 'a', quantity: 3 },
    { productId: 'b', quantity: 3 },
  ];

  // wholeCart: 3 + 3 = 6 -> Bulk 1 (-10%) on both
  const wholeCart = priceCartLines(items, { a: pA, b: pB }, { ...DEFAULT_WHOLESALE_CONFIG, tierCountingMode: 'wholeCart' });
  assert.equal(wholeCart.lines[0].isBulkApplied, true);
  assert.equal(wholeCart.lines[0].unitPrice, 90);
  assert.equal(wholeCart.lines[1].unitPrice, 90);

  // perCategory: 3 in peptides, 3 in sarms -> Retail (0%)
  const perCat = priceCartLines(items, { a: pA, b: pB }, { ...DEFAULT_WHOLESALE_CONFIG, tierCountingMode: 'perCategory' });
  assert.equal(perCat.lines[0].isBulkApplied, false);
  assert.equal(perCat.lines[1].isBulkApplied, false);

  // perProduct with countAcrossVariants ON
  const multiVar: WholesaleProductLike = {
    id: 'mv',
    title: 'Tirzepatide',
    price: 100,
    variants: [
      { variation_id: 'v1', display_name: '5mg', display_price: 80 },
      { variation_id: 'v2', display_name: '10mg', display_price: 120 },
    ],
  };
  const vItems = [
    { productId: 'mv', quantity: 3, specification: '5mg' },
    { productId: 'mv', quantity: 3, specification: '10mg' },
  ];
  const combined = priceCartLines(
    vItems,
    { mv: multiVar },
    { ...DEFAULT_WHOLESALE_CONFIG, tierCountingMode: 'perProduct', countAcrossVariants: true },
  );
  assert.equal(combined.lines[0].unitPrice, 72); // 80 * 0.90
  assert.equal(combined.lines[1].unitPrice, 108); // 120 * 0.90

  const separate = priceCartLines(
    vItems,
    { mv: multiVar },
    { ...DEFAULT_WHOLESALE_CONFIG, tierCountingMode: 'perProduct', countAcrossVariants: false },
  );
  assert.equal(separate.lines[0].unitPrice, 80);
  assert.equal(separate.lines[1].unitPrice, 120);
});

test('unlimited quantities allowed regardless of inventory and next tier nudges', () => {
  const lowStock: WholesaleProductLike = { id: 'low', price: 50, inventory: 12 };
  const over = getUnitPrice(lowStock, 5000);
  assert.equal(over.exceedsStock, false);
  assert.equal(over.unitPrice, 35);

  const nudge = getNextTier(sampleProduct, 4);
  assert.ok(nudge);
  assert.equal(nudge.unitsNeeded, 2);
  assert.equal(nudge.potentialSavingsPercent, 10);

  const maxNudge = getNextTier(sampleProduct, 120);
  assert.equal(maxNudge, null);
});

test('bulk free shipping unlocks at 25+ units (Bulk 3) for EU/UK', () => {
  const below = getAvailableShippingMethods('Netherlands', 120, {
    totalUnits: 24,
    bulkFreeShippingMinUnits: 25,
  });
  assert.notEqual(below[0].id, 'free');

  const at25 = getAvailableShippingMethods('Netherlands', 120, {
    totalUnits: 25,
    bulkFreeShippingMinUnits: 25,
  });
  assert.equal(at25[0].id, 'free');
  assert.equal(at25[0].price, 0);

  const ukAt25 = getAvailableShippingMethods('United Kingdom', 120, {
    totalUnits: 25,
    bulkFreeShippingMinUnits: 25,
  });
  assert.equal(ukAt25[0].id, 'free');
});

test('order pricing: promo stacking OFF vs ON, free shipping threshold, and crypto discount', () => {
  const products = { 'prod-1': { ...sampleProduct, price: 100 } };

  const orderNoStack = calculateOrderPricing({
    items: [{ productId: 'prod-1', quantity: 10 }], // 10 * 90 = 900 (free EU shipping >= 500)
    productsById: products,
    wholesaleConfig: { ...DEFAULT_WHOLESALE_CONFIG, stackPromoWithBulk: false },
    country: 'Netherlands',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'crypto',
  });
  assert.equal(orderNoStack.cart.subtotal, 900);
  assert.equal(orderNoStack.cart.wholesaleSavings, 100);
  assert.equal(orderNoStack.promoBlockedByBulk, true);
  assert.equal(orderNoStack.promoDiscount, 0);
  assert.equal(orderNoStack.shippingCost, 0);
  assert.equal(orderNoStack.cryptoDiscount, 90); // 10% of 900
  assert.equal(orderNoStack.finalTotal, 810);

  const orderWithStack = calculateOrderPricing({
    items: [{ productId: 'prod-1', quantity: 10 }],
    productsById: products,
    wholesaleConfig: { ...DEFAULT_WHOLESALE_CONFIG, stackPromoWithBulk: true },
    country: 'Netherlands',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'bank',
  });
  assert.equal(orderWithStack.promoDiscount, 90); // 10% of 900
  assert.equal(orderWithStack.cryptoDiscount, 0);
  assert.equal(orderWithStack.finalTotal, 810);
});
