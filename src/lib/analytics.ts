/**
 * Lightweight analytics wrapper over the global GA4 gtag/dataLayer loaded in index.html.
 */

export type WholesaleAnalyticsEvent =
  | 'wholesale_page_view'
  | 'bulk_tier_reached'
  | 'bulk_add_to_cart'
  | 'wholesale_inquiry_submit'
  | 'wholesale_nav_click'
  | 'invoice_download_click'
  | 'invoice_generated'
  | 'invoice_email_submit'
  | 'invoice_email_sent'
  | 'invoice_resume'
  | 'invoice_to_checkout';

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

const AI_REFERRER_PATTERNS: Array<{ match: RegExp; source: string }> = [
  { match: /(?:^|\.)chatgpt\.com$/i, source: 'chatgpt' },
  { match: /(?:^|\.)chat\.openai\.com$/i, source: 'chatgpt' },
  { match: /(?:^|\.)perplexity\.ai$/i, source: 'perplexity' },
  { match: /(?:^|\.)gemini\.google\.com$/i, source: 'gemini' },
  { match: /(?:^|\.)claude\.ai$/i, source: 'claude' },
  { match: /(?:^|\.)copilot\.microsoft\.com$/i, source: 'copilot' },
  { match: /(?:^|\.)edgeservices\.bing\.com$/i, source: 'copilot' },
];

export type PromoAnalyticsEvent =
  | 'promo_view'
  | 'promo_click'
  | 'select_promotion'
  | 'offer_applied'
  | 'free_shipping_threshold_reached'
  | 'promo_add_to_cart'
  | 'promo_purchase'
  | 'promo_signup';

export function trackPromoEvent(
  eventName: PromoAnalyticsEvent,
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

export function trackAiReferral(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    if (sessionStorage.getItem('rp-eu-ai-ref-tracked') === '1') return;
    const rawRef = document.referrer;
    if (!rawRef) return;
    const refUrl = new URL(rawRef);
    const host = refUrl.hostname.toLowerCase();
    let matchedSource: string | null = null;
    for (const entry of AI_REFERRER_PATTERNS) {
      if (entry.match.test(host)) {
        matchedSource = entry.source;
        break;
      }
    }
    if (!matchedSource && host === 'www.bing.com' && refUrl.pathname.toLowerCase().includes('/chat')) {
      matchedSource = 'copilot';
    }
    if (!matchedSource) return;

    sessionStorage.setItem('rp-eu-ai-ref-tracked', '1');
    const payload = {
      ai_source: matchedSource,
      referrer_host: host,
      landing_path: window.location.pathname,
    };
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'ai_referral_visit', payload);
    } else if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: 'ai_referral_visit', ...payload });
    }
  } catch {
    // Ignore malformed referrer or storage errors.
  }
}
