import fs from 'fs';
import path from 'path';
import { requireAdmin } from './auth.js';
import { getNeonSql } from './neonSql.js';

function readSeoJson<T>(fileName: string, fallback: T): T {
  try {
    const filePath = path.join(process.cwd(), 'seo', fileName);
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

async function getDbOverride(): Promise<{ enabled?: boolean; requireApproval?: boolean; updatedAt?: string } | null> {
  try {
    const sql = getNeonSql();
    await sql`
      CREATE TABLE IF NOT EXISTS public.auto_blog_settings (
        id TEXT PRIMARY KEY DEFAULT 'default',
        enabled BOOLEAN NOT NULL DEFAULT true,
        require_approval BOOLEAN NOT NULL DEFAULT false,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    const rows = await sql`
      SELECT enabled, require_approval, updated_at FROM public.auto_blog_settings WHERE id = 'default' LIMIT 1
    `;
    const row = rows[0] as { enabled?: boolean; require_approval?: boolean; updated_at?: string } | undefined;
    if (!row) return null;
    return {
      enabled: Boolean(row.enabled),
      requireApproval: Boolean(row.require_approval),
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

async function saveDbOverride(patch: { enabled?: boolean; requireApproval?: boolean }) {
  const sql = getNeonSql();
  await sql`
    CREATE TABLE IF NOT EXISTS public.auto_blog_settings (
      id TEXT PRIMARY KEY DEFAULT 'default',
      enabled BOOLEAN NOT NULL DEFAULT true,
      require_approval BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  const existing = await getDbOverride();
  const nextEnabled = patch.enabled !== undefined ? patch.enabled : (existing?.enabled ?? true);
  const nextApproval =
    patch.requireApproval !== undefined ? patch.requireApproval : (existing?.requireApproval ?? false);
  await sql`
    INSERT INTO public.auto_blog_settings (id, enabled, require_approval, updated_at)
    VALUES ('default', ${nextEnabled}, ${nextApproval}, NOW())
    ON CONFLICT (id) DO UPDATE
      SET enabled = EXCLUDED.enabled,
          require_approval = EXCLUDED.require_approval,
          updated_at = NOW()
  `;
  return { enabled: nextEnabled, requireApproval: nextApproval };
}

export async function handleBlogStatus(req: any, res: any) {
  if (req.method === 'GET') {
    const baseConfig = readSeoJson<Record<string, any>>('blog.config.json', {
      enabled: true,
      postsPerWeek: 3,
      publishDays: ['Monday', 'Wednesday', 'Friday'],
      publishTime: '09:00',
      timezone: 'Europe/Amsterdam',
      requireApproval: false,
      caps: { weeklyTokenCap: 150000, weeklyImageCap: 12, weeklyBudgetEur: 15 },
    });
    const calendar = readSeoJson<Record<string, any>>('content-calendar.json', { entries: [] });
    const queue = readSeoJson<{ topics?: Array<{ status: string; keyword: string }> }>('topic-queue.json', {
      topics: [],
    });
    const registry = readSeoJson<{ mode?: string; keywords?: Array<{ keyword: string }> }>('keywords.json', {
      mode: 'provided',
      keywords: [],
    });
    const runState = readSeoJson<Record<string, any>>('run-state.json', {
      lastPlanAt: null,
      lastGenerateAt: null,
      lastPublishAt: null,
      lastRunStatus: 'idle',
      monthlyUsage: { estimatedCostEur: 0, tokensUsed: 0, imagesGenerated: 0, postsPublished: 0 },
    });

    const override = await getDbOverride();
    const envKillSwitch = process.env.BLOG_AUTOMATION_ENABLED === 'false' ? false : undefined;
    const config = {
      ...baseConfig,
      enabled:
        envKillSwitch !== undefined
          ? envKillSwitch
          : override?.enabled !== undefined
            ? override.enabled
            : baseConfig.enabled,
      requireApproval:
        override?.requireApproval !== undefined ? override.requireApproval : baseConfig.requireApproval,
    };

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
    return res.status(200).json({
      success: true,
      config,
      calendar,
      runState,
      queueSummary: {
        totalTopics: queue.topics?.length ?? 0,
        queuedCount: (queue.topics ?? []).filter((t) => t.status === 'queued' || t.status === 'scheduled').length,
        publishedCount: (queue.topics ?? []).filter((t) => t.status === 'published').length,
        quarantinedCount: (queue.topics ?? []).filter((t) => t.status === 'quarantined').length,
      },
      keywordCoverage: {
        mode: registry.mode || 'provided',
        totalKeywords: registry.keywords?.length ?? 0,
        coveredKeywords: new Set(
          (queue.topics ?? []).filter((t) => t.status === 'published').map((t) => t.keyword.toLowerCase()),
        ).size,
      },
    });
  }

  if (req.method === 'PATCH' || req.method === 'PUT') {
    try {
      await requireAdmin(req);
      const body = req.body || {};
      const patch: { enabled?: boolean; requireApproval?: boolean } = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (typeof body.requireApproval === 'boolean') patch.requireApproval = body.requireApproval;

      let saved = patch;
      try {
        saved = await saveDbOverride(patch);
      } catch {
        // Fallback: update local config when DB env is absent (e.g. local dev)
        const cfgPath = path.join(process.cwd(), 'seo', 'blog.config.json');
        if (fs.existsSync(cfgPath)) {
          const current = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
          const updated = { ...current, ...patch };
          fs.writeFileSync(cfgPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
        }
      }

      return res.status(200).json({ success: true, settings: saved });
    } catch (error: unknown) {
      const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(status).json({ success: false, error: msg });
    }
  }

  res.setHeader('Allow', 'GET, PATCH, PUT');
  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
