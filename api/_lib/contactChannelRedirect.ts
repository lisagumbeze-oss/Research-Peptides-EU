import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fetchProductsByIds } from './supabaseProducts.js';
import { formatCurrency } from './currency.js';

export type ContactChannel = 'whatsapp' | 'telegram';

type ContactChannelsConfig = {
  enabled: boolean;
  linkMode: 'server' | 'direct';
  whatsapp: { enabled: boolean };
  telegram: { enabled: boolean };
  showPriceInMessage: boolean;
  excludePages: string[];
};

const DEFAULT_CONFIG: ContactChannelsConfig = {
  enabled: true,
  linkMode: 'server',
  whatsapp: { enabled: true },
  telegram: { enabled: true },
  showPriceInMessage: true,
  excludePages: ['/admin'],
};

let cachedConfig: ContactChannelsConfig | null = null;

function loadConfig(): ContactChannelsConfig {
  if (cachedConfig) return cachedConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'contact-channels.config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw);
    cachedConfig = {
      ...DEFAULT_CONFIG,
      ...parsed,
      whatsapp: { ...DEFAULT_CONFIG.whatsapp, ...(parsed?.whatsapp || {}) },
      telegram: { ...DEFAULT_CONFIG.telegram, ...(parsed?.telegram || {}) },
    };
    return cachedConfig;
  } catch {
    cachedConfig = DEFAULT_CONFIG;
    return cachedConfig;
  }
}

const BRAND_NAME = 'Research Peptides EU';
const MAX_ENCODED_TEXT_LEN = 980;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

/** In-memory aggregate counter (never stores destination number, username, or PII). */
const aggregateClicks = new Map<string, number>();

function recordAggregateClick(channel: ContactChannel, location: string, productId?: string) {
  const key = `${channel}:${location || 'unknown'}:${productId || '-'}`;
  aggregateClicks.set(key, (aggregateClicks.get(key) || 0) + 1);
  if (aggregateClicks.size > 2000) {
    const firstKey = aggregateClicks.keys().next().value;
    if (firstKey) aggregateClicks.delete(firstKey);
  }
}

function getClientIp(req: any): string {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req?.socket?.remoteAddress || req?.ip || 'unknown');
}

function isRateLimited(ip: string): { limited: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = rateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt <= now) rateBuckets.delete(k);
      }
    }
    return { limited: false, retryAfterSec: 0 };
  }
  existing.count += 1;
  if (existing.count > RATE_LIMIT_MAX_REQUESTS) {
    return {
      limited: true,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { limited: false, retryAfterSec: 0 };
}

function normalizeWhatsAppNumber(raw: string | undefined): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits;
}

function normalizeTelegramUsername(raw: string | undefined): string | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(cleaned)) return null;
  return cleaned;
}

function siteOrigin(): string {
  const raw =
    process.env.SITE_URL || process.env.VITE_SITE_URL || 'https://researchpeptide.eu';
  return raw
    .replace(/\/+$/, '')
    .replace('://www.researchpeptide.eu', '://researchpeptide.eu');
}

function orderTokenSecret(): string {
  return (
    process.env.CONTACT_ORDER_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.RESEND_API_KEY ||
    'rpeu-order-contact-token-fallback'
  );
}

/**
 * Generates a signed, expiring token for order-enquiry contact links.
 * Format: base64url(orderShortId.expUnixSec).hmacHex16
 */
export function signOrderContactToken(orderId: string, ttlSeconds = 86_400 * 7): string {
  const shortId = String(orderId || '')
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, 12)
    .toUpperCase();
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(`${shortId}.${exp}`).toString('base64url');
  const sig = crypto
    .createHmac('sha256', orderTokenSecret())
    .update(payload)
    .digest('base64url')
    .slice(0, 22);
  return `${payload}.${sig}`;
}

export function verifyOrderContactToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', orderTokenSecret())
    .update(payload)
    .digest('base64url')
    .slice(0, 22);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = Buffer.from(payload, 'base64url').toString('utf-8');
    const dot = decoded.lastIndexOf('.');
    if (dot <= 0) return null;
    const orderNumber = decoded.slice(0, dot);
    const exp = Number(decoded.slice(dot + 1));
    if (!orderNumber || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return orderNumber;
  } catch {
    return null;
  }
}

type LocaleStrings = {
  productIntro: string;
  variantLabel: string;
  quantityLabel: string;
  priceLabel: string;
  skuLabel: string;
  availabilityAsk: string;
  cartIntro: string;
  totalLabel: string;
  wholesaleIntro: string;
  wholesaleInvoice: string;
  wholesaleCategory: string;
  wholesaleGeneral: string;
  orderIntro: string;
  generalIntro: string;
};

const LOCALE_COPY: Record<string, LocaleStrings> = {
  en: {
    productIntro: `Hello ${BRAND_NAME}, I'm interested in this product:`,
    variantLabel: 'Variant',
    quantityLabel: 'Quantity',
    priceLabel: 'Price',
    skuLabel: 'SKU',
    availabilityAsk: 'Is it available?',
    cartIntro: `Hello ${BRAND_NAME}, I need help with my cart:`,
    totalLabel: 'Total',
    wholesaleIntro: `Hello ${BRAND_NAME}, I would like to inquire about wholesale / bulk pricing:`,
    wholesaleInvoice: 'Reference proforma invoice',
    wholesaleCategory: 'Category',
    wholesaleGeneral: 'Please share bulk pricing and availability.',
    orderIntro: `Hello ${BRAND_NAME}, I have a question about my order`,
    generalIntro: `Hello ${BRAND_NAME}, I have a question regarding`,
  },
  de: {
    productIntro: `Hallo ${BRAND_NAME}, ich interessiere mich für dieses Produkt:`,
    variantLabel: 'Variante',
    quantityLabel: 'Menge',
    priceLabel: 'Preis',
    skuLabel: 'SKU',
    availabilityAsk: 'Ist es verfügbar?',
    cartIntro: `Hallo ${BRAND_NAME}, ich benötige Hilfe zu meinem Warenkorb:`,
    totalLabel: 'Gesamt',
    wholesaleIntro: `Hallo ${BRAND_NAME}, ich möchte Großhandelspreise anfragen:`,
    wholesaleInvoice: 'Proforma-Rechnung',
    wholesaleCategory: 'Kategorie',
    wholesaleGeneral: 'Bitte senden Sie mir Staffelpreise und Verfügbarkeit.',
    orderIntro: `Hallo ${BRAND_NAME}, ich habe eine Frage zu meiner Bestellung`,
    generalIntro: `Hallo ${BRAND_NAME}, ich habe eine Frage zu`,
  },
  fr: {
    productIntro: `Bonjour ${BRAND_NAME}, je suis intéressé(e) par ce produit :`,
    variantLabel: 'Variante',
    quantityLabel: 'Quantité',
    priceLabel: 'Prix',
    skuLabel: 'SKU',
    availabilityAsk: 'Est-il disponible ?',
    cartIntro: `Bonjour ${BRAND_NAME}, j'ai besoin d'aide concernant mon panier :`,
    totalLabel: 'Total',
    wholesaleIntro: `Bonjour ${BRAND_NAME}, je souhaite demander des tarifs de gros :`,
    wholesaleInvoice: 'Facture proforma',
    wholesaleCategory: 'Catégorie',
    wholesaleGeneral: 'Merci de m’indiquer vos tarifs et disponibilités en gros.',
    orderIntro: `Bonjour ${BRAND_NAME}, j'ai une question concernant ma commande`,
    generalIntro: `Bonjour ${BRAND_NAME}, j'ai une question concernant`,
  },
  es: {
    productIntro: `Hola ${BRAND_NAME}, me interesa este producto:`,
    variantLabel: 'Variante',
    quantityLabel: 'Cantidad',
    priceLabel: 'Precio',
    skuLabel: 'SKU',
    availabilityAsk: '¿Está disponible?',
    cartIntro: `Hola ${BRAND_NAME}, necesito ayuda con mi carrito:`,
    totalLabel: 'Total',
    wholesaleIntro: `Hola ${BRAND_NAME}, quisiera consultar precios al por mayor:`,
    wholesaleInvoice: 'Factura proforma',
    wholesaleCategory: 'Categoría',
    wholesaleGeneral: 'Por favor, indíquenme precios y disponibilidad al por mayor.',
    orderIntro: `Hola ${BRAND_NAME}, tengo una pregunta sobre mi pedido`,
    generalIntro: `Hola ${BRAND_NAME}, tengo una pregunta sobre`,
  },
  it: {
    productIntro: `Ciao ${BRAND_NAME}, sono interessato a questo prodotto:`,
    variantLabel: 'Variante',
    quantityLabel: 'Quantità',
    priceLabel: 'Prezzo',
    skuLabel: 'SKU',
    availabilityAsk: 'È disponibile?',
    cartIntro: `Ciao ${BRAND_NAME}, ho bisogno di aiuto con il mio carrello:`,
    totalLabel: 'Totale',
    wholesaleIntro: `Ciao ${BRAND_NAME}, vorrei informazioni sui prezzi all'ingrosso:`,
    wholesaleInvoice: 'Fattura proforma',
    wholesaleCategory: 'Categoria',
    wholesaleGeneral: 'Potete inviarmi prezzi e disponibilità per ordini all’ingrosso?',
    orderIntro: `Ciao ${BRAND_NAME}, ho una domanda sul mio ordine`,
    generalIntro: `Ciao ${BRAND_NAME}, ho una domanda riguardo`,
  },
  nl: {
    productIntro: `Hallo ${BRAND_NAME}, ik heb interesse in dit product:`,
    variantLabel: 'Variant',
    quantityLabel: 'Aantal',
    priceLabel: 'Prijs',
    skuLabel: 'SKU',
    availabilityAsk: 'Is dit op voorraad?',
    cartIntro: `Hallo ${BRAND_NAME}, ik heb hulp nodig bij mijn winkelwagen:`,
    totalLabel: 'Totaal',
    wholesaleIntro: `Hallo ${BRAND_NAME}, ik wil graag groothandelsprijzen aanvragen:`,
    wholesaleInvoice: 'Proforma-factuur',
    wholesaleCategory: 'Categorie',
    wholesaleGeneral: 'Kunt u staffelprijzen en beschikbaarheid delen?',
    orderIntro: `Hallo ${BRAND_NAME}, ik heb een vraag over mijn bestelling`,
    generalIntro: `Hallo ${BRAND_NAME}, ik heb een vraag over`,
  },
  pl: {
    productIntro: `Dzień dobry ${BRAND_NAME}, interesuje mnie ten produkt:`,
    variantLabel: 'Wariant',
    quantityLabel: 'Ilość',
    priceLabel: 'Cena',
    skuLabel: 'SKU',
    availabilityAsk: 'Czy jest dostępny?',
    cartIntro: `Dzień dobry ${BRAND_NAME}, potrzebuję pomocy z moim koszykiem:`,
    totalLabel: 'Suma',
    wholesaleIntro: `Dzień dobry ${BRAND_NAME}, proszę o ofertę hurtową:`,
    wholesaleInvoice: 'Faktura proforma',
    wholesaleCategory: 'Kategoria',
    wholesaleGeneral: 'Proszę o przesłanie cen hurtowych i dostępności.',
    orderIntro: `Dzień dobry ${BRAND_NAME}, mam pytanie dotyczące mojego zamówienia`,
    generalIntro: `Dzień dobry ${BRAND_NAME}, mam pytanie dotyczące`,
  },
  pt: {
    productIntro: `Olá ${BRAND_NAME}, tenho interesse neste produto:`,
    variantLabel: 'Variante',
    quantityLabel: 'Quantidade',
    priceLabel: 'Preço',
    skuLabel: 'SKU',
    availabilityAsk: 'Está disponível?',
    cartIntro: `Olá ${BRAND_NAME}, preciso de ajuda com o meu carrinho:`,
    totalLabel: 'Total',
    wholesaleIntro: `Olá ${BRAND_NAME}, gostaria de consultar preços por atacado:`,
    wholesaleInvoice: 'Fatura proforma',
    wholesaleCategory: 'Categoria',
    wholesaleGeneral: 'Por favor, informe preços e disponibilidade em grande volume.',
    orderIntro: `Olá ${BRAND_NAME}, tenho uma pergunta sobre o meu pedido`,
    generalIntro: `Olá ${BRAND_NAME}, tenho uma pergunta sobre`,
  },
};

function getCopy(lang: string | undefined): LocaleStrings {
  const code = String(lang || 'en').toLowerCase().slice(0, 2);
  return LOCALE_COPY[code] || LOCALE_COPY.en;
}

function sanitizePath(raw: string | undefined): string {
  const s = String(raw || '/').trim();
  if (!s.startsWith('/') || s.startsWith('//') || /[\r\n]/.test(s)) return '/';
  return s.slice(0, 200);
}

function sanitizeLabel(raw: string | undefined, maxLen = 100): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseQuantity(raw: string | undefined): number {
  const n = Number.parseInt(String(raw || '1'), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, 99999);
}

function truncateMessageForUrl(message: string): string {
  let out = message.trim();
  while (encodeURIComponent(out).length > MAX_ENCODED_TEXT_LEN && out.length > 20) {
    out = out.slice(0, Math.floor(out.length * 0.85)).trimEnd() + '…';
  }
  return out;
}

async function fetchProductBySlug(slug: string): Promise<any | null> {
  const cleanSlug = slug.trim().replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanSlug) return null;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    '';
  if (!url || !key) return null;
  try {
    const qs = new URLSearchParams({
      select: 'id,slug,title,price,compare_at_price,categories,variants',
      slug: `eq.${cleanSlug}`,
      limit: '1',
    });
    const res = await fetch(`${url}/rest/v1/products?${qs.toString()}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as any[];
    return rows?.[0] || null;
  } catch {
    return null;
  }
}

function resolveVariant(product: any, variantParam: string | undefined): { label: string | null; price: number } {
  const basePrice = Number(product?.price) || 0;
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  if (!variantParam || variants.length === 0) {
    return { label: null, price: basePrice };
  }
  const needle = variantParam.trim().toLowerCase();
  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    const idMatch = v?.variation_id != null && String(v.variation_id).toLowerCase() === needle;
    const attrLabel = String(v?.attributes?.attribute_pa_peptides || '').trim();
    const dispName = String(v?.display_name || '').trim();
    const label = attrLabel || dispName || `Variant ${i + 1}`;
    if (
      idMatch ||
      String(i) === needle ||
      attrLabel.toLowerCase() === needle ||
      dispName.toLowerCase() === needle
    ) {
      const vPrice = Number(v?.display_price);
      return {
        label,
        price: Number.isFinite(vPrice) && vPrice > 0 ? vPrice : basePrice,
      };
    }
  }
  return { label: null, price: basePrice };
}

function parseCompactItems(raw: string | undefined): Array<{ id: string; qty: number; variant?: string }> {
  if (!raw) return [];
  const parts = String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);
  const out: Array<{ id: string; qty: number; variant?: string }> = [];
  for (const part of parts) {
    const [idRaw, qtyRaw, variantRaw] = part.split(':');
    const id = String(idRaw || '').trim();
    if (!id || id.length > 64) continue;
    const qty = parseQuantity(qtyRaw);
    const variant = variantRaw ? sanitizeLabel(variantRaw, 48) : undefined;
    out.push({ id, qty, variant });
  }
  return out;
}

async function buildMessage(
  channel: ContactChannel,
  query: Record<string, string | undefined>,
  config: ContactChannelsConfig,
): Promise<string> {
  const origin = siteOrigin();
  const lang = String(query.lang || 'en').toLowerCase().slice(0, 2);
  const copy = getCopy(lang);
  const ctx = String(query.ctx || (query.p || query.slug ? 'product' : 'general')).toLowerCase();

  // 1. PRODUCT CONTEXT
  if (ctx === 'product' && (query.p || query.slug)) {
    let product: any = null;
    if (query.p) {
      try {
        const map = await fetchProductsByIds([query.p]);
        product = map[String(query.p).trim()] || null;
      } catch {
        product = null;
      }
    }
    if (!product && query.slug) {
      product = await fetchProductBySlug(query.slug);
    }

    if (product && product.title) {
      const qty = parseQuantity(query.q);
      const { label: variantLabel, price } = resolveVariant(product, query.v);
      const canonicalSlug = product.slug || product.id;
      const localePrefix = lang && lang !== 'en' ? `/${lang}` : '/en';
      const productUrl = `${origin}${localePrefix}/product/${encodeURIComponent(String(canonicalSlug))}?utm_source=${channel}&utm_medium=chat&utm_campaign=product_enquiry`;

      const lines = [copy.productIntro, String(product.title)];
      if (variantLabel) lines.push(`${copy.variantLabel}: ${variantLabel}`);
      if (qty > 1) lines.push(`${copy.quantityLabel}: ${qty}`);
      if (config.showPriceInMessage && price > 0) {
        lines.push(`${copy.priceLabel}: ${formatCurrency(price)}`);
      }
      if (product.sku) {
        lines.push(`${copy.skuLabel}: ${String(product.sku)}`);
      }
      lines.push(productUrl);
      lines.push(copy.availabilityAsk);
      return truncateMessageForUrl(lines.join('\n'));
    }
  }

  // 2. CART CONTEXT
  if (ctx === 'cart') {
    const items = parseCompactItems(query.items);
    if (items.length > 0) {
      let productMap: Record<string, any> = {};
      try {
        productMap = await fetchProductsByIds(items.map((i) => i.id));
      } catch {
        productMap = {};
      }
      const itemLines: string[] = [];
      let total = 0;
      for (const item of items) {
        const prod = productMap[item.id];
        if (!prod) continue;
        const { label: vLabel, price } = resolveVariant(prod, item.variant);
        const lineName = vLabel ? `${prod.title} (${vLabel})` : String(prod.title);
        itemLines.push(`- ${lineName} x ${item.qty}`);
        total += price * item.qty;
      }
      if (itemLines.length > 0) {
        const lines = [copy.cartIntro, ...itemLines];
        if (config.showPriceInMessage && total > 0) {
          lines.push(`${copy.totalLabel}: ${formatCurrency(total)}`);
        }
        return truncateMessageForUrl(lines.join('\n'));
      }
    }
  }

  // 3. WHOLESALE CONTEXT
  if (ctx === 'wholesale') {
    const inv = sanitizeLabel(query.inv, 40).replace(/[^A-Za-z0-9_-]/g, '');
    const cat = sanitizeLabel(query.cat, 60);
    const items = parseCompactItems(query.items);
    const lines = [copy.wholesaleIntro];

    if (inv) {
      lines.push(`${copy.wholesaleInvoice}: ${inv}`);
    }
    if (items.length > 0) {
      let productMap: Record<string, any> = {};
      try {
        productMap = await fetchProductsByIds(items.map((i) => i.id));
      } catch {
        productMap = {};
      }
      let total = 0;
      for (const item of items) {
        const prod = productMap[item.id];
        if (!prod) continue;
        const { label: vLabel, price } = resolveVariant(prod, item.variant);
        const lineName = vLabel ? `${prod.title} (${vLabel})` : String(prod.title);
        lines.push(`- ${lineName} x ${item.qty}`);
        total += price * item.qty;
      }
      if (config.showPriceInMessage && total > 0) {
        lines.push(`${copy.totalLabel}: ${formatCurrency(total)}`);
      }
    } else if (cat) {
      lines.push(`${copy.wholesaleCategory}: ${cat}`);
      lines.push(copy.wholesaleGeneral);
    } else if (!inv) {
      lines.push(copy.wholesaleGeneral);
    }
    return truncateMessageForUrl(lines.join('\n'));
  }

  // 4. ORDER CONTEXT (requires valid signed expiring token — never a plain parameter)
  if (ctx === 'order' && query.ot) {
    const verifiedOrderNum = verifyOrderContactToken(query.ot);
    if (verifiedOrderNum) {
      return truncateMessageForUrl(`${copy.orderIntro} #${verifiedOrderNum}.`);
    }
  }

  // 5. GENERAL / SAFE FALLBACK
  const safePath = sanitizePath(query.path);
  const pageTitle = sanitizeLabel(query.title, 80) || BRAND_NAME;
  const pageUrl = `${origin}${safePath}`;
  return truncateMessageForUrl(`${copy.generalIntro} ${pageTitle} (${pageUrl}).`);
}

function getQueryParam(req: any, key: string): string | undefined {
  const val = req?.query?.[key];
  if (Array.isArray(val)) return val[0] != null ? String(val[0]) : undefined;
  return val != null ? String(val) : undefined;
}

export async function handleContactChannelRedirect(
  req: any,
  res: any,
  channelOverride?: string,
): Promise<void> {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  const ip = getClientIp(req);
  const rl = isRateLimited(ip);
  if (rl.limited) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ success: false, error: 'Too many requests. Please try again shortly.' });
    return;
  }

  const config = loadConfig();
  if (!config.enabled) {
    res.status(404).json({ success: false, error: 'Contact channels disabled' });
    return;
  }

  const rawChannel = String(channelOverride || getQueryParam(req, 'channel') || '').toLowerCase();
  if (rawChannel !== 'whatsapp' && rawChannel !== 'telegram') {
    res.status(404).json({ success: false, error: 'Unknown contact channel' });
    return;
  }
  const channel: ContactChannel = rawChannel;

  if (channel === 'whatsapp' && !config.whatsapp.enabled) {
    res.status(404).json({ success: false, error: 'WhatsApp channel disabled' });
    return;
  }
  if (channel === 'telegram' && !config.telegram.enabled) {
    res.status(404).json({ success: false, error: 'Telegram channel disabled' });
    return;
  }

  const queryParams: Record<string, string | undefined> = {
    ctx: getQueryParam(req, 'ctx'),
    p: getQueryParam(req, 'p'),
    slug: getQueryParam(req, 'slug'),
    v: getQueryParam(req, 'v'),
    q: getQueryParam(req, 'q'),
    items: getQueryParam(req, 'items'),
    inv: getQueryParam(req, 'inv'),
    cat: getQueryParam(req, 'cat'),
    ot: getQueryParam(req, 'ot'),
    path: getQueryParam(req, 'path'),
    title: getQueryParam(req, 'title'),
    lang: getQueryParam(req, 'lang'),
    loc: getQueryParam(req, 'loc'),
  };

  let destinationBase = '';
  if (channel === 'whatsapp') {
    const num = normalizeWhatsAppNumber(process.env.WHATSAPP_NUMBER);
    if (!num) {
      res.status(503).json({ success: false, error: 'WhatsApp channel is not configured' });
      return;
    }
    destinationBase = `https://wa.me/${num}`;
  } else {
    const username = normalizeTelegramUsername(process.env.TELEGRAM_USERNAME);
    if (!username) {
      res.status(503).json({ success: false, error: 'Telegram channel is not configured' });
      return;
    }
    destinationBase = `https://t.me/${username}`;
  }

  const message = await buildMessage(channel, queryParams, config);
  const destinationUrl = `${destinationBase}?text=${encodeURIComponent(message)}`;

  recordAggregateClick(channel, queryParams.loc || 'unknown', queryParams.p || queryParams.slug);

  res.setHeader('Location', destinationUrl);
  res.status(302).end();
}
