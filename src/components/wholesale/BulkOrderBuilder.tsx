import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Layers,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { Button, GlassPanel } from '../../design-system';
import { cn, formatCurrency } from '../../lib/utils';
import { productPath } from '../../lib/productUrl';
import { localizedCategoryName } from '../../lib/localizedCategory';
import { localizedProductTitle } from '../../lib/localizedProduct';
import type { LocaleCode } from '../../i18n/locales';
import type { CatalogProduct } from '../products/ProductCard';
import type { CategoryOption } from '../catalog/types';
import { useCartStore } from '../../store/useCartStore';
import { useToastStore } from '../../store/useToastStore';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import {
  fromCents,
  getLineTotal,
  isProductWholesaleEligible,
  resolveProductVariantPricing,
} from '../../../shared/wholesalePricing';
import { trackWholesaleEvent } from '../../lib/analytics';

type BulkRowSelection = {
  quantity: number;
  specification?: string;
};

type BulkOrderBuilderProps = {
  products: CatalogProduct[];
  categories: CategoryOption[];
  loading: boolean;
  locale: LocaleCode;
};

function variantOptionsForProduct(product: CatalogProduct) {
  if (!Array.isArray(product.variants) || product.variants.length === 0) return [];
  return product.variants.map((v: any, idx: number) => {
    const label =
      v?.attributes?.attribute_pa_peptides ||
      v?.display_name ||
      `Variant ${idx + 1}`;
    return {
      label: String(label),
      price: Number(v?.display_price ?? product.price ?? 0),
    };
  });
}

export default function BulkOrderBuilder({
  products,
  categories,
  loading,
  locale,
}: BulkOrderBuilderProps) {
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const addItem = useCartStore((s) => s.addItem);
  const addToast = useToastStore((s) => s.addToast);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selections, setSelections] = useState<Record<string, BulkRowSelection>>({});
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvInput, setCsvInput] = useState('');
  const [csvNotice, setCsvNotice] = useState<string | null>(null);

  const eligibleProducts = useMemo(
    () => products.filter((p) => isProductWholesaleEligible(p, wholesaleConfig)),
    [products, wholesaleConfig],
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return eligibleProducts.filter((p) => {
      if (
        selectedCategory !== 'all' &&
        !(p.categories ?? []).some((c) => String(c).toLowerCase() === selectedCategory.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const title = localizedProductTitle(p, locale).toLowerCase();
      const slug = String(p.slug || '').toLowerCase();
      return title.includes(q) || slug.includes(q);
    });
  }, [eligibleProducts, selectedCategory, query, locale]);

  const setProductQuantity = (productId: string, rawQty: number, defaultSpec?: string) => {
    const qty = Math.max(0, Math.floor(Number.isFinite(rawQty) ? rawQty : 0));
    setSelections((prev) => {
      const existing = prev[productId];
      if (qty === 0) {
        if (!existing) return prev;
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return {
        ...prev,
        [productId]: {
          quantity: qty,
          specification: existing?.specification ?? defaultSpec,
        },
      };
    });
  };

  const setProductSpec = (productId: string, spec: string) => {
    setSelections((prev) => {
      const existing = prev[productId] ?? { quantity: 0 };
      return {
        ...prev,
        [productId]: { ...existing, specification: spec },
      };
    });
  };

  const activeRows = useMemo(() => {
    const out: Array<{
      product: CatalogProduct;
      selection: BulkRowSelection;
      pricing: ReturnType<typeof getLineTotal>;
    }> = [];

    for (const p of eligibleProducts) {
      const sel = selections[p.id];
      if (!sel || sel.quantity <= 0) continue;
      const spec = sel.specification ?? variantOptionsForProduct(p)[0]?.label;
      const variantPricing = resolveProductVariantPricing(p, spec);
      const pricing = getLineTotal(p, sel.quantity, wholesaleConfig, {
        unitPrice: variantPricing.unitPrice,
        compareAtPrice: variantPricing.compareAtPrice,
      });
      out.push({ product: p, selection: { ...sel, specification: spec }, pricing });
    }
    return out;
  }, [eligibleProducts, selections, wholesaleConfig]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let totalCents = 0;
    let retailCents = 0;
    let hasStockWarning = false;

    for (const row of activeRows) {
      totalUnits += row.selection.quantity;
      totalCents += row.pricing.lineTotalCents;
      retailCents += row.pricing.lineRetailTotalCents;
      if (
        row.pricing.availableStock != null &&
        row.pricing.availableStock > 0 &&
        row.pricing.exceedsStock
      ) {
        hasStockWarning = true;
      }
    }

    return {
      lineCount: activeRows.length,
      totalUnits,
      subtotal: fromCents(totalCents),
      retailTotal: fromCents(retailCents),
      savings: fromCents(Math.max(0, retailCents - totalCents)),
      hasStockWarning,
    };
  }, [activeRows]);

  const handleApplyCsv = () => {
    const lines = csvInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setCsvNotice('Paste lines formatted as "slug-or-name, quantity" (one per line).');
      return;
    }

    let matchedCount = 0;
    const nextSelections = { ...selections };

    for (const line of lines) {
      const parts = line.split(/[,\t;]+/).map((s) => s.trim());
      if (parts.length < 2) continue;
      const identifier = parts[0].toLowerCase();
      const qty = Math.max(0, Math.floor(Number(parts[1]) || 0));
      if (!identifier || qty <= 0) continue;

      const found = eligibleProducts.find(
        (p) =>
          String(p.slug || '').toLowerCase() === identifier ||
          p.title.toLowerCase() === identifier ||
          p.title.toLowerCase().includes(identifier),
      );
      if (found) {
        matchedCount += 1;
        const firstSpec = variantOptionsForProduct(found)[0]?.label;
        nextSelections[found.id] = {
          quantity: qty,
          specification: nextSelections[found.id]?.specification ?? firstSpec,
        };
      }
    }

    setSelections(nextSelections);
    setCsvNotice(
      matchedCount > 0
        ? `Added quantities for ${matchedCount} matching compound${matchedCount === 1 ? '' : 's'}.`
        : 'No matching compounds found. Try exact product slugs (e.g. bpc-157, 25).',
    );
  };

  const handleAddAllToCart = () => {
    if (activeRows.length === 0) {
      addToast('Enter quantities for at least one compound first.', 'info');
      return;
    }
    if (summary.hasStockWarning) {
      addToast('One or more quantities exceed available stock. Adjust quantities or request a custom quote below.', 'error');
      return;
    }

    for (const row of activeRows) {
      addItem({
        productId: row.product.id,
        title: row.product.title,
        slug: row.product.slug ?? null,
        price: row.pricing.unitPrice,
        retailPrice: row.pricing.baseUnitPrice,
        quantity: row.selection.quantity,
        imageUrl: row.product.images?.[0] || '',
        specification: row.selection.specification,
        categories: row.product.categories ?? null,
        compare_at_price: row.product.compare_at_price ?? null,
        inventory: row.product.inventory ?? null,
        variants: row.product.variants as any,
      });

      if (row.pricing.isBulkApplied) {
        trackWholesaleEvent('bulk_tier_reached', {
          product_id: row.product.id,
          tier: row.pricing.tier.label,
          discount_percent: row.pricing.effectiveDiscountPercent,
          quantity: row.selection.quantity,
        });
      }
    }

    trackWholesaleEvent('bulk_add_to_cart', {
      line_count: summary.lineCount,
      total_units: summary.totalUnits,
      subtotal: summary.subtotal,
      savings: summary.savings,
      source: 'wholesale_builder',
    });

    addToast(
      `Added ${summary.totalUnits} units across ${summary.lineCount} product${summary.lineCount === 1 ? '' : 's'} to cart.`,
      'success',
    );
  };

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between bg-white p-4 rounded-2xl border border-brand-100 shadow-card">
        <div className="flex flex-1 flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-silver-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
            <label htmlFor="bulk-builder-search" className="sr-only">
              Search catalog compounds
            </label>
            <input
              id="bulk-builder-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter compounds by name or slug…"
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
            />
          </div>

          <div className="sm:w-56">
            <label htmlFor="bulk-builder-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="bulk-builder-category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-brand-100 bg-mist-50 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-brand-400"
            >
              <option value="all">All categories ({eligibleProducts.length})</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {localizedCategoryName(cat, locale)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setShowCsvModal((s) => !s);
              setCsvNotice(null);
            }}
            className="min-h-[44px] gap-1.5"
          >
            <ClipboardPaste className="h-4 w-4" aria-hidden />
            Paste SKU / CSV
          </Button>
          {activeRows.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelections({})}
              className="min-h-[44px] text-steel-600 hover:text-error hover:bg-red-50 gap-1.5"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Clear ({summary.totalUnits})
            </Button>
          ) : null}
        </div>
      </div>

      {showCsvModal ? (
        <GlassPanel variant="light" padding="md" className="border-brand-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="bulk-csv-paste" className="text-sm font-bold text-navy-950">
              Quick-add via SKU / Slug &amp; Quantity (one per line)
            </label>
            <button
              type="button"
              onClick={() => setShowCsvModal(false)}
              className="text-xs font-semibold text-steel-600 hover:text-navy-950"
            >
              Close
            </button>
          </div>
          <textarea
            id="bulk-csv-paste"
            rows={4}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            placeholder={'bpc-157, 25\ntirzepatide, 50\nbacteriostatic-water, 100'}
            className="w-full p-3 rounded-xl border border-brand-100 bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-400"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" size="sm" onClick={handleApplyCsv} className="min-h-[44px]">
              Apply list to builder
            </Button>
            {csvNotice ? (
              <p className="text-xs font-semibold text-brand-700" role="status">
                {csvNotice}
              </p>
            ) : null}
          </div>
        </GlassPanel>
      ) : null}

      {/* Main layout: table/cards + sticky summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 min-w-0">
          {loading ? (
            <div className="space-y-3">
              {[...Array(6)].map((_, idx) => (
                <div key={idx} className="h-20 rounded-2xl bg-white border border-brand-100 animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white border border-brand-100 p-10 text-center">
              <p className="font-display font-bold text-navy-950 mb-1">No matching compounds</p>
              <p className="text-sm text-steel-600">Try clearing your search or selecting another category.</p>
            </div>
          ) : (
            <>
              {/* Desktop table (md+) */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-brand-100 bg-white shadow-card">
                <table className="w-full table-fixed text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-mist-50 border-b border-brand-100 text-[11px] font-bold uppercase tracking-wider text-steel-600">
                      <th scope="col" className="w-[36%] px-3.5 py-3">Compound</th>
                      <th scope="col" className="w-[20%] px-2.5 py-3">Quantity</th>
                      <th scope="col" className="w-[14%] px-2.5 py-3">Unit Price</th>
                      <th scope="col" className="w-[15%] px-2.5 py-3">Tier</th>
                      <th scope="col" className="w-[15%] px-3.5 py-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((product) => {
                      const variants = variantOptionsForProduct(product);
                      const sel = selections[product.id];
                      const qty = sel?.quantity ?? 0;
                      const activeSpec = sel?.specification ?? variants[0]?.label;
                      const variantPricing = resolveProductVariantPricing(product, activeSpec);
                      const previewPricing = getLineTotal(
                        product,
                        Math.max(1, qty),
                        wholesaleConfig,
                        {
                          unitPrice: variantPricing.unitPrice,
                          compareAtPrice: variantPricing.compareAtPrice,
                        },
                      );
                      const exceedsStock =
                        qty > 0 &&
                        previewPricing.availableStock != null &&
                        previewPricing.availableStock > 0 &&
                        previewPricing.exceedsStock;

                      return (
                        <tr
                          key={product.id}
                          className={cn(
                            'border-b last:border-b-0 border-brand-50 transition-colors',
                            qty > 0 ? 'bg-brand-50/40' : 'hover:bg-mist-50/60',
                          )}
                        >
                          <td className="px-3.5 py-3.5 align-top">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {product.images?.[0] ? (
                                <img
                                  src={product.images[0]}
                                  alt=""
                                  width={40}
                                  height={40}
                                  loading="lazy"
                                  className="h-10 w-10 rounded-xl object-contain bg-mist-50 border border-brand-50 p-1 shrink-0"
                                />
                              ) : (
                                <div className="h-10 w-10 rounded-xl bg-mist-50 border border-brand-50 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <LocaleLink
                                  to={productPath(product)}
                                  className="font-display font-bold text-navy-950 hover:text-brand-600 line-clamp-2 text-xs leading-snug"
                                >
                                  {localizedProductTitle(product, locale)}
                                </LocaleLink>
                                {variants.length > 0 ? (
                                  <select
                                    aria-label={`Specification for ${product.title}`}
                                    value={activeSpec}
                                    onChange={(e) => setProductSpec(product.id, e.target.value)}
                                    className="mt-1.5 w-full max-w-full truncate px-2 py-1 rounded-lg border border-brand-100 bg-white text-xs text-steel-600"
                                  >
                                    {variants.map((v) => (
                                      <option key={v.label} value={v.label}>
                                        {v.label} ({formatCurrency(v.price)})
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                                {exceedsStock ? (
                                  <p className="mt-1 text-[11px] font-semibold text-amber-700 flex items-center gap-1">
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                    Max stock: {previewPricing.availableStock}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-3.5 align-top">
                            <div className="inline-flex items-center rounded-xl border border-brand-100 bg-white overflow-hidden max-w-full">
                              <button
                                type="button"
                                onClick={() => setProductQuantity(product.id, qty - 1, activeSpec)}
                                className="min-w-[32px] min-h-[38px] flex items-center justify-center text-steel-600 hover:bg-brand-50"
                                aria-label={`Decrease quantity of ${product.title}`}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                value={qty}
                                onChange={(e) =>
                                  setProductQuantity(
                                    product.id,
                                    parseInt(e.target.value, 10) || 0,
                                    activeSpec,
                                  )
                                }
                                aria-label={`Quantity of ${product.title}`}
                                className="w-11 text-center text-xs font-bold text-navy-950 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setProductQuantity(
                                    product.id,
                                    qty === 0 ? wholesaleConfig.globalMoq : qty + 1,
                                    activeSpec,
                                  )
                                }
                                className="min-w-[32px] min-h-[38px] flex items-center justify-center text-steel-600 hover:bg-brand-50"
                                aria-label={`Increase quantity of ${product.title}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2.5 py-3.5 align-top tabular-nums">
                            <span className="font-bold text-navy-950">
                              {formatCurrency(previewPricing.unitPrice)}
                            </span>
                            {qty > 0 && previewPricing.isBulkApplied ? (
                              <span className="block text-[11px] text-silver-400 line-through">
                                {formatCurrency(previewPricing.regularUnitPrice)}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2.5 py-3.5 align-top">
                            {qty > 0 && previewPricing.isBulkApplied ? (
                              <span className="inline-flex items-center rounded-full bg-success/15 text-success px-2 py-0.5 text-[11px] font-bold whitespace-nowrap">
                                {previewPricing.tier.label} (-{previewPricing.effectiveDiscountPercent}%)
                              </span>
                            ) : (
                              <span className="text-xs text-silver-400 whitespace-nowrap">
                                {qty > 0 ? 'Retail' : `MOQ ${wholesaleConfig.globalMoq}`}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3.5 align-top text-right tabular-nums font-bold text-navy-950 whitespace-nowrap">
                            {qty > 0 ? formatCurrency(previewPricing.lineTotal) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked cards (< md) */}
              <div className="space-y-3 md:hidden">
                {filteredProducts.map((product) => {
                  const variants = variantOptionsForProduct(product);
                  const sel = selections[product.id];
                  const qty = sel?.quantity ?? 0;
                  const activeSpec = sel?.specification ?? variants[0]?.label;
                  const variantPricing = resolveProductVariantPricing(product, activeSpec);
                  const previewPricing = getLineTotal(
                    product,
                    Math.max(1, qty),
                    wholesaleConfig,
                    {
                      unitPrice: variantPricing.unitPrice,
                      compareAtPrice: variantPricing.compareAtPrice,
                    },
                  );

                  return (
                    <div
                      key={product.id}
                      className={cn(
                        'rounded-2xl border p-4 bg-white space-y-3',
                        qty > 0 ? 'border-brand-500 bg-brand-50/30' : 'border-brand-100',
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <LocaleLink
                            to={productPath(product)}
                            className="font-display font-bold text-sm text-navy-950 hover:text-brand-600"
                          >
                            {localizedProductTitle(product, locale)}
                          </LocaleLink>
                          <p className="text-xs text-steel-600 mt-0.5 tabular-nums">
                            {formatCurrency(previewPricing.unitPrice)} / unit
                            {qty > 0 && previewPricing.isBulkApplied
                              ? ` · ${previewPricing.tier.label} (-${previewPricing.effectiveDiscountPercent}%)`
                              : ''}
                          </p>
                        </div>
                        {qty > 0 ? (
                          <span className="text-sm font-bold text-navy-950 tabular-nums shrink-0">
                            {formatCurrency(previewPricing.lineTotal)}
                          </span>
                        ) : null}
                      </div>

                      {variants.length > 0 ? (
                        <select
                          aria-label={`Specification for ${product.title}`}
                          value={activeSpec}
                          onChange={(e) => setProductSpec(product.id, e.target.value)}
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-brand-100 bg-mist-50 text-xs font-medium"
                        >
                          {variants.map((v) => (
                            <option key={v.label} value={v.label}>
                              {v.label} ({formatCurrency(v.price)})
                            </option>
                          ))}
                        </select>
                      ) : null}

                      <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex items-center rounded-xl border border-brand-100 bg-mist-50 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setProductQuantity(product.id, qty - 1, activeSpec)}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-steel-600"
                            aria-label={`Decrease quantity of ${product.title}`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            value={qty}
                            onChange={(e) =>
                              setProductQuantity(
                                product.id,
                                parseInt(e.target.value, 10) || 0,
                                activeSpec,
                              )
                            }
                            aria-label={`Quantity of ${product.title}`}
                            className="w-14 text-center font-bold text-sm text-navy-950 bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setProductQuantity(
                                product.id,
                                qty === 0 ? wholesaleConfig.globalMoq : qty + 1,
                                activeSpec,
                              )
                            }
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-steel-600"
                            aria-label={`Increase quantity of ${product.title}`}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex gap-1.5">
                          {[10, 50, 100].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setProductQuantity(product.id, preset, activeSpec)}
                              className={cn(
                                'min-h-[44px] px-2.5 rounded-xl border text-xs font-bold',
                                qty === preset
                                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                                  : 'border-brand-100 text-steel-600',
                              )}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Sticky order builder summary */}
        <aside className="xl:col-span-4 xl:sticky xl:top-24">
          <GlassPanel variant="light" padding="md" className="shadow-glow space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0">
                <Layers className="h-4 w-4" aria-hidden />
              </div>
              <div>
                <h3 className="font-display font-bold text-navy-950">Bulk Order Summary</h3>
                <p className="text-xs text-steel-600">Live tier pricing in EUR</p>
              </div>
            </div>

            <dl className="space-y-2.5 text-sm border-t border-b border-brand-100 py-4" aria-live="polite">
              <div className="flex justify-between text-steel-600">
                <dt>Selected lines</dt>
                <dd className="font-semibold text-navy-950 tabular-nums">{summary.lineCount}</dd>
              </div>
              <div className="flex justify-between text-steel-600">
                <dt>Total units</dt>
                <dd className="font-semibold text-navy-950 tabular-nums">{summary.totalUnits}</dd>
              </div>
              <div className="flex justify-between text-steel-600">
                <dt>Retail equivalent</dt>
                <dd className="tabular-nums">{formatCurrency(summary.retailTotal)}</dd>
              </div>
              {summary.savings > 0 ? (
                <div className="flex justify-between text-success font-bold">
                  <dt>Wholesale savings</dt>
                  <dd className="tabular-nums">−{formatCurrency(summary.savings)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between items-baseline pt-2 border-t border-brand-50">
                <dt className="font-display font-bold text-navy-950">Estimated subtotal</dt>
                <dd className="text-2xl font-display font-bold text-brand-600 tabular-nums">
                  {formatCurrency(summary.subtotal)}
                </dd>
              </div>
            </dl>

            {summary.hasStockWarning ? (
              <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                Some lines exceed available immediate stock. Reduce quantities or submit an inquiry below for custom batch allocation.
              </p>
            ) : null}

            <Button
              type="button"
              size="lg"
              fullWidth
              onClick={handleAddAllToCart}
              disabled={activeRows.length === 0 || summary.hasStockWarning}
              className="min-h-[48px] gap-2"
            >
              <ShoppingCart className="h-5 w-5" aria-hidden />
              Add all to cart ({summary.totalUnits})
            </Button>

            <div className="flex items-start gap-2 text-xs text-steel-600">
              <CheckCircle2 className="h-4 w-4 text-brand-600 shrink-0 mt-0.5" aria-hidden />
              <span>
                Uses your standard checkout with EU shipping, cryptocurrency (-10%), or bank transfer (€100+).
              </span>
            </div>
          </GlassPanel>
        </aside>
      </div>
    </div>
  );
}
