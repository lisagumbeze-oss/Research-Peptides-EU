import type { WholesaleProductLike } from '../../shared/wholesalePricing.js';

function supabaseUrl(): string {
  return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
}

function supabaseKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  );
}

/**
 * Fetch canonical product rows from Supabase by UUID/ID for server-side price validation.
 */
export async function fetchProductsByIds(
  ids: string[],
): Promise<Record<string, WholesaleProductLike>> {
  const uniqueIds = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const url = supabaseUrl();
  const key = supabaseKey();
  if (!url || !key) {
    throw new Error('Supabase credentials missing for server-side product price lookup.');
  }

  const inList = `(${uniqueIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',')})`;
  const qs = new URLSearchParams({
    select: 'id,slug,title,description,price,compare_at_price,images,inventory,categories,variants',
    id: `in.${inList}`,
  });

  const res = await fetch(`${url}/rest/v1/products?${qs.toString()}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Product lookup failed (${res.status}): ${text}`);
  }

  const rows = (await res.json()) as WholesaleProductLike[];
  const map: Record<string, WholesaleProductLike> = {};
  for (const row of rows) {
    if (row?.id) map[String(row.id)] = row;
  }
  return map;
}
