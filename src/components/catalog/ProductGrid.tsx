import { ProductCard, type CatalogProduct } from '../products/ProductCard';
import { ProductSkeleton } from '../Skeleton';
import { cn } from '../../lib/utils';

const defaultGridClass = 'grid-cols-2 lg:grid-cols-3';

type ProductGridProps = {
  products: CatalogProduct[];
  loading?: boolean;
  skeletonCount?: number;
  showDescription?: boolean;
  showQuickQty?: boolean;
  wholesaleMode?: boolean;
  gridClassName?: string;
  inWishlist: (id: string) => boolean;
  onToggleWishlist: (productId: string, e: React.MouseEvent) => void;
  onAddToCart: (product: CatalogProduct, qty?: number) => void;
};

export function ProductGrid({
  products,
  loading = false,
  skeletonCount = 8,
  showDescription = false,
  showQuickQty = false,
  wholesaleMode = false,
  gridClassName = defaultGridClass,
  inWishlist,
  onToggleWishlist,
  onAddToCart,
}: ProductGridProps) {
  const gridClass = cn('grid gap-4 md:gap-6', gridClassName);

  if (loading) {
    return (
      <div className={gridClass}>
        {[...Array(skeletonCount)].map((_, i) => (
          <ProductSkeleton key={i} />
        ))}
      </div>
    );
  }

  return (
    <div className={gridClass}>
      {products.map((product, index) => (
          <ProductCard
            key={product.id}
            product={product}
            index={index}
            showDescription={showDescription}
            showQuickQty={showQuickQty}
            wholesaleMode={wholesaleMode}
            animate={false}
            inWishlist={inWishlist(product.id)}
            onToggleWishlist={(e) => onToggleWishlist(product.id, e)}
            onAddToCart={(qty) => onAddToCart(product, qty)}
          />
      ))}
    </div>
  );
}
