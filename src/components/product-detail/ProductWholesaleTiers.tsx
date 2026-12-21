import { ArrowRight, Layers } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { ProductBadge } from '../products/ProductBadge';
import { cn, formatCurrency } from '../../lib/utils';
import type {
  LineTotalResult,
  NextTierResult,
  ResolvedTier,
} from '../../../shared/wholesalePricing';

type ProductWholesaleTiersProps = {
  quantity: number;
  onQuantityChange: (qty: number) => void;
  tiers: ResolvedTier[];
  linePricing: LineTotalResult | null;
  nextTier: NextTierResult;
  basePrice: number;
};

export function ProductWholesaleTiers({
  quantity,
  onQuantityChange,
  tiers,
  linePricing,
  nextTier,
  basePrice,
}: ProductWholesaleTiersProps) {
  if (!tiers.length) return null;

  const activeLineTotal = linePricing?.lineTotal ?? basePrice * quantity;
  const activeLineSavings = linePricing?.lineSavings ?? 0;

  const formatTierRange = (tier: ResolvedTier) =>
    tier.maxQty == null ? `${tier.minQty}+` : `${tier.minQty}–${tier.maxQty}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ProductBadge type="verified" size="sm" />
          <span className="text-caption text-brand-700 font-bold flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5" aria-hidden />
            Wholesale quantity tiers
          </span>
        </div>
        <LocaleLink
          to="/wholesale#wholesale-inquiry"
          className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline inline-flex items-center gap-1"
        >
          500+ units quote
          <ArrowRight className="h-3 w-3" aria-hidden />
        </LocaleLink>
      </div>

      {/* Mobile stacked tier cards (no horizontal scroll) */}
      <div className="grid grid-cols-2 gap-2 sm:hidden">
        {tiers.map((tier) => {
          const isSelected = linePricing?.tier.id === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => onQuantityChange(tier.minQty)}
              className={cn(
                'min-h-[44px] p-3 rounded-2xl border-2 text-left transition-colors motion-safe:active:scale-[0.98]',
                isSelected
                  ? 'border-brand-500 bg-brand-50 shadow-card'
                  : 'border-brand-100 bg-white hover:border-brand-200',
              )}
              aria-pressed={isSelected}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wide text-brand-600">
                  {tier.label}
                </span>
                {tier.effectiveDiscountPercent > 0 ? (
                  <span className="text-[10px] font-bold text-success">
                    -{tier.effectiveDiscountPercent}%
                  </span>
                ) : null}
              </div>
              <span className="text-xs text-steel-600 block">{formatTierRange(tier)} units</span>
              <span className="text-sm font-bold text-navy-950 tabular-nums">
                {formatCurrency(tier.unitPrice)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Desktop/Tablet accessible tier table */}
      <div className="hidden sm:block overflow-hidden rounded-2xl border border-brand-100 bg-white shadow-card">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-mist-50 border-b border-brand-100 text-[11px] font-bold uppercase tracking-wider text-steel-600">
              <th scope="col" className="px-4 py-2.5">Tier</th>
              <th scope="col" className="px-4 py-2.5">Quantity</th>
              <th scope="col" className="px-4 py-2.5">Unit Price</th>
              <th scope="col" className="px-4 py-2.5 text-right">Savings</th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier) => {
              const isSelected = linePricing?.tier.id === tier.id;
              return (
                <tr
                  key={tier.id}
                  onClick={() => onQuantityChange(tier.minQty)}
                  className={cn(
                    'cursor-pointer border-b last:border-b-0 border-brand-50 transition-colors',
                    isSelected
                      ? 'bg-brand-50/90 font-semibold text-navy-950'
                      : 'hover:bg-mist-50 text-steel-600',
                  )}
                >
                  <td className="px-4 py-2.5">
                    <span
                      className={cn(
                        'text-xs font-bold uppercase tracking-wide',
                        isSelected ? 'text-brand-700' : 'text-navy-950',
                      )}
                    >
                      {tier.label}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{formatTierRange(tier)} units</td>
                  <td className="px-4 py-2.5 font-bold text-navy-950 tabular-nums">
                    {formatCurrency(tier.unitPrice)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {tier.effectiveDiscountPercent > 0 ? (
                      <span className="inline-flex items-center rounded-full bg-success/15 text-success px-2 py-0.5 text-xs font-bold">
                        Save {tier.effectiveDiscountPercent}%
                      </span>
                    ) : (
                      <span className="text-xs text-silver-400">Standard</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Live total, savings & next-tier nudge */}
      <div
        className="rounded-2xl border border-brand-100 bg-mist-50 p-3.5 space-y-1.5"
        aria-live="polite"
      >
        <div className="flex items-center justify-between text-sm">
          <span className="text-steel-600 font-medium">
            Live total ({quantity} {quantity === 1 ? 'unit' : 'units'})
          </span>
          <span className="font-display font-bold text-navy-950 text-base tabular-nums">
            {formatCurrency(activeLineTotal)}
          </span>
        </div>
        {activeLineSavings > 0 ? (
          <p className="text-xs font-bold text-success tabular-nums">
            You save {formatCurrency(activeLineSavings)} with {linePricing?.tier.label} pricing
          </p>
        ) : null}
        {nextTier ? (
          <p className="text-xs font-semibold text-brand-700">
            Add{' '}
            <button
              type="button"
              onClick={() => onQuantityChange(nextTier.nextTier.minQty)}
              className="underline font-bold hover:text-brand-800"
            >
              {nextTier.unitsNeeded} more
            </button>{' '}
            to unlock {nextTier.potentialSavingsPercent}% off ({formatCurrency(nextTier.potentialUnitPrice)}/unit)
          </p>
        ) : null}
      </div>
    </div>
  );
}
