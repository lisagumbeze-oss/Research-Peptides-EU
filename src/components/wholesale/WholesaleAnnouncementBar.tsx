import { useEffect, useState } from 'react';
import { ArrowRight, Layers, X } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { trackWholesaleEvent } from '../../lib/analytics';
import { ACTIVE_SEASONAL_CAMPAIGN, isCampaignLive } from '../../../shared/seasonalPromo';

const DISMISS_KEY = 'rp-eu-wholesale-bar-dismissed';

export function WholesaleAnnouncementBar() {
  const wholesaleConfig = useWholesaleStore((s) => s.config);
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
      // ignore storage errors
    }
  }, []);

  if (!wholesaleConfig.enabled || dismissed || isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN)) return null;

  const maxDiscount = Math.max(
    ...wholesaleConfig.defaultTiers.map((t) => t.discountPercent),
    15,
  );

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
      className="bg-brand-600 text-white border-b border-brand-700/60 min-h-[36px] flex items-center"
      role="region"
      aria-label="Wholesale announcement"
    >
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-3.5 w-3.5 shrink-0 text-brand-100" aria-hidden />
          <p className="truncate font-medium">
            <strong className="font-bold">Bulk orders?</strong> Save up to {maxDiscount}% on{' '}
            {wholesaleConfig.globalMoq}+ units across EU laboratory compounds.
          </p>
          <LocaleLink
            to="/wholesale"
            onClick={() => trackWholesaleEvent('wholesale_nav_click', { source: 'announcement_bar' })}
            className="inline-flex items-center gap-1 font-bold underline underline-offset-2 text-white hover:text-brand-100 whitespace-nowrap shrink-0"
          >
            View tiers
            <ArrowRight className="h-3 w-3" aria-hidden />
          </LocaleLink>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-md text-brand-100 hover:text-white hover:bg-brand-700/60 shrink-0"
          aria-label="Dismiss wholesale announcement"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
