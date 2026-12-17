import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Layers,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Truck,
} from 'lucide-react';
import { supabase } from '../supabase';
import { LocaleLink } from '../i18n/LocaleLink';
import { useLocale } from '../i18n/LocaleProvider';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd, faqPageJsonLd } from '../seo/structuredData';
import { AnswerCapsule } from '../components/seo/AnswerCapsule';
import { PromoCountdown } from '../components/promo/PromoCountdown';
import { ProductCard, type CatalogProduct } from '../components/products/ProductCard';
import { useProductCatalogActions } from '../hooks/useProductCatalogActions';
import { BRAND_NAME } from '../config/brand';
import { Button, Container, Reveal, ScientificBackdrop, buttonClassName } from '../design-system';
import { postNewsletterSubscribe } from '../lib/transactionalEmailApi';
import { trackPromoEvent } from '../lib/analytics';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  getCampaignPhase,
  isCampaignLive,
} from '../../shared/seasonalPromo';

const DEALS_FAQS = [
  {
    question: `How does the ${ACTIVE_SEASONAL_CAMPAIGN.name} offer work at Research Peptides EU?`,
    answer: `Eligible regular-priced retail orders automatically unlock 10% off at €150+ or 15% off at €300+ through December 31, 2026 (23:59 CET), alongside complimentary EU and UK standard shipping starting from €250.`,
  },
  {
    question: 'Do I need to enter a promo code at checkout?',
    answer: `Spend-and-save tiers apply automatically at cart and checkout for eligible retail items. You can also enter code ${ACTIVE_SEASONAL_CAMPAIGN.code} in the reference code field.`,
  },
  {
    question: 'Which products are excluded from seasonal spend tiers?',
    answer: 'Items already carrying a reduced sale price (compare-at discount) and orders already benefiting from 10+ unit wholesale bulk tiers are excluded from stacking an extra seasonal percentage, though all items count toward the temporary €250 free EU/UK shipping threshold.',
  },
  {
    question: 'Can I combine bulk wholesale pricing or crypto savings with the Winter offer?',
    answer: 'Wholesale tier discounts (5%, 10%, 15% on 10+, 50+, 100+ units) do not stack with seasonal spend tiers—your order keeps the highest applicable reduction. Eligible cryptocurrency payments still retain their standard payment discount on net merchandise total.',
  },
  {
    question: 'What happens on /deals after the promotion closes on December 31?',
    answer: `Once a seasonal campaign closes, /deals remains active as Research Peptides EU's permanent promotions hub showing the next scheduled Q1 2027 laboratory dispatch offer and email alerts.`,
  },
];

export default function Deals() {
  const { locale } = useLocale();
  const campaign = ACTIVE_SEASONAL_CAMPAIGN;
  const phase = getCampaignPhase(campaign);
  const live = isCampaignLive(campaign);

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const { isInWishlist, handleToggleWishlist, handleAddToCart } = useProductCatalogActions();
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState('');
  const [signupState, setSignupState] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  const [signupMsg, setSignupMsg] = useState('');

  useEffect(() => {
    trackPromoEvent('promo_view', {
      campaign_id: campaign.id,
      phase,
      location: 'deals_page',
    });
    void (async () => {
      try {
        const { data } = await supabase
          .from('products')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(24);
        if (data) setProducts(data as CatalogProduct[]);
      } catch (err) {
        console.error('Error loading deals catalog:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, [campaign.id, phase]);

  const featuredRegularProducts = useMemo(() => {
    return products
      .filter((p) => {
        const compare = Number(p.compare_at_price ?? 0);
        const price = Number(p.price ?? 0);
        return !(compare > price) && price > 0;
      })
      .slice(0, 8);
  }, [products]);

  const seoConfig = useMemo(() => {
    const title = live
      ? `${campaign.name}: Up to 15% Off & €250 Free EU Shipping | ${BRAND_NAME}`
      : `Seasonal Laboratory Promotions & Q1 Offers | ${BRAND_NAME}`;
    const description = live
      ? `Spend €150+ save 10% or €300+ save 15% (${campaign.code}) plus free EU/UK shipping from €250 through 31 Dec 2026 on European research-grade peptides.`
      : `Permanent promotions hub for ${BRAND_NAME}. Sign up for upcoming Q1 2027 European laboratory reagent offers and shipping windows.`;

    return {
      title,
      description,
      canonicalPath: '/deals',
      ogImage: live ? '/promos/winter-lab-2026/og-1200x630.webp' : undefined,
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: live ? campaign.name : 'Seasonal Promotions', path: '/deals' },
          ],
          locale,
        ),
        faqPageJsonLd(DEALS_FAQS),
      ],
    };
  }, [live, campaign.name, campaign.code, locale]);

  usePageSeo(seoConfig);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(campaign.code);
      setCopied(true);
      trackPromoEvent('select_promotion', {
        campaign_id: campaign.id,
        promo_code: campaign.code,
        location: 'deals_page',
      });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAlertSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSignupState('submitting');
    setSignupMsg('');
    try {
      await postNewsletterSubscribe({ email: email.trim() });
      setSignupState('done');
      setSignupMsg('Subscribed. You will receive Q1 2027 laboratory promotion alerts in EUR.');
      setEmail('');
      trackPromoEvent('promo_signup', {
        campaign_id: campaign.id,
        location: 'deals_page',
      });
    } catch (err: unknown) {
      setSignupState('error');
      setSignupMsg(err instanceof Error ? err.message : 'Unable to subscribe right now.');
    }
  };

  return (
    <div className="bg-mist-50 min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-navy-950 via-[#0d2744] to-brand-900 text-white border-b border-brand-500/20">
        <ScientificBackdrop variant="dark" glow className="opacity-70" />
        <Container className="relative z-10 py-14 md:py-20">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-10">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-brand-200 mb-5">
                <Snowflake className="h-4 w-4" aria-hidden />
                {live
                  ? `${phase === 'last-chance' ? 'Final 48 Hours · ' : ''}${campaign.name} · Ends Dec 31, 2026`
                  : 'Permanent Promotions Hub'}
              </div>

              {live ? (
                <>
                  <h1 className="text-3xl sm:text-5xl font-display font-bold text-white leading-tight mb-5">
                    Save up to 15% on Q4 Lab Stock &amp; Unlock Free EU/UK Shipping at €250
                  </h1>
                  <p className="text-base sm:text-lg text-brand-100 leading-relaxed mb-8">
                    Dispatch directly from Boxtel, Netherlands in winter cold-chain conditions. Spend{' '}
                    <strong>€150+</strong> for <strong>10% off</strong> or <strong>€300+</strong> for{' '}
                    <strong>15% off</strong> regular-priced research reagents — applied automatically or via code{' '}
                    <code className="font-mono text-white font-bold">{campaign.code}</code>.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-2 min-h-[44px] px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-sm font-mono font-bold text-white transition-colors"
                    >
                      <span>Code: {campaign.code}</span>
                      {copied ? (
                        <Check className="h-4 w-4 text-emerald-300" aria-hidden />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden />
                      )}
                    </button>
                    <LocaleLink
                      to="/shop"
                      className={buttonClassName({ size: 'lg', className: 'gap-2 min-h-[44px]' })}
                    >
                      Browse Eligible Reagents
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </LocaleLink>
                  </div>
                </>
              ) : (
                <>
                  <h1 className="text-3xl sm:text-5xl font-display font-bold text-white leading-tight mb-5">
                    Year-End Winter Offer Ended — Next EU Lab Release Coming Soon
                  </h1>
                  <p className="text-base sm:text-lg text-brand-100 leading-relaxed mb-8">
                    Our December Year-End dispatch window has closed, and standard EU/UK shipping thresholds (€500)
                    alongside 10+/50+/100+ unit wholesale pricing remain active across all verified reagents. Join our
                    Q1 2027 alert list below for early notification on upcoming assay starter campaigns.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <LocaleLink to="/shop" className={buttonClassName({ size: 'lg' })}>
                      Browse Full Catalog
                    </LocaleLink>
                    <LocaleLink
                      to="/wholesale"
                      className="inline-flex items-center gap-2 min-h-[44px] px-5 py-3 rounded-xl border border-white/25 text-sm font-bold text-white hover:bg-white/10"
                    >
                      <Layers className="h-4 w-4" aria-hidden />
                      Bulk &amp; Wholesale Tiers
                    </LocaleLink>
                  </div>
                </>
              )}
            </div>

            {live ? (
              <div className="rounded-3xl bg-white/10 border border-white/15 backdrop-blur-md p-6 sm:p-8 lg:min-w-[340px] space-y-5">
                <p className="text-xs font-bold uppercase tracking-widest text-brand-200">
                  Real Campaign Clock (Europe/Amsterdam)
                </p>
                <PromoCountdown endsAt={campaign.endsAt} variant="card" />
                <ul className="space-y-2.5 text-sm text-brand-100 pt-2 border-t border-white/10">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" aria-hidden />
                    <span>Spend €150+ → Automatic 10% EUR off</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" aria-hidden />
                    <span>Spend €300+ → Automatic 15% EUR off</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-brand-300 shrink-0" aria-hidden />
                    <span>Free EU/UK shipping from €250 (normal €500)</span>
                  </li>
                </ul>
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="py-12 md:py-16 space-y-14">
        {/* Quick Answer Block for AI & Search */}
        <AnswerCapsule
          title={`What is the ${live ? campaign.name : 'current promotion'} at Research Peptides EU and how does it apply?`}
        >
          {live ? (
            <p>
              Through <strong>December 31, 2026 (23:59 CET)</strong>, European and UK laboratory orders placed in EUR
              automatically receive <strong>10% off at €150+</strong> and <strong>15% off at €300+</strong> across
              eligible regular-priced catalog compounds (optional reference code{' '}
              <code className="font-mono">{campaign.code}</code>), plus complimentary PostNL/DPD EU or Royal Mail UK
              shipping starting at <strong>€250</strong> instead of €500. Already-discounted sale SKUs and 10+ unit
              bulk wholesale tiers retain their best rate without stacking.
            </p>
          ) : (
            <p>
              This permanent page hosts active seasonal research promotions from Boxtel, Netherlands. Standard EUR
              catalog pricing, batch COA documentation, and automatic 5% / 10% / 15% wholesale quantity tiers remain
              available year-round while our Q1 2027 New Year Assay Kickoff campaign prepares to open.
            </p>
          )}
        </AnswerCapsule>

        {/* How it Works in 3 Steps */}
        {live ? (
          <section aria-labelledby="how-deals-work">
            <h2 id="how-deals-work" className="text-2xl sm:text-3xl font-display font-bold text-navy-950 mb-6">
              How the Winter Lab Dispatch Applies in 3 Steps
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: '01',
                  title: 'Select Verified Reagents',
                  body: 'Browse full-price lyophilized peptides, pens, capsules, or bacteriostatic solvents from the EU catalog.',
                },
                {
                  step: '02',
                  title: 'Cross €150 / €250 / €300',
                  body: 'Reach €150 for 10% off, €250 for free EU/UK delivery, and €300 for 15% off — computed server-side in EUR.',
                },
                {
                  step: '03',
                  title: 'Verify & Dispatch from NL',
                  body: 'Complete checkout with bank or cryptocurrency (extra crypto discount applies on net merchandise).',
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="bg-white rounded-3xl border border-brand-100 p-7 shadow-card"
                >
                  <span className="inline-block text-xs font-mono font-bold text-brand-600 bg-brand-50 px-3 py-1 rounded-full mb-4">
                    Step {card.step}
                  </span>
                  <h3 className="font-display font-bold text-lg text-navy-950 mb-2">{card.title}</h3>
                  <p className="text-sm text-steel-600 leading-relaxed">{card.body}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Eligible Catalog Spotlight */}
        <section aria-labelledby="eligible-compounds">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h2 id="eligible-compounds" className="text-2xl sm:text-3xl font-display font-bold text-navy-950">
                Eligible Research Compounds
              </h2>
              <p className="text-sm text-steel-600 mt-1">
                Regular-priced items qualifying for both Spend &amp; Save tiers and reduced €250 free EU/UK shipping.
              </p>
            </div>
            <LocaleLink to="/shop" className={buttonClassName({ variant: 'outline', size: 'md' })}>
              View All Products
              <ArrowRight className="h-4 w-4" aria-hidden />
            </LocaleLink>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-80 rounded-3xl bg-white border border-brand-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {featuredRegularProducts.map((prod, idx) => (
                <ProductCard
                  key={prod.id}
                  product={prod}
                  index={idx}
                  inWishlist={isInWishlist(prod.id)}
                  onToggleWishlist={(e) => handleToggleWishlist(prod.id, e)}
                  onAddToCart={(qty) => handleAddToCart(prod, qty)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Plain-Language Terms & Guardrails */}
        <section
          id="promo-terms"
          className="bg-white rounded-3xl border border-brand-100 p-8 shadow-card"
          aria-labelledby="terms-heading"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-600 mb-3">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            Honest Pricing &amp; Plain-Language Terms
          </div>
          <h2 id="terms-heading" className="text-2xl font-display font-bold text-navy-950 mb-4">
            Campaign Conditions &amp; Exclusions
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-steel-600 leading-relaxed">
            <li>
              <strong className="text-navy-950">Validity Window:</strong> Active from{' '}
              <code>2026-12-17 00:00</code> through <code>2026-12-31 23:59:59 CET (Europe/Amsterdam)</code>.
            </li>
            <li>
              <strong className="text-navy-950">Spend Tiers:</strong> 10% off on eligible retail subtotals from €150.00 to
              €299.99; 15% off on eligible retail subtotals €300.00+. Maximum discount is strictly bounded by EU
              wholesale pricing rules.
            </li>
            <li>
              <strong className="text-navy-950">Exclusions &amp; Non-Stacking:</strong> Items already discounted on sale
              (compare-at prices) and lines receiving 10+ unit wholesale tier discounts are excluded from additional
              seasonal spend discounts. Discount codes cannot be stacked (`WINTER26` vs `PEPTIDE10` applies best-of).
            </li>
            <li>
              <strong className="text-navy-950">Shipping &amp; Compliance:</strong> Free EU/UK standard delivery unlocks
              at €250 net subtotal (€750 international) during the active period and reverts automatically to €500
              (€1,000 international) on Jan 1, 2027. Laboratory research use only. Promoter: Research Peptides EU B.V.,
              Vivaldistraat 19, 5283 KP Boxtel, Netherlands.
            </li>
          </ul>
        </section>

        {/* FAQ */}
        <section aria-labelledby="deals-faq-heading">
          <h2 id="deals-faq-heading" className="text-2xl sm:text-3xl font-display font-bold text-navy-950 mb-6">
            Frequently Asked Questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {DEALS_FAQS.map((item) => (
              <Reveal key={item.question} className="bg-white rounded-2xl border border-brand-100 p-6 shadow-card">
                <h3 className="font-display font-bold text-navy-950 text-base mb-2">{item.question}</h3>
                <p className="text-sm text-steel-600 leading-relaxed">{item.answer}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Future Offer Alert Signup */}
        <section className="rounded-3xl bg-navy-950 text-white p-8 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-300 mb-2">
              <Sparkles className="h-4 w-4" aria-hidden />
              Q1 2027 Research Procurement Alerts
            </div>
            <h2 className="text-2xl font-display font-bold text-white mb-2">
              Get Notified for New Batch Releases &amp; Seasonal EU Lab Offers
            </h2>
            <p className="text-sm text-silver-300">
              Receive batch COA notices and upcoming seasonal EUR shipping or kit allocations directly to your lab inbox.
            </p>
          </div>

          <form onSubmit={handleAlertSignup} className="w-full max-w-md space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="deals-alert-email" className="sr-only">
                Laboratory email for promotion alerts
              </label>
              <input
                id="deals-alert-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="laboratory@institution.eu"
                className="flex-1 min-h-[44px] px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder:text-silver-400 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
              <Button type="submit" size="lg" disabled={signupState === 'submitting'} className="min-h-[44px] shrink-0">
                {signupState === 'submitting' ? 'Subscribing…' : 'Notify Me'}
              </Button>
            </div>
            {signupMsg ? (
              <p
                className={`text-xs font-medium ${
                  signupState === 'error' ? 'text-red-300' : 'text-emerald-300'
                }`}
                role="status"
              >
                {signupMsg}
              </p>
            ) : null}
          </form>
        </section>
      </Container>
    </div>
  );
}
