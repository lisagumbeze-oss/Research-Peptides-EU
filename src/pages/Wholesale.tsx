import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  Layers,
  Lock,
  Package,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { LocaleLink } from '../i18n/LocaleLink';
import { supabase } from '../supabase';
import { SHOP_PRODUCT_COLUMNS } from '../lib/shopCatalogQuery';
import { peekCatalog, rememberCatalog } from '../lib/catalogCache';
import type { CatalogProduct } from '../components/products/ProductCard';
import type { CategoryOption } from '../components/catalog/types';
import { Button, Container, GlassPanel, GlowPanel, Reveal, buttonClassName } from '../design-system';
import { BRAND_NAME, HQ_LOCATION, SUPPORT_EMAIL, WHATSAPP_NUMBER } from '../config/brand';
import { WhatsappIcon } from '../components/icons/WhatsappIcon';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';
import { useWholesaleStore } from '../store/useWholesaleStore';
import { useToastStore } from '../store/useToastStore';
import { trackWholesaleEvent } from '../lib/analytics';
import { cn, formatCurrency } from '../lib/utils';
import type { RestoredInvoiceItem } from '../components/wholesale/BulkOrderBuilder';

const BulkOrderBuilder = lazy(() => import('../components/wholesale/BulkOrderBuilder'));

export default function Wholesale() {
  const { i18n } = useTranslation();
  const locale = i18n.language as LocaleCode;
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const addToast = useToastStore((s) => s.addToast);
  const [searchParams] = useSearchParams();
  const invoiceToken = searchParams.get('invoice') || '';

  const [restoredItems, setRestoredItems] = useState<RestoredInvoiceItem[] | null>(null);
  const [resumeBanner, setResumeBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    invoiceNumber?: string;
    message: string;
    notices?: string[];
  } | null>(null);

  const cached = peekCatalog();
  const readyCatalog = cached?.complete ? cached : null;
  const [products, setProducts] = useState<CatalogProduct[]>(readyCatalog?.products ?? []);
  const [categories, setCategories] = useState<CategoryOption[]>(
    readyCatalog?.categories ?? cached?.categories ?? [],
  );
  const [loading, setLoading] = useState(!readyCatalog);

  // Inquiry form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [productInterest, setProductInterest] = useState('');
  const [estimatedQuantity, setEstimatedQuantity] = useState('500');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // Honeypot
  const [submitting, setSubmitting] = useState(false);
  const [submitState, setSubmitState] = useState<'idle' | 'success' | 'error'>('idle');
  const [submitError, setSubmitError] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    trackWholesaleEvent('wholesale_page_view', { locale });
  }, [locale]);

  // Restore saved proforma invoice selection from ?invoice={token}
  useEffect(() => {
    if (!invoiceToken) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/wholesale/invoices?action=resume&token=${encodeURIComponent(invoiceToken)}`,
          { headers: { Accept: 'application/json' } },
        );
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok || !json.success) {
          setResumeBanner({
            type: 'error',
            message: json?.error || 'This invoice link is invalid or has expired.',
          });
          return;
        }
        setRestoredItems(json.items || []);
        setResumeBanner({
          type: json.priceChanged || (json.notices && json.notices.length > 0) ? 'warning' : 'success',
          invoiceNumber: json.invoiceNumber,
          message:
            json.priceChanged || (json.notices && json.notices.length > 0)
              ? `Restored proforma invoice ${json.invoiceNumber} — live prices or availability have updated since creation.`
              : `Restored proforma invoice ${json.invoiceNumber} in the bulk order builder below.`,
          notices: Array.isArray(json.notices) ? json.notices : [],
        });
        trackWholesaleEvent('invoice_resume', {
          invoice_number: json.invoiceNumber,
          line_count: Array.isArray(json.items) ? json.items.length : 0,
          price_changed: Boolean(json.priceChanged),
        });
      } catch {
        if (!cancelled) {
          setResumeBanner({
            type: 'error',
            message: 'Unable to load that invoice link right now. Please try again.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invoiceToken]);

  useEffect(() => {
    if (readyCatalog) return;
    void (async () => {
      try {
        const [prodResult, catResult] = await Promise.all([
          supabase.from('products').select(SHOP_PRODUCT_COLUMNS).order('title', { ascending: true }),
          supabase.from('categories').select('name, slug').order('name'),
        ]);
        if (!prodResult.error && prodResult.data) {
          const loadedProducts = prodResult.data as CatalogProduct[];
          setProducts(loadedProducts);
          rememberCatalog({
            products: loadedProducts,
            categories: (catResult.data as CategoryOption[] | null) ?? [],
          });
        }
        if (!catResult.error && catResult.data) {
          setCategories(catResult.data as CategoryOption[]);
        }
      } catch (err) {
        console.error('Failed to load wholesale catalog:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, [readyCatalog]);

  const maxDiscount = useMemo(
    () => Math.max(...wholesaleConfig.defaultTiers.map((t) => t.discountPercent), 30),
    [wholesaleConfig.defaultTiers],
  );

  // Use real catalog median price for honest example unit price & money saved on tier cards
  const medianCatalogPrice = useMemo(() => {
    const prices = products
      .map((p) => Number(p.price))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    if (prices.length === 0) return 0;
    return prices[Math.floor(prices.length / 2)];
  }, [products]);

  const faqs = useMemo(
    () => [
      {
        q: `What is the minimum order quantity (MOQ) for wholesale pricing?`,
        a: `Automatic quantity-tier discounts start at ${wholesaleConfig.globalMoq} units on eligible compounds. No separate account approval or login is required — every customer sees tier discounts directly on the catalog, product pages, and bulk order builder.`,
      },
      {
        q: 'How do bulk tier discounts work across variants and mixed carts?',
        a: `Our pricing engine applies quantity tiers (${wholesaleConfig.defaultTiers
          .filter((t) => t.discountPercent > 0)
          .map((t) => `${t.minQty}${t.maxQty ? `–${t.maxQty}` : '+'} units: ${t.discountPercent}% off`)
          .join(', ')}) automatically. ${
          wholesaleConfig.tierCountingMode === 'wholeCart'
            ? 'Units across all wholesale-eligible products in your cart combine toward your tier threshold (mix-and-match).'
            : wholesaleConfig.tierCountingMode === 'perCategory'
              ? 'Units across wholesale-eligible products within the same category combine toward your tier.'
              : 'Each product is priced according to its quantity (across variants when enabled).'
        }`,
      },
      {
        q: 'Can I get an invoice before I pay?',
        a: 'Yes. Select your products and quantities in the Bulk Order Builder, then click "Download your invoice" for a server-validated Proforma Invoice PDF or "Send invoice by email" to receive it with a Resume Order link.',
      },
      {
        q: 'How is shipping handled on large European wholesale orders?',
        a: `All bulk shipments dispatch from our Netherlands facility (${HQ_LOCATION}) with tracked PostNL / DPD EU Standard, EU Express, or UK courier service. Orders over €500 within Europe qualify for complimentary shipping at checkout.`,
      },
      {
        q: 'What are typical lead times for 500+ unit laboratory allocations?',
        a: 'In-stock catalog items ship within 1–2 business days. For custom 500+ unit institutional allocations or dedicated batch reservations, our fulfillment team responds to bulk inquiries within 1 business day with exact lead times and COA lot documentation.',
      },
      {
        q: 'Which payment methods are accepted for bulk orders?',
        a: 'You check out using the standard store flow: Cryptocurrency (BTC, ETH, BCH with an additional 10% merchandise discount) or Bank Transfer (available on orders of €100 or more).',
      },
      {
        q: 'What is your return and replacement policy on bulk shipments?',
        a: 'Unopened research materials in original sealed condition are covered under our Returns & Refunds policy. If any batch arrives damaged in transit, contact support with your order ID and lot details for prompt resolution.',
      },
    ],
    [wholesaleConfig],
  );

  const seoConfig = useMemo(
    () => ({
      title: `Peptide Wholesale & Bulk Orders EU | ${BRAND_NAME}`,
      description: `Peptide wholesale and bulk research peptides from ${BRAND_NAME}. Save up to ${maxDiscount}% on high-purity tested peptides with public EUR tiers and Netherlands dispatch.`,
      canonicalPath: '/wholesale',
      noindex: Boolean(invoiceToken),
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'Wholesale', path: '/wholesale' },
          ],
          locale,
        ),
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.a,
            },
          })),
        },
      ],
    }),
    [locale, maxDiscount, faqs, invoiceToken],
  );

  usePageSeo(seoConfig);

  const whatsappRaw = wholesaleConfig.whatsappNumber || WHATSAPP_NUMBER;
  const whatsappClean = whatsappRaw.replace(/[^\d]/g, '');
  const whatsappHref = whatsappClean
    ? `https://wa.me/${whatsappClean}?text=${encodeURIComponent(
        `Hello ${BRAND_NAME}! I would like to request a wholesale / bulk quote.`,
      )}`
    : null;

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitState('idle');
    setSubmitError('');

    try {
      const res = await fetch('/api/wholesale/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          productInterest,
          estimatedQuantity: Number(estimatedQuantity) || 500,
          message,
          locale,
          website,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }

      trackWholesaleEvent('wholesale_inquiry_submit', {
        estimated_quantity: Number(estimatedQuantity) || 0,
        locale,
      });

      setSubmitState('success');
      addToast('Wholesale inquiry submitted. Our EU supply desk will reply shortly.', 'success');
      setName('');
      setEmail('');
      setPhone('');
      setProductInterest('');
      setEstimatedQuantity('500');
      setMessage('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to submit inquiry right now.';
      setSubmitState('error');
      setSubmitError(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-mist-50">
      {/* 1. Hero */}
      <section className="bg-navy-950 text-white relative overflow-hidden border-b border-brand-900/40">
        <div
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(45,181,163,0.22),transparent_55%)] pointer-events-none"
          aria-hidden
        />
        <Container className="relative z-10 py-14 md:py-20">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-400/30 bg-brand-400/10 px-3.5 py-1 text-caption text-brand-200 mb-5">
              <Layers className="h-3.5 w-3.5" aria-hidden />
              Public EUR Bulk Pricing · Netherlands Distribution
            </p>
            <h1 className="text-display font-display font-bold text-white mb-5">
              Wholesale &amp; Bulk Orders
            </h1>
            <p className="text-base md:text-lg text-silver-400 leading-relaxed mb-8 max-w-2xl">
              Save up to {maxDiscount}% across verified {BRAND_NAME} compounds with transparent quantity
              tiers starting at {wholesaleConfig.globalMoq} units — no gatekeeping, instant checkout.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <a
                href="#bulk-builder"
                className={buttonClassName({ size: 'lg', className: 'min-h-[48px] whitespace-nowrap' })}
              >
                Shop wholesale products
                <ArrowRight className="h-4 w-4" aria-hidden />
              </a>
              <a
                href="#wholesale-inquiry"
                className={buttonClassName({
                  variant: 'ghost',
                  size: 'lg',
                  className: 'min-h-[48px] border border-white/20 text-white hover:bg-white/10 whitespace-nowrap',
                })}
              >
                Ask about large orders
              </a>
            </div>
          </div>
        </Container>
      </section>

      {/* 2. Tier pricing table */}
      <section className="py-12 md:py-16 border-b border-brand-100 bg-white">
        <Container>
          <div className="max-w-2xl mb-8">
            <p className="text-caption text-brand-600 mb-2">Transparent Volume Structure</p>
            <h2 className="text-h2 font-display font-bold text-navy-950">
              Automatic Quantity Tier Discounts
            </h2>
            <p className="text-sm text-steel-600 mt-2">
              Every eligible catalog product automatically unlocks lower unit pricing in EUR as you scale quantity.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {wholesaleConfig.defaultTiers.map((tier) => {
              const rangeLabel =
                tier.maxQty == null ? `${tier.minQty}+ units` : `${tier.minQty}–${tier.maxQty} units`;
              const isBestValue = tier.discountPercent >= maxDiscount && tier.discountPercent > 0;
              const isMostPopular = tier.id === 'bulk-2' || (!isBestValue && tier.minQty === 12);
              const sampleUnitPrice =
                medianCatalogPrice > 0
                  ? Math.round(medianCatalogPrice * (100 - tier.discountPercent)) / 100
                  : 0;
              const sampleQty = tier.minQty;
              const exampleSavings =
                medianCatalogPrice > 0 && tier.discountPercent > 0
                  ? Math.round((medianCatalogPrice - sampleUnitPrice) * sampleQty * 100) / 100
                  : 0;
              const freeShipUnlocked =
                wholesaleConfig.bulkFreeShippingMinUnits > 0 &&
                tier.minQty >= wholesaleConfig.bulkFreeShippingMinUnits;
              return (
                <div
                  key={tier.id}
                  className={cn(
                    'rounded-2xl border p-6 flex flex-col justify-between transition-shadow relative',
                    isBestValue
                      ? 'border-brand-500 bg-gradient-to-br from-brand-50 to-white shadow-elevated'
                      : isMostPopular
                        ? 'border-navy-950/30 bg-white shadow-glow'
                        : 'border-brand-100 bg-mist-50/70 shadow-card',
                  )}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
                        {tier.label}
                        {isBestValue ? ' · Best value' : isMostPopular ? ' · Most popular' : ''}
                      </span>
                      {tier.discountPercent > 0 ? (
                        <span className="rounded-full bg-brand-500 text-white text-xs font-bold px-2.5 py-0.5">
                          Save {tier.discountPercent}%
                        </span>
                      ) : (
                        <span className="rounded-full bg-white border border-brand-100 text-steel-600 text-xs font-semibold px-2.5 py-0.5">
                          Standard
                        </span>
                      )}
                    </div>
                    <p className="font-display font-bold text-2xl text-navy-950 tabular-nums">
                      {rangeLabel}
                    </p>
                    {medianCatalogPrice > 0 ? (
                      <p className="text-sm font-semibold text-navy-950 mt-2 tabular-nums">
                        Avg. {formatCurrency(sampleUnitPrice)} / unit
                        {exampleSavings > 0 ? (
                          <span className="block text-xs font-bold text-success mt-0.5">
                            Save ~{formatCurrency(exampleSavings)} at {sampleQty} units
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                  <p className="text-xs text-steel-600 mt-4">
                    {tier.discountPercent > 0
                      ? `Applied automatically${
                          freeShipUnlocked ? ` + Free EU/UK shipping (${wholesaleConfig.bulkFreeShippingMinUnits}+ units)` : ''
                        }.`
                      : `Standard retail catalog pricing (no bulk unit MOQ; €100 minimum order total applies).`}
                  </p>
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* 3. How it works */}
      <section className="py-12 md:py-16">
        <Container>
          <div className="max-w-2xl mb-8">
            <p className="text-caption text-brand-600 mb-2">Streamlined Procurement</p>
            <h2 className="text-h2 font-display font-bold text-navy-950">How Wholesale Ordering Works</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: '01',
                title: 'Choose products',
                desc: 'Browse the catalog or filter directly inside the bulk order builder below.',
              },
              {
                step: '02',
                title: 'Set quantities',
                desc: `Reach ${wholesaleConfig.globalMoq}+ units per compound (or across variants) to unlock tier pricing.`,
              },
              {
                step: '03',
                title: 'Checkout as usual',
                desc: 'Add to your standard cart and pay via Cryptocurrency (-10%) or Bank Transfer.',
              },
              {
                step: '04',
                title: 'Fast EU delivery',
                desc: 'Dispatched from Boxtel, Netherlands with tracked European and UK logistics.',
              },
            ].map((item) => (
              <GlassPanel key={item.step} variant="light" padding="md" className="shadow-card">
                <span className="font-mono text-xs font-bold text-brand-600 block mb-2">
                  STEP {item.step}
                </span>
                <h3 className="font-display font-bold text-navy-950 text-base mb-1.5">{item.title}</h3>
                <p className="text-sm text-steel-600 leading-relaxed">{item.desc}</p>
              </GlassPanel>
            ))}
          </div>
        </Container>
      </section>

      {/* 4. Bulk order builder (code-split) */}
      <section id="bulk-builder" className="py-12 md:py-16 bg-white border-y border-brand-100 scroll-mt-24">
        <Container>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-caption text-brand-600 mb-2">Interactive Quick Order</p>
              <h2 className="text-h2 font-display font-bold text-navy-950">Bulk Order Builder</h2>
              <p className="text-sm text-steel-600 mt-1.5">
                Enter quantities across multiple compounds, paste SKU/slug lines, and add everything to your cart in one click.
              </p>
            </div>
            <LocaleLink
              to="/shop?wholesale=1"
              className="text-sm font-bold text-brand-700 hover:text-brand-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Browse wholesale grid in Shop
              <ArrowRight className="h-4 w-4" aria-hidden />
            </LocaleLink>
          </div>

          {resumeBanner ? (
            <div
              role={resumeBanner.type === 'error' ? 'alert' : 'status'}
              className={cn(
                'mb-6 rounded-2xl border p-4 text-sm space-y-1.5',
                resumeBanner.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : resumeBanner.type === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900',
              )}
            >
              <p className="flex items-center gap-2 font-bold">
                {resumeBanner.type === 'error' || resumeBanner.type === 'warning' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                )}
                {resumeBanner.message}
              </p>
              {resumeBanner.notices && resumeBanner.notices.length > 0 ? (
                <ul className="list-disc pl-6 text-xs space-y-0.5">
                  {resumeBanner.notices.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <Suspense
            fallback={
              <div className="h-64 rounded-2xl bg-mist-50 border border-brand-100 animate-pulse" />
            }
          >
            <BulkOrderBuilder
              products={products}
              categories={categories}
              loading={loading}
              locale={locale}
              restoredItems={restoredItems}
              resumedFromInvoiceNumber={resumeBanner?.invoiceNumber || null}
            />
          </Suspense>
        </Container>
      </section>

      {/* 5. Benefits, trust & substantive SEO guide (300-600 words) */}
      <section className="py-12 md:py-16">
        <Container>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
              {[
                {
                  icon: ShieldCheck,
                  title: 'HPLC & COA Batch Integrity',
                  text: 'Analytical verification across catalog lots with transparent documentation in our COA Library.',
                },
                {
                  icon: Truck,
                  title: 'Netherlands EU Fulfillment',
                  text: 'Complimentary European shipping on qualifying orders over €500, dispatched directly from Boxtel, NL.',
                },
                {
                  icon: Lock,
                  title: 'Verified Checkout Methods',
                  text: 'Pay seamlessly via BTC / ETH / BCH (with an extra 10% crypto subtotal discount) or SEPA Bank Transfer (€100+).',
                },
                {
                  icon: Package,
                  title: 'Clear Return Protection',
                  text: 'Covered by our transparent refund and replacement policy for sealed laboratory items.',
                },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-2xl bg-white border border-brand-100 p-5 shadow-card flex gap-4">
                  <div className="h-10 w-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-navy-950 text-sm mb-1">{title}</h3>
                    <p className="text-xs text-steel-600 leading-relaxed">{text}</p>
                  </div>
                </div>
              ))}
            </div>

            <article className="lg:col-span-7 rounded-3xl bg-white border border-brand-100 p-6 sm:p-8 md:p-10 shadow-card space-y-4 text-sm text-steel-600 leading-relaxed">
              <div className="inline-flex items-center gap-2 text-caption text-brand-600">
                <FlaskConical className="h-4 w-4" aria-hidden />
                European Laboratory Bulk Supply Guide
              </div>
              <h2 className="text-h2 font-display font-bold text-navy-950">
                Bulk Research Peptides in EUR — Built for European Laboratories
              </h2>
              <p>
                {BRAND_NAME} supplies institutional laboratories, university research groups, and independent
                analytical facilities across the Netherlands, Germany, France, Spain, Italy, and the UK with
                transparent peptide wholesale pricing in EUR. Unlike traditional wholesale portals that lock bulk rates
                behind manual account approvals, our public quantity-tier system displays exact volume pricing
                for every compound directly on the storefront.
              </p>
              <p>
                When your team orders {wholesaleConfig.globalMoq} or more units of a research peptide—such as{' '}
                <LocaleLink to="/product/tirzepatide" className="text-brand-700 font-semibold hover:underline">
                  Tirzepatide
                </LocaleLink>
                ,{' '}
                <LocaleLink to="/product/semaglutide" className="text-brand-700 font-semibold hover:underline">
                  Semaglutide
                </LocaleLink>
                ,{' '}
                <LocaleLink to="/product/retatrutide" className="text-brand-700 font-semibold hover:underline">
                  Retatrutide
                </LocaleLink>
                ,{' '}
                <LocaleLink to="/product/bpc-157" className="text-brand-700 font-semibold hover:underline">
                  BPC-157
                </LocaleLink>
                , or{' '}
                <LocaleLink to="/product/bacteriostatic-water" className="text-brand-700 font-semibold hover:underline">
                  Bacteriostatic Water
                </LocaleLink>
                —the centralized pricing engine applies the matching tier automatically across product pages,
                the bulk order builder, your shopping cart, and server-verified checkout.
              </p>
              <p>
                Explore full compound lines by category including{' '}
                <LocaleLink to="/category/peptides" className="text-brand-700 font-semibold hover:underline">
                  Peptides
                </LocaleLink>
                ,{' '}
                <LocaleLink to="/category/peptide-blends" className="text-brand-700 font-semibold hover:underline">
                  Peptide Blends
                </LocaleLink>
                , and{' '}
                <LocaleLink to="/category/sarms" className="text-brand-700 font-semibold hover:underline">
                  SARMs
                </LocaleLink>
                , review batch documentation in our{' '}
                <LocaleLink to="/coas" className="text-brand-700 font-semibold hover:underline">
                  COA Library
                </LocaleLink>
                , or read our{' '}
                <LocaleLink to="/shipping" className="text-brand-700 font-semibold hover:underline">
                  EU shipping guide
                </LocaleLink>{' '}
                and{' '}
                <LocaleLink to="/refund-returns" className="text-brand-700 font-semibold hover:underline">
                  returns policy
                </LocaleLink>
                . All products are strictly for in-vitro laboratory research use only.
              </p>
            </article>
          </div>
        </Container>
      </section>

      {/* 6. Large-order contact block */}
      <section id="wholesale-inquiry" className="py-12 md:py-16 bg-white border-y border-brand-100 scroll-mt-24">
        <Container>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-5">
              <p className="text-caption text-brand-600">500+ Units &amp; Institutional Desks</p>
              <h2 className="text-h2 font-display font-bold text-navy-950">
                Request a Custom Large-Order Quote
              </h2>
              <p className="text-sm text-steel-600 leading-relaxed">
                Planning an order above 500 units, custom multi-batch reservations, or scheduled quarterly EU
                deliveries? Send your specifications and our Netherlands supply team will respond within 1 business day.
              </p>

              <div className="rounded-2xl bg-mist-50 border border-brand-100 p-5 space-y-3 text-sm">
                <p className="font-semibold text-navy-950">Direct EU Desk</p>
                <p className="text-steel-600">
                  Email:{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-brand-700 font-semibold hover:underline">
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-steel-600">{HQ_LOCATION}</p>
                {whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white font-bold text-sm hover:bg-emerald-600 transition-colors"
                  >
                    <WhatsappIcon className="h-5 w-5" />
                    Chat on WhatsApp
                  </a>
                ) : null}
              </div>
            </div>

            <GlassPanel variant="light" padding="lg" className="lg:col-span-7 shadow-glow">
              <form onSubmit={handleInquirySubmit} className="space-y-4">
                {/* Honeypot anti-spam field */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="wholesale-website">Website</label>
                  <input
                    id="wholesale-website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="wholesale-name" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                      Full Name / Institution *
                    </label>
                    <input
                      id="wholesale-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Dr. Anna de Vries · BioLab NL"
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="wholesale-email" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                      Email Address *
                    </label>
                    <input
                      id="wholesale-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="procurement@lab.eu"
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="wholesale-phone" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                      Phone / WhatsApp (Optional)
                    </label>
                    <input
                      id="wholesale-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+31 6 12345678"
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="wholesale-qty" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                      Estimated Quantity (Units) *
                    </label>
                    <input
                      id="wholesale-qty"
                      type="number"
                      min={1}
                      required
                      value={estimatedQuantity}
                      onChange={(e) => setEstimatedQuantity(e.target.value)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wholesale-product" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                    Compounds of Interest *
                  </label>
                  <input
                    id="wholesale-product"
                    type="text"
                    required
                    value={productInterest}
                    onChange={(e) => setProductInterest(e.target.value)}
                    placeholder="e.g. Tirzepatide 10mg, BPC-157 5mg, Bacteriostatic Water"
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="wholesale-message" className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5">
                    Delivery Country, Schedule &amp; Notes *
                  </label>
                  <textarea
                    id="wholesale-message"
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Include target EU country, required COA documentation, and delivery timeline…"
                    className="w-full px-4 py-3 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                  />
                </div>

                {submitState === 'success' ? (
                  <p
                    role="status"
                    className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-bold text-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                    Inquiry received! A confirmation email has been sent and our wholesale team will reply shortly.
                  </p>
                ) : null}

                {submitState === 'error' ? (
                  <p
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-bold text-red-700"
                  >
                    {submitError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                  className="min-h-[48px]"
                >
                  {submitting ? 'Submitting inquiry…' : 'Submit Wholesale Inquiry'}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Button>
              </form>
            </GlassPanel>
          </div>
        </Container>
      </section>

      {/* 7. FAQ */}
      <section className="py-12 md:py-16">
        <Container className="max-w-4xl">
          <div className="mb-8">
            <p className="text-caption text-brand-600 mb-2">Common Questions</p>
            <h2 className="text-h2 font-display font-bold text-navy-950">Wholesale &amp; Bulk Ordering FAQ</h2>
          </div>
          <div className="space-y-3">
            {faqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-brand-100 bg-white shadow-card overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full min-h-[52px] px-5 py-4 flex items-center justify-between gap-4 text-left font-display font-bold text-navy-950 hover:bg-mist-50 transition-colors"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={cn(
                        'h-5 w-5 text-brand-600 shrink-0 transition-transform',
                        isOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </button>
                  {isOpen ? (
                    <div className="px-5 pb-5 text-sm text-steel-600 leading-relaxed border-t border-brand-50 pt-3">
                      {item.a}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* 8. Final CTA band */}
      <section className="pb-16">
        <Container>
          <GlowPanel glow="brand" scientific className="p-8 md:p-12 text-center">
            <Reveal>
              <p className="text-caption text-brand-300 mb-3">Ready to order in bulk?</p>
              <h2 className="text-h2 font-display font-bold text-white mb-4">
                Build your wholesale shipment or browse the EU catalog
              </h2>
              <p className="text-silver-400 text-sm md:text-base max-w-xl mx-auto mb-6">
                Public tier discounts up to {maxDiscount}% off, plus an extra 10% savings on cryptocurrency checkout.
              </p>
              <div className="flex flex-col sm:flex-row justify-center gap-3">
                <a
                  href="#bulk-builder"
                  className={buttonClassName({ size: 'lg', className: 'min-h-[48px] whitespace-nowrap' })}
                >
                  Open bulk builder
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </a>
                <LocaleLink
                  to="/shop?wholesale=1"
                  className={buttonClassName({
                    variant: 'ghost',
                    size: 'lg',
                    className: 'min-h-[48px] border border-white/20 text-white hover:bg-white/10 whitespace-nowrap',
                  })}
                >
                  View wholesale catalog
                </LocaleLink>
              </div>
            </Reveal>
          </GlowPanel>
        </Container>
      </section>
    </div>
  );
}
