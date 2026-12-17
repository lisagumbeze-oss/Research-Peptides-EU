import { useState } from 'react';
import { ArrowRight, Check, Copy, Snowflake, Truck } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  getCampaignPhase,
  isCampaignLive,
} from '../../../shared/seasonalPromo';
import { PromoCountdown } from './PromoCountdown';
import { Container } from '../../design-system';
import { trackPromoEvent } from '../../lib/analytics';

export function SeasonalPromoBanner() {
  const phase = getCampaignPhase(ACTIVE_SEASONAL_CAMPAIGN);
  const live = isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN);
  const [copied, setCopied] = useState(false);

  if (!live) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(ACTIVE_SEASONAL_CAMPAIGN.code);
      setCopied(true);
      trackPromoEvent('select_promotion', {
        campaign_id: ACTIVE_SEASONAL_CAMPAIGN.id,
        promo_code: ACTIVE_SEASONAL_CAMPAIGN.code,
        location: 'home_hero_banner',
      });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section
      className="bg-gradient-to-br from-navy-950 via-[#0d2744] to-brand-900 text-white border-b border-brand-500/20"
      aria-label={ACTIVE_SEASONAL_CAMPAIGN.name}
    >
      <Container className="py-8 md:py-10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-brand-200 mb-3">
              <Snowflake className="h-3.5 w-3.5" aria-hidden />
              {phase === 'last-chance' ? 'Final 48 Hours · ' : ''}
              {ACTIVE_SEASONAL_CAMPAIGN.name} · Dec 17–31, 2026
            </div>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-white leading-tight mb-2">
              Save up to 15% on Q4 Lab Orders + Free EU &amp; UK Shipping from €
              {ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur}
            </h2>
            <p className="text-sm sm:text-base text-brand-100/90 leading-relaxed">
              Automatically unlocks <strong>10% off €150+</strong> and <strong>15% off €300+</strong> on regular-priced
              research compounds through 31 Dec 2026 (23:59 CET). Lower €250 EU/UK free-shipping threshold active.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-4 shrink-0">
            <PromoCountdown endsAt={ACTIVE_SEASONAL_CAMPAIGN.endsAt} variant="card" />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={copyCode}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-mono font-bold text-white transition-colors"
                aria-label={`Copy seasonal code ${ACTIVE_SEASONAL_CAMPAIGN.code}`}
              >
                <span>Code: {ACTIVE_SEASONAL_CAMPAIGN.code}</span>
                {copied ? <Check className="h-4 w-4 text-emerald-300" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              </button>
              <LocaleLink
                to="/deals?utm_source=homepage&utm_medium=hero_banner&utm_campaign=winter-lab-2026"
                onClick={() =>
                  trackPromoEvent('promo_click', {
                    campaign_id: ACTIVE_SEASONAL_CAMPAIGN.id,
                    location: 'home_hero_banner',
                  })
                }
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-400 text-white text-sm font-bold shadow-glow transition-colors"
              >
                Explore Winter Deals
                <ArrowRight className="h-4 w-4" aria-hidden />
              </LocaleLink>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-brand-200">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Truck className="h-3.5 w-3.5 text-brand-300" aria-hidden />
              Free EU &amp; UK delivery ≥ €{ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur} (normal €500)
            </span>
            <span>Auto-applied at checkout · Code {ACTIVE_SEASONAL_CAMPAIGN.code} optional</span>
          </div>
          <LocaleLink to="/deals#promo-terms" className="underline underline-offset-2 hover:text-white">
            Excludes already-discounted &amp; bulk-tier lines · View full terms
          </LocaleLink>
        </div>
      </Container>
    </section>
  );
}
