import { useEffect, useState } from 'react';
import { ArrowRight, Snowflake, X } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  isCampaignLive,
} from '../../../shared/seasonalPromo';
import { PromoCountdown } from './PromoCountdown';
import { trackPromoEvent } from '../../lib/analytics';

const DISMISS_KEY = 'rp-eu-winter-2026-bar-dismissed';

export function SeasonalAnnouncementBar() {
  const live = isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === '1');
    } catch {
      // ignore
    }
  }, []);

  if (!live || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="bg-navy-950 text-white border-b border-brand-500/30 min-h-[38px] flex items-center"
      role="region"
      aria-label={ACTIVE_SEASONAL_CAMPAIGN.name}
    >
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Snowflake className="h-3.5 w-3.5 shrink-0 text-brand-300" aria-hidden />
          <p className="truncate font-medium">
            <strong className="font-bold text-brand-200">{ACTIVE_SEASONAL_CAMPAIGN.shortLabel}:</strong> Spend €150+ save{' '}
            <strong className="font-bold">10%</strong>, €300+ save <strong className="font-bold">15%</strong> (
            <code className="font-mono text-brand-200">{ACTIVE_SEASONAL_CAMPAIGN.code}</code>) + Free EU/UK shipping from €
            {ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur}
          </p>
          <PromoCountdown
            endsAt={ACTIVE_SEASONAL_CAMPAIGN.endsAt}
            variant="pill"
            className="hidden md:inline-flex shrink-0"
          />
          <LocaleLink
            to="/deals?utm_source=storefront&utm_medium=announcement_bar&utm_campaign=winter-lab-2026"
            onClick={() =>
              trackPromoEvent('promo_click', {
                campaign_id: ACTIVE_SEASONAL_CAMPAIGN.id,
                location: 'announcement_bar',
              })
            }
            className="inline-flex items-center gap-1 font-bold underline underline-offset-2 text-brand-200 hover:text-white whitespace-nowrap shrink-0"
          >
            View deals
            <ArrowRight className="h-3 w-3" aria-hidden />
          </LocaleLink>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-md text-brand-200 hover:text-white hover:bg-white/10 shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center"
          aria-label="Dismiss seasonal promotion bar"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
