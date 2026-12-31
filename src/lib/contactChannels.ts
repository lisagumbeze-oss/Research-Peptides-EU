import { create } from 'zustand';
import rawConfig from '../../contact-channels.config.json';

export type ContactChannel = 'whatsapp' | 'telegram';

export type ContactClickLocation =
  | 'product_page'
  | 'shop_card'
  | 'dock'
  | 'cart'
  | 'contact_page'
  | 'wholesale'
  | 'order'
  | 'footer'
  | 'not_found'
  | 'empty_search'
  | 'crypto_guide';

export type ContactChannelsConfig = {
  enabled: boolean;
  linkMode: 'server' | 'direct';
  whatsapp: { enabled: boolean };
  telegram: { enabled: boolean };
  dock: {
    side: 'left' | 'right';
    backToTop: boolean;
    showAfterScrollPx: number;
  };
  iconStyle: 'brand' | 'mono' | 'themed';
  showPriceInMessage: boolean;
  excludePages: string[];
  telegramClipboardFallback: boolean;
};

export const contactChannelsConfig: ContactChannelsConfig = {
  enabled: rawConfig.enabled !== false,
  linkMode: rawConfig.linkMode === 'direct' ? 'direct' : 'server',
  whatsapp: { enabled: rawConfig.whatsapp?.enabled !== false },
  telegram: { enabled: rawConfig.telegram?.enabled !== false },
  dock: {
    side: rawConfig.dock?.side === 'right' ? 'right' : 'left',
    backToTop: rawConfig.dock?.backToTop !== false,
    showAfterScrollPx: Number(rawConfig.dock?.showAfterScrollPx) || 300,
  },
  iconStyle:
    rawConfig.iconStyle === 'mono' || rawConfig.iconStyle === 'themed'
      ? rawConfig.iconStyle
      : 'brand',
  showPriceInMessage: rawConfig.showPriceInMessage !== false,
  excludePages: Array.isArray(rawConfig.excludePages) ? rawConfig.excludePages : [],
  telegramClipboardFallback: Boolean(rawConfig.telegramClipboardFallback),
};

export function getEnabledChannels(): ContactChannel[] {
  if (!contactChannelsConfig.enabled) return [];
  const out: ContactChannel[] = [];
  if (contactChannelsConfig.whatsapp.enabled) out.push('whatsapp');
  if (contactChannelsConfig.telegram.enabled) out.push('telegram');
  return out;
}

export function isContactExcludedPath(pathWithoutLocale: string): boolean {
  if (!contactChannelsConfig.enabled) return true;
  const normalized = pathWithoutLocale.toLowerCase();
  return contactChannelsConfig.excludePages.some((prefix) => {
    const clean = String(prefix || '').toLowerCase().trim();
    return clean && (normalized === clean || normalized.startsWith(`${clean}/`));
  });
}

export type CompactLineRef = {
  id: string;
  qty: number;
  variant?: string;
};

export type ContactLinkParams = {
  ctx?: 'product' | 'cart' | 'wholesale' | 'order' | 'general';
  productId?: string;
  slug?: string;
  variantId?: string;
  quantity?: number;
  items?: CompactLineRef[];
  invoiceNumber?: string;
  category?: string;
  orderToken?: string;
  path?: string;
  title?: string;
  lang?: string;
  location?: ContactClickLocation;
};

function encodeCompactItems(items: CompactLineRef[]): string {
  return items
    .filter((i) => i.id && i.qty > 0)
    .slice(0, 10)
    .map((i) => {
      const base = `${i.id}:${Math.max(1, Math.floor(i.qty))}`;
      return i.variant ? `${base}:${i.variant.slice(0, 48)}` : base;
    })
    .join(',');
}

/**
 * Builds the server-side redirect URL (/contact/whatsapp or /contact/telegram).
 * Never embeds any phone number, Telegram username, or client-trusted price.
 */
export function buildContactChannelUrl(
  channel: ContactChannel,
  params: ContactLinkParams = {},
): string {
  const qs = new URLSearchParams();
  const ctx = params.ctx || (params.productId || params.slug ? 'product' : 'general');
  qs.set('ctx', ctx);

  if (params.productId) qs.set('p', params.productId);
  if (params.slug) qs.set('slug', params.slug);
  if (params.variantId) qs.set('v', params.variantId);
  if (params.quantity && params.quantity > 1) qs.set('q', String(Math.floor(params.quantity)));

  if (params.items && params.items.length > 0) {
    const encoded = encodeCompactItems(params.items);
    if (encoded) qs.set('items', encoded);
  }
  if (params.invoiceNumber) qs.set('inv', params.invoiceNumber);
  if (params.category) qs.set('cat', params.category);
  if (params.orderToken) qs.set('ot', params.orderToken);
  if (params.path) qs.set('path', params.path);
  if (params.title) qs.set('title', params.title.slice(0, 80));
  if (params.lang) qs.set('lang', params.lang.slice(0, 5));
  if (params.location) qs.set('loc', params.location);

  const queryStr = qs.toString();
  return `/contact/${channel}${queryStr ? `?${queryStr}` : ''}`;
}

export function trackContactClick(payload: {
  channel: ContactChannel;
  location: ContactClickLocation;
  productId?: string;
  category?: string;
  pageType?: string;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const data: Record<string, unknown> = {
      channel: payload.channel,
      location: payload.location,
      ...(payload.productId ? { product_id: payload.productId } : {}),
      ...(payload.category ? { category: payload.category } : {}),
      ...(payload.pageType ? { page_type: payload.pageType } : {}),
    };
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'contact_click', data);
      return;
    }
    if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: 'contact_click', ...data });
    }
  } catch {
    // Analytics must never interrupt navigation.
  }
}

export type ActivePageContactContext = {
  ctx: 'product' | 'cart' | 'wholesale' | 'order' | 'general';
  productId?: string;
  productTitle?: string;
  slug?: string;
  variantId?: string;
  quantity?: number;
  category?: string;
  items?: CompactLineRef[];
  invoiceNumber?: string;
  orderToken?: string;
};

type ContactContextState = {
  activeContext: ActivePageContactContext | null;
  setActiveContext: (ctx: ActivePageContactContext | null) => void;
};

export const useContactContextStore = create<ContactContextState>((set) => ({
  activeContext: null,
  setActiveContext: (activeContext) => set({ activeContext }),
}));
