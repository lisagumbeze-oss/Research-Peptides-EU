import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { findUserIdByEmail } from '../api/_lib/auth';
import { handleAuthSignup, resetSignupRateLimiter } from '../api/_lib/authSignupHandler';
import { normalizeEmail } from '../api/_lib/neonOrders';

function makeMockRes() {
  let statusCode = 200;
  let body: any = null;
  const headers: Record<string, string> = {};
  return {
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      body = payload;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    get headers() {
      return headers;
    },
  };
}

function makeMockReq(body: Record<string, unknown>, ip = '203.0.113.10', method = 'POST') {
  return {
    method,
    body,
    headers: { 'x-forwarded-for': ip },
    socket: { remoteAddress: ip },
  };
}

beforeEach(() => {
  resetSignupRateLimiter();
});

test('Rejects invalid email and short password with 400', async () => {
  const resBadEmail = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: 'not-an-email', password: 'password123' }), resBadEmail, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
  });
  assert.equal(resBadEmail.statusCode, 400);
  assert.equal(resBadEmail.body.success, false);

  const resShortPw = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: 'lab@example.eu', password: '123' }), resShortPw, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
  });
  assert.equal(resShortPw.statusCode, 400);
  assert.match(resShortPw.body.error, /at least 6 characters/i);
});

test('Creates confirmed user via Supabase Admin API, attaches email orders, seeds profile, and sends welcome email', async () => {
  const calls: Array<{ url: string; body: any }> = [];
  const emailsSent: Array<{ to: string; subject: string }> = [];
  const attachedCalls: Array<{ userId: string; email: string }> = [];

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/v1/admin/users')) {
      return new Response(JSON.stringify({ id: 'user-123', email: 'lab@example.eu' }), { status: 200 });
    }
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  const res = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: '  Lab@Example.EU ', password: 'strongpassword' }), res, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: mockFetch,
    attachOrdersByEmail: async (userId, email) => {
      attachedCalls.push({ userId, email });
      return 2;
    },
    sendEmail: async (params) => {
      emailsSent.push({ to: params.to, subject: params.subject });
      return { sent: true, resendId: 'email-1' };
    },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.emailSent, true);
  assert.equal(res.body.linkedOrdersCount, 2);
  assert.deepEqual(res.body.user, { id: 'user-123', email: 'lab@example.eu' });
  assert.deepEqual(attachedCalls, [{ userId: 'user-123', email: 'lab@example.eu' }]);

  const adminCall = calls.find((c) => c.url.endsWith('/auth/v1/admin/users'));
  assert.ok(adminCall, 'Should call Supabase Admin users endpoint');
  assert.equal(adminCall.body.email, 'lab@example.eu');
  assert.equal(adminCall.body.email_confirm, true);

  assert.equal(emailsSent.length, 1);
  assert.equal(emailsSent[0].to, 'lab@example.eu');
  assert.match(emailsSent[0].subject, /Welcome to Research Peptides EU/i);
});

test('Returns 409 already_registered when Supabase reports duplicate email', async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({ msg: 'A user with this email address has already been registered' }),
      { status: 422 },
    )) as typeof fetch;

  const res = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: 'existing@example.eu', password: 'password123' }), res, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: mockFetch,
  });

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'already_registered');
  assert.match(res.body.error, /already exists/i);
});

test('Welcome email and order-attach failures are non-blocking and still return 200', async () => {
  const mockFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/admin/users')) {
      return new Response(JSON.stringify({ id: 'user-456', email: 'new@example.eu' }), { status: 200 });
    }
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  const res = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: 'new@example.eu', password: 'password123' }), res, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: mockFetch,
    attachOrdersByEmail: async () => {
      throw new Error('Neon temporarily unreachable');
    },
    sendEmail: async () => {
      throw new Error('Resend outage');
    },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.emailSent, false);
  assert.equal(res.body.linkedOrdersCount, 0);
});

test('Rate limiter blocks the 11th signup attempt from the same IP within 15 minutes', async () => {
  const mockFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/admin/users')) {
      return new Response(JSON.stringify({ id: 'user-ip', email: 'ip@example.eu' }), { status: 200 });
    }
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  const now = 1_700_000_000_000;
  for (let i = 0; i < 10; i += 1) {
    const res = makeMockRes();
    await handleAuthSignup(makeMockReq({ email: `u${i}@example.eu`, password: 'password123' }, '198.51.100.5'), res, {
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      fetchImpl: mockFetch,
      attachOrdersByEmail: async () => 0,
      sendEmail: async () => ({ sent: true }),
      nowMs: now + i * 1000,
    });
    assert.equal(res.statusCode, 200);
  }

  const blocked = makeMockRes();
  await handleAuthSignup(makeMockReq({ email: 'u10@example.eu', password: 'password123' }, '198.51.100.5'), blocked, {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: mockFetch,
    sendEmail: async () => ({ sent: true }),
    nowMs: now + 11_000,
  });
  assert.equal(blocked.statusCode, 429);
  assert.match(blocked.body.error, /too many signup attempts/i);
});

test('normalizeEmail trims and lowercases emails safely', () => {
  assert.equal(normalizeEmail('  Alice@Lab.EU '), 'alice@lab.eu');
  assert.equal(normalizeEmail(null), '');
  assert.equal(normalizeEmail(undefined), '');
});

test('findUserIdByEmail matches existing account via public.users or Supabase Admin Auth fallback', async () => {
  const fromProfile = await findUserIdByEmail('  Existing@Lab.EU ', {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/rest/v1/users')) {
        return new Response(JSON.stringify([{ id: 'uid-profile-1', email: 'existing@lab.eu' }]), { status: 200 });
      }
      return new Response(JSON.stringify({ users: [] }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(fromProfile, 'uid-profile-1');

  const fromAdminAuth = await findUserIdByEmail('AuthOnly@Lab.EU', {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetchImpl: (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/rest/v1/users')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          users: [
            { id: 'uid-other', email: 'other@lab.eu' },
            { id: 'uid-auth-2', email: 'authonly@lab.eu' },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  });
  assert.equal(fromAdminAuth, 'uid-auth-2');
});
