import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { neon } from '@neondatabase/serverless';
import type { CatalogProductInput, PriceCutConfig } from '../../shared/priceCutEngine.ts';

export const ROOT = process.cwd();
export const SEO_DIR = path.join(ROOT, 'seo');
export const CONFIG_PATH = path.join(SEO_DIR, 'price-cut.config.json');

export function loadConfig(): PriceCutConfig {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as PriceCutConfig;
}

export function supabaseFromEnv(opts: { write?: boolean } = {}): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = opts.write
    ? process.env.SUPABASE_SERVICE_ROLE_KEY
    : process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      opts.write
        ? 'Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (required for writes)'
        : 'Missing SUPABASE_URL and a Supabase key',
    );
  }
  return createClient(url, key);
}

export function neonSqlOrNull() {
  const url = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
  return url ? neon(url) : null;
}

export async function fetchCatalog(sb: SupabaseClient): Promise<CatalogProductInput[]> {
  const all: CatalogProductInput[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await sb
      .from('products')
      .select('id,slug,title,price,compare_at_price,currency,categories,variants')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...(data as unknown as CatalogProductInput[]));
    if (data.length < pageSize) break;
  }
  return all;
}

export async function ensureAdjustmentsTable(sql: ReturnType<typeof neon>) {
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.price_adjustments (
      id BIGSERIAL PRIMARY KEY,
      adjustment_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_id TEXT,
      currency TEXT NOT NULL DEFAULT 'EUR',
      original_price NUMERIC(12,2) NOT NULL,
      percent NUMERIC(5,2) NOT NULL,
      new_price NUMERIC(12,2) NOT NULL,
      effective_percent NUMERIC(5,2) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      mode TEXT NOT NULL,
      seed_id TEXT NOT NULL,
      rolled_back BOOLEAN NOT NULL DEFAULT FALSE,
      rolled_back_at TIMESTAMPTZ
    )
  `);
  await sql.query(
    'CREATE INDEX IF NOT EXISTS price_adjustments_product_idx ON public.price_adjustments (product_id) WHERE rolled_back = FALSE',
  );
}

export function csvCell(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`;
}

export function htmlEscape(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
