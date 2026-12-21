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
      await sql`
        CREATE TABLE IF NOT EXISTS public.wholesale_invoice_counter (
          id TEXT PRIMARY KEY DEFAULT 'default',
          next_number INTEGER NOT NULL DEFAULT 1001
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.wholesale_invoices (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_number TEXT UNIQUE NOT NULL,
          resume_token TEXT UNIQUE NOT NULL,
          status TEXT NOT NULL DEFAULT 'generated',
          currency TEXT NOT NULL DEFAULT 'EUR',
          items JSONB NOT NULL,
          totals JSONB NOT NULL,
          buyer JSONB NOT NULL DEFAULT '{}'::jsonb,
          copy_sent_to_store BOOLEAN NOT NULL DEFAULT FALSE,
          email_sent_to TEXT,
          ip_hash TEXT,
          email_hash TEXT,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.wholesale_invoice_email_log (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_id UUID,
          recipient_email_hash TEXT NOT NULL,
          ip_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'sent',
          error_message TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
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

export type WholesaleInvoiceRow = {
  id: string;
  invoice_number: string;
  resume_token: string;
  status: 'generated' | 'emailed' | 'converted' | 'expired';
  currency: string;
  items: any[];
  totals: Record<string, any>;
  buyer: Record<string, any>;
  copy_sent_to_store: boolean;
  email_sent_to: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
};

export async function allocateInvoiceNumber(
  prefix = 'PI',
  startingNumber = 1001,
): Promise<string> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const safeStart = Math.max(1, Math.floor(Number(startingNumber) || 1001));
  const safePrefix = String(prefix || 'PI').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'PI';
  await sql`
    INSERT INTO public.wholesale_invoice_counter (id, next_number)
    VALUES ('default', ${safeStart})
    ON CONFLICT (id) DO NOTHING
  `;
  const rows = await sql`
    UPDATE public.wholesale_invoice_counter
    SET next_number = GREATEST(next_number, ${safeStart}) + 1
    WHERE id = 'default'
    RETURNING next_number - 1 AS allocated
  `;
  const num = Number((rows[0] as { allocated?: number } | undefined)?.allocated ?? safeStart);
  const year = new Date().getUTCFullYear();
  return `${safePrefix}-${year}-${String(num).padStart(4, '0')}`;
}

export async function insertWholesaleInvoice(input: {
  invoice_number: string;
  resume_token: string;
  status: 'generated' | 'emailed';
  currency: string;
  items: unknown[];
  totals: Record<string, unknown>;
  buyer: Record<string, unknown>;
  copy_sent_to_store?: boolean;
  email_sent_to?: string | null;
  ip_hash?: string | null;
  email_hash?: string | null;
  expires_at: string;
}): Promise<WholesaleInvoiceRow> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    INSERT INTO public.wholesale_invoices (
      invoice_number, resume_token, status, currency, items, totals, buyer,
      copy_sent_to_store, email_sent_to, ip_hash, email_hash, expires_at
    ) VALUES (
      ${input.invoice_number},
      ${input.resume_token},
      ${input.status},
      ${input.currency},
      ${JSON.stringify(input.items)}::jsonb,
      ${JSON.stringify(input.totals)}::jsonb,
      ${JSON.stringify(input.buyer)}::jsonb,
      ${Boolean(input.copy_sent_to_store)},
      ${input.email_sent_to || null},
      ${input.ip_hash || null},
      ${input.email_hash || null},
      ${input.expires_at}::timestamptz
    )
    RETURNING id, invoice_number, resume_token, status, currency, items, totals, buyer,
              copy_sent_to_store, email_sent_to, expires_at, created_at, updated_at
  `;
  return rows[0] as WholesaleInvoiceRow;
}

export async function getWholesaleInvoiceById(id: string): Promise<WholesaleInvoiceRow | null> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT id, invoice_number, resume_token, status, currency, items, totals, buyer,
           copy_sent_to_store, email_sent_to, expires_at, created_at, updated_at
    FROM public.wholesale_invoices
    WHERE id = ${id}::uuid
    LIMIT 1
  `;
  return (rows[0] as WholesaleInvoiceRow) || null;
}

export async function getWholesaleInvoiceByToken(token: string): Promise<WholesaleInvoiceRow | null> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT id, invoice_number, resume_token, status, currency, items, totals, buyer,
           copy_sent_to_store, email_sent_to, expires_at, created_at, updated_at
    FROM public.wholesale_invoices
    WHERE resume_token = ${token}
    LIMIT 1
  `;
  return (rows[0] as WholesaleInvoiceRow) || null;
}

export async function listWholesaleInvoices(params?: {
  search?: string;
  status?: string;
  limit?: number;
}): Promise<WholesaleInvoiceRow[]> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const safeLimit = Math.min(Math.max(params?.limit ?? 200, 1), 500);
  const statusFilter =
    params?.status && ['generated', 'emailed', 'converted', 'expired'].includes(params.status)
      ? params.status
      : null;
  const rows = await sql`
    SELECT id, invoice_number, resume_token, status, currency, items, totals, buyer,
           copy_sent_to_store, email_sent_to, expires_at, created_at, updated_at
    FROM public.wholesale_invoices
    WHERE (${statusFilter}::text IS NULL OR status = ${statusFilter})
    ORDER BY created_at DESC
    LIMIT ${safeLimit}
  `;
  const typed = rows as WholesaleInvoiceRow[];
  const q = String(params?.search || '').trim().toLowerCase();
  if (!q) return typed;
  return typed.filter((r) => {
    const buyerName = String(r.buyer?.name || '').toLowerCase();
    const buyerEmail = String(r.buyer?.email || r.email_sent_to || '').toLowerCase();
    const buyerCompany = String(r.buyer?.company || '').toLowerCase();
    return (
      r.invoice_number.toLowerCase().includes(q) ||
      buyerName.includes(q) ||
      buyerEmail.includes(q) ||
      buyerCompany.includes(q)
    );
  });
}

export async function updateWholesaleInvoiceStatus(
  id: string,
  status: 'generated' | 'emailed' | 'converted' | 'expired',
  emailSentTo?: string | null,
): Promise<WholesaleInvoiceRow | null> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const rows = await sql`
    UPDATE public.wholesale_invoices
    SET status = ${status},
        email_sent_to = COALESCE(${emailSentTo ?? null}, email_sent_to),
        updated_at = NOW()
    WHERE id = ${id}::uuid
    RETURNING id, invoice_number, resume_token, status, currency, items, totals, buyer,
              copy_sent_to_store, email_sent_to, expires_at, created_at, updated_at
  `;
  return (rows[0] as WholesaleInvoiceRow) || null;
}

export async function countRecentInvoiceEmails(params: {
  ipHash: string;
  emailHash: string;
  windowMinutes?: number;
}): Promise<{ ipCount: number; emailCount: number }> {
  await ensureWholesaleTables();
  const sql = getNeonSql();
  const windowMinutes = Math.max(1, params.windowMinutes ?? 60);
  const rows = await sql`
    SELECT
      COUNT(*) FILTER (WHERE ip_hash = ${params.ipHash})::int AS ip_count,
      COUNT(*) FILTER (WHERE recipient_email_hash = ${params.emailHash})::int AS email_count
    FROM public.wholesale_invoice_email_log
    WHERE created_at >= NOW() - (${windowMinutes} * INTERVAL '1 minute')
      AND status <> 'failed_validation'
  `;
  const row = rows[0] as { ip_count?: number; email_count?: number } | undefined;
  return {
    ipCount: Number(row?.ip_count ?? 0),
    emailCount: Number(row?.email_count ?? 0),
  };
}

export async function logInvoiceEmailDelivery(input: {
  invoice_id?: string | null;
  recipient_email_hash: string;
  ip_hash: string;
  status: 'sent' | 'dry_run' | 'failed';
  error_message?: string | null;
}): Promise<void> {
  try {
    await ensureWholesaleTables();
    const sql = getNeonSql();
    await sql`
      INSERT INTO public.wholesale_invoice_email_log (
        invoice_id, recipient_email_hash, ip_hash, status, error_message
      ) VALUES (
        ${input.invoice_id || null}::uuid,
        ${input.recipient_email_hash},
        ${input.ip_hash},
        ${input.status},
        ${input.error_message ? input.error_message.slice(0, 500) : null}
      )
    `;
  } catch (err) {
    console.warn('logInvoiceEmailDelivery failed:', err);
  }
}

export async function pruneExpiredInvoices(retentionDays = 90): Promise<void> {
  try {
    await ensureWholesaleTables();
    const sql = getNeonSql();
    const days = Math.max(7, Math.floor(retentionDays));
    await sql`
      DELETE FROM public.wholesale_invoices
      WHERE created_at < NOW() - (${days} * INTERVAL '1 day')
        AND status IN ('generated', 'expired')
    `;
  } catch (err) {
    console.warn('pruneExpiredInvoices skipped:', err);
  }
}
