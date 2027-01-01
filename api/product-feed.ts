type ProductRow = {
  id: string;
  slug: string | null;
  title: string | null;
  description: string | null;
  price: number | null;
  images: string[] | null;
  categories: string[] | null;
  inventory: number | null;
  created_at: string | null;
};

function xmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugifyProductName(input: string): string {
  const cleaned = input.replace(/\s*\(powder list[^)]*\)/gi, '').trim();
  return cleaned
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80) || 'product';
}

function siteOriginFromRequest(req: any): string {
  const envSite = process.env.SITE_URL || process.env.VITE_SITE_URL;
  if (envSite) return envSite.replace(/\/+$/, '');

  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const proto = req?.headers?.['x-forwarded-proto'] || 'https';
  if (host) return `${proto}://${host}`;
  return 'https://researchpeptide.eu';
}

/** Supabase is the canonical catalog (same source as storefront + JSON-LD), so feed prices never drift. */
async function fetchProductsFromSupabase(): Promise<ProductRow[] | null> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const qs = new URLSearchParams({
    select: 'id,slug,title,description,price,images,categories,inventory,created_at',
    order: 'created_at.desc.nullslast',
    limit: '1000',
  });
  const res = await fetch(`${url}/rest/v1/products?${qs.toString()}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as ProductRow[];
  return rows.map((r) => ({ ...r, id: String(r.id) }));
}

async function fetchProducts(): Promise<ProductRow[]> {
  try {
    const sb = await fetchProductsFromSupabase();
    if (sb && sb.length > 0) return sb;
  } catch (err) {
    console.warn('product-feed: Supabase fetch failed, falling back to Neon:', err);
  }
  const { getNeonSql } = await import('./_lib/neonSql.js');
  const sql = getNeonSql();
  const rows = await sql`
    SELECT
      id::text AS id,
      slug,
      title,
      description,
      price,
      images,
      categories,
      inventory,
      created_at
    FROM products
    ORDER BY created_at DESC NULLS LAST
  `;
  return rows as ProductRow[];
}

function productLink(origin: string, p: ProductRow): string {
  const slug = (p.slug || '').trim() || slugifyProductName(p.title || 'product');
  return `${origin}/product/${encodeURIComponent(slug)}`;
}

function buildFeedXml(origin: string, products: ProductRow[]): string {
  const now = new Date().toUTCString();
  const items = products
    .map((p) => {
      const link = productLink(origin, p);
      const title = p.title || 'Untitled product';
      const description = p.description || 'Research-use product listing.';
      const image = p.images?.[0] || '';
      const price = Number(p.price || 0);
      const updated = p.created_at ? new Date(p.created_at).toUTCString() : now;
      const availability = (p.inventory || 0) > 0 ? 'in stock' : 'out of stock';
      const productType = p.categories?.join(' > ') || 'Research products';

      return [
        '<item>',
        `<g:id>${xmlEscape(p.id)}</g:id>`,
        `<title>${xmlEscape(title)}</title>`,
        `<description>${xmlEscape(description)}</description>`,
        `<link>${xmlEscape(link)}</link>`,
        image ? `<g:image_link>${xmlEscape(image)}</g:image_link>` : '',
        `<g:availability>${xmlEscape(availability)}</g:availability>`,
        `<g:price>${xmlEscape(price.toFixed(2))} EUR</g:price>`,
        `<g:condition>new</g:condition>`,
        `<g:brand>Research Peptides EU</g:brand>`,
        `<g:product_type>${xmlEscape(productType)}</g:product_type>`,
        `<pubDate>${xmlEscape(updated)}</pubDate>`,
        '</item>',
      ]
        .filter(Boolean)
        .join('');
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Research Peptides EU Product Feed</title>
    <link>${xmlEscape(origin)}</link>
    <description>Live product feed for Research Peptides EU catalog (EUR).</description>
    <lastBuildDate>${xmlEscape(now)}</lastBuildDate>
    ${items}
  </channel>
</rss>`;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method Not Allowed');
  }

  try {
    const origin = siteOriginFromRequest(req);
    const products = await fetchProducts();
    const xml = buildFeedXml(origin, products);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(xml);
  } catch (error: any) {
    console.error('product-feed handler:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'product feed failed',
    });
  }
}
