import { fetchOrderById, patchOrderFields, patchOrderShippingAddress } from './supabaseOrders.js';
import { hasEmailLogEventKey, insertEmailLog } from './orderUpdatesRepo.js';
import { canTransitionOrderStatus } from '../../shared/orderUpdates.js';
import {
  renderOrderCreatedAdminEmail,
  renderOrderCreatedCustomerEmail,
  renderOrderStatusAdminEmail,
  renderOrderStatusCustomerEmail,
  type OrderEmailPayload,
  type OrderLineItem
} from './emailTemplates.js';
import { sendTransactionalEmail } from './resendSend.js';
import { isCryptoPaymentMethod } from './paymentConfig.js';
import { fetchCryptoQuotes } from './cryptoQuotes.js';

function getAdminRecipient() {
  return process.env.EMAIL_ADMIN_TO || process.env.EMAIL_SUPPORT_ADDRESS || 'info@researchpeptide.eu';
}

function hasOrderEvent(shippingAddress: Record<string, any> | null | undefined, eventKey: string) {
  const sentEmailEvents = shippingAddress?.sent_email_events || {};
  return Boolean(sentEmailEvents[eventKey]);
}

function buildOrderPayload(row: Record<string, any>, statusOverride?: string): OrderEmailPayload | null {
  const shipping = row.shipping_address || {};
  const email = shipping.email;
  if (!email) return null;

  const items: OrderLineItem[] = Array.isArray(row.items)
    ? row.items.map((item: any) => ({
        title: item.title || 'Product',
        quantity: Number(item.quantity || 1),
        price: Number(item.price || 0),
        specification: item.specification || '',
        tierLabel: item.tier_snapshot?.tier_label || undefined,
        discountPercent: item.tier_snapshot?.discount_percent || undefined,
        lineSavings: item.tier_snapshot?.line_savings || undefined,
      }))
    : [];

  const wholesaleSavings = Number(
    row.wholesale_savings ??
      row.pricing_breakdown?.wholesale_savings ??
      shipping.wholesale_savings ??
      0,
  );

  const shippingCost = Number(shipping.shipping_cost ?? shipping.shippingCost ?? row.shipping_cost ?? 0);
  const shippingMethod =
    shipping.shipping_method ||
    shipping.shippingMethod ||
    shipping.shipping_type ||
    shipping.shippingType ||
    (shippingCost === 0 ? 'Free Shipping' : 'Standard Delivery');

  return {
    orderId: row.id,
    status: statusOverride || row.status || 'pending',
    customerEmail: email,
    customerName: shipping.fullName || 'Researcher',
    customerPhone: shipping.phone || '',
    shippingAddressLine1: shipping.address || '',
    shippingCity: shipping.city || '',
    shippingPostalCode: shipping.postalCode || '',
    shippingCountry: shipping.country || '',
    customerNotes: shipping.notes || shipping.note || '',
    totalAmount: Number(row.total_amount || 0),
    shippingCost,
    shippingMethod,
    paymentMethod: shipping.payment_method || 'unknown',
    wholesaleSavings,
    items
  };
}

async function markOrderEvent(orderId: string, shipping: Record<string, any>, eventKey: string) {
  const sentEmailEvents = { ...(shipping.sent_email_events || {}), [eventKey]: new Date().toISOString() };
  await patchOrderShippingAddress(orderId, { ...shipping, sent_email_events: sentEmailEvents });
}

export async function handleOrderCreated(orderId: string) {
  const row = await fetchOrderById(orderId);
  if (!row) throw new Error('Order not found');

  const shipping = row.shipping_address || {};
  if (hasOrderEvent(shipping, 'order_created')) {
    return { skipped: true, reason: 'already-sent' as const };
  }

  const payload = buildOrderPayload(row);
  if (!payload) return { skipped: true, reason: 'missing-customer-email' as const };

  if (isCryptoPaymentMethod(payload.paymentMethod)) {
    try {
      payload.cryptoQuotes = await fetchCryptoQuotes(payload.totalAmount);
    } catch (error) {
      console.error('crypto quote failed', error);
    }
  }

  const adminTemplate = renderOrderCreatedAdminEmail(payload);
  const customerTemplate = renderOrderCreatedCustomerEmail(payload);

  const results = await Promise.allSettled([
    sendTransactionalEmail({
      to: getAdminRecipient(),
      subject: adminTemplate.subject,
      html: adminTemplate.html,
      text: adminTemplate.text
    }),
    sendTransactionalEmail({
      to: payload.customerEmail,
      subject: customerTemplate.subject,
      html: customerTemplate.html,
      text: customerTemplate.text
    })
  ]);

  const failures = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  if (failures.length > 0) {
    const reasons = failures
      .map((f) => {
        const reason = f.reason;
        if (reason instanceof Error) return reason.message;
        if (typeof reason === 'string') return reason;
        return JSON.stringify(reason);
      })
      .join(' | ');
    throw new Error(`Order-created email dispatch failed: ${reasons}`);
  }

  const successes = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
  const dryRun = successes.some((s) => s.value.dryRun);
  if (dryRun) {
    return { dryRun: true as const };
  }

  await markOrderEvent(orderId, shipping, 'order_created');
  await insertEmailLog({
    orderId,
    eventKey: `${orderId}:order_created:customer`,
    source: 'automatic',
    emailType: 'order_created',
    subject: customerTemplate.subject,
    recipient: payload.customerEmail,
    sentBy: 'automatic',
    status: 'sent',
    resendEmailId: successes[1]?.value?.resendId || null,
  });
  return { sent: true as const, recipients: ['admin', 'customer'] as const };
}

/**
 * Single order-status transition choke point used by linked manual updates.
 * When `emailMode === 'linked-update'`, marks `status_${nextStatus}` as handled
 * so automatic status emails are suppressed (zero double emails).
 */
export async function transitionOrderStatusChokePoint(params: {
  orderId: string;
  nextStatus: string;
  emailMode: 'automatic' | 'linked-update' | 'silent';
  updateId?: string;
  adminEmail?: string | null;
}): Promise<{ previousStatus: string; nextStatus: string; changed: boolean }> {
  const row = await fetchOrderById(params.orderId);
  if (!row) throw new Error('Order not found');
  const prev = String(row.status || 'pending').toLowerCase();
  const next = String(params.nextStatus || '').trim().toLowerCase();
  if (!next || prev === next) {
    return { previousStatus: prev, nextStatus: prev, changed: false };
  }
  if (!canTransitionOrderStatus(prev, next)) {
    throw new Error(`Invalid status transition from "${prev}" to "${next}".`);
  }

  const shipping = { ...(row.shipping_address || {}) };
  if (params.emailMode === 'linked-update') {
    shipping.sent_email_events = {
      ...(shipping.sent_email_events || {}),
      [`status_${next}`]: new Date().toISOString(),
    };
  }
  const history = Array.isArray(shipping.status_history) ? [...shipping.status_history] : [];
  history.push({
    from: prev,
    to: next,
    at: new Date().toISOString(),
    by: params.adminEmail || 'admin',
    linkedUpdateId: params.updateId || null,
  });
  shipping.status_history = history.slice(-30);

  await patchOrderFields(params.orderId, { status: next, shipping_address: shipping });
  return { previousStatus: prev, nextStatus: next, changed: true };
}

export async function handleOrderStatus(orderId: string, status: string) {
  const row = await fetchOrderById(orderId);
  if (!row) throw new Error('Order not found');

  const shipping = row.shipping_address || {};
  const eventKey = `status_${status}`;
  const canonicalLogKey = `${orderId}:${status}:customer`;
  if (hasOrderEvent(shipping, eventKey) || (await hasEmailLogEventKey(canonicalLogKey))) {
    return { skipped: true, reason: 'already-sent' as const };
  }

  const payload = buildOrderPayload({ ...row, status });
  if (!payload) return { skipped: true, reason: 'missing-customer-email' as const };

  const customerTemplate = renderOrderStatusCustomerEmail(payload);
  const adminTemplate = renderOrderStatusAdminEmail(payload);

  const results = await Promise.allSettled([
    sendTransactionalEmail({
      to: payload.customerEmail,
      subject: customerTemplate.subject,
      html: customerTemplate.html,
      text: customerTemplate.text,
    }),
    sendTransactionalEmail({
      to: getAdminRecipient(),
      subject: adminTemplate.subject,
      html: adminTemplate.html,
      text: adminTemplate.text,
    }),
  ]);

  const failures = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  if (failures.length > 0) {
    const reasons = failures
      .map((f) => {
        const reason = f.reason;
        if (reason instanceof Error) return reason.message;
        if (typeof reason === 'string') return reason;
        return JSON.stringify(reason);
      })
      .join(' | ');
    throw new Error(`Order-status email dispatch failed: ${reasons}`);
  }

  const successes = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
  const dryRun = successes.some((s) => s.value.dryRun);
  if (dryRun) {
    return { dryRun: true as const };
  }

  await markOrderEvent(orderId, shipping, eventKey);
  await insertEmailLog({
    orderId,
    eventKey: canonicalLogKey,
    source: 'automatic',
    emailType: `status_${status}`,
    subject: customerTemplate.subject,
    recipient: payload.customerEmail,
    sentBy: 'automatic',
    status: 'sent',
    resendEmailId: successes[0]?.value?.resendId || null,
  });
  return { sent: true as const, recipients: ['customer', 'admin'] as const };
}
