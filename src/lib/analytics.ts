/**
 * Lightweight analytics wrapper over the global GA4 gtag/dataLayer loaded in index.html.
 */

export type WholesaleAnalyticsEvent =
  | 'wholesale_page_view'
  | 'bulk_tier_reached'
  | 'bulk_add_to_cart'
  | 'wholesale_inquiry_submit'
  | 'wholesale_nav_click';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function trackWholesaleEvent(
  eventName: WholesaleAnalyticsEvent,
  params: Record<string, unknown> = {},
): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, params);
      return;
    }
    if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: eventName, ...params });
    }
  } catch {
    // Never let analytics break user flows.
  }
}
