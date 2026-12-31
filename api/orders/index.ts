import {
  attachOrdersByEmailToUser,
  insertOrder,
  listOrders,
  normalizeEmail,
} from '../_lib/neonOrders.js';
import { findUserIdByEmail, getUserFromRequest, isAdminUser } from '../_lib/auth.js';
import { recomputeOrderOnServer, OrderValidationError } from '../_lib/orderPricing.js';
import { ensureWholesaleTables } from '../_lib/wholesaleRepo.js';
import { signOrderContactToken } from '../_lib/contactChannelRedirect.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function handler(req: any, res: any) {
  if (req.method === 'GET') {
    try {
      const user = await getUserFromRequest(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      const admin = await isAdminUser(user);
      if (!admin && user.email) {
        try {
          await attachOrdersByEmailToUser(user.id, user.email);
        } catch (linkErr) {
          console.warn('orders GET auto-attach skipped:', linkErr instanceof Error ? linkErr.message : String(linkErr));
        }
      }
      const orders = admin
        ? await listOrders({ limit: 300 })
        : await listOrders({ userId: user.id, email: user.email, limit: 100 });
      const withTokens = orders.map((o) => ({
        ...o,
        contact_token: o?.id ? signOrderContactToken(String(o.id)) : undefined,
      }));
      return res.status(200).json({ success: true, orders: withTokens });
    } catch (error: unknown) {
      console.error('orders GET:', error);
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ success: false, error: msg });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = req.body || {};
      const id = typeof body.id === 'string' ? body.id : crypto.randomUUID();
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ success: false, error: 'Invalid order id' });
      }

      // Prefer authenticated user id when present; otherwise attach to an existing account matching the order email.
      const authUser = await getUserFromRequest(req);
      const shippingInput =
        body.shipping_address && typeof body.shipping_address === 'object'
          ? (body.shipping_address as Record<string, unknown>)
          : {};

      const authEmail = normalizeEmail(authUser?.email);
      const submittedEmail = normalizeEmail(shippingInput.email);
      const canonicalEmail = authEmail || submittedEmail;

      let userId: string | null =
        authUser?.id ||
        (typeof body.user_id === 'string' && UUID_RE.test(body.user_id) ? body.user_id : null);

      if (!userId && canonicalEmail) {
        userId = await findUserIdByEmail(canonicalEmail);
      }

      if (!Array.isArray(body.items) || body.items.length === 0) {
        return res.status(400).json({ success: false, error: 'items must be a non-empty array' });
      }

      await ensureWholesaleTables();

      const currency = typeof body.currency === 'string' ? body.currency : 'EUR';
      const recomputed = await recomputeOrderOnServer({
        rawItems: body.items,
        shippingAddress: {
          ...shippingInput,
          ...(canonicalEmail ? { email: canonicalEmail } : {}),
        },
        promoCode: typeof body.promo_code === 'string' ? body.promo_code : null,
        currency,
      });

      const canonicalShippingAddress = {
        ...shippingInput,
        ...(canonicalEmail ? { email: canonicalEmail } : {}),
        shipping_method: recomputed.shippingMethodName,
        shipping_cost: recomputed.shippingCost,
        crypto_discount_percent: recomputed.cryptoDiscountPercent,
        crypto_discount: recomputed.cryptoDiscount,
        promo_code: recomputed.promoCodeApplied,
        promo_discount: recomputed.promoDiscount,
        wholesale_savings: recomputed.wholesaleSavings,
      };

      const order = await insertOrder({
        id,
        user_id: userId,
        items: recomputed.items,
        total_amount: recomputed.totalAmount,
        currency,
        status: typeof body.status === 'string' ? body.status : 'pending',
        shipping_address: canonicalShippingAddress,
        crypto_tx_hash: body.crypto_tx_hash || null,
        wholesale_savings: recomputed.wholesaleSavings,
        pricing_breakdown: recomputed.pricingBreakdown,
      });

      return res.status(201).json({
        success: true,
        order: {
          ...order,
          contact_token: order?.id ? signOrderContactToken(String(order.id)) : undefined,
        },
      });
    } catch (error: unknown) {
      if (error instanceof OrderValidationError) {
        return res.status(error.statusCode).json({ success: false, error: error.message });
      }
      console.error('orders POST:', error);
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ success: false, error: msg });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
