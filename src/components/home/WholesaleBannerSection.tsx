import { ArrowRight, Layers, ShieldCheck, Truck } from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { Container, Reveal, buttonClassName } from '../../design-system';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { trackWholesaleEvent } from '../../lib/analytics';

export function WholesaleBannerSection() {
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  if (!wholesaleConfig.enabled) return null;

  const maxDiscount = Math.max(
    ...wholesaleConfig.defaultTiers.map((t) => t.discountPercent),
    15,
  );

  return (
    <section className="py-10 md:py-14 bg-mist-50 border-y border-brand-100">
      <Container>
        <Reveal className="rounded-3xl bg-gradient-to-br from-navy-950 via-navy-900 to-brand-900 text-white p-6 sm:p-10 shadow-elevated relative overflow-hidden">
          <div
            className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-brand-400/20 blur-3xl pointer-events-none"
            aria-hidden
          />
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <p className="inline-flex items-center gap-2 rounded-full bg-brand-400/15 border border-brand-300/30 px-3 py-1 text-caption text-brand-200">
                <Layers className="h-3.5 w-3.5" aria-hidden />
                Wholesale &amp; Bulk Ordering
              </p>
              <h2 className="text-h2 font-display font-bold text-white">
                Save up to {maxDiscount}% on bulk peptide orders
              </h2>
              <p className="text-sm md:text-base text-silver-400 leading-relaxed max-w-xl">
                Public tiered pricing starting at {wholesaleConfig.globalMoq} units — no gatekeeping or
                approval delays. Combine quantities with our quick bulk order builder and check out in EUR.
              </p>
              <div className="flex flex-wrap gap-4 pt-1 text-xs text-brand-100 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-brand-300" aria-hidden />
                  Batch COA verified
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="h-4 w-4 text-brand-300" aria-hidden />
                  Free EU shipping €500+
                </span>
              </div>
            </div>
            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3 lg:justify-end">
              <LocaleLink
                to="/wholesale"
                onClick={() => trackWholesaleEvent('wholesale_nav_click', { source: 'home_banner' })}
                className={buttonClassName({ size: 'lg', className: 'min-h-[48px] whitespace-nowrap' })}
              >
                Open Wholesale Portal
                <ArrowRight className="h-4 w-4" aria-hidden />
              </LocaleLink>
              <LocaleLink
                to="/shop?wholesale=1"
                onClick={() => trackWholesaleEvent('wholesale_nav_click', { source: 'home_banner_shop' })}
                className={buttonClassName({
                  variant: 'ghost',
                  size: 'lg',
                  className: 'min-h-[48px] border border-white/20 text-white hover:bg-white/10 whitespace-nowrap',
                })}
              >
                Filter bulk catalog
              </LocaleLink>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
