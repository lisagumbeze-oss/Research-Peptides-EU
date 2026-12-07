import { formatCurrency } from '../../lib/utils';
import { productCardPriceRange, productListCompareAtPrice } from '../../lib/productCardDisplay';
import {
  getLowestBulkPrice,
  getUnitPrice,
  isProductWholesaleEligible,
} from '../../../shared/wholesalePricing';
import { useWholesaleStore } from '../../store/useWholesaleStore';

export function ProductCardPriceBlock({
  product,
  quantity = 1,
  wholesaleMode = false,
}: {
  product: any;
  quantity?: number;
  wholesaleMode?: boolean;
}) {
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const { min, max } = productCardPriceRange(product);
  const isRange = product.variants && product.variants.length > 1;
  const compareAt = productListCompareAtPrice(product);
  const eligible = isProductWholesaleEligible(product, wholesaleConfig);

  if (wholesaleMode && eligible) {
    const lowest = getLowestBulkPrice(product, wholesaleConfig);
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600">
          From ({lowest.maxDiscountPercent}% off)
        </span>
        <span className="text-lg md:text-xl font-display font-bold text-navy-950 tabular-nums">
          {formatCurrency(lowest.lowestUnitPrice)}
        </span>
        <span className="text-xs font-semibold tabular-nums text-silver-400 line-through">
          {formatCurrency(min)}
        </span>
      </div>
    );
  }

  if (quantity > 1) {
    const unit = getUnitPrice(product, quantity, wholesaleConfig);
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-lg md:text-xl font-display font-bold text-navy-950 tabular-nums">
          {formatCurrency(unit.unitPrice)}
          <span className="text-xs font-medium text-steel-600"> / unit</span>
        </span>
        {unit.isBulkApplied ? (
          <span className="text-[11px] font-bold text-success tabular-nums">
            {unit.tier.label} (-{unit.effectiveDiscountPercent}%)
          </span>
        ) : compareAt != null ? (
          <span className="text-xs font-semibold tabular-nums text-silver-400 line-through">
            {formatCurrency(compareAt)}
          </span>
        ) : null}
      </div>
    );
  }

  const primary = isRange ? `${formatCurrency(min)} – ${formatCurrency(max)}` : formatCurrency(min);

  if (compareAt != null) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-lg md:text-xl font-display font-bold text-navy-950 tabular-nums">{primary}</span>
        <span className="text-xs font-semibold tabular-nums text-silver-400 line-through">
          {formatCurrency(compareAt)}
        </span>
      </div>
    );
  }

  return <span className="text-lg md:text-xl font-display font-bold text-navy-950 tabular-nums">{primary}</span>;
}
