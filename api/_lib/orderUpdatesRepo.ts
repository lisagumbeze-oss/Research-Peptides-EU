/**
 * Neon Postgres persistence for Admin Order Update Emails, Previews, Shared Email Log,
 * Shipments write-back, and Bounced Recipients.
 */
import crypto from 'node:crypto';
import { getNeonSql } from './neonSql.js';
import { maskEmail } from '../../shared/orderUpdates.js';

let schemaReady: Promise<void> | null = null;

export function hashEmail(email: string): string {
  return crypto
    .createHash('sha256')
    .update(String(email || '').trim().toLowerCase())
    .digest('hex');
}

export async function ensureOrderUpdateTables(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = getNeonSql();
      await sql`
        CREATE TABLE IF NOT EXISTS public.order_updates (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL,
          admin_user_id TEXT NOT NULL,
          admin_email TEXT,
          type TEXT NOT NULL,
          subtype TEXT NOT NULL,
          structured_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
          note TEXT,
          subject TEXT NOT NULL,
          recipient TEXT NOT NULL,
          recipient_override_reason TEXT,
          locale TEXT NOT NULL DEFAULT 'en',
          attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
          linked_status_change TEXT,
          copy_to_admin BOOLEAN NOT NULL DEFAULT FALSE,
          is_test BOOLEAN NOT NULL DEFAULT FALSE,
          rendered_html TEXT NOT NULL,
          rendered_text TEXT NOT NULL,
          rendered_html_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'queued',
          resend_email_id TEXT,
          attempts INTEGER NOT NULL DEFAULT 1,
          last_error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS order_updates_order_id_idx
        ON public.order_updates (order_id, created_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS order_updates_resend_id_idx
        ON public.order_updates (resend_email_id)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.order_update_previews (
          preview_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL,
          admin_user_id TEXT NOT NULL,
          update_id UUID NOT NULL,
          payload JSONB NOT NULL,
          rendered_html TEXT NOT NULL,
          rendered_text TEXT NOT NULL,
          rendered_html_hash TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          consumed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.email_log (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL,
          event_key TEXT UNIQUE,
          source TEXT NOT NULL,
          order_update_id UUID,
          email_type TEXT NOT NULL,
          subject TEXT NOT NULL,
          recipient_masked TEXT NOT NULL,
          sent_by TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'sent',
          resend_email_id TEXT,
          last_error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS email_log_order_id_idx
        ON public.email_log (order_id, created_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.order_shipments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL,
          order_update_id UUID,
          carrier_code TEXT,
          carrier_label TEXT,
          tracking_number TEXT,
          tracking_url TEXT,
          shipped_date TEXT,
          estimated_delivery TEXT,
          items_included JSONB NOT NULL DEFAULT '[]'::jsonb,
          items_remaining JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.bounced_recipients (
          email_hash TEXT PRIMARY KEY,
          reason TEXT,
          bounced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

export async function saveOrderUpdatePreview(input: {
  orderId: string;
  adminUserId: string;
  updateId: string;
  payload: Record<string, unknown>;
  renderedHtml: string;
  renderedText: string;
  renderedHtmlHash: string;
  ttlMinutes?: number;
}): Promise<{ previewId: string; expiresAt: string }> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const ttl = Math.max(5, Math.min(120, input.ttlMinutes ?? 30));
  const expiresAt = new Date(Date.now() + ttl * 60 * 1000).toISOString();
  const rows = await sql`
    INSERT INTO public.order_update_previews (
      order_id, admin_user_id, update_id, payload, rendered_html, rendered_text, rendered_html_hash, expires_at
    ) VALUES (
      ${input.orderId}::uuid,
      ${input.adminUserId},
      ${input.updateId}::uuid,
      ${JSON.stringify(input.payload)}::jsonb,
      ${input.renderedHtml},
      ${input.renderedText},
      ${input.renderedHtmlHash},
      ${expiresAt}::timestamptz
    )
    RETURNING preview_id, expires_at
  `;
  const row = rows[0] as { preview_id: string; expires_at: string };
  return { previewId: row.preview_id, expiresAt: row.expires_at };
}

export async function getOrderUpdatePreview(previewId: string): Promise<Record<string, any> | null> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT * FROM public.order_update_previews WHERE preview_id = ${previewId}::uuid LIMIT 1
  `;
  return (rows[0] as Record<string, any>) || null;
}

export async function markPreviewConsumed(previewId: string): Promise<void> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  await sql`
    UPDATE public.order_update_previews SET consumed_at = NOW() WHERE preview_id = ${previewId}::uuid
  `;
}

export async function getOrderUpdateById(updateId: string): Promise<Record<string, any> | null> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT * FROM public.order_updates WHERE id = ${updateId}::uuid LIMIT 1
  `;
  return (rows[0] as Record<string, any>) || null;
}

export async function insertOrderUpdate(input: {
  id: string;
  orderId: string;
  adminUserId: string;
  adminEmail: string | null;
  type: string;
  subtype: string;
  structuredFields: Record<string, unknown>;
  note: string | null;
  subject: string;
  recipient: string;
  recipientOverrideReason?: string | null;
  locale: string;
  attachments: unknown[];
  linkedStatusChange?: string | null;
  copyToAdmin: boolean;
  isTest: boolean;
  renderedHtml: string;
  renderedText: string;
  renderedHtmlHash: string;
  status: string;
  resendEmailId?: string | null;
  lastError?: string | null;
}): Promise<Record<string, any>> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const rows = await sql`
    INSERT INTO public.order_updates (
      id, order_id, admin_user_id, admin_email, type, subtype, structured_fields,
      note, subject, recipient, recipient_override_reason, locale, attachments,
      linked_status_change, copy_to_admin, is_test, rendered_html, rendered_text,
      rendered_html_hash, status, resend_email_id, last_error
    ) VALUES (
      ${input.id}::uuid,
      ${input.orderId}::uuid,
      ${input.adminUserId},
      ${input.adminEmail},
      ${input.type},
      ${input.subtype},
      ${JSON.stringify(input.structuredFields)}::jsonb,
      ${input.note},
      ${input.subject},
      ${input.recipient},
      ${input.recipientOverrideReason || null},
      ${input.locale || 'en'},
      ${JSON.stringify(input.attachments)}::jsonb,
      ${input.linkedStatusChange || null},
      ${Boolean(input.copyToAdmin)},
      ${Boolean(input.isTest)},
      ${input.renderedHtml},
      ${input.renderedText},
      ${input.renderedHtmlHash},
      ${input.status},
      ${input.resendEmailId || null},
      ${input.lastError || null}
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING *
  `;
  return (rows[0] as Record<string, any>) || (await getOrderUpdateById(input.id))!;
}

export async function updateOrderUpdateDelivery(
  updateId: string,
  patch: {
    status: string;
    resendEmailId?: string | null;
    lastError?: string | null;
    incrementAttempt?: boolean;
  },
): Promise<void> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  await sql`
    UPDATE public.order_updates
    SET status = ${patch.status},
        resend_email_id = COALESCE(${patch.resendEmailId ?? null}, resend_email_id),
        last_error = ${patch.lastError ?? null},
        attempts = attempts + ${patch.incrementAttempt ? 1 : 0},
        updated_at = NOW()
    WHERE id = ${updateId}::uuid
  `;
}

export async function insertEmailLog(input: {
  orderId: string;
  eventKey?: string | null;
  source: 'automatic' | 'manual' | 'test' | 'copy';
  orderUpdateId?: string | null;
  emailType: string;
  subject: string;
  recipient: string;
  sentBy: string;
  status: string;
  resendEmailId?: string | null;
  lastError?: string | null;
}): Promise<void> {
  try {
    await ensureOrderUpdateTables();
    const sql = getNeonSql();
    await sql`
      INSERT INTO public.email_log (
        order_id, event_key, source, order_update_id, email_type,
        subject, recipient_masked, sent_by, status, resend_email_id, last_error
      ) VALUES (
        ${input.orderId}::uuid,
        ${input.eventKey || null},
        ${input.source},
        ${input.orderUpdateId ? input.orderUpdateId : null}::uuid,
        ${input.emailType},
        ${input.subject},
        ${maskEmail(input.recipient)},
        ${input.sentBy},
        ${input.status},
        ${input.resendEmailId || null},
        ${input.lastError || null}
      )
      ON CONFLICT (event_key) DO NOTHING
    `;
  } catch (err) {
    console.warn('insertEmailLog skipped:', err);
  }
}

export async function hasEmailLogEventKey(eventKey: string): Promise<boolean> {
  try {
    await ensureOrderUpdateTables();
    const sql = getNeonSql();
    const rows = await sql`
      SELECT 1 FROM public.email_log WHERE event_key = ${eventKey} LIMIT 1
    `;
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function listOrderCommunications(orderId: string): Promise<{
  communications: Record<string, any>[];
  updates: Record<string, any>[];
  shipments: Record<string, any>[];
}> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const [logs, updates, shipments] = await Promise.all([
    sql`
      SELECT id, order_id, event_key, source, order_update_id, email_type, subject,
             recipient_masked, sent_by, status, resend_email_id, last_error, created_at, updated_at
      FROM public.email_log
      WHERE order_id = ${orderId}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `,
    sql`
      SELECT id, order_id, admin_email, type, subtype, subject, recipient, attachments,
             linked_status_change, copy_to_admin, is_test, status, resend_email_id,
             attempts, last_error, created_at, updated_at
      FROM public.order_updates
      WHERE order_id = ${orderId}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `,
    sql`
      SELECT *
      FROM public.order_shipments
      WHERE order_id = ${orderId}::uuid
      ORDER BY created_at DESC
      LIMIT 25
    `,
  ]);
  return {
    communications: logs as Record<string, any>[],
    updates: updates as Record<string, any>[],
    shipments: shipments as Record<string, any>[],
  };
}

export async function insertOrderShipment(input: {
  orderId: string;
  orderUpdateId: string;
  carrierCode: string;
  carrierLabel: string;
  trackingNumber: string;
  trackingUrl: string;
  shippedDate: string;
  estimatedDelivery: string;
  itemsIncluded: unknown[];
  itemsRemaining: unknown[];
}): Promise<void> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  await sql`
    INSERT INTO public.order_shipments (
      order_id, order_update_id, carrier_code, carrier_label, tracking_number,
      tracking_url, shipped_date, estimated_delivery, items_included, items_remaining
    ) VALUES (
      ${input.orderId}::uuid,
      ${input.orderUpdateId}::uuid,
      ${input.carrierCode || null},
      ${input.carrierLabel || null},
      ${input.trackingNumber || null},
      ${input.trackingUrl || null},
      ${input.shippedDate || null},
      ${input.estimatedDelivery || null},
      ${JSON.stringify(input.itemsIncluded)}::jsonb,
      ${JSON.stringify(input.itemsRemaining)}::jsonb
    )
  `;
}

export async function getLastSentPaymentDetails(): Promise<Record<string, any> | null> {
  try {
    await ensureOrderUpdateTables();
    const sql = getNeonSql();
    const rows = await sql`
      SELECT structured_fields
      FROM public.order_updates
      WHERE type = 'payment'
        AND is_test = FALSE
        AND (structured_fields->>'iban' IS NOT NULL OR structured_fields->>'accountNumber' IS NOT NULL)
      ORDER BY created_at DESC
      LIMIT 1
    `;
    return (rows[0] as { structured_fields?: Record<string, any> } | undefined)?.structured_fields || null;
  } catch {
    return null;
  }
}

export async function countRecentSends(params: {
  orderId: string;
  adminUserId: string;
}): Promise<{ orderCount: number; adminCount: number }> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT
      COUNT(*) FILTER (WHERE order_id = ${params.orderId}::uuid)::int AS order_count,
      COUNT(*) FILTER (WHERE admin_user_id = ${params.adminUserId})::int AS admin_count
    FROM public.order_updates
    WHERE is_test = FALSE
      AND created_at >= NOW() - INTERVAL '1 hour'
  `;
  const row = rows[0] as { order_count?: number; admin_count?: number } | undefined;
  return {
    orderCount: Number(row?.order_count ?? 0),
    adminCount: Number(row?.admin_count ?? 0),
  };
}

export async function findRecentSameTypeUpdate(
  orderId: string,
  type: string,
  windowMinutes = 10,
): Promise<string | null> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const rows = await sql`
    SELECT created_at
    FROM public.order_updates
    WHERE order_id = ${orderId}::uuid
      AND type = ${type}
      AND is_test = FALSE
      AND created_at >= NOW() - (${Math.max(1, windowMinutes)} * INTERVAL '1 minute')
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return (rows[0] as { created_at?: string } | undefined)?.created_at || null;
}

export async function isEmailBounced(email: string): Promise<{ bounced: boolean; reason: string | null }> {
  try {
    await ensureOrderUpdateTables();
    const sql = getNeonSql();
    const h = hashEmail(email);
    const rows = await sql`
      SELECT reason FROM public.bounced_recipients WHERE email_hash = ${h} LIMIT 1
    `;
    if (rows.length === 0) return { bounced: false, reason: null };
    return { bounced: true, reason: (rows[0] as { reason?: string }).reason || 'Hard bounce reported' };
  } catch {
    return { bounced: false, reason: null };
  }
}

export async function recordBouncedEmail(email: string, reason: string): Promise<void> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const h = hashEmail(email);
  await sql`
    INSERT INTO public.bounced_recipients (email_hash, reason, bounced_at)
    VALUES (${h}, ${reason.slice(0, 300)}, NOW())
    ON CONFLICT (email_hash) DO UPDATE
      SET reason = EXCLUDED.reason,
          bounced_at = NOW()
  `;
}

export async function updateDeliveryStatusByResendId(
  resendEmailId: string,
  status: string,
  errorMsg?: string | null,
): Promise<{ recipient?: string | null }> {
  await ensureOrderUpdateTables();
  const sql = getNeonSql();
  const upd = await sql`
    UPDATE public.order_updates
    SET status = ${status},
        last_error = COALESCE(${errorMsg ?? null}, last_error),
        updated_at = NOW()
    WHERE resend_email_id = ${resendEmailId}
    RETURNING recipient
  `;
  await sql`
    UPDATE public.email_log
    SET status = ${status},
        last_error = COALESCE(${errorMsg ?? null}, last_error),
        updated_at = NOW()
    WHERE resend_email_id = ${resendEmailId}
  `;
  return { recipient: (upd[0] as { recipient?: string } | undefined)?.recipient ?? null };
}
