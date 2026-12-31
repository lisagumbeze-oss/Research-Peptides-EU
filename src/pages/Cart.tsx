import React from 'react';
import { useTranslation } from 'react-i18next';
import { LocaleLink } from '../i18n/LocaleLink';
import { useLocaleNavigate } from '../i18n/useLocaleNavigate';
import { ShoppingBag, Layers, ArrowRight, Sparkles } from 'lucide-react';
import { useCartStore } from '../store/useCartStore';
import { ACTIVE_SEASONAL_CAMPAIGN } from '../../shared/seasonalPromo';
import { MIN_ORDER_AMOUNT_EUR } from '../../shared/checkoutPricing';
import { useWholesaleStore } from '../store/useWholesaleStore';
import { CartPageSkeleton } from '../components/Skeleton';
import { Container, buttonClassName, Reveal } from '../design-system';
import { CatalogPageHeader } from '../components/catalog/CatalogPageHeader';
import { CartLineItem } from '../components/cart/CartLineItem';
import { OrderSummaryPanel } from '../components/cart/OrderSummaryPanel';
import { ContactChannelButtons } from '../components/contact/ContactChannelButtons';
import { staggerDelay } from '../design-system/motion';
import { usePageSeo } from '../seo/SeoProvider';
import { motion, useReducedMotion } from 'motion/react';

export default function Cart() {
  usePageSeo({ canonicalPath: '/cart', noindex: true });
  const { t } = useTranslation('checkout');
  const {
    items,
    removeItem,
    updateQuantity,
    getWholesaleSummary,
    getSeasonalEvaluation,
    getPromoDiscountAmount,
    promoCode,
    discount,
    applyPromoCode,
    clearPromoCode,
    getTotal,
    hasHydrated,
  } = useCartStore();
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const summary = getWholesaleSummary(wholesaleConfig);
  const seasonalEval = getSeasonalEvaluation(wholesaleConfig);
  const promoAmount = getPromoDiscountAmount(wholesaleConfig);
  const promoNotice =
    seasonalEval.promoBlockedByBulk
      ? 'Promo codes cannot be stacked with wholesale tier discounts.'
      : seasonalEval.live && seasonalEval.excludedSale > 0
        ? `Already-discounted items (€${seasonalEval.excludedSale.toFixed(2)}) are excluded from seasonal tier discounts.`
        : promoCode && !wholesaleConfig.stackPromoWithBulk && summary.hasBulkItems && promoAmount > 0
          ? 'Promo code applies only to non-bulk retail items.'
          : null;
  const [promoInput, setPromoInput] = React.useState('');
  const [promoError, setPromoError] = React.useState('');
  const navigate = useLocaleNavigate();
  const reduceMotion = useReducedMotion();

  const handleApplyPromo = () => {
    const success = applyPromoCode(promoInput);
    if (success) {
      setPromoInput('');
      setPromoError('');
    } else {
      setPromoError('Invalid promotion code');
    }
  };

  if (!hasHydrated) {
    return (
      <div className="bg-mist-50 min-h-screen">
        <Container className="py-12">
          <CartPageSkeleton />
        </Container>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-mist-50">
        <CatalogPageHeader
          eyebrow={t('cart.title')}
          title={t('cart.title')}
          description={t('header.description')}
        />
        <Container className="py-20 text-center" role="status" aria-live="polite">
          <Reveal className="max-w-md mx-auto">
            <ShoppingBag className="h-14 w-14 text-brand-200 mx-auto mb-4" aria-hidden />
            <h2 className="font-display font-bold text-2xl text-navy-950 mb-3">{t('cart.empty')}</h2>
            <p className="text-steel-600 mb-8">{t('hero.subtitle', { ns: 'home' })}</p>
            <LocaleLink to="/shop" className={buttonClassName({ size: 'lg', className: 'whitespace-nowrap' })}>
              {t('cart.emptyCta')}
            </LocaleLink>
          </Reveal>
        </Container>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-mist-50">
      <CatalogPageHeader
        eyebrow="Your cart"
        title={
          <>
            {items.length} {items.length === 1 ? 'item' : 'items'} ready for{' '}
            <span className="text-brand-400">checkout</span>
          </>
        }
        description="EU fulfillment from the Netherlands · VAT details at checkout"
      />

      <Container className="py-10 md:py-12">
        {seasonalEval.live ? (
          <div className="mb-4 rounded-2xl border border-brand-200 bg-brand-50/80 px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-card">
            <div className="flex items-center gap-2.5 text-sm">
              <Sparkles className="h-4 w-4 text-brand-600 shrink-0" aria-hidden />
              <span className="text-navy-950 font-medium">
                {seasonalEval.promoDiscount > 0 ? (
                  <>
                    <strong>{ACTIVE_SEASONAL_CAMPAIGN.name}</strong> applied ({seasonalEval.promoDiscountPercent}% off ·{' '}
                    <span className="text-success font-bold">−€{seasonalEval.promoDiscount.toFixed(2)}</span>
                    {seasonalEval.nextTier
                      ? ` · Add €${seasonalEval.nextTier.amountNeeded.toFixed(2)} more for ${seasonalEval.nextTier.discountPercent}% off`
                      : ''}
                    )
                  </>
                ) : (
                  <>
                    <strong>{ACTIVE_SEASONAL_CAMPAIGN.name}:</strong> Spend €150+ save 10%, €300+ save 15% ({ACTIVE_SEASONAL_CAMPAIGN.code}) + Free EU/UK shipping from €250.
                  </>
                )}
              </span>
            </div>
            <LocaleLink
              to="/deals"
              className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline whitespace-nowrap"
            >
              View campaign terms
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </LocaleLink>
          </div>
        ) : null}
        {wholesaleConfig.enabled ? (
          <div className="mb-6 rounded-2xl border border-brand-200 bg-white px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-card">
            <div className="flex items-center gap-2.5 text-sm">
              <Layers className="h-4 w-4 text-brand-600 shrink-0" aria-hidden />
              <span className="text-navy-950 font-medium">
                {summary.wholesaleSavings > 0 ? (
                  <>
                    Wholesale tiers active — you are saving{' '}
                    <strong className="text-success">€{summary.wholesaleSavings.toFixed(2)}</strong> on this order.
                    {summary.nextCartTier ? (
                      <>
                        {' '}Add <strong>{summary.nextCartTier.unitsNeeded}</strong> more{' '}
                        {summary.nextCartTier.unitsNeeded === 1 ? 'unit' : 'units'} to unlock{' '}
                        <strong>{summary.nextCartTier.discountPercent}% off</strong> ({summary.nextCartTier.tierLabel}).
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    {summary.nextCartTier ? (
                      <>
                        Add <strong>{summary.nextCartTier.unitsNeeded}</strong> more{' '}
                        {summary.nextCartTier.unitsNeeded === 1 ? 'unit' : 'units'} to reach{' '}
                        <strong>{summary.nextCartTier.tierLabel} ({summary.nextCartTier.discountPercent}% off)</strong>.
                      </>
                    ) : (
                      <>
                        Reach {wholesaleConfig.globalMoq}+ units to unlock automatic bulk discounts up to{' '}
                        {Math.max(...wholesaleConfig.defaultTiers.map((t) => t.discountPercent))}%.
                      </>
                    )}
                  </>
                )}
              </span>
            </div>
            <LocaleLink
              to="/wholesale"
              className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline whitespace-nowrap"
            >
              Open bulk builder
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </LocaleLink>
          </div>
        ) : null}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-4">
            {items.map((item, index) => (
              <motion.div
                key={`${item.productId}-${item.specification}-${index}`}
                initial={{ opacity: reduceMotion ? 1 : 0, y: reduceMotion ? 0 : 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: reduceMotion ? 0 : 0.22,
                  delay: staggerDelay(index),
                  ease: 'easeOut',
                }}
              >
                <CartLineItem
                  item={item}
                  pricing={summary.lines[index]}
                  onUpdateQuantity={(qty) =>
                    updateQuantity(item.productId, qty, item.specification)
                  }
                  onRemove={() => removeItem(item.productId, item.specification)}
                />
              </motion.div>
            ))}
          </div>

          <div className="space-y-4">
            <OrderSummaryPanel
              subtotal={summary.subtotal}
              retailSubtotal={summary.retailSubtotal}
              wholesaleSavings={summary.wholesaleSavings}
              discount={seasonalEval.promoDiscountPercent || discount}
              discountPercent={seasonalEval.promoDiscountPercent || discount}
              promoAmount={promoAmount}
              promoNotice={promoNotice}
              total={getTotal(wholesaleConfig)}
              promoCode={seasonalEval.promoCodeApplied || promoCode}
              promoInput={promoInput}
              promoError={promoError}
              onPromoInputChange={setPromoInput}
              onApplyPromo={handleApplyPromo}
              onClearPromo={clearPromoCode}
              onCheckout={() => {
                if (getTotal(wholesaleConfig) < MIN_ORDER_AMOUNT_EUR) return;
                navigate('/checkout');
              }}
            />
            <div className="rounded-2xl border border-brand-100 bg-white px-5 py-4 shadow-card">
              <ContactChannelButtons
                variant="inline"
                location="cart"
                pageType="cart"
                caption="Need help with your order?"
                className="justify-between"
                params={{
                  ctx: 'cart',
                  items: items.slice(0, 10).map((it) => ({
                    id: it.productId,
                    qty: it.quantity,
                    variant: it.specification,
                  })),
                  path: '/cart',
                  title: 'Shopping Cart',
                }}
              />
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}
