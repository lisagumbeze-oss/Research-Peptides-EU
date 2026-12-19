import {
  calculateOrderPricing,
  getMinimumOrderCurrencySymbol,
  CRYPTO_PAYMENT_DISCOUNT_PERCENT,
} from '../../shared/checkoutPricing.js';
import type { CartItemLike, WholesaleProductLike } from '../../shared/wholesalePricing.js';
import { fetchProductsByIds } from './supabaseProducts.js';
import { getWholesaleConfig } from './wholesaleRepo.js';

export class OrderValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'OrderValidationError';
  }
}

export type ServerOrderItemSnapshot = {
  productId: string;
  title: string;
  slug?: string | null;
  price: number;
  retail_unit_price: number;
  quantity: number;
  imageUrl: string;
  specification?: string;
  tier_snapshot: {
    tier_id: string;
    tier_label: string;
    discount_percent: number;
    effective_quantity: number;
    line_total: number;
    line_savings: number;
    is_bulk_applied: boolean;
  };
};

export type RecomputedOrderPricing = {
  items: ServerOrderItemSnapshot[];
  totalAmount: number;
  wholesaleSavings: number;
  pricingBreakdown: {
    retail_subtotal: number;
    subtotal: number;
    wholesale_savings: number;
    promo_code: string | null;
    promo_discount: number;
    crypto_discount_percent: number;
    crypto_discount: number;
    shipping_method: string;
    shipping_cost: number;
    final_total: number;
    currency: string;
    seasonal_promo?: Record<string, unknown>;
  };
  shippingMethodName: string;
  shippingCost: number;
  cryptoDiscountPercent: number;
  cryptoDiscount: number;
  promoDiscount: number;
  promoCodeApplied: string | null;
};

export async function recomputeOrderOnServer(params: {
  rawItems: unknown[];
  shippingAddress: Record<string, unknown>;
  promoCode?: string | null;
  currency?: string | null;
}): Promise<RecomputedOrderPricing> {
  if (!Array.isArray(params.rawItems) || params.rawItems.length === 0) {
    throw new Error('Order must contain at least one item.');
  }

  const normalizedItems: CartItemLike[] = params.rawItems.map((raw) => {
    const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const productId = String(item.productId || item.id || '').trim();
    if (!productId) {
      throw new Error('Each order item must specify a productId.');
    }
    const quantity = Math.floor(Number(item.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) {
      throw new Error(`Invalid quantity for product ${productId}.`);
    }
    return {
      productId,
      title: typeof item.title === 'string' ? item.title : undefined,
      price: Number(item.price) || 0,
      quantity,
      imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : '',
      specification: typeof item.specification === 'string' ? item.specification : undefined,
    };
  });

  const [productsById, wholesaleConfig] = await Promise.all([
    fetchProductsByIds(normalizedItems.map((i) => i.productId)),
    getWholesaleConfig(),
  ]);

  // Verify every product exists in the canonical catalog.
  for (const item of normalizedItems) {
    const product: WholesaleProductLike | undefined = productsById[item.productId];
    if (!product) {
      throw new Error(`Product ${item.productId} not found in catalog.`);
    }
  }

  const shipping = params.shippingAddress || {};
  const country = String(shipping.country || 'Netherlands');
  const shippingMethodId =
    typeof shipping.shipping_method_id === 'string'
      ? shipping.shipping_method_id
      : typeof shipping.shipping_method === 'string'
        ? shipping.shipping_method
        : undefined;
  const paymentMethod = String(shipping.payment_method || 'crypto').toLowerCase();

  const effectiveCurrency = String(params.currency || wholesaleConfig.currency || 'EUR')
    .trim()
    .toUpperCase();

  const calc = calculateOrderPricing({
    items: normalizedItems,
    productsById,
    wholesaleConfig,
    country,
    shippingMethodId,
    promoCode: params.promoCode ?? (typeof shipping.promo_code === 'string' ? shipping.promo_code : null),
    paymentMethod,
    currency: effectiveCurrency,
  });

  if (!calc.meetsMinimumOrder) {
    const sym = getMinimumOrderCurrencySymbol(effectiveCurrency);
    throw new OrderValidationError(
      `Minimum order amount is ${sym}${calc.minimumOrderAmount.toFixed(2)} (€100 / £100). Add ${sym}${calc.amountToMinimumOrder.toFixed(2)} more to place your order.`,
    );
  }

  const snapshotItems: ServerOrderItemSnapshot[] = normalizedItems.map((item, idx) => {
    const line = calc.cart.lines[idx];
    const prod = productsById[item.productId];
    return {
      productId: item.productId,
      title: prod?.title || item.title || 'Product',
      slug: prod?.slug ?? null,
      price: line.unitPrice,
      retail_unit_price: line.retailUnitPrice,
      quantity: line.quantity,
      imageUrl: item.imageUrl || '',
      specification: item.specification,
      tier_snapshot: {
        tier_id: line.tierId,
        tier_label: line.tierLabel,
        discount_percent: line.discountPercent,
        effective_quantity: line.effectiveQuantity,
        line_total: line.lineTotal,
        line_savings: line.lineSavings,
        is_bulk_applied: line.isBulkApplied,
      },
    };
  });

  const cryptoPct = paymentMethod === 'crypto' ? CRYPTO_PAYMENT_DISCOUNT_PERCENT : 0;

  return {
    items: snapshotItems,
    totalAmount: calc.finalTotal,
    wholesaleSavings: calc.cart.wholesaleSavings,
    pricingBreakdown: {
      retail_subtotal: calc.cart.retailSubtotal,
      subtotal: calc.cart.subtotal,
      wholesale_savings: calc.cart.wholesaleSavings,
      promo_code: calc.promoCodeApplied,
      promo_discount: calc.promoDiscount,
      crypto_discount_percent: cryptoPct,
      crypto_discount: calc.cryptoDiscount,
      shipping_method: calc.shippingMethod.name,
      shipping_cost: calc.shippingCost,
      final_total: calc.finalTotal,
      currency: effectiveCurrency,
      seasonal_promo: calc.seasonalPromo.snapshot,
    },
    shippingMethodName: calc.shippingMethod.name,
    shippingCost: calc.shippingCost,
    cryptoDiscountPercent: cryptoPct,
    cryptoDiscount: calc.cryptoDiscount,
    promoDiscount: calc.promoDiscount,
    promoCodeApplied: calc.promoCodeApplied,
  };
}
