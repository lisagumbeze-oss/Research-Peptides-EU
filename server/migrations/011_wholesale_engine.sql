-- Wholesale & Bulk Ordering Engine schema (reversible additive migration)
-- Target: Neon Postgres (canonical orders + wholesale settings + inquiries)

CREATE TABLE IF NOT EXISTS public.wholesale_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.wholesale_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  product_interest TEXT NOT NULL,
  estimated_quantity INTEGER NOT NULL DEFAULT 10,
  message TEXT NOT NULL,
  locale TEXT DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'quoted', 'archived')),
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wholesale_inquiries_created_at
  ON public.wholesale_inquiries(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wholesale_inquiries_status
  ON public.wholesale_inquiries(status);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS wholesale_savings NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB;
