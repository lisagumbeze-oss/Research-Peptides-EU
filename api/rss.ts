/**
 * RSS 2.0 feed for the Research Peptides EU Journal (/rss.xml).
 * Queries Supabase blog_posts first, falling back to /sitemap-routes.json.
 */
import fs from 'fs';
import path from 'path';

type BlogRow = {
  id: string;
  title?: string | null;
  content?: string | null;
  image_url?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type CalendarItem = {
  title?: string;
  workingTitle?: string;
  primaryKeyword?: string;
  slug?: string;
  url?: string;
  status?: string;
  publishAt?: string;
  publishedAt?: string;
  excerpt?: string;
  featuredImage?: string;
};

function siteOrigin(): string {
  const raw = (process.env.SITE_URL || process.env.VITE_SITE_URL || 'https://www.researchpeptide.eu').replace(
    /\/+$/,
    '',
  );
  return raw.replace('://researchpeptide.eu', '://www.researchpeptide.eu');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripMarkdownExcerpt(content: string, max = 240): string {
  const plain = String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^>\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  return `${plain.slice(0, max).replace(/\s+\S*$/, '').trimEnd()}…`;
}

function blogPathFromRow(row: BlogRow): string {
  const id = String(row.id || '').trim();
  const looksLikeUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  if (id && !looksLikeUuid) return `/en/blog/${id}`;
  const base =
    String(row.title || 'post')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'post';
  const shortId = id.replace(/-/g, '').slice(0, 8);
  return `/en/blog/${shortId ? `${base}-${shortId}` : base}`;
}

async function fetchSupabasePosts(): Promise<BlogRow[]> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const qs = new URLSearchParams({
      select: 'id,title,content,image_url,created_at,updated_at',
      order: 'created_at.desc',
      limit: '50',
    });
    const res = await fetch(`${url}/rest/v1/blog_posts?${qs.toString()}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as BlogRow[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function loadFallbackItems(origin: string): Array<{
  title: string;
  link: string;
  guid: string;
  description: string;
  pubDate: string;
  enclosureUrl?: string;
}> {
  try {
    const calPath = path.join(process.cwd(), 'seo', 'content-calendar.json');
    if (fs.existsSync(calPath)) {
      const raw = JSON.parse(fs.readFileSync(calPath, 'utf8')) as { entries?: CalendarItem[] };
      const published = (raw.entries ?? []).filter((e) => e.status === 'published' && e.url);
      if (published.length > 0) {
        return published.slice(0, 50).map((e) => {
          const cleanUrl = e.url!.startsWith('/en/') ? e.url! : `/en${e.url!}`;
          const link = `${origin}${cleanUrl}`;
          const dt = e.publishedAt || e.publishAt || new Date().toISOString();
          return {
            title: e.title || e.workingTitle || 'Research Article',
            link,
            guid: link,
            description: e.excerpt || `${e.title || e.workingTitle} — Research Peptides EU Journal.`,
            pubDate: new Date(dt).toUTCString(),
            enclosureUrl: e.featuredImage ? `${origin}${e.featuredImage}` : undefined,
          };
        });
      }
    }
  } catch {
    // fallback below
  }

  try {
    const routesPath = path.join(process.cwd(), 'public', 'sitemap-routes.json');
    if (fs.existsSync(routesPath)) {
      const raw = JSON.parse(fs.readFileSync(routesPath, 'utf8')) as { blogs?: string[]; generatedAt?: string };
      const slugs = Array.isArray(raw.blogs) ? raw.blogs : [];
      const pubDate = new Date(raw.generatedAt || Date.now()).toUTCString();
      return slugs.slice(0, 50).map((slug) => {
        const cleanSlug = String(slug).replace(/^\/+/, '');
        const link = `${origin}/en/blog/${cleanSlug}`;
        const title = cleanSlug
          .replace(/-[a-f0-9]{8}$/i, '')
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        return {
          title,
          link,
          guid: link,
          description: `${title} — European laboratory peptide research guide from Research Peptides EU.`,
          pubDate,
        };
      });
    }
  } catch {
    // ignore
  }

  return [];
}

export default async function handler(_req: any, res: any) {
  const origin = siteOrigin();
  const rows = await fetchSupabasePosts();

  const items =
    rows.length > 0
      ? rows.map((row) => {
          const link = `${origin}${blogPathFromRow(row)}`;
          const pubDate = new Date(row.created_at || Date.now()).toUTCString();
          const image = row.image_url
            ? row.image_url.startsWith('http')
              ? row.image_url
              : `${origin}${row.image_url.startsWith('/') ? '' : '/'}${row.image_url}`
            : undefined;
          return {
            title: String(row.title || 'Research Article'),
            link,
            guid: link,
            description: stripMarkdownExcerpt(String(row.content || '')) || 'European laboratory research note.',
            pubDate,
            enclosureUrl: image,
          };
        })
      : loadFallbackItems(origin);

  const itemsXml = items
    .map((item) => {
      const enclosure = item.enclosureUrl
        ? `\n      <enclosure url="${escapeXml(item.enclosureUrl)}" type="image/webp" length="0" />`
        : '';
      return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(item.pubDate)}</pubDate>
      <description>${escapeXml(item.description)}</description>${enclosure}
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Research Peptides EU Journal</title>
    <link>${escapeXml(`${origin}/en/blog`)}</link>
    <description>Laboratory research guides, COA analytical methodology, and European peptide storage and supply notes from Research Peptides EU.</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${escapeXml(`${origin}/rss.xml`)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;

  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
  return res.status(200).send(xml);
}
