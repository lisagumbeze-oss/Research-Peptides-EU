import {
  BRAND_DESCRIPTION,
  BRAND_NAME,
  HQ_ADDRESS,
  LEGAL_ENTITY,
  SUPPORT_EMAIL,
  defaultOgImageUrl,
  siteOriginFromConfig,
} from '../config/brand';
import { DEFAULT_CURRENCY } from '../lib/currency';
import { pathWithLocale } from '../i18n/routing';
import type { LocaleCode } from '../i18n/locales';
import { productPath } from '../lib/productUrl';
import {
  DEFAULT_WHOLESALE_CONFIG,
  getTiers,
  isProductWholesaleEligible,
  type WholesaleConfig,
} from '../../shared/wholesalePricing';

export function siteOrigin(): string {
  return siteOriginFromConfig();
}

export function defaultOgImage(): string {
  return defaultOgImageUrl(siteOrigin());
}

export function organizationJsonLd() {
  const origin = siteOrigin();
  const logo = defaultOgImage();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: BRAND_NAME,
    legalName: LEGAL_ENTITY,
    url: origin,
    email: SUPPORT_EMAIL,
    logo: {
      '@type': 'ImageObject',
      url: logo,
    },
    image: logo,
    description: BRAND_DESCRIPTION,
    areaServed: {
      '@type': 'Place',
      name: 'European Union',
    },
    address: {
      '@type': 'PostalAddress',
      ...HQ_ADDRESS,
    },
    priceRange: '€€',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '09:00',
        closes: '18:00',
      },
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: SUPPORT_EMAIL,
      areaServed: 'EU',
      availableLanguage: ['en', 'nl', 'de', 'fr', 'es'],
    },
  };
}

export function websiteJsonLd(locale: LocaleCode) {
  const origin = siteOrigin();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: BRAND_NAME,
    url: `${origin}${pathWithLocale(locale, '/')}`,
    inLanguage: locale,
    publisher: { '@id': `${origin}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: `${origin}${pathWithLocale(locale, '/search')}?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

export function localBusinessJsonLd() {
  const origin = siteOrigin();
  const logo = defaultOgImage();
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${origin}/#localbusiness`,
    name: BRAND_NAME,
    legalName: LEGAL_ENTITY,
    url: origin,
    email: SUPPORT_EMAIL,
    logo,
    image: logo,
    description: BRAND_DESCRIPTION,
    address: {
      '@type': 'PostalAddress',
      ...HQ_ADDRESS,
    },
    priceRange: '€€',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '09:00',
        closes: '18:00',
      },
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: SUPPORT_EMAIL,
      areaServed: 'EU',
      availableLanguage: ['en', 'nl', 'de', 'fr', 'es'],
    },
    areaServed: {
      '@type': 'Place',
      name: 'European Union',
    },
  };
}

/** Single source for global entity graphs — use once per page (LocaleHead only). */
export function globalEntityJsonLd(locale: LocaleCode) {
  return [organizationJsonLd(), websiteJsonLd(locale), localBusinessJsonLd()];
}

type ProductRow = {
  id: string;
  title: string;
  slug?: string | null;
  description?: string | null;
  price: number;
  compare_at_price?: number | null;
  inventory?: number;
  images?: string[] | null;
  rating?: number | null;
  review_count?: number | null;
};

export function productJsonLd(
  product: ProductRow,
  locale: LocaleCode,
  wholesaleConfig: WholesaleConfig = DEFAULT_WHOLESALE_CONFIG,
) {
  const path = productPath(product);
  const url = `${siteOrigin()}${pathWithLocale(locale, path)}`;
  const images = (product.images ?? []).filter(Boolean);
  const inStock = Number(product.inventory ?? 0) > 0;
  const availability = inStock
    ? 'https://schema.org/InStock'
    : 'https://schema.org/OutOfStock';

  const eligible = isProductWholesaleEligible(product, wholesaleConfig);
  const tiers = eligible ? getTiers(product, wholesaleConfig) : [];
  const origin = siteOrigin();
  const tierOffers = tiers.map((tier) => ({
    '@type': 'Offer',
    name: `${tier.label} (${tier.minQty}${tier.maxQty ? `–${tier.maxQty}` : '+'} units)`,
    url,
    priceCurrency: DEFAULT_CURRENCY,
    price: tier.unitPrice,
    availability,
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': `${origin}/#organization` },
    eligibleQuantity: {
      '@type': 'QuantitativeValue',
      minValue: tier.minQty,
      ...(tier.maxQty != null ? { maxValue: tier.maxQty } : {}),
    },
  }));

  const offersBlock =
    tierOffers.length > 1
      ? {
          '@type': 'AggregateOffer',
          url,
          priceCurrency: DEFAULT_CURRENCY,
          lowPrice: Math.min(...tierOffers.map((o) => o.price)),
          highPrice: Math.max(...tierOffers.map((o) => o.price)),
          offerCount: tierOffers.length,
          offers: tierOffers,
        }
      : {
          '@type': 'Offer',
          url,
          priceCurrency: DEFAULT_CURRENCY,
          price: Number(product.price) || 0,
          availability,
          itemCondition: 'https://schema.org/NewCondition',
          seller: { '@id': `${origin}/#organization` },
        };

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.description ?? undefined,
    image: images.length ? images : [defaultOgImage()],
    sku: product.slug ?? String(product.id),
    url,
    brand: { '@type': 'Brand', name: BRAND_NAME },
    offers: offersBlock,
    ...(product.rating != null && Number(product.review_count) > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: product.rating,
            reviewCount: product.review_count,
          },
        }
      : {}),
  };
}

export function breadcrumbJsonLd(
  items: { name: string; path: string }[],
  locale: LocaleCode,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${siteOrigin()}${pathWithLocale(locale, item.path)}`,
    })),
  };
}

type ListProduct = { title: string; slug?: string | null; id?: string };

export function itemListJsonLd(products: ListProduct[], locale: LocaleCode, limit = 48) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${BRAND_NAME} catalog`,
    numberOfItems: Math.min(products.length, limit),
    itemListElement: products.slice(0, limit).map((product, index) => {
      const path = productPath(product);
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: product.title,
        url: `${siteOrigin()}${pathWithLocale(locale, path)}`,
      };
    }),
  };
}

export function aboutPageJsonLd(locale: LocaleCode) {
  const origin = siteOrigin();
  const url = `${origin}${pathWithLocale(locale, '/about-us')}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    name: `About ${BRAND_NAME}`,
    url,
    inLanguage: locale,
    isPartOf: { '@id': `${origin}/#website` },
    about: { '@id': `${origin}/#organization` },
  };
}

export function contactPageJsonLd(locale: LocaleCode) {
  const origin = siteOrigin();
  const url = `${origin}${pathWithLocale(locale, '/contact')}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: `Contact ${BRAND_NAME}`,
    url,
    inLanguage: locale,
    isPartOf: { '@id': `${origin}/#website` },
    mainEntity: { '@id': `${origin}/#organization` },
  };
}

export function softwareApplicationJsonLd(locale: LocaleCode) {
  const origin = siteOrigin();
  const url = `${origin}${pathWithLocale(locale, '/peptide-calculator')}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: `${BRAND_NAME} Reconstitution Calculator`,
    applicationCategory: 'ScienceApplication',
    operatingSystem: 'Any (Web)',
    url,
    offers: { '@type': 'Offer', price: '0', priceCurrency: DEFAULT_CURRENCY },
    provider: { '@id': `${origin}/#organization` },
  };
}

export function articleJsonLd(params: {
  title: string;
  description: string;
  path: string;
  locale: LocaleCode;
  imageUrl?: string | null;
  datePublished?: string | null;
  dateModified?: string | null;
}) {
  const origin = siteOrigin();
  const url = `${origin}${pathWithLocale(params.locale, params.path)}`;
  const image = params.imageUrl || defaultOgImage();
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: params.title,
    description: params.description,
    image: [image],
    inLanguage: params.locale,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    datePublished: params.datePublished || undefined,
    dateModified: params.dateModified || params.datePublished || undefined,
    author: { '@type': 'Organization', name: `${BRAND_NAME} Editorial Board` },
    publisher: { '@id': `${origin}/#organization` },
    isPartOf: { '@id': `${origin}/#website` },
  };
}

export function faqPageJsonLd(items: { question: string; answer: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
