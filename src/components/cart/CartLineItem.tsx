import { LocaleLink } from '../../i18n/LocaleLink';
import { AlertTriangle, Layers, Minus, Plus, Trash2 } from 'lucide-react';
import { ProductImagePlaceholder } from '../products/ProductImagePlaceholder';
import { formatCurrency } from '../../lib/utils';
import { productPath } from '../../lib/productUrl';
import { cn } from '../../lib/utils';
import type { PricedCartLine } from '../../../shared/wholesalePricing';

export type CartLineItemData = {
  productId: string;
  title: string;
  slug?: string | null;
  price: number;
  quantity: number;
  imageUrl?: string;
  specification?: string;
};

type CartLineItemProps = {
  item: CartLineItemData;
  pricing?: PricedCartLine;
  compact?: boolean;
  onUpdateQuantity: (qty: number) => void;
  onRemove: () => void;
};

export function CartLineItem({
  item,
  pricing,
  compact = false,
  onUpdateQuantity,
  onRemove,
}: CartLineItemProps) {
  const effectiveUnitPrice = pricing?.unitPrice ?? item.price;
  const retailUnitPrice = pricing?.retailUnitPrice ?? item.price;
  const lineTotal = pricing?.lineTotal ?? effectiveUnitPrice * item.quantity;
  const lineSavings = pricing?.lineSavings ?? 0;
  const isBulk = Boolean(pricing?.isBulkApplied);
  const nextTier = pricing?.nextTier ?? null;
  const exceedsStock = Boolean(
    pricing?.availableStock != null &&
      pricing.availableStock > 0 &&
      pricing.exceedsStock,
  );

  return (
    <div
      className={cn(
        'flex gap-4 bg-white/90 backdrop-blur-sm border border-brand-100/80 rounded-2xl transition-shadow hover:shadow-elevated',
        compact ? 'p-3' : 'p-4 md:p-5',
      )}
    >
      <div
        className={cn(
          'shrink-0 rounded-xl overflow-hidden bg-mist-50 border border-brand-50',
          compact ? 'w-16 h-16' : 'w-20 h-20 md:w-24 md:h-24',
        )}
      >
        {item.imageUrl ? (
          <img src={item.imageUrl} alt="" className="w-full h-full object-cover" />
        ) : (
          <ProductImagePlaceholder
            productId={item.productId}
            title={item.title}
            className="h-full w-full min-h-0"
            compact
          />
        )}
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        <LocaleLink
          to={productPath({ slug: item.slug, title: item.title })}
          className={cn(
            'font-display font-bold text-navy-950 hover:text-brand-600 transition-colors line-clamp-2',
            compact ? 'text-sm' : 'text-base',
          )}
        >
          {item.title}
        </LocaleLink>
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          {item.specification ? (
            <span className="inline-block text-[10px] font-semibold uppercase tracking-wide text-steel-600 bg-mist-50 px-2 py-0.5 rounded-md w-fit">
              {item.specification}
            </span>
          ) : null}
          {isBulk && pricing ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-success bg-success/10 px-2 py-0.5 rounded-md">
              <Layers className="h-3 w-3" aria-hidden />
              {pricing.tierLabel} (−{pricing.discountPercent}%)
            </span>
          ) : null}
        </div>

        <div className="flex items-baseline gap-2 mt-1">
          <p className="text-brand-600 font-semibold text-sm tabular-nums">
            {formatCurrency(effectiveUnitPrice)}
          </p>
          {isBulk && retailUnitPrice > effectiveUnitPrice ? (
            <span className="text-xs text-silver-400 line-through tabular-nums">
              {formatCurrency(retailUnitPrice)}
            </span>
          ) : null}
          {lineSavings > 0 ? (
            <span className="text-[11px] font-bold text-success tabular-nums">
              Save {formatCurrency(lineSavings)}
            </span>
          ) : null}
        </div>

        {nextTier ? (
          <p className="text-[11px] font-semibold text-brand-700 mt-1">
            Add{' '}
            <button
              type="button"
              onClick={() => onUpdateQuantity(item.quantity + nextTier.unitsNeeded)}
              className="underline font-bold hover:text-brand-800"
            >
              {nextTier.unitsNeeded} more
            </button>{' '}
            to reach {nextTier.nextTier.label} (−{nextTier.potentialSavingsPercent}%)
          </p>
        ) : null}

        {exceedsStock && pricing?.availableStock != null ? (
          <p className="text-[11px] font-semibold text-amber-700 mt-1 flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
            Only {pricing.availableStock} in stock
          </p>
        ) : null}

        <div className="flex items-center justify-between mt-auto pt-3 gap-2">
          <div className="flex items-center border border-brand-100 rounded-xl overflow-hidden bg-mist-50">
            <button
              type="button"
              onClick={() => onUpdateQuantity(Math.max(1, item.quantity - 1))}
              className="min-w-[36px] min-h-[36px] p-2 text-steel-600 hover:bg-brand-50 transition-colors motion-safe:active:scale-95 flex items-center justify-center"
              aria-label={`Decrease quantity of ${item.title}`}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="px-3 text-sm font-bold text-navy-950 tabular-nums min-w-[2rem] text-center">
              {item.quantity}
            </span>
            <button
              type="button"
              onClick={() => onUpdateQuantity(item.quantity + 1)}
              className="min-w-[36px] min-h-[36px] p-2 text-steel-600 hover:bg-brand-50 transition-colors motion-safe:active:scale-95 flex items-center justify-center"
              aria-label={`Increase quantity of ${item.title}`}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={onRemove}
            className="text-error hover:bg-red-50 text-xs font-semibold flex items-center gap-1 px-2 py-1 rounded-lg transition-colors min-h-[36px]"
            aria-label={`Remove ${item.title}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {!compact && 'Remove'}
          </button>
        </div>
      </div>

      {!compact && (
        <div className="hidden sm:block text-lg font-display font-bold text-navy-950 tabular-nums shrink-0">
          {formatCurrency(lineTotal)}
        </div>
      )}
    </div>
  );
}
