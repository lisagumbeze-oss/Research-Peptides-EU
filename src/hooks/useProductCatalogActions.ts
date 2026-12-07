import { useCartStore } from '../store/useCartStore';
import { useWishlistStore } from '../store/useWishlistStore';
import { useAuthStore } from '../store/useAuthStore';
import { useToastStore } from '../store/useToastStore';
import { useWholesaleStore } from '../store/useWholesaleStore';
import type { CatalogProduct } from '../components/products/ProductCard';
import { getUnitPrice } from '../../shared/wholesalePricing';
import { trackWholesaleEvent } from '../lib/analytics';

export function useProductCatalogActions() {
  const addItem = useCartStore((s) => s.addItem);
  const { productIds, toggleWishlist } = useWishlistStore();
  const { user } = useAuthStore();
  const addToast = useToastStore((s) => s.addToast);
  const wholesaleConfig = useWholesaleStore((s) => s.config);

  const isInWishlist = (id: string) => productIds.includes(id);

  const handleToggleWishlist = (productId: string, e: React.MouseEvent) => {
    e.preventDefault();
    toggleWishlist(productId, user?.id || '');
  };

  const handleAddToCart = (product: CatalogProduct, quantity = 1) => {
    const qty = Math.max(1, Math.floor(Number(quantity) || 1));
    const pricing = getUnitPrice(product, qty, wholesaleConfig);

    addItem({
      productId: product.id,
      title: product.title,
      slug: product.slug ?? null,
      price: pricing.unitPrice,
      retailPrice: product.price,
      quantity: qty,
      imageUrl: product.images?.[0] || '',
      categories: product.categories ?? null,
      compare_at_price: product.compare_at_price ?? null,
      inventory: product.inventory ?? null,
      variants: product.variants as any,
    });

    if (pricing.isBulkApplied) {
      trackWholesaleEvent('bulk_tier_reached', {
        product_id: product.id,
        tier: pricing.tier.label,
        discount_percent: pricing.effectiveDiscountPercent,
        quantity: qty,
      });
      trackWholesaleEvent('bulk_add_to_cart', {
        product_id: product.id,
        quantity: qty,
        unit_price: pricing.unitPrice,
        source: 'catalog_card',
      });
      addToast(`${qty}× ${product.title} added (${pricing.tier.label}: -${pricing.effectiveDiscountPercent}%)`);
    } else {
      addToast(qty > 1 ? `${qty}× ${product.title} added to cart` : `${product.title} added to cart`);
    }
  };

  return { isInWishlist, handleToggleWishlist, handleAddToCart };
}
