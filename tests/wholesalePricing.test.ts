import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WHOLESALE_CONFIG,
  getLineTotal,
  getNextTier,
  getTiers,
  getUnitPrice,
  isProductWholesaleEligible,
  priceCartLines,
  type WholesaleConfig,
  type WholesaleProductLike,
} from '../shared/wholesalePricing.js';
import { calculateOrderPricing } from '../shared/checkoutPricing.js';

const sampleProduct: WholesaleProductLike = {
  id: 'prod-1',
  slug: 'bpc-157',
  title: 'BPC-157 5mg',
  price: 49.99,
  inventory: 200,
  categories: ['peptides'],
};

test('tier boundaries: 1, 9, 10, 49, 50, 99, 100, 500', () => {
  assert.equal(getUnitPrice(sampleProduct, 1).tier.id, 'retail');
  assert.equal(getUnitPrice(sampleProduct, 1).unitPrice, 49.99);

  assert.equal(getUnitPrice(sampleProduct, 9).tier.id, 'retail');
  assert.equal(getUnitPrice(sampleProduct, 9).isBulkApplied, false);

  const t10 = getUnitPrice(sampleProduct, 10);
  assert.equal(t10.tier.id, 'bulk-1');
  assert.equal(t10.effectiveDiscountPercent, 5);
  assert.equal(t10.unitPrice, 47.49); // 4999 * 0.95 = 4749.05 -> 4749 cents

  assert.equal(getUnitPrice(sampleProduct, 49).tier.id, 'bulk-1');

  const t50 = getUnitPrice(sampleProduct, 50);
  assert.equal(t50.tier.id, 'bulk-2');
  assert.equal(t50.effectiveDiscountPercent, 10);
  assert.equal(t50.unitPrice, 44.99);

  assert.equal(getUnitPrice(sampleProduct, 99).tier.id, 'bulk-2');

  const t100 = getUnitPrice(sampleProduct, 100);
  assert.equal(t100.tier.id, 'bulk-3');
  assert.equal(t100.effectiveDiscountPercent, 15);
  assert.equal(t100.unitPrice, 42.49);

  const t500 = getUnitPrice(sampleProduct, 500);
  assert.equal(t500.tier.id, 'bulk-3');
  assert.equal(t500.unitPrice, 42.49);
});

test('integer cents rounding avoids float drift', () => {
  const line = getLineTotal({ id: 'p2', price: 19.99 }, 10);
  assert.equal(line.unitPriceCents, 1899); // 1999 * 95% = 1899.05 -> 1899
  assert.equal(line.lineTotalCents, 18990);
  assert.equal(line.lineTotal, 189.9);
  assert.equal(line.lineSavingsCents, 1000);
  assert.equal(line.lineSavings, 10);
});

test('sale price interaction: stackWithSale OFF uses lower of sale vs regular tier', () => {
  const onSale: WholesaleProductLike = {
    id: 'sale-1',
    price: 88, // sale price
    compare_at_price: 100, // regular price (12% off already)
  };

  // stackWithSale = false: Bulk 1 (5% off 100 = 95) vs sale 88 -> 88 wins
  const b1Off = getUnitPrice(onSale, 10, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: false });
  assert.equal(b1Off.unitPrice, 88);

  // Bulk 3 (15% off 100 = 85) vs sale 88 -> 85 wins!
  const b3Off = getUnitPrice(onSale, 100, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: false });
  assert.equal(b3Off.unitPrice, 85);

  // stackWithSale = true: Bulk 1 (5% off 88 = 83.60)
  const b1On = getUnitPrice(onSale, 10, { ...DEFAULT_WHOLESALE_CONFIG, stackWithSale: true });
  assert.equal(b1On.unitPrice, 83.6);
});

test('resolution order: opt-out > product override > category rule > global default', () => {
  const config: WholesaleConfig = {
    ...DEFAULT_WHOLESALE_CONFIG,
    categoryRules: {
      peptides: {
        tiers: [
          { id: 'retail', label: 'Retail', minQty: 1, maxQty: 9, discountPercent: 0 },
          { id: 'cat-bulk', label: 'Cat Bulk', minQty: 10, maxQty: null, discountPercent: 12 },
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

  // Category rule applies
  const catProd: WholesaleProductLike = { id: 'p-cat', price: 100, categories: ['peptides'] };
  assert.equal(getUnitPrice(catProd, 10, config).unitPrice, 88);

  // Product override beats category rule
  const overProd: WholesaleProductLike = { id: 'prod-override', price: 100, categories: ['peptides'] };
  assert.equal(getUnitPrice(overProd, 5, config).unitPrice, 75);

  // Opt-out disables bulk tiers
  const optOutProd: WholesaleProductLike = { id: 'prod-optout', price: 100, categories: ['peptides'] };
  assert.equal(isProductWholesaleEligible(optOutProd, config), false);
  assert.equal(getUnitPrice(optOutProd, 100, config).unitPrice, 100);
});

test('variants: countAcrossVariants ON combines variant quantities toward tier threshold', () => {
  const prod: WholesaleProductLike = {
    id: 'multi-var',
    title: 'Tirzepatide',
    price: 100,
    variants: [
      { variation_id: 'v1', display_name: '5mg', display_price: 80 },
      { variation_id: 'v2', display_name: '10mg', display_price: 120 },
    ],
  };

  const items = [
    { productId: 'multi-var', quantity: 6, specification: '5mg' },
    { productId: 'multi-var', quantity: 6, specification: '10mg' },
  ];

  // Combined qty = 12 -> Bulk 1 (-5%) on both variants
  const combined = priceCartLines(items, { 'multi-var': prod }, { ...DEFAULT_WHOLESALE_CONFIG, countAcrossVariants: true });
  assert.equal(combined.lines[0].isBulkApplied, true);
  assert.equal(combined.lines[0].unitPrice, 76); // 80 * 0.95
  assert.equal(combined.lines[1].unitPrice, 114); // 120 * 0.95

  // Separate qty = 6 each -> Retail (0%)
  const separate = priceCartLines(items, { 'multi-var': prod }, { ...DEFAULT_WHOLESALE_CONFIG, countAcrossVariants: false });
  assert.equal(separate.lines[0].isBulkApplied, false);
  assert.equal(separate.lines[0].unitPrice, 80);
  assert.equal(separate.lines[1].unitPrice, 120);
});

test('unlimited quantities allowed regardless of inventory and next tier nudges', () => {
  const lowStock: WholesaleProductLike = { id: 'low', price: 50, inventory: 12 };
  const over = getUnitPrice(lowStock, 5000);
  assert.equal(over.exceedsStock, false);
  assert.equal(over.unitPrice, 42.5);

  const nudge = getNextTier(sampleProduct, 7);
  assert.ok(nudge);
  assert.equal(nudge.unitsNeeded, 3);
  assert.equal(nudge.potentialSavingsPercent, 5);

  const maxNudge = getNextTier(sampleProduct, 120);
  assert.equal(maxNudge, null);
});

test('order pricing: promo stacking OFF vs ON, free shipping threshold, and crypto discount', () => {
  const products = { 'prod-1': { ...sampleProduct, price: 100 } };

  const orderNoStack = calculateOrderPricing({
    items: [{ productId: 'prod-1', quantity: 10 }], // 10 * 95 = 950 (free EU shipping >= 500)
    productsById: products,
    wholesaleConfig: { ...DEFAULT_WHOLESALE_CONFIG, stackPromoWithBulk: false },
    country: 'Netherlands',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'crypto',
  });
  assert.equal(orderNoStack.cart.subtotal, 950);
  assert.equal(orderNoStack.cart.wholesaleSavings, 50);
  assert.equal(orderNoStack.promoBlockedByBulk, true);
  assert.equal(orderNoStack.promoDiscount, 0);
  assert.equal(orderNoStack.shippingCost, 0);
  assert.equal(orderNoStack.cryptoDiscount, 95); // 10% of 950
  assert.equal(orderNoStack.finalTotal, 855);

  const orderWithStack = calculateOrderPricing({
    items: [{ productId: 'prod-1', quantity: 10 }],
    productsById: products,
    wholesaleConfig: { ...DEFAULT_WHOLESALE_CONFIG, stackPromoWithBulk: true },
    country: 'Netherlands',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'bank',
  });
  assert.equal(orderWithStack.promoDiscount, 95); // 10% of 950
  assert.equal(orderWithStack.cryptoDiscount, 0);
  assert.equal(orderWithStack.finalTotal, 855);
});
