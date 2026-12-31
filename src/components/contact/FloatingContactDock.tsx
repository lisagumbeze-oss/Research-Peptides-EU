import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUp } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { stripLocaleFromPath } from '../../i18n/routing';
import {
  buildContactChannelUrl,
  contactChannelsConfig,
  getEnabledChannels,
  isContactExcludedPath,
  trackContactClick,
  useContactContextStore,
  type ContactChannel,
  type ContactLinkParams,
} from '../../lib/contactChannels';
import { ChannelGlyph } from './ContactIconsSprite';
import { useChromeStore } from '../../store/useChromeStore';
import { useCartStore } from '../../store/useCartStore';
import { useSearchStore } from '../../store/useSearchStore';
import { useWizardStore } from '../../store/useWizardStore';
import { cn } from '../../lib/utils';

type FloatingContactDockProps = {
  mobileNavOpen: boolean;
};

export function FloatingContactDock({ mobileNavOpen }: FloatingContactDockProps) {
  const { i18n } = useTranslation();
  const location = useLocation();
  const reduceMotion = useReducedMotion();

  const cookieBannerOpen = useChromeStore((s) => s.cookieBannerOpen);
  const filterDrawerOpen = useChromeStore((s) => s.filterDrawerOpen);
  const ageGateOpen = useChromeStore((s) => s.ageGateOpen);
  const stickyBuyBarOpen = useChromeStore((s) => s.stickyBuyBarOpen);
  const cartOpen = useCartStore((s) => s.isOpen);
  const cartItems = useCartStore((s) => s.items);
  const searchOpen = useSearchStore((s) => s.isOpen);
  const wizardOpen = useWizardStore((s) => s.isOpen);
  const activeContext = useContactContextStore((s) => s.activeContext);

  const [showBackToTop, setShowBackToTop] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const pathWithoutLocale = stripLocaleFromPath(location.pathname);
  const excluded = isContactExcludedPath(pathWithoutLocale);
  const channels = getEnabledChannels();
  const showBackToTopSlot = contactChannelsConfig.dock.backToTop;

  // Hide dock while any modal, drawer, cookie banner, age gate, or mobile menu is open
  const hiddenByOverlay =
    mobileNavOpen ||
    cookieBannerOpen ||
    filterDrawerOpen ||
    ageGateOpen ||
    cartOpen ||
    searchOpen ||
    wizardOpen;

  // IntersectionObserver on a top sentinel (no scroll event listener!)
  useEffect(() => {
    if (!showBackToTopSlot) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowBackToTop(!entry.isIntersecting);
      },
      { root: null, threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [showBackToTopSlot]);

  const dockParams = useMemo((): ContactLinkParams => {
    const lang = i18n.language || 'en';
    const pageTitle = typeof document !== 'undefined' ? document.title : 'Research Peptides EU';

    if (activeContext) {
      return {
        ctx: activeContext.ctx,
        productId: activeContext.productId,
        slug: activeContext.slug,
        variantId: activeContext.variantId,
        quantity: activeContext.quantity,
        category: activeContext.category,
        items: activeContext.items,
        invoiceNumber: activeContext.invoiceNumber,
        orderToken: activeContext.orderToken,
        path: location.pathname,
        title: activeContext.productTitle || pageTitle,
        lang,
        location: 'dock',
      };
    }

    if (pathWithoutLocale === '/cart' && cartItems.length > 0) {
      return {
        ctx: 'cart',
        items: cartItems.slice(0, 10).map((it) => ({
          id: it.productId,
          qty: it.quantity,
          variant: it.specification,
        })),
        path: location.pathname,
        title: pageTitle,
        lang,
        location: 'dock',
      };
    }

    if (pathWithoutLocale === '/wholesale') {
      return {
        ctx: 'wholesale',
        path: location.pathname,
        title: pageTitle,
        lang,
        location: 'dock',
      };
    }

    return {
      ctx: 'general',
      path: location.pathname,
      title: pageTitle,
      lang,
      location: 'dock',
    };
  }, [activeContext, cartItems, i18n.language, location.pathname, pathWithoutLocale]);

  const handleBackToTop = () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    const main = document.getElementById('main-content');
    if (main) {
      main.focus({ preventScroll: true });
    }
  };

  if (excluded || (channels.length === 0 && !showBackToTopSlot)) {
    return null;
  }

  const sideClass =
    contactChannelsConfig.dock.side === 'right'
      ? 'right-3 sm:right-4'
      : 'left-3 sm:left-4';

  const colorFor = (channel: ContactChannel) => {
    if (contactChannelsConfig.iconStyle === 'mono') {
      return 'bg-navy-950 hover:bg-navy-900 text-white';
    }
    if (contactChannelsConfig.iconStyle === 'themed') {
      return 'bg-brand-600 hover:bg-brand-700 text-white';
    }
    return channel === 'whatsapp'
      ? 'bg-[#1D9F4F] hover:bg-[#178742] text-white'
      : 'bg-[#1D8CC8] hover:bg-[#1676AB] text-white';
  };

  const labelFor = (channel: ContactChannel) => {
    const prod = activeContext?.productTitle;
    if (prod) {
      return channel === 'whatsapp'
        ? `Chat on WhatsApp about ${prod}`
        : `Message us on Telegram about ${prod}`;
    }
    return channel === 'whatsapp' ? 'Chat on WhatsApp' : 'Message us on Telegram';
  };

  const sentinelHeight = Math.max(100, contactChannelsConfig.dock.showAfterScrollPx || 300);

  return (
    <>
      {/* Top sentinel for IntersectionObserver (zero layout impact) */}
      <div
        ref={sentinelRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 w-px"
        style={{ height: `${sentinelHeight}px` }}
      />

      {!hiddenByOverlay && (
        <aside
          aria-label="Chat with us and back to top"
          className={cn(
            'contact-floating-dock fixed z-40 flex flex-col items-center gap-2.5',
            sideClass,
            stickyBuyBarOpen && 'contact-floating-dock--raised',
          )}
        >
          {channels.map((channel) => {
            const label = labelFor(channel);
            const href = buildContactChannelUrl(channel, dockParams);
            return (
              <a
                key={channel}
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                onClick={() =>
                  trackContactClick({
                    channel,
                    location: 'dock',
                    productId: dockParams.productId || dockParams.slug,
                    category: dockParams.category,
                    pageType: dockParams.ctx || 'general',
                  })
                }
                aria-label={label}
                title={label}
                className={cn(
                  'w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shadow-elevated transition-transform duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2',
                  colorFor(channel),
                )}
              >
                <ChannelGlyph channel={channel} className="h-5 w-5 sm:h-6 sm:w-6" />
              </a>
            );
          })}

          {showBackToTopSlot && (
            <div className="w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center">
              <button
                type="button"
                onClick={handleBackToTop}
                tabIndex={showBackToTop ? 0 : -1}
                aria-hidden={!showBackToTop}
                aria-label="Back to top"
                title="Back to top"
                className={cn(
                  'w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-navy-950/95 hover:bg-brand-600 text-white shadow-elevated flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2',
                  reduceMotion
                    ? ''
                    : 'transition-[opacity,transform] duration-200 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95',
                  showBackToTop
                    ? 'opacity-100 pointer-events-auto scale-100'
                    : 'opacity-0 pointer-events-none scale-95',
                )}
              >
                <ArrowUp className="h-5 w-5" aria-hidden />
              </button>
            </div>
          )}
        </aside>
      )}
    </>
  );
}
