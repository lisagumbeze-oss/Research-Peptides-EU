import { useRef } from 'react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { AlertCircle, ShoppingBag, X } from 'lucide-react';
import { useCartStore } from '../../store/useCartStore';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { formatCurrency, cn } from '../../lib/utils';
import { buttonClassName } from '../../design-system';
import { overlayMotion, slideFromRightMotion } from '../../design-system/motion';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { CartLineItem } from './CartLineItem';
import { CryptoDiscountNotice } from '../checkout/CryptoDiscountNotice';
import {
  getFreeShippingThresholdForCountry,
  MIN_ORDER_AMOUNT_EUR,
} from '../../../shared/checkoutPricing';
import { ACTIVE_SEASONAL_CAMPAIGN } from '../../../shared/seasonalPromo';

export default function CartDrawer() {
  const {
    items,
    isOpen,
    closeCart,
    removeItem,
    updateQuantity,
    getTotal,
    getWholesaleSummary,
    getSeasonalEvaluation,
  } = useCartStore();
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, panelRef, closeCart);

  const summary = getWholesaleSummary(wholesaleConfig);
  const seasonalEval = getSeasonalEvaluation(wholesaleConfig);
  const freeShippingThreshold = getFreeShippingThresholdForCountry('Netherlands');
  const cartLineCount = summary.totalUnits;
  const subtotal = summary.subtotal;
  const progress = Math.min((subtotal / freeShippingThreshold) * 100, 100);
  const amountToFreeShipping = Math.max(freeShippingThreshold - subtotal, 0);
  const cartTotal = getTotal(wholesaleConfig);
  const meetsMinimumOrder = cartTotal >= MIN_ORDER_AMOUNT_EUR;
  const amountToMinimum = Math.max(0, Math.round((MIN_ORDER_AMOUNT_EUR - cartTotal) * 100) / 100);
  const minOrderProgress = Math.min((cartTotal / MIN_ORDER_AMOUNT_EUR) * 100, 100);
  const overlay = overlayMotion(Boolean(reduceMotion));
  const panel = slideFromRightMotion(Boolean(reduceMotion));

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            {...overlay}
            onClick={closeCart}
            className="fixed inset-0 bg-navy-950/40 backdrop-blur-sm z-50"
            aria-hidden
          />

          <motion.div
            ref={panelRef}
            {...panel}
            className="fixed inset-y-0 right-0 w-full max-w-md bg-white shadow-elevated z-50 flex flex-col"
            role="dialog"
            aria-modal="true"
            aria-label="Shopping cart"
          >
            <div className="flex items-center justify-between p-4 border-b border-brand-100">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-brand-600" aria-hidden />
                <h2 className="font-display font-bold text-navy-950">Your cart</h2>
                <span className="bg-brand-100 text-brand-700 text-xs font-bold px-2 py-0.5 rounded-full tabular-nums">
                  {cartLineCount}
                </span>
              </div>
              <button
                type="button"
                onClick={closeCart}
                className="p-2 rounded-xl text-steel-600 hover:bg-brand-50 transition-colors"
                aria-label="Close cart"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-brand-50/80 border-b border-brand-100">
              <div className="flex justify-between text-xs font-medium text-steel-600 mb-2">
                <span>Free EU shipping</span>
                <span>
                  {amountToFreeShipping > 0
                    ? `${formatCurrency(amountToFreeShipping)} away`
                    : 'Unlocked'}
                </span>
              </div>
              <div className="w-full bg-brand-100 rounded-full h-2 overflow-hidden">
                <motion.div
                  initial={false}
                  animate={{ scaleX: progress / 100 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.4, ease: 'easeOut' }}
                  className={cn(
                    'h-2 w-full origin-left rounded-full',
                    progress === 100 ? 'bg-success' : 'bg-brand-500',
                  )}
                  style={{ transformOrigin: '0% 50%' }}
                />
              </div>
              <p className="text-[10px] text-center mt-2 text-silver-400">
                Complimentary EU delivery on orders over {formatCurrency(freeShippingThreshold)}
                {seasonalEval.live ? ` · ${ACTIVE_SEASONAL_CAMPAIGN.shortLabel}` : ''}
              </p>
              {seasonalEval.live && seasonalEval.nextTier ? (
                <p className="text-[11px] text-center mt-1.5 font-semibold text-brand-700">
                  Add {formatCurrency(seasonalEval.nextTier.amountNeeded)} more in eligible items for{' '}
                  {seasonalEval.nextTier.discountPercent}% off ({ACTIVE_SEASONAL_CAMPAIGN.code})
                </p>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {items.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center" role="status">
                  <div className="w-16 h-16 rounded-2xl bg-brand-50 flex items-center justify-center mb-4">
                    <ShoppingBag className="w-8 h-8 text-brand-300" aria-hidden />
                  </div>
                  <h3 className="font-display font-bold text-navy-950 mb-2">Cart is empty</h3>
                  <p className="text-steel-600 text-sm mb-6 max-w-[240px]">
                    Research compounds you add will appear here.
                  </p>
                  <LocaleLink
                    to="/shop"
                    onClick={closeCart}
                    className={buttonClassName({ className: 'whitespace-nowrap' })}
                  >
                    Browse catalog
                  </LocaleLink>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {items.map((item, idx) => (
                    <motion.div
                      key={`${item.productId}-${item.specification || 'default'}`}
                      layout={!reduceMotion}
                      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                    >
                      <CartLineItem
                        item={item}
                        pricing={summary.lines[idx]}
                        compact
                        onUpdateQuantity={(qty) =>
                          updateQuantity(item.productId, qty, item.specification)
                        }
                        onRemove={() => removeItem(item.productId, item.specification)}
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>

            {items.length > 0 && (
              <div className="p-4 border-t border-brand-100 bg-mist-50 shrink-0 space-y-3">
                {summary.wholesaleSavings > 0 ? (
                  <div className="flex justify-between text-xs font-bold text-success">
                    <span>Wholesale tier savings</span>
                    <span className="tabular-nums">−{formatCurrency(summary.wholesaleSavings)}</span>
                  </div>
                ) : null}
                {seasonalEval.promoDiscount > 0 ? (
                  <div className="flex justify-between text-xs font-bold text-success">
                    <span>
                      {seasonalEval.matchedTier
                        ? `${seasonalEval.matchedTier.label} (${seasonalEval.promoDiscountPercent}% off)`
                        : `Promo (${seasonalEval.promoCodeApplied})`}
                    </span>
                    <span className="tabular-nums">−{formatCurrency(seasonalEval.promoDiscount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between font-semibold text-navy-950">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatCurrency(cartTotal)}</span>
                </div>
                <p className="text-xs text-steel-600">Shipping &amp; VAT calculated at checkout.</p>
                {!meetsMinimumOrder ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2"
                  >
                    <div className="flex items-start gap-2 text-xs font-semibold text-amber-900">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden />
                      <span>
                        Minimum order amount is {formatCurrency(MIN_ORDER_AMOUNT_EUR)} (€100 / £100). Add{' '}
                        <span className="font-bold tabular-nums">{formatCurrency(amountToMinimum)}</span> more to checkout.
                      </span>
                    </div>
                    <div className="w-full bg-amber-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="h-1.5 bg-amber-500 rounded-full transition-all duration-300"
                        style={{ width: `${minOrderProgress}%` }}
                      />
                    </div>
                  </div>
                ) : null}
                <CryptoDiscountNotice compact />
                {meetsMinimumOrder ? (
                  <LocaleLink
                    to="/checkout"
                    onClick={closeCart}
                    className={buttonClassName({ fullWidth: true, size: 'lg' })}
                  >
                    Checkout securely
                  </LocaleLink>
                ) : (
                  <button
                    type="button"
                    disabled
                    className={buttonClassName({
                      fullWidth: true,
                      size: 'lg',
                      className: 'opacity-50 cursor-not-allowed',
                    })}
                  >
                    Minimum order {formatCurrency(MIN_ORDER_AMOUNT_EUR)} required
                  </button>
                )}
                <LocaleLink
                  to="/cart"
                  onClick={closeCart}
                  className="block text-center text-sm font-semibold text-brand-600 hover:text-brand-700"
                >
                  View full cart
                </LocaleLink>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
