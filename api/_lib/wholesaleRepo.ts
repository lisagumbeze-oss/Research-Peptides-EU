import { getNeonSql } from './neonSql.js';
import {
  DEFAULT_WHOLESALE_CONFIG,
  sanitizeWholesaleConfig,
  type WholesaleConfig,
} from '../../shared/wholesalePricing.js';

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureWholesaleTables(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const sql = getNeonSql();
      await sql`
        CREATE TABLE IF NOT EXISTS public.wholesale_settings (
          id TEXT PRIMARY KEY DEFAULT 'default',
          config JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.wholesale_inquiries (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT,
          product_interest TEXT NOT NULL,
          estimated_quantity INTEGER NOT NULL DEFAULT 10,
          message TEXT NOT NULL,
          locale TEXT DEFAULT 'en',
          status TEXT NOT NULL DEFAULT 'new',
          ip_hash TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        ALTER TABLE public.orders
          ADD COLUMN IF NOT EXISTS wholesale_savings NUMERIC(10, 2) NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB
      `;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function getWholesaleConfig(): Promise<WholesaleConfig> {
  try {
    await ensureWholesaleTables();
    const sql = getNeonSql();
    const rows = await sql`
      SELECT config FROM public.wholesale_settings WHERE id = 'default' LIMIT 1
    `;
    const row = rows[0] as { config?: Partial<WholesaleConfig> } | undefined;
    if (!row?.config) return { ...DEFAULT_WHOLESALE_CONFIG };
    const raw = typeof row.config === 'string' ? JSON.parse(row.config) : row.config;
    return sanitizeWholesaleConfig(raw);
  } catch (err) {
    console.warn('getWholesaleConfig fallback to defaults:', err);
    return { ...DEFAULT_WHOLESALE_CONFIG };
  }
}

export async function saveWholesaleConfig(
  incoming: Partial<WholesaleConfig>,
): Promise<WholesaleConfig> {
  await ensureWholesaleTables();
  const sanitized = sanitizeWholesaleConfig(incoming);
  const sql = getNeonSql();
  await sql`
    INSERT INTO public.wholesale_settings (id, config, updated_at)
    VALUES ('default', ${JSON.stringify(sanitized)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE
      SET config = EXCLUDED.config,
          updated_at = NOW()
  `;
  return sanitized;
}

export type WholesaleInquiryRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  product_interest: string;
  estimated_quantity: number;
  message: string;
  locale: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

export async function countRecentInquiriesByIpHash(
  ipHash: string,
  windowMinutes = 15,
): Promise<number> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT COUNT(*)::int AS count
    FROM public.wholesale_inquiries
    WHERE ip_hash = ${ipHash}
      AND created_at >= NOW() - (${windowMinutes} * INTERVAL '1 minute')
  `;
  return Number((rows[0] as { count?: number } | undefined)?.count ?? 0);
}

export async function insertWholesaleInquiry(input: {
  name: string;
  email: string;
  phone?: string | null;
  product_interest: string;
  estimated_quantity: number;
  message: string;
  locale?: string | null;
  ip_hash?: string | null;
}): Promise<WholesaleInquiryRow> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    INSERT INTO public.wholesale_inquiries (
      name, email, phone, product_interest, estimated_quantity, message, locale, status, ip_hash
    ) VALUES (
      ${input.name},
      ${input.email},
      ${input.phone || null},
      ${input.product_interest},
      ${Math.max(1, Math.floor(input.estimated_quantity))},
      ${input.message},
      ${input.locale || 'en'},
      'new',
      ${input.ip_hash || null}
    )
    RETURNING id, name, email, phone, product_interest, estimated_quantity, message, locale, status, created_at, updated_at
  `;
  return rows[0] as WholesaleInquiryRow;
}

export async function listWholesaleInquiries(limit = 200): Promise<WholesaleInquiryRow[]> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const safeLimit = Math.min(Math.max(limit, 1), 500);
  const rows = await sql`
    SELECT id, name, email, phone, product_interest, estimated_quantity, message, locale, status, created_at, updated_at
    FROM public.wholesale_inquiries
    ORDER BY created_at DESC
    LIMIT ${safeLimit}
  `;
  return rows as WholesaleInquiryRow[];
}

export async function updateWholesaleInquiryStatus(
  id: string,
  status: 'new' | 'contacted' | 'quoted' | 'archived',
): Promise<WholesaleInquiryRow | null> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    UPDATE public.wholesale_inquiries
    SET status = ${status}, updated_at = NOW()
    WHERE id = ${id}::uuid
    RETURNING id, name, email, phone, product_interest, estimated_quantity, message, locale, status, created_at, updated_at
  `;
  return (rows[0] as WholesaleInquiryRow) || null;
}
