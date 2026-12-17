import { Snowflake, Truck } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import {
  ACTIVE_SEASONAL_CAMPAIGN,
  isCampaignLive,
} from '../../../shared/seasonalPromo';
import { PromoCountdown } from './PromoCountdown';

export function ProductPromoBox({
  isOnSale = false,
  isBulkEligible = true,
}: {
  isOnSale?: boolean;
  isBulkEligible?: boolean;
}) {
  if (!isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN)) return null;

  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4 space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-navy-950 uppercase tracking-wider">
          <Snowflake className="h-3.5 w-3.5 text-brand-600" aria-hidden />
          {ACTIVE_SEASONAL_CAMPAIGN.name}
        </span>
        <PromoCountdown
          endsAt={ACTIVE_SEASONAL_CAMPAIGN.endsAt}
          variant="pill"
          className="!bg-navy-950 !text-white"
        />
      </div>
      {isOnSale ? (
        <p className="text-steel-600 leading-relaxed">
          This SKU already carries an active sale price and qualifies toward our temporary{' '}
          <strong className="text-navy-950">€{ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur} Free EU/UK shipping</strong>{' '}
          threshold through Dec 31, 2026.
        </p>
      ) : (
        <p className="text-steel-600 leading-relaxed">
          Automatically save <strong className="text-navy-950">10% on €150+</strong> or{' '}
          <strong className="text-navy-950">15% on €300+</strong> retail orders with{' '}
          <code className="font-mono font-bold text-brand-700">{ACTIVE_SEASONAL_CAMPAIGN.code}</code>
          {isBulkEligible ? ' (or reach 10+ units for wholesale bulk pricing).' : '.'}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-steel-600">
        <span className="inline-flex items-center gap-1 font-medium text-brand-800">
          <Truck className="h-3.5 w-3.5" aria-hidden />
          Free EU/UK shipping from €{ACTIVE_SEASONAL_CAMPAIGN.freeShippingEuEur}
        </span>
        <LocaleLink to="/deals" className="font-bold text-brand-700 hover:underline">
          Offer terms →
        </LocaleLink>
      </div>
    </div>
  );
}
