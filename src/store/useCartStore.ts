import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PRIMARY_PROMO_CODE, isValidPromoCode, normalizePromoCode } from '../lib/promoCodes';
import {
  DEFAULT_WHOLESALE_CONFIG,
  fromCents,
  priceCartLines,
  type CartWholesaleSummary,
  type WholesaleConfig,
  type WholesaleProductLike,
} from '../../shared/wholesalePricing';
import {
  evaluateSeasonalPromo,
  type SeasonalPromoEvaluation,
} from '../../shared/seasonalPromo';
import { useWholesaleStore } from './useWholesaleStore';
import { findCachedProduct } from '../lib/catalogCache';

export interface CartItem {
  productId: string;
  title: string;
  slug?: string | null;
  price: number;
  retailPrice?: number;
  quantity: number;
  imageUrl: string;
  specification?: string;
  categories?: string[] | null;
  compare_at_price?: number | null;
  inventory?: number | null;
  variants?: WholesaleProductLike['variants'];
}

function buildProductsMap(items: CartItem[]): Record<string, WholesaleProductLike> {
  const map: Record<string, WholesaleProductLike> = {};
  for (const item of items) {
    const cached = findCachedProduct(item.productId) ?? (item.slug ? findCachedProduct(item.slug) : undefined);
    map[item.productId] = {
      id: item.productId,
      slug: item.slug ?? cached?.slug ?? null,
      title: item.title,
      price: cached?.price ?? item.retailPrice ?? item.price,
      compare_at_price: item.compare_at_price ?? cached?.compare_at_price ?? null,
      inventory: item.inventory ?? cached?.inventory ?? null,
      categories: item.categories ?? cached?.categories ?? null,
      variants: item.variants ?? cached?.variants ?? null,
    };
  }
  return map;
}

interface CartState {
  items: CartItem[];
  promoCode: string | null;
  discount: number; // Promo percentage (e.g. 10)
  hasHydrated: boolean;
  setHasHydrated: (value: boolean) => void;
  addItem: (item: CartItem) => void;
  removeItem: (productId: string, specification?: string) => void;
  updateQuantity: (productId: string, quantity: number, specification?: string) => void;
  clearCart: () => void;
  applyPromoCode: (code: string) => boolean;
  clearPromoCode: () => void;
  getWholesaleSummary: (config?: WholesaleConfig) => CartWholesaleSummary;
  getSeasonalEvaluation: (config?: WholesaleConfig) => SeasonalPromoEvaluation;
  getPromoDiscountAmount: (config?: WholesaleConfig) => number;
  getTotal: (config?: WholesaleConfig) => number;
  getSubtotal: (config?: WholesaleConfig) => number;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  toggleCart: () => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      promoCode: null,
      discount: 0,
      hasHydrated: false,
      setHasHydrated: (value) => set({ hasHydrated: value }),
      isOpen: false,
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),
      addItem: (item) => {
        const items = get().items;
        const safeQty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const existingItem = items.find(
          (i) => i.productId === item.productId && i.specification === item.specification,
        );

        if (existingItem) {
          set({
            items: items.map((i) =>
              i.productId === item.productId && i.specification === item.specification
                ? {
                    ...i,
                    ...item,
                    retailPrice: item.retailPrice ?? i.retailPrice ?? i.price,
                    quantity: i.quantity + safeQty,
                  }
                : i,
            ),
            isOpen: true,
          });
        } else {
          set({
            items: [
              ...items,
              {
                ...item,
                retailPrice: item.retailPrice ?? item.price,
                quantity: safeQty,
              },
            ],
            isOpen: true,
          });
        }
      },
      removeItem: (productId, specification) => {
        set({
          items: get().items.filter(
            (i) => !(i.productId === productId && i.specification === specification),
          ),
        });
      },
      updateQuantity: (productId, quantity, specification) => {
        const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
        set({
          items: get().items.map((i) =>
            i.productId === productId && i.specification === specification
              ? { ...i, quantity: safeQty }
              : i,
          ),
        });
      },
      clearCart: () => set({ items: [], promoCode: null, discount: 0 }),
      applyPromoCode: (code: string) => {
        if (isValidPromoCode(code)) {
          const normalized = normalizePromoCode(code);
          const resolvedCode = normalized === 'PEPTI10' ? PRIMARY_PROMO_CODE : normalized;
          set({ promoCode: resolvedCode, discount: 10 });
          return true;
        }
        return false;
      },
      clearPromoCode: () => set({ promoCode: null, discount: 0 }),
      getWholesaleSummary: (config) => {
        const activeConfig = config ?? useWholesaleStore.getState().config ?? DEFAULT_WHOLESALE_CONFIG;
        const items = get().items;
        return priceCartLines(items, buildProductsMap(items), activeConfig);
      },
      getSeasonalEvaluation: (config) => {
        const activeConfig = config ?? useWholesaleStore.getState().config ?? DEFAULT_WHOLESALE_CONFIG;
        const items = get().items;
        const cart = priceCartLines(items, buildProductsMap(items), activeConfig);
        return evaluateSeasonalPromo({
          cart,
          productsById: buildProductsMap(items),
          wholesaleConfig: activeConfig,
          promoCode: get().promoCode,
        });
      },
      getSubtotal: (config) => {
        return get().getWholesaleSummary(config).subtotal;
      },
      getPromoDiscountAmount: (config) => {
        return fromCents(get().getSeasonalEvaluation(config).promoDiscountCents);
      },
      getTotal: (config) => {
        const activeConfig = config ?? useWholesaleStore.getState().config ?? DEFAULT_WHOLESALE_CONFIG;
        const subtotal = get().getSubtotal(activeConfig);
        const discountAmount = get().getPromoDiscountAmount(activeConfig);
        return Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
      },
    }),
    {
      name: 'cart-storage',
      partialize: (state) => ({ items: state.items, promoCode: state.promoCode, discount: state.discount }),
      onRehydrateStorage: () => (state) => {
        state?.closeCart();
        state?.setHasHydrated(true);
      },
    },
  ),
);
