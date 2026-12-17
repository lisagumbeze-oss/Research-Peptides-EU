import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Layers, Snowflake } from 'lucide-react';
import { ACTIVE_SEASONAL_CAMPAIGN, isCampaignLive } from '../../shared/seasonalPromo';
import { LocaleLink } from '../i18n/LocaleLink';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd, itemListJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';
import { supabase } from '../supabase';
import { sortProducts, type CatalogSortKey } from '../lib/productSort';
import { catalogPriceSliderMax, productEffectiveMaxPrice } from '../lib/catalogPriceSlider';
import { SHOP_PAGE_SIZE, SHOP_PRODUCT_COLUMNS } from '../lib/shopCatalogQuery';
import { Container } from '../design-system';
import { CatalogPageHeader } from '../components/catalog/CatalogPageHeader';
import { CatalogTrustBar } from '../components/catalog/CatalogTrustBar';
import {
  CatalogFilters,
  CatalogActiveChips,
  type CatalogFiltersProps,
} from '../components/catalog/CatalogFilters';
import { CatalogSortSelect } from '../components/catalog/CatalogSortSelect';
import { CatalogEmptyState } from '../components/catalog/CatalogEmptyState';
import { ProductGrid } from '../components/catalog/ProductGrid';
import { CatalogPagination } from '../components/catalog/CatalogPagination';
import { useProductCatalogActions } from '../hooks/useProductCatalogActions';
import type { CategoryOption } from '../components/catalog/types';
import type { CatalogProduct } from '../components/products/ProductCard';
import { peekCatalog, rememberCatalog } from '../lib/catalogCache';
import { useWholesaleStore } from '../store/useWholesaleStore';
import { isProductWholesaleEligible } from '../../shared/wholesalePricing';
import { cn } from '../lib/utils';
import { trackWholesaleEvent } from '../lib/analytics';

export default function Shop() {
  const { t, i18n } = useTranslation('shop');
  const locale = i18n.language as LocaleCode;
  const [searchParams, setSearchParams] = useSearchParams();
  const cached = peekCatalog();
  const readyCatalog = cached?.complete ? cached : null;
  const [allProducts, setAllProducts] = useState<CatalogProduct[]>(readyCatalog?.products ?? []);
  const [categories, setCategories] = useState<CategoryOption[]>(readyCatalog?.categories ?? cached?.categories ?? []);
  const [loading, setLoading] = useState(!readyCatalog);
  const [selectedCategorySlugs, setSelectedCategorySlugs] = useState<string[]>([]);
  const [priceRange, setPriceRange] = useState(() =>
    readyCatalog ? catalogPriceSliderMax(readyCatalog.products) : 500,
  );
  const [sortBy, setSortBy] = useState<CatalogSortKey>('featured');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [wholesaleOnly, setWholesaleOnly] = useState(() => searchParams.get('wholesale') === '1');
  const wholesaleConfig = useWholesaleStore((s) => s.config);

  const { isInWishlist, handleToggleWishlist, handleAddToCart } = useProductCatalogActions();

  useEffect(() => {
    void (async () => {
      try {
        const [prodResult, catResult] = await Promise.all([
          supabase.from('products').select(SHOP_PRODUCT_COLUMNS).order('created_at', { ascending: false }),
          supabase.from('categories').select('name, slug').order('name'),
        ]);
        if (!prodResult.error && prodResult.data) {
          const products = prodResult.data as CatalogProduct[];
          setAllProducts(products);
          setPriceRange(catalogPriceSliderMax(products));
          rememberCatalog({
            products,
            categories: (catResult.data as CategoryOption[] | null) ?? cached?.categories ?? [],
          });
        }

        if (!catResult.error && catResult.data) {
          setCategories(catResult.data as CategoryOption[]);
        }
      } catch (error) {
        console.error('Error fetching shop data:', error);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const priceSliderMax = useMemo(() => catalogPriceSliderMax(allProducts), [allProducts]);
  const priceSliderStep = priceSliderMax > 2000 ? 50 : 10;

  const shopSeo = useMemo(() => {
    if (allProducts.length === 0) return null;
    return {
      title: undefined,
      description: t('header.description'),
      canonicalPath: '/shop',
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'Shop', path: '/shop' },
          ],
          locale,
        ),
        itemListJsonLd(allProducts, locale),
      ],
    };
  }, [allProducts, locale, t]);

  usePageSeo(shopSeo);

  const filteredProducts = useMemo(() => {
    let result = [...allProducts];
    if (wholesaleOnly) {
      result = result.filter((p) => isProductWholesaleEligible(p, wholesaleConfig));
    }
    if (selectedCategorySlugs.length > 0) {
      result = result.filter(
        (p) =>
          p.categories &&
          p.categories.some((c: string) => selectedCategorySlugs.includes(c)),
      );
    }
    result = result.filter((p) => productEffectiveMaxPrice(p) <= priceRange);
    return sortProducts(result, sortBy);
  }, [allProducts, wholesaleOnly, wholesaleConfig, selectedCategorySlugs, priceRange, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / SHOP_PAGE_SIZE));
  const rawPage = parseInt(searchParams.get('page') ?? '1', 10);
  const currentPage = Number.isFinite(rawPage) ? Math.min(Math.max(1, rawPage), totalPages) : 1;

  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * SHOP_PAGE_SIZE;
    return filteredProducts.slice(start, start + SHOP_PAGE_SIZE);
  }, [filteredProducts, currentPage]);

  const resultsFrom = filteredProducts.length === 0 ? 0 : (currentPage - 1) * SHOP_PAGE_SIZE + 1;
  const resultsTo = Math.min(currentPage * SHOP_PAGE_SIZE, filteredProducts.length);

  const setPage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    if (page <= 1) next.delete('page');
    else next.set('page', String(page));
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetPage = () => {
    setSearchParams(
      (prev) => {
        if (!prev.has('page')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (rawPage !== currentPage) {
      const next = new URLSearchParams(searchParams);
      if (currentPage <= 1) next.delete('page');
      else next.set('page', String(currentPage));
      setSearchParams(next, { replace: true });
    }
  }, [rawPage, currentPage, searchParams, setSearchParams]);

  const toggleCategory = (slug: string) => {
    resetPage();
    setSelectedCategorySlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const clearFilters = () => {
    resetPage();
    setSelectedCategorySlugs([]);
    setWholesaleOnly(false);
    setPriceRange(priceSliderMax);
    setSortBy('newest');
  };

  const handlePriceChange = (value: number) => {
    resetPage();
    setPriceRange(value);
  };

  const handleSortChange = (value: CatalogSortKey) => {
    resetPage();
    setSortBy(value);
  };

  const filterProps: CatalogFiltersProps = {
    categories,
    selectedCategorySlugs,
    onToggleCategory: toggleCategory,
    priceRange,
    priceSliderMax,
    priceSliderStep,
    onPriceChange: handlePriceChange,
    onClear: clearFilters,
    showMobile: showMobileFilters,
    onCloseMobile: () => setShowMobileFilters(false),
    onOpenMobile: () => setShowMobileFilters(true),
  };

  return (
    <div className="min-h-screen bg-mist-50">
      <CatalogPageHeader
        eyebrow={t('header.eyebrow')}
        title={
          <>
            {t('header.title')}{' '}
            <span className="text-brand-400">{t('header.titleHighlight')}</span>
          </>
        }
        description={t('header.description')}
      />
      <CatalogTrustBar />

      <Container className="py-10 md:py-12">
        {isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN) ? (
          <div className="mb-4 rounded-2xl border border-brand-500/30 bg-navy-950 text-white px-4 py-3 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-card">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0">
                <Snowflake className="h-4 w-4" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-bold text-white">
                  {ACTIVE_SEASONAL_CAMPAIGN.name}: Save 10% at €150+ · 15% at €300+
                </p>
                <p className="text-xs text-brand-200">
                  Free EU &amp; UK shipping from €{ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur} through Dec 31 · Code{' '}
                  <code className="font-mono font-bold text-white">{ACTIVE_SEASONAL_CAMPAIGN.code}</code>
                </p>
              </div>
            </div>
            <LocaleLink
              to="/deals"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 text-xs font-bold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              Winter Deals
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </LocaleLink>
          </div>
        ) : null}
        {wholesaleConfig.enabled ? (
          <div className="mb-6 rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-50 via-white to-mist-50 px-4 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-card">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0">
                <Layers className="h-4 w-4" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-bold text-navy-950">
                  Buying in bulk? Save up to{' '}
                  {Math.max(...wholesaleConfig.defaultTiers.map((t) => t.discountPercent))}% on{' '}
                  {wholesaleConfig.globalMoq}+ units
                </p>
                <p className="text-xs text-steel-600">
                  Public tiered pricing across our EU research catalog or use the bulk order builder.
                </p>
              </div>
            </div>
            <LocaleLink
              to="/wholesale"
              onClick={() => trackWholesaleEvent('wholesale_nav_click', { source: 'shop_banner' })}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 hover:text-brand-800 whitespace-nowrap min-h-[44px]"
            >
              See wholesale pricing
              <ArrowRight className="h-4 w-4" aria-hidden />
            </LocaleLink>
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <p className="text-sm text-steel-600">
            {t('results', {
              from: resultsFrom,
              to: resultsTo,
              count: filteredProducts.length,
              total: allProducts.length,
            })}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {wholesaleConfig.enabled ? (
              <button
                type="button"
                onClick={() => {
                  resetPage();
                  setWholesaleOnly((v) => !v);
                }}
                aria-pressed={wholesaleOnly}
                className={cn(
                  'inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border text-sm font-semibold transition-colors',
                  wholesaleOnly
                    ? 'border-brand-500 bg-brand-500 text-white shadow-card'
                    : 'border-brand-100 bg-white text-navy-950 hover:border-brand-300',
                )}
              >
                <Layers className="h-4 w-4" aria-hidden />
                Wholesale / Bulk
              </button>
            ) : null}
            <CatalogFilters {...filterProps} mode="trigger" />
            <CatalogSortSelect value={sortBy} onChange={(v) => handleSortChange(v as CatalogSortKey)} />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          <CatalogFilters {...filterProps} mode="sidebar" />

          <div className="lg:col-span-3">
            <CatalogActiveChips {...filterProps} />

            {!loading && filteredProducts.length === 0 ? (
              <CatalogEmptyState
                title={t('empty.title')}
                description={t('empty.description')}
                onClear={clearFilters}
                clearLabel={t('filters.clearAll')}
              />
            ) : (
              <>
                <ProductGrid
                  products={paginatedProducts}
                  loading={loading}
                  skeletonCount={SHOP_PAGE_SIZE}
                  showDescription
                  showQuickQty
                  wholesaleMode={wholesaleOnly}
                  inWishlist={isInWishlist}
                  onToggleWishlist={handleToggleWishlist}
                  onAddToCart={handleAddToCart}
                />
                <CatalogPagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setPage}
                />
              </>
            )}
          </div>
        </div>
      </Container>

      <CatalogFilters {...filterProps} mode="drawer" />
    </div>
  );
}
