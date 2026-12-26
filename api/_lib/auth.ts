/**
 * Resolve the calling user from a Supabase access token (auth stays on Supabase).
 */
export type AuthUser = {
  id: string;
  email: string | null;
};

function supabaseUrl() {
  return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
}

function supabaseAnonKey() {
  return process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
}

function supabaseServiceKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || '';
}

export async function getUserFromRequest(req: any): Promise<AuthUser | null> {
  const header = String(req?.headers?.authorization || req?.headers?.Authorization || '');
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;

  const url = supabaseUrl();
  const anon = supabaseAnonKey();
  if (!url || !anon) return null;

  const res = await fetch(`${url}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anon,
    },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { id?: string; email?: string };
  if (!data?.id) return null;
  return { id: data.id, email: data.email || null };
}

function configuredAdminEmails(): string[] {
  return (process.env.VITE_ADMIN_EMAILS || process.env.EMAIL_ADMIN_TO || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Admin if users.role = admin (Supabase) or email is in VITE_ADMIN_EMAILS / EMAIL_ADMIN_TO. */
export async function isAdminUser(user: AuthUser): Promise<boolean> {
  const email = (user.email || '').toLowerCase();
  if (email && configuredAdminEmails().includes(email)) return true;

  const url = supabaseUrl();
  const key = supabaseServiceKey() || supabaseAnonKey();
  if (!url || !key) return false;

  const res = await fetch(
    `${url}/rest/v1/users?id=eq.${encodeURIComponent(user.id)}&select=role,email&limit=1`,
    {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    },
  );
  if (!res.ok) return false;
  const rows = (await res.json()) as { role?: string; email?: string }[];
  const row = rows[0];
  if (!row) return false;
  if (String(row.role || '').toLowerCase() === 'admin') return true;
  const rowEmail = String(row.email || '').toLowerCase();
  return Boolean(rowEmail && configuredAdminEmails().includes(rowEmail));
}

export async function requireAdmin(req: any): Promise<AuthUser> {
  const user = await getUserFromRequest(req);
  if (!user) {
    const err = new Error('Unauthorized');
    (err as any).status = 401;
    throw err;
  }
  if (!(await isAdminUser(user))) {
    const err = new Error('Forbidden');
    (err as any).status = 403;
    throw err;
  }
  return user;
}

/**
 * Look up an existing Supabase user ID by exact email (case-insensitive).
 * Checks public.users first, then falls back to Supabase Admin Auth API.
 */
export async function findUserIdByEmail(
  email: string | null | undefined,
  deps?: { fetchImpl?: typeof fetch; supabaseUrl?: string; serviceRoleKey?: string },
): Promise<string | null> {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return null;

  const url = (deps?.supabaseUrl ?? supabaseUrl()).replace(/\/+$/, '');
  const key = deps?.serviceRoleKey ?? supabaseServiceKey();
  if (!url || !key) return null;

  const fetchImpl = deps?.fetchImpl ?? fetch;

  try {
    const profileRes = await fetchImpl(
      `${url}/rest/v1/users?email=ilike.${encodeURIComponent(normalized)}&select=id,email&limit=5`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      },
    );
    if (profileRes.ok) {
      const rows = (await profileRes.json()) as Array<{ id?: string; email?: string }>;
      const match = rows.find((r) => typeof r?.email === 'string' && r.email.trim().toLowerCase() === normalized);
      if (match?.id) return match.id;
    }
  } catch {
    // Fall through to Admin Auth lookup
  }

  try {
    const adminRes = await fetchImpl(
      `${url}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(normalized)}`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      },
    );
    if (adminRes.ok) {
      const data = (await adminRes.json()) as { users?: Array<{ id?: string; email?: string }> };
      const users = Array.isArray(data?.users) ? data.users : [];
      const match = users.find((u) => typeof u?.email === 'string' && u.email.trim().toLowerCase() === normalized);
      if (match?.id) return match.id;
    }
  } catch {
    // Non-blocking lookup
  }

  return null;
}
