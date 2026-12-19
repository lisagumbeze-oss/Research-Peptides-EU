import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateOrderPricing,
  getMinimumOrderAmount,
  getMinimumOrderCurrencySymbol,
  MIN_ORDER_AMOUNT_CENTS,
  MIN_ORDER_AMOUNT_EUR,
  MIN_ORDER_AMOUNT_GBP,
  BANK_TRANSFER_MIN_EUR,
} from '../shared/checkoutPricing';
import { OrderValidationError } from '../api/_lib/orderPricing';
import type { WholesaleProductLike } from '../shared/wholesalePricing';

const NON_PROMO_TIME = new Date('2026-10-15T12:00:00+02:00');

const products: Record<string, WholesaleProductLike> = {
  p9999: { id: 'p9999', title: 'Test Vial 99.99', price: 99.99 },
  p10000: { id: 'p10000', title: 'Test Vial 100.00', price: 100 },
  p10500: { id: 'p10500', title: 'Test Vial 105.00', price: 105 },
  p8000: { id: 'p8000', title: 'Test Vial 80.00', price: 80 },
};

test('Minimum order constants and currency helpers return 100 for EUR and GBP', () => {
  assert.equal(MIN_ORDER_AMOUNT_EUR, 100);
  assert.equal(MIN_ORDER_AMOUNT_GBP, 100);
  assert.equal(MIN_ORDER_AMOUNT_CENTS, 10000);
  assert.equal(BANK_TRANSFER_MIN_EUR, 100);
  assert.equal(getMinimumOrderAmount('EUR'), 100);
  assert.equal(getMinimumOrderAmount('eur'), 100);
  assert.equal(getMinimumOrderAmount('GBP'), 100);
  assert.equal(getMinimumOrderAmount('gbp'), 100);
  assert.equal(getMinimumOrderAmount(null), 100);
  assert.equal(getMinimumOrderCurrencySymbol('EUR'), '€');
  assert.equal(getMinimumOrderCurrencySymbol('GBP'), '£');
  assert.equal(getMinimumOrderCurrencySymbol('gbp'), '£');
  assert.equal(getMinimumOrderCurrencySymbol(undefined), '€');
});

test('€99.99 merchandise fails minimum order for both crypto and bank', () => {
  for (const paymentMethod of ['crypto', 'bank'] as const) {
    const calc = calculateOrderPricing({
      items: [{ productId: 'p9999', quantity: 1 }],
      productsById: products,
      country: 'Netherlands',
      paymentMethod,
      now: NON_PROMO_TIME,
    });
    assert.equal(calc.minimumOrderAmount, 100);
    assert.equal(calc.minimumOrderCents, 10000);
    assert.equal(calc.meetsMinimumOrder, false);
    assert.equal(calc.amountToMinimumOrder, 0.01);
    assert.equal(calc.amountToMinimumOrderCents, 1);
  }
});

test('€100.00 merchandise passes minimum order for both crypto (even with 10% crypto discount) and bank', () => {
  const cryptoCalc = calculateOrderPricing({
    items: [{ productId: 'p10000', quantity: 1 }],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'crypto',
    now: NON_PROMO_TIME,
  });
  assert.equal(cryptoCalc.merchandiseNet, 100);
  assert.equal(cryptoCalc.meetsMinimumOrder, true);
  assert.equal(cryptoCalc.amountToMinimumOrder, 0);
  assert.equal(cryptoCalc.cryptoDiscount, 10);

  const bankCalc = calculateOrderPricing({
    items: [{ productId: 'p10000', quantity: 1 }],
    productsById: products,
    country: 'Netherlands',
    paymentMethod: 'bank',
    now: NON_PROMO_TIME,
  });
  assert.equal(bankCalc.merchandiseNet, 100);
  assert.equal(bankCalc.meetsMinimumOrder, true);
  assert.equal(bankCalc.amountToMinimumOrder, 0);
});

test('€105.00 merchandise with PEPTIDE10 (10% promo → €94.50 net) fails minimum order', () => {
  const calc = calculateOrderPricing({
    items: [{ productId: 'p10500', quantity: 1 }],
    productsById: products,
    country: 'Netherlands',
    promoCode: 'PEPTIDE10',
    paymentMethod: 'crypto',
    now: NON_PROMO_TIME,
  });
  assert.equal(calc.promoDiscount, 10.5);
  assert.equal(calc.merchandiseNet, 94.5);
  assert.equal(calc.meetsMinimumOrder, false);
  assert.equal(calc.amountToMinimumOrder, 5.5);
});

test('€80.00 merchandise + €28.50 shipping still fails minimum order', () => {
  const calc = calculateOrderPricing({
    items: [{ productId: 'p8000', quantity: 1 }],
    productsById: products,
    country: 'Germany',
    shippingMethodId: 'eu_express',
    paymentMethod: 'bank',
    now: NON_PROMO_TIME,
  });
  assert.equal(calc.merchandiseNet, 80);
  assert.equal(calc.shippingCost, 28.5);
  assert.equal(calc.finalTotal, 108.5);
  assert.equal(calc.meetsMinimumOrder, false);
  assert.equal(calc.amountToMinimumOrder, 20);
});

test('GBP currency enforces £100 minimum', () => {
  const below = calculateOrderPricing({
    items: [{ productId: 'p9999', quantity: 1 }],
    productsById: products,
    country: 'United Kingdom',
    currency: 'GBP',
    paymentMethod: 'crypto',
    now: NON_PROMO_TIME,
  });
  assert.equal(below.minimumOrderAmount, 100);
  assert.equal(below.meetsMinimumOrder, false);
  assert.equal(below.amountToMinimumOrder, 0.01);

  const exact = calculateOrderPricing({
    items: [{ productId: 'p10000', quantity: 1 }],
    productsById: products,
    country: 'United Kingdom',
    currency: 'GBP',
    paymentMethod: 'bank',
    now: NON_PROMO_TIME,
  });
  assert.equal(exact.minimumOrderAmount, 100);
  assert.equal(exact.meetsMinimumOrder, true);
  assert.equal(exact.amountToMinimumOrder, 0);
});

test('OrderValidationError exposes HTTP 400 statusCode', () => {
  const err = new OrderValidationError('Minimum order amount is €100.00.');
  assert.equal(err.statusCode, 400);
  assert.equal(err.name, 'OrderValidationError');
  assert.equal(err instanceof Error, true);
});
