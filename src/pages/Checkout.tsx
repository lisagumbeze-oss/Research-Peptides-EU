import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LocaleLink } from '../i18n/LocaleLink';
import { useCartStore } from '../store/useCartStore';
import { useAuthStore } from '../store/useAuthStore';
import { useWholesaleStore } from '../store/useWholesaleStore';
import { formatCurrency, DEFAULT_CURRENCY, cn } from '../lib/utils';
import { useLocaleNavigate } from '../i18n/useLocaleNavigate';
import { AlertCircle, CheckCircle, Loader2, Truck, Package, Globe, Shield, Landmark, Wallet } from 'lucide-react';
import { isEuropeanCountry, EUROPEAN_COUNTRIES } from '../data/europeanCountries';
import { postOrderCreatedEmail, postBtcPaymentDeclared } from '../lib/transactionalEmailApi';
import { createOrder } from '../lib/ordersApi';
import { CheckoutSkeleton } from '../components/Skeleton';
import { PRIMARY_PROMO_CODE, isValidPromoCode, normalizePromoCode } from '../lib/promoCodes';
import {
  calculateOrderPricing,
  getAvailableShippingMethods,
  MIN_ORDER_AMOUNT_EUR,
} from '../../shared/checkoutPricing';
import { findCachedProduct } from '../lib/catalogCache';
import { Button, Container, FormError } from '../design-system';
import { accordionMotion, scaleInVariants } from '../design-system/motion';
import { CatalogPageHeader } from '../components/catalog/CatalogPageHeader';
import { CheckoutProgress } from '../components/checkout/CheckoutProgress';
import { CheckoutStepPanel } from '../components/checkout/CheckoutStepPanel';
import {
  checkoutChoiceClass,
  checkoutFieldClass,
  checkoutPaymentChoiceClass,
  checkoutSelectClass,
} from '../components/checkout/fieldStyles';
import { usePageSeo } from '../seo/SeoProvider';
import { CRYPTO_PAYMENT_DISCOUNT_PERCENT, cryptoPaymentDiscountAmount } from '../lib/paymentConfig';
import { CryptoDueAmounts } from '../components/checkout/CryptoDueAmounts';
import { ContactChannelButtons } from '../components/contact/ContactChannelButtons';
import { CryptoDiscountNotice } from '../components/checkout/CryptoDiscountNotice';

/** Shipping rates in EUR (Netherlands fulfilment · May 2026). */
const SHIPPING_METHODS = {
  EUROPE: [
    { id: 'intl_eu', name: 'EU Standard (PostNL / DPD)', subtext: '3–7 business days', price: 18.14 },
    { id: 'eu_express', name: 'EU Express', subtext: '2–4 business days', price: 28.5 },
  ],
  UK: [
    { id: 'rm24', name: 'Royal Mail 24', subtext: '1–2 working days', price: 5.27 },
    { id: 'rm_special', name: 'Royal Mail Special', subtext: '1 working day', price: 8.78 },
    { id: 'dpd_uk', name: 'DPD UK', subtext: '1–2 working days', price: 8.07 },
  ],
  INTL: [
    { id: 'intl_row', name: 'International', subtext: '5–14 business days', price: 29.84 },
  ],
};

type PaymentMethodId = 'bank' | 'crypto';

const ALL_PAYMENT_METHODS: Array<{
  id: PaymentMethodId;
  name: string;
  icon: typeof Wallet;
  subtext: string;
}> = [
  { id: 'crypto', name: 'Cryptocurrency', icon: Wallet, subtext: 'Pay directly to our crypto wallets' },
  { id: 'bank', name: 'Bank Transfer', icon: Landmark, subtext: 'Direct Structural Payment' },
];

export default function Checkout() {
  usePageSeo({ canonicalPath: '/checkout', noindex: true });
  const { t } = useTranslation('checkout');
  const { items, promoCode: cartPromoCode, getWholesaleSummary, clearCart, hasHydrated } =
    useCartStore();
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const { user } = useAuthStore();
  const navigate = useLocaleNavigate();
  const reduceMotion = useReducedMotion();
  const promoMotion = accordionMotion(Boolean(reduceMotion));
  const successMark = scaleInVariants();
  const [step, setStep] = useState(1);
  const [shipping, setShipping] = useState({
    fullName: '',
    email: user?.email || '',
    phone: '',
    address: '',
    city: '',
    country: 'Netherlands',
    postalCode: ''
  });
  const [selectedShippingId, setSelectedShippingId] = useState('intl_eu');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('crypto');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [placedOrderContactToken, setPlacedOrderContactToken] = useState<string | undefined>(undefined);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const [isDeclaringPayment, setIsDeclaringPayment] = useState(false);
  const [paymentDeclared, setPaymentDeclared] = useState(false);
  const [lockedTotals, setLockedTotals] = useState<{
    subtotal: number;
    wholesaleSavings: number;
    promoDiscount: number;
    cryptoDiscount: number;
    shippingCost: number;
    finalTotal: number;
  } | null>(null);

  const [promoCode, setPromoCode] = useState(() => cartPromoCode || '');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(() =>
    cartPromoCode && isValidPromoCode(cartPromoCode) ? normalizePromoCode(cartPromoCode) : null,
  );
  const [promoError, setPromoError] = useState('');
  const [showPromo, setShowPromo] = useState(false);
  const [shippingErrors, setShippingErrors] = useState<Record<string, string>>({});
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const [attestTerms, setAttestTerms] = useState(false);
  const [attestationError, setAttestationError] = useState('');

  // Sync email if user logs in/out
  React.useEffect(() => {
    if (user?.email) {
      setShipping(s => ({ ...s, email: user.email }));
    }
  }, [user]);

  React.useEffect(() => {
    if (!hasHydrated) return;
    if (items.length === 0 && !placedOrderId) {
      navigate('/cart');
    }
  }, [hasHydrated, items.length, placedOrderId, navigate]);

  if (!hasHydrated) {
    return <CheckoutSkeleton />;
  }

  if (items.length === 0 && !placedOrderId) {
    return <CheckoutSkeleton />;
  }

  const wholesaleSummary = getWholesaleSummary(wholesaleConfig);
  const availableMethods = getAvailableShippingMethods(shipping.country, wholesaleSummary.subtotal);
  
  // Auto-select Free Shipping if it becomes available, or keep current selection if still valid
  React.useEffect(() => {
    const hasFree = availableMethods.find(m => m.id === 'free');
    if (hasFree && selectedShippingId !== 'free') {
      setSelectedShippingId('free');
    } else if (!availableMethods.find(m => m.id === selectedShippingId)) {
      setSelectedShippingId(availableMethods[0].id);
    }
  }, [availableMethods.length, shipping.country]);

  const selectedMethod = availableMethods.find(m => m.id === selectedShippingId) || availableMethods[0];
  const shippingCost = selectedMethod.price;

  const productsById = React.useMemo(() => {
    const map: Record<string, any> = {};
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
        variants: cached?.variants ?? item.variants ?? null,
      };
    }
    return map;
  }, [items]);

  const orderPricing = calculateOrderPricing({
    items,
    productsById,
    wholesaleConfig,
    country: shipping.country,
    shippingMethodId: selectedShippingId,
    promoCode: appliedPromoCode,
    paymentMethod,
  });

  const subtotalValue = orderPricing.cart.subtotal;
  const wholesaleSavingsValue = orderPricing.cart.wholesaleSavings;
  const promoDiscountValue = orderPricing.promoDiscount;
  const cryptoDiscountValue = orderPricing.cryptoDiscount;
  const meetsMinimumOrder = orderPricing.meetsMinimumOrder;
  const amountToMinimumOrder = orderPricing.amountToMinimumOrder;
  const bankTransferAvailable = meetsMinimumOrder;
  const availablePaymentMethods = ALL_PAYMENT_METHODS.filter(
    (method) => method.id === 'crypto' || (method.id === 'bank' && bankTransferAvailable),
  );
  const finalTotalValue = orderPricing.finalTotal;
  const catalogPricesUpdated = orderPricing.cart.lines.some((line, idx) => {
    const stored = items[idx];
    if (!stored) return false;
    const storedRetail = stored.retailPrice ?? (line.isBulkApplied ? null : stored.price);
    return storedRetail != null && Math.abs(Number(storedRetail) - line.retailUnitPrice) >= 0.01;
  });
  const minOrderMessage = `Minimum order amount is ${formatCurrency(MIN_ORDER_AMOUNT_EUR)} (€100 / £100). Add ${formatCurrency(amountToMinimumOrder)} more to your cart to complete checkout.`;

  // If bank drops below the threshold (e.g. shipping/promo change), fall back to crypto.
  React.useEffect(() => {
    if (paymentMethod === 'bank' && !bankTransferAvailable) {
      setPaymentMethod('crypto');
    }
  }, [paymentMethod, bankTransferAvailable]);

  const applyPromo = () => {
    if (isValidPromoCode(promoCode)) {
      if (!wholesaleConfig.stackPromoWithBulk && wholesaleSummary.hasBulkItems && wholesaleSummary.retailEligibleSubtotalCents <= 0) {
        setAppliedPromoCode(null);
        setPromoError('Promo codes cannot be stacked with wholesale tier discounts.');
        return;
      }
      const normalized = normalizePromoCode(promoCode);
      setAppliedPromoCode(normalized === 'PEPTI10' ? PRIMARY_PROMO_CODE : normalized);
      setPromoError('');
    } else {
      setPromoError(`Invalid code. Try WINTER26 or ${PRIMARY_PROMO_CODE}`);
      setAppliedPromoCode(null);
    }
  };

  const focusField = (id: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
    el?.focus();
  };

  const validateShippingStep = () => {
    const errors: Record<string, string> = {};
    if (!shipping.email.trim()) errors.email = 'Email is required.';
    if (!shipping.fullName.trim()) errors.fullName = 'Full name is required.';
    if (!shipping.phone.trim()) errors.phone = 'Phone number is required.';
    if (!shipping.address.trim()) errors.address = 'Street address is required.';
    if (!shipping.city.trim()) errors.city = 'City is required.';
    if (!shipping.postalCode.trim()) errors.postalCode = 'Postal code is required.';
    if (!shipping.country.trim()) errors.country = 'Country is required.';
    if (!selectedShippingId) errors.shippingMethod = 'Please select a shipping method.';
    setShippingErrors(errors);
    if (Object.keys(errors).length > 0) {
      const firstKey = Object.keys(errors)[0];
      const idMap: Record<string, string> = {
        email: 'checkout-email',
        fullName: 'checkout-full-name',
        phone: 'checkout-phone',
        address: 'checkout-address-line',
        city: 'checkout-city',
        postalCode: 'checkout-postal',
        country: 'checkout-country',
        shippingMethod: 'checkout-shipping-method-legend',
      };
      focusField(idMap[firstKey] || 'checkout-email');
      return false;
    }
    return true;
  };

  const validatePaymentStep = () => {
    const errors: Record<string, string> = {};
    if (!paymentMethod) {
      errors.paymentMethod = 'Please select a payment method.';
    } else if (!meetsMinimumOrder) {
      errors.paymentMethod = minOrderMessage;
    } else if (!availablePaymentMethods.some((m) => m.id === paymentMethod)) {
      errors.paymentMethod = 'Please select a payment method.';
    }
    setPaymentErrors(errors);
    if (Object.keys(errors).length > 0) {
      return false;
    }
    return true;
  };

  const validateAttestation = () => {
    if (!attestTerms) {
      setAttestationError(t('attestation.required'));
      return false;
    }
    setAttestationError('');
    return true;
  };

  const handleContinueToPayment = () => {
    if (!meetsMinimumOrder) {
      setCheckoutMessage(minOrderMessage);
      return;
    }
    if (!validateShippingStep()) return;
    setStep(2);
  };

  const handleConfirmPaymentChoice = () => {
    if (!meetsMinimumOrder) {
      setCheckoutMessage(minOrderMessage);
      return;
    }
    if (!validatePaymentStep()) return;
    setStep(3);
  };

  const handleOrderSubmit = async () => {
    if (!meetsMinimumOrder) {
      setCheckoutMessage(minOrderMessage);
      return;
    }
    if (!validateShippingStep()) {
      setStep(1);
      return;
    }
    if (!validatePaymentStep()) {
      setStep(2);
      return;
    }
    if (!validateAttestation()) {
      return;
    }

    setIsSubmitting(true);
    
    let createdOrderId: string | null = null;
    try {
      setLockedTotals({
        subtotal: subtotalValue,
        wholesaleSavings: wholesaleSavingsValue,
        promoDiscount: promoDiscountValue,
        cryptoDiscount: cryptoDiscountValue,
        shippingCost,
        finalTotal: finalTotalValue
      });
      setCheckoutMessage('');

      // payment_method / shipping meta live in shipping_address JSON (same shape as before).
      const generatedId = crypto.randomUUID();

      const orderData = {
        id: generatedId,
        user_id: user?.id || null,
        items: items.map((item, idx) => ({
          ...item,
          price: wholesaleSummary.lines[idx]?.unitPrice ?? item.price,
        })),
        total_amount: finalTotalValue,
        currency: DEFAULT_CURRENCY,
        status: 'pending',
        promo_code: orderPricing.promoCodeApplied || appliedPromoCode,
        shipping_address: {
          ...shipping,
          email: (user?.email || shipping.email).trim().toLowerCase(),
          payment_method: paymentMethod,
          shipping_method_id: selectedMethod.id,
          shipping_method: selectedMethod.name,
          shipping_cost: shippingCost,
          crypto_discount_percent: paymentMethod === 'crypto' ? CRYPTO_PAYMENT_DISCOUNT_PERCENT : 0,
          crypto_discount: cryptoDiscountValue,
          wholesale_savings: wholesaleSavingsValue,
          attestation: {
            terms_accepted: true,
            attested_at: new Date().toISOString(),
          },
        },
      };

      // Persist on Neon via /api/orders (server recomputes tier pricing & totals).
      const created = await createOrder(orderData);
      if (created.order?.total_amount != null) {
        const serverTotal = Number(created.order.total_amount);
        const serverSavings = Number(created.order.wholesale_savings ?? wholesaleSavingsValue);
        setLockedTotals((prev) =>
          prev
            ? {
                ...prev,
                wholesaleSavings: serverSavings,
                finalTotal: Number.isFinite(serverTotal) ? serverTotal : prev.finalTotal,
              }
            : prev,
        );
      }
      const orderId = created.order?.id || generatedId;
      createdOrderId = orderId;
      setPlacedOrderId(orderId);
      setPlacedOrderContactToken(
        typeof (created.order as any)?.contact_token === 'string'
          ? (created.order as any).contact_token
          : undefined,
      );

      let emailDispatchFailed = false;
      try {
        await postOrderCreatedEmail(orderId);
      } catch (emailError) {
        console.error('Order email trigger failed', emailError);
        emailDispatchFailed = true;
      }

      if (emailDispatchFailed) {
        setCheckoutMessage(
          `Order placed (ID ${orderId.slice(0, 8)}), but confirmation emails could not be sent. Please contact support with this order ID — do not place a duplicate order.`,
        );
      } else if (paymentMethod === 'crypto') {
        setCheckoutMessage('Order created. Send payment to one of the cryptocurrency addresses below, then tap “I have Paid”.');
      } else {
        setCheckoutMessage('Order created successfully. Admin and customer emails were sent. Bank transfer instructions will follow by email.');
      }
      clearCart();
      setStep(4);

    } catch (error: any) {
      console.error("Order submission failed:", error);
      if (createdOrderId) {
        setPlacedOrderId(createdOrderId);
        setCheckoutMessage('Order saved successfully. Please use your order ID for support and payment follow-up.');
        clearCart();
        setStep(4);
      } else {
        const fallbackMessage = 'Failed to process order. Please try again.';
        alert(`Failed to process order: ${error?.message || fallbackMessage}`);
      }
      // Don't set step to 4 on hard errors unless we want to show a failure state
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeclareBtcPaid = async () => {
    if (!placedOrderId || paymentDeclared || isDeclaringPayment) return;
    setIsDeclaringPayment(true);
    try {
      const res = await postBtcPaymentDeclared(placedOrderId);
      setPaymentDeclared(true);
      const emailError = res.result?.emailError;
      if (emailError) {
        setCheckoutMessage(
          `Payment declaration saved for order ${placedOrderId.slice(0, 8)}, but notification emails failed (${emailError}). Please contact support with your order ID.`,
        );
      } else {
        setCheckoutMessage(
          'Thanks — admin and customer notifications were sent. Our team will verify your cryptocurrency payment shortly.',
        );
      }
    } catch (error: any) {
      console.error('BTC payment declare failed:', error);
      setCheckoutMessage(error?.message || 'Could not confirm payment declaration. Please contact support with your order ID.');
    } finally {
      setIsDeclaringPayment(false);
    }
  };

  return (
    <div className="min-h-screen bg-mist-50">
      <CatalogPageHeader
        eyebrow={t('header.eyebrow')}
        title={t('header.title')}
        description={t('header.description')}
      />

      <Container className="py-10 md:py-12 max-w-5xl">
        {step < 4 && <CheckoutProgress step={step} />}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-8">
          {step < 4 && catalogPricesUpdated ? (
            <div
              role="status"
              className="rounded-2xl border border-brand-200 bg-brand-50/80 px-4 py-3 text-sm font-semibold text-navy-950"
            >
              Prices were updated since you added items to your cart — your order summary reflects our current prices.
            </div>
          ) : null}
          {step < 4 && !meetsMinimumOrder ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden />
                <p className="text-sm font-semibold text-amber-900">{minOrderMessage}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0 text-xs font-bold">
                <LocaleLink to="/cart" className="text-amber-900 underline hover:text-amber-950 whitespace-nowrap">
                  Edit cart
                </LocaleLink>
                <LocaleLink to="/shop" className="text-brand-700 underline hover:text-brand-800 whitespace-nowrap">
                  Continue shopping
                </LocaleLink>
              </div>
            </div>
          ) : null}
          <div className="bg-white p-6 sm:p-10 rounded-3xl shadow-card border border-brand-100 min-h-[500px] overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
            {step === 1 && (
              <CheckoutStepPanel key="shipping">
              <div className="space-y-8">
                <h2 className="text-2xl font-black text-navy-950">Shipping Details</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="md:col-span-2">
                    <label htmlFor="checkout-email" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Email Address</label>
                    <input id="checkout-email" required type="email" value={shipping.email} onChange={e => setShipping({...shipping, email: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.email))} placeholder="researcher@university.edu" disabled={!!user} autoComplete="email" aria-invalid={shippingErrors.email ? true : undefined} aria-describedby={shippingErrors.email ? 'checkout-email-error' : undefined} />
                    {user && <p className="text-[10px] font-bold text-silver-400 mt-1 uppercase tracking-widest">Locked to account email</p>}
                    <FormError message={shippingErrors.email} id="checkout-email-error" className="mt-1" />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="checkout-full-name" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Full Name</label>
                    <input id="checkout-full-name" required type="text" value={shipping.fullName} onChange={e => setShipping({...shipping, fullName: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.fullName))} placeholder="John Doe" autoComplete="name" aria-invalid={shippingErrors.fullName ? true : undefined} aria-describedby={shippingErrors.fullName ? 'checkout-full-name-error' : undefined} />
                    <FormError message={shippingErrors.fullName} id="checkout-full-name-error" className="mt-1" />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="checkout-phone" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Phone Number</label>
                    <input id="checkout-phone" required type="tel" value={shipping.phone} onChange={e => setShipping({...shipping, phone: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.phone))} placeholder="+31 6 12345678" autoComplete="tel" aria-invalid={shippingErrors.phone ? true : undefined} aria-describedby={shippingErrors.phone ? 'checkout-phone-error' : undefined} />
                    <FormError message={shippingErrors.phone} id="checkout-phone-error" className="mt-1" />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="checkout-address-line" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Street Address</label>
                    <input id="checkout-address-line" required type="text" value={shipping.address} onChange={e => setShipping({...shipping, address: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.address))} placeholder="123 Research Way" autoComplete="street-address" aria-invalid={shippingErrors.address ? true : undefined} aria-describedby={shippingErrors.address ? 'checkout-address-line-error' : undefined} />
                    <FormError message={shippingErrors.address} id="checkout-address-line-error" className="mt-1" />
                  </div>
                  <div>
                    <label htmlFor="checkout-city" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">City</label>
                    <input id="checkout-city" required type="text" value={shipping.city} onChange={e => setShipping({...shipping, city: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.city))} placeholder="Amsterdam" autoComplete="address-level2" aria-invalid={shippingErrors.city ? true : undefined} aria-describedby={shippingErrors.city ? 'checkout-city-error' : undefined} />
                    <FormError message={shippingErrors.city} id="checkout-city-error" className="mt-1" />
                  </div>
                  <div>
                    <label htmlFor="checkout-postal" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Postal Code</label>
                    <input id="checkout-postal" required type="text" value={shipping.postalCode} onChange={e => setShipping({...shipping, postalCode: e.target.value})} className={checkoutFieldClass(Boolean(shippingErrors.postalCode))} placeholder="1012 AB" autoComplete="postal-code" aria-invalid={shippingErrors.postalCode ? true : undefined} aria-describedby={shippingErrors.postalCode ? 'checkout-postal-error' : undefined} />
                    <FormError message={shippingErrors.postalCode} id="checkout-postal-error" className="mt-1" />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="checkout-country" className="block text-xs font-black uppercase tracking-widest text-steel-600 mb-2">Country</label>
                    <select id="checkout-country" value={shipping.country} onChange={e => setShipping({...shipping, country: e.target.value})} className={checkoutSelectClass(Boolean(shippingErrors.country))} autoComplete="country-name" aria-invalid={shippingErrors.country ? true : undefined} aria-describedby={shippingErrors.country ? 'checkout-country-error' : undefined}>
                      <optgroup label="Europe">
                        <option value="Netherlands">Netherlands</option>
                        {EUROPEAN_COUNTRIES.filter(c => c !== 'Netherlands' && c !== 'United Kingdom')
                          .sort()
                          .map(c => <option key={c} value={c}>{c}</option>)}
                      </optgroup>
                      <option value="United Kingdom">United Kingdom</option>
                      <optgroup label="Rest of World">
                        <option value="United States">United States</option>
                        <option value="Canada">Canada</option>
                        <option value="Other">Other International</option>
                      </optgroup>
                    </select>
                    <FormError message={shippingErrors.country} id="checkout-country-error" className="mt-1" />
                  </div>
                </div>

                <fieldset className="space-y-4 pt-4 border-0 border-t border-brand-100 min-w-0">
                  <legend id="checkout-shipping-method-legend" className="text-xs font-black uppercase tracking-widest text-silver-400 px-0">
                    Select Shipping Service
                  </legend>
                  <div className="grid grid-cols-1 gap-3" role="radiogroup" aria-labelledby="checkout-shipping-method-legend">
                    {availableMethods.map((m) => (
                      <button key={m.id} type="button" role="radio" aria-checked={selectedShippingId === m.id} onClick={() => setSelectedShippingId(m.id)} className={checkoutChoiceClass(selectedShippingId === m.id)}>
                        <div className="flex items-center gap-4 text-left">
                          <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${selectedShippingId === m.id ? 'border-brand-500 bg-brand-500' : 'border-silver-400'}`}>
                            {selectedShippingId === m.id && <div className="w-2 h-2 rounded-full bg-white" />}
                          </div>
                          <div>
                            <p className="text-sm font-black text-navy-950">{m.name}</p>
                            <p className="text-[10px] font-bold text-silver-400 uppercase">{m.subtext}</p>
                          </div>
                        </div>
                        <span className="text-sm font-black text-navy-950">{formatCurrency(m.price)}</span>
                      </button>
                    ))}
                  </div>
                  <FormError message={shippingErrors.shippingMethod} className="mt-1" />
                </fieldset>

                <CryptoDiscountNotice />

                <Button type="button" size="lg" fullWidth onClick={handleContinueToPayment} disabled={!meetsMinimumOrder} className="h-auto py-5 text-lg">
                  Continue to Payment
                </Button>
              </div>
              </CheckoutStepPanel>
            )}

            {step === 2 && (
              <CheckoutStepPanel key="payment">
              <div className="space-y-8">
                <div className="flex items-center justify-between">
                  <h2 id="checkout-payment-heading" className="text-2xl font-black text-navy-950">Payment Method</h2>
                  <button type="button" onClick={() => setStep(1)} className="text-xs font-black text-brand-600 uppercase tracking-widest hover:underline motion-safe:active:scale-95">Edit Shipping</button>
                </div>

                <CryptoDiscountNotice className="mb-2" />
                <div className="flex items-center justify-end">
                  <LocaleLink
                    to="/how-to-pay-with-crypto"
                    className="text-xs font-bold text-brand-700 hover:text-brand-800 hover:underline"
                  >
                    {t('cryptoDiscount.howToPayLink')}
                  </LocaleLink>
                </div>

                <div className="grid grid-cols-1 gap-4" role="radiogroup" aria-labelledby="checkout-payment-heading">
                  {availablePaymentMethods.map((method) => (
                    <button key={method.id} type="button" role="radio" aria-checked={paymentMethod === method.id} onClick={() => setPaymentMethod(method.id)} className={checkoutPaymentChoiceClass(paymentMethod === method.id)}>
                      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${paymentMethod === method.id ? 'bg-brand-500 text-white' : 'bg-white text-silver-400 border border-brand-100'}`}>
                        <method.icon className="w-8 h-8" aria-hidden />
                      </div>
                      <div className="text-left flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-black text-navy-950">{method.name}</span>
                          {method.id === 'crypto' ? (
                            <span className="rounded-full bg-brand-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                              {t('cryptoDiscount.badge', { percent: CRYPTO_PAYMENT_DISCOUNT_PERCENT })}
                            </span>
                          ) : null}
                        </span>
                        <p className="text-xs font-bold text-silver-400">
                          {method.id === 'crypto'
                            ? t('cryptoDiscount.compact', { percent: CRYPTO_PAYMENT_DISCOUNT_PERCENT })
                            : method.subtext}
                        </p>
                      </div>
                      <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${paymentMethod === method.id ? 'border-brand-500 bg-brand-500' : 'border-silver-400'}`}>
                        {paymentMethod === method.id && <div className="w-2.5 h-2.5 rounded-full bg-white shadow-sm" />}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-xs font-semibold text-steel-600">
                  Minimum order amount: {formatCurrency(MIN_ORDER_AMOUNT_EUR)} (€100 / £100) for all payment methods.
                </p>
                <FormError message={paymentErrors.paymentMethod} />

                <Button type="button" size="lg" fullWidth onClick={handleConfirmPaymentChoice} disabled={!meetsMinimumOrder} className="h-auto py-5 text-lg">
                  Confirm Payment Choice
                </Button>
              </div>
              </CheckoutStepPanel>
            )}

            {step === 3 && (
              <CheckoutStepPanel key="confirm">
              <div className="space-y-8">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-black text-navy-950">Final Confirmation</h2>
                  <button type="button" onClick={() => setStep(2)} className="text-xs font-black text-brand-600 uppercase tracking-widest hover:underline motion-safe:active:scale-95">Change Method</button>
                </div>

                {paymentMethod === 'bank' && (
                  <div className="bg-mist-50 p-8 rounded-[2rem] text-center space-y-4">
                    <Landmark className="w-16 h-16 text-navy-950 mx-auto opacity-20" />
                    <div>
                      <h3 className="text-xl font-black text-navy-950">Awaiting Connection</h3>
                      <p className="text-sm font-bold text-steel-600 mt-2">
                        After placing your order, an administrator will contact you at <span className="text-brand-600">{shipping.email}</span> with structured payment instructions.
                      </p>
                    </div>
                  </div>
                )}

                {paymentMethod === 'crypto' && (
                  <div className="bg-brand-50 p-8 rounded-[2rem] text-center space-y-4 border border-brand-100">
                    <Wallet className="w-16 h-16 text-brand-600 mx-auto" />
                    <div>
                      <h3 className="text-xl font-black text-navy-950">Cryptocurrency Payment</h3>
                      <p className="text-sm font-bold text-steel-600 mt-2">
                        Send one of the exact amounts below. Wallet addresses appear after the order is placed.
                      </p>
                      <p className="text-sm font-semibold text-brand-700 mt-3">
                        {t('cryptoDiscount.applied', { percent: CRYPTO_PAYMENT_DISCOUNT_PERCENT })}
                      </p>
                      <div className="mt-4">
                        <CryptoDueAmounts eurAmount={finalTotalValue} variant="summary" />
                      </div>
                      <p className="mt-3 text-xs font-semibold text-steel-600">
                        <LocaleLink
                          to="/how-to-pay-with-crypto"
                          className="font-bold text-brand-700 hover:text-brand-800 hover:underline"
                        >
                          {t('cryptoDiscount.howToPayLink')}
                        </LocaleLink>
                      </p>
                    </div>
                  </div>
                )}

                <div className="space-y-3 rounded-[2rem] border border-brand-100 bg-mist-50 p-6">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={attestTerms}
                      onChange={(e) => {
                        setAttestTerms(e.target.checked);
                        setAttestationError('');
                      }}
                      className="mt-1 h-4 w-4 rounded border-brand-200 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-sm font-semibold text-navy-950">
                      {t('attestation.terms')}{' '}
                      <LocaleLink to="/terms" className="text-brand-600 hover:underline">
                        {t('attestation.termsLink')}
                      </LocaleLink>
                      .
                    </span>
                  </label>
                  <FormError message={attestationError} className="mt-1" />
                </div>

                <Button
                  type="button"
                  size="lg"
                  fullWidth
                  onClick={handleOrderSubmit}
                  disabled={isSubmitting || !meetsMinimumOrder}
                  aria-busy={isSubmitting}
                  className="h-auto py-6 text-xl shadow-glow"
                >
                  {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden /> : null}
                  {isSubmitting ? 'Processing…' : 'Complete Secure Purchase'}
                </Button>
              </div>
              </CheckoutStepPanel>
            )}

            {step === 4 && (
              <CheckoutStepPanel key="success">
              <div className="text-center py-12 sm:py-20">
                <motion.div
                  variants={successMark}
                  initial="hidden"
                  animate="visible"
                  className="w-24 h-24 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-8 shadow-inner"
                >
                  <CheckCircle className="w-12 h-12" />
                </motion.div>
                <h2 className="text-3xl font-black text-navy-950">Research Order Secured</h2>
                <div className="mt-4 p-4 bg-mist-50 rounded-2xl border border-brand-100 max-w-xs mx-auto">
                   <p className="text-[10px] font-black uppercase text-silver-400 mb-1">Order Identification</p>
                   <p className="text-lg font-black text-brand-600 select-all tracking-wider">{placedOrderId || 'Processing...'}</p>
                </div>
                {(lockedTotals?.wholesaleSavings ?? wholesaleSavingsValue) > 0 ? (
                  <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-4 py-1.5 text-xs font-bold text-emerald-700">
                    Wholesale Tier Savings: −{formatCurrency(lockedTotals?.wholesaleSavings ?? wholesaleSavingsValue)}
                  </div>
                ) : null}

                <AnimatePresence>
                  {checkoutMessage ? (
                    <motion.p
                      key={checkoutMessage}
                      {...promoMotion}
                      className="text-amber-700 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 mt-4 text-sm font-semibold max-w-lg mx-auto"
                      role="status"
                    >
                      {checkoutMessage}
                    </motion.p>
                  ) : null}
                </AnimatePresence>

                {paymentMethod === 'crypto' ? (
                  <motion.div
                    initial={{ opacity: reduceMotion ? 1 : 0, y: reduceMotion ? 0 : 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.35, delay: reduceMotion ? 0 : 0.05 }}
                    className="mt-6 max-w-lg mx-auto text-left space-y-4"
                  >
                    <div className="bg-white border border-brand-200 rounded-[2rem] p-6 space-y-4 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-brand-500 text-white flex items-center justify-center shrink-0">
                          <Wallet className="w-6 h-6" aria-hidden />
                        </div>
                        <div>
                          <h3 className="text-lg font-black text-navy-950">Send Cryptocurrency</h3>
                          <p className="text-xs font-bold text-steel-600">
                            Amount due: {formatCurrency(lockedTotals?.finalTotal ?? finalTotalValue)}. Send the exact amount for one currency below.
                          </p>
                          <p className="text-xs font-semibold text-brand-700 mt-1">
                            {t('cryptoDiscount.applied', { percent: CRYPTO_PAYMENT_DISCOUNT_PERCENT })}
                          </p>
                        </div>
                      </div>
                      <CryptoDueAmounts eurAmount={lockedTotals?.finalTotal ?? finalTotalValue} variant="wallets" />
                      <p className="text-xs font-medium text-steel-600 leading-relaxed">
                        After the transfer is submitted, tap the button below so our team can verify it.{' '}
                        <LocaleLink
                          to="/how-to-pay-with-crypto"
                          className="font-bold text-brand-700 hover:text-brand-800 hover:underline"
                        >
                          {t('cryptoDiscount.howToPayLink')}
                        </LocaleLink>
                      </p>
                    </div>

                    {!paymentDeclared ? (
                      <Button
                        type="button"
                        size="lg"
                        fullWidth
                        onClick={handleDeclareBtcPaid}
                        disabled={isDeclaringPayment || !placedOrderId}
                        aria-busy={isDeclaringPayment}
                        className="h-auto py-5 text-lg shadow-glow"
                      >
                        {isDeclaringPayment ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden /> : null}
                        I have Paid
                      </Button>
                    ) : (
                      <motion.div
                        initial={{ opacity: reduceMotion ? 1 : 0, y: reduceMotion ? 0 : -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl px-4 py-4 text-sm font-semibold text-center"
                        role="status"
                      >
                        Payment declared — we will verify your cryptocurrency transfer and update your order.
                      </motion.div>
                    )}
                  </motion.div>
                ) : (
                  <p className="text-steel-600 mt-6 max-w-sm mx-auto font-medium">
                    An admin will contact you shortly via email with transfer details.
                  </p>
                )}
                <div className="mt-12 flex flex-col sm:flex-row gap-4 justify-center">
                  {user ? (
                    <Button type="button" size="lg" onClick={() => navigate('/orders')} className="h-auto px-10 py-4">
                      View My History
                    </Button>
                  ) : (
                    <div className="p-4 bg-brand-50 rounded-2xl text-navy-900 text-[10px] font-bold max-w-xs mx-auto border border-brand-100">
                      Please save your Order ID above. Since you checked out as a guest, this is your primary reference for correspondence.
                    </div>
                  )}
                  <Button type="button" variant="outline" size="lg" onClick={() => navigate('/')} className="h-auto px-10 py-4">
                    Continue Research
                  </Button>
                </div>
                <div className="mt-8 pt-6 border-t border-brand-100 flex justify-center">
                  <ContactChannelButtons
                    variant="inline"
                    location="order"
                    pageType="order_confirmation"
                    caption="Need help with your order?"
                    params={{
                      ctx: placedOrderContactToken ? 'order' : 'general',
                      orderToken: placedOrderContactToken,
                      path: '/checkout',
                      title: 'Order Confirmation',
                    }}
                  />
                </div>
              </div>
              </CheckoutStepPanel>
            )}
            </AnimatePresence>
          </div>
        </div>

        {/* Sidebar / Summary */}
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-white p-8 rounded-[2rem] shadow-sm border border-brand-100 sticky top-24">
            <h2 className="text-xs font-black uppercase tracking-widest text-silver-400 mb-6">Price Synthesis</h2>
            <div className="space-y-3">
              <div className="flex justify-between text-sm font-bold text-steel-600">
                <span>Subtotal</span>
                <span>{formatCurrency(lockedTotals?.subtotal ?? subtotalValue)}</span>
              </div>
              {(lockedTotals?.wholesaleSavings ?? wholesaleSavingsValue) > 0 && (
                <div className="flex justify-between text-sm font-black text-emerald-600">
                  <span>Wholesale Tier Savings</span>
                  <span>−{formatCurrency(lockedTotals?.wholesaleSavings ?? wholesaleSavingsValue)}</span>
                </div>
              )}
              {(lockedTotals?.promoDiscount ?? promoDiscountValue) > 0 && (
                <div className="flex justify-between text-sm font-black text-emerald-500">
                  <span>
                    {orderPricing.promoCodeApplied
                      ? `Promo (${orderPricing.promoCodeApplied}${orderPricing.seasonalPromo.promoDiscountPercent ? ` −${orderPricing.seasonalPromo.promoDiscountPercent}%` : ''})`
                      : 'Promo Discount'}
                  </span>
                  <span>-{formatCurrency(lockedTotals?.promoDiscount ?? promoDiscountValue)}</span>
                </div>
              )}
              {(lockedTotals?.cryptoDiscount ?? cryptoDiscountValue) > 0 && (
                <div className="flex justify-between text-sm font-black text-emerald-500">
                  <span>{t('cryptoDiscount.summaryLabel', { percent: CRYPTO_PAYMENT_DISCOUNT_PERCENT })}</span>
                  <span>-{formatCurrency(lockedTotals?.cryptoDiscount ?? cryptoDiscountValue)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-steel-600">
                <span>Logistic Costs</span>
                <span>{formatCurrency(lockedTotals?.shippingCost ?? shippingCost)}</span>
              </div>
              <div className="pt-4 border-t border-brand-100 flex justify-between items-end">
                <span className="text-sm font-black text-navy-950 uppercase">Total Payable</span>
                <span className="text-2xl font-black text-brand-600 leading-none tabular-nums">
                  <motion.span
                    key={lockedTotals?.finalTotal ?? finalTotalValue}
                    initial={{ opacity: reduceMotion ? 1 : 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: reduceMotion ? 0 : 0.2 }}
                    className="inline-block"
                  >
                    {formatCurrency(lockedTotals?.finalTotal ?? finalTotalValue)}
                  </motion.span>
                </span>
              </div>
            </div>

            {step < 3 && (
              <div className="mt-8 pt-8 border-t border-brand-100">
                {!showPromo ? (
                   <button type="button" onClick={() => setShowPromo(true)} className="text-[10px] font-black text-brand-600 uppercase tracking-widest hover:underline motion-safe:active:scale-95">Apply Reference Code?</button>
                ) : (
                  <motion.div {...promoMotion} className="space-y-2">
                    <div className="flex gap-2">
                      <label htmlFor="checkout-promo-code" className="sr-only">Promotion code</label>
                      <input
                        id="checkout-promo-code"
                        type="text"
                        placeholder={PRIMARY_PROMO_CODE}
                        value={promoCode}
                        onChange={e => setPromoCode(e.target.value)}
                        aria-invalid={promoError ? true : undefined}
                        aria-describedby={promoError ? 'checkout-promo-code-error' : undefined}
                        className={cn(
                          'flex-1 p-3 bg-mist-50 rounded-xl outline-none text-xs font-black',
                          'transition-[box-shadow,border-color] duration-200',
                          promoError
                            ? 'border border-error ring-2 ring-error/30'
                            : 'border border-transparent',
                        )}
                      />
                      <Button type="button" variant="secondary" size="sm" onClick={applyPromo} className="h-auto px-4 py-2 text-[10px] uppercase tracking-widest">
                        Apply
                      </Button>
                    </div>
                    <FormError message={promoError} id="checkout-promo-code-error" className="text-[10px]" />
                    {promoDiscountValue > 0 && <p className="text-[10px] text-emerald-500 font-bold">✓ Reference Code Accepted</p>}
                  </motion.div>
                )}
              </div>
            )}

            <div className="mt-8 grid grid-cols-2 gap-3">
               <div className="bg-mist-50 p-3 rounded-2xl flex flex-col items-center justify-center text-center">
                  <Shield className="w-5 h-5 text-brand-600 mb-1" />
                  <p className="text-[8px] font-black uppercase text-navy-950">SSL Secure</p>
               </div>
               <div className="bg-mist-50 p-3 rounded-2xl flex flex-col items-center justify-center text-center">
                  <CheckCircle className="w-5 h-5 text-emerald-500 mb-1" />
                  <p className="text-[8px] font-black uppercase text-navy-950">Protected</p>
               </div>
            </div>
          </div>
        </div>
      </div>
      </Container>
    </div>
  );
}
