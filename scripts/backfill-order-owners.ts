import 'dotenv/config';
import { neon } from '@neondatabase/serverless';

function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function fetchAllSupabaseUsers(supabaseUrl: string, serviceKey: string): Promise<Map<string, string>> {
  const emailToUserId = new Map<string, string>();
  const baseUrl = supabaseUrl.replace(/\/+$/, '');

  // 1. Paginate Supabase Admin Auth API (source of truth for all accounts)
  let page = 1;
  const perPage = 1000;
  while (true) {
    const res = await fetch(`${baseUrl}/auth/v1/admin/users?page=${page}&per_page=${perPage}`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Supabase Auth users (page ${page}): ${res.status} ${await res.text()}`);
    }
    const data = (await res.json()) as { users?: Array<{ id?: string; email?: string }> };
    const users = Array.isArray(data?.users) ? data.users : [];
    for (const u of users) {
      const email = normalizeEmail(u.email);
      if (email && u.id) {
        emailToUserId.set(email, u.id);
      }
    }
    if (users.length < perPage) break;
    page += 1;
  }

  // 2. Also scan public.users as fallback in case any profile row exists
  try {
    const profileRes = await fetch(`${baseUrl}/rest/v1/users?select=id,email&limit=5000`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (profileRes.ok) {
      const rows = (await profileRes.json()) as Array<{ id?: string; email?: string }>;
      for (const row of rows) {
        const email = normalizeEmail(row.email);
        if (email && row.id && !emailToUserId.has(email)) {
          emailToUserId.set(email, row.id);
        }
      }
    }
  } catch {
    // Non-fatal; Auth Admin API already covered canonical users
  }

  return emailToUserId;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const databaseUrl = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || '';
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!databaseUrl) throw new Error('DATABASE_URL is not configured.');
  if (!supabaseUrl || !serviceKey) {
    throw new Error('VITE_SUPABASE_URL/SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.');
  }

  const sql = neon(databaseUrl);
  const emailToUserId = await fetchAllSupabaseUsers(supabaseUrl, serviceKey);

  const unlinkedOrders = (await sql`
    SELECT id, shipping_address->>'email' AS email
    FROM orders
    WHERE user_id IS NULL
      AND NULLIF(TRIM(COALESCE(shipping_address->>'email', '')), '') IS NOT NULL
    ORDER BY created_at DESC
  `) as Array<{ id: string; email: string }>;

  let matched = 0;
  let attached = 0;
  let unmatched = 0;

  for (const order of unlinkedOrders) {
    const email = normalizeEmail(order.email);
    const userId = emailToUserId.get(email);
    if (!userId) {
      unmatched += 1;
      continue;
    }
    matched += 1;
    if (!dryRun) {
      const updated = await sql`
        UPDATE orders
        SET user_id = ${userId}::uuid, updated_at = NOW()
        WHERE id = ${order.id}::uuid
          AND user_id IS NULL
        RETURNING id
      `;
      if (updated.length > 0) attached += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        dryRun,
        totalAccountEmails: emailToUserId.size,
        unlinkedOrdersChecked: unlinkedOrders.length,
        matchedOrders: matched,
        ordersAttached: dryRun ? 0 : attached,
        stillUnmatchedGuestOrders: unmatched,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[db:backfill:order-owners] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
