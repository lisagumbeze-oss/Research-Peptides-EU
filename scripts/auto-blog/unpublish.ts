import 'dotenv/config';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { SEO_DIR } from './config';
import { readJsonFile, readJsonOrNull, writeJsonFile } from './io';
import { CALENDAR_JSON_PATH, CALENDAR_MD_PATH, TOPIC_QUEUE_PATH, writeReadableCalendarMarkdown } from './planner';
import type { ContentCalendarFile, TopicQueueFile } from './types';

const REDIRECTS_PATH = path.join(SEO_DIR, 'unpublished-redirects.json');

export async function unpublishPost(params: {
  slug: string;
  redirectTo?: string;
  status?: 301 | 410;
  dryRun?: boolean;
}) {
  const cleanSlug = params.slug.replace(/^\/?(?:en\/)?blog\//, '').replace(/^\/+/, '');
  const nowIso = new Date().toISOString();

  if (!params.dryRun) {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && key) {
      const supabase = createClient(url, key, { auth: { persistSession: false } });
      const { error } = await supabase.from('blog_posts').delete().eq('id', cleanSlug);
      if (error) throw new Error(`Failed deleting ${cleanSlug} from Supabase: ${error.message}`);
    }
  }

  const queue = readJsonOrNull<TopicQueueFile>(TOPIC_QUEUE_PATH);
  if (queue) {
    for (const topic of queue.topics) {
      if (topic.url === `/blog/${cleanSlug}` || topic.id === cleanSlug) {
        topic.status = 'archived';
        topic.updatedAt = nowIso;
      }
    }
    writeJsonFile(TOPIC_QUEUE_PATH, { ...queue, updatedAt: nowIso });
  }

  const calendar = readJsonOrNull<ContentCalendarFile>(CALENDAR_JSON_PATH);
  if (calendar) {
    for (const entry of calendar.entries) {
      if (entry.slug === cleanSlug || entry.url === `/blog/${cleanSlug}`) {
        entry.status = 'archived';
        entry.updatedAt = nowIso;
      }
    }
    writeJsonFile(CALENDAR_JSON_PATH, { ...calendar, generatedAt: nowIso });
    writeReadableCalendarMarkdown(calendar, CALENDAR_MD_PATH);
  }

  const redirectsDoc = readJsonFile<{
    redirects: Array<{ from: string; to: string | null; status: 301 | 410; unpublishedAt: string }>;
  }>(REDIRECTS_PATH);
  redirectsDoc.redirects.push({
    from: `/blog/${cleanSlug}`,
    status: params.status ?? (params.redirectTo ? 301 : 410),
    to: params.redirectTo ?? null,
    unpublishedAt: nowIso,
  });
  writeJsonFile(REDIRECTS_PATH, redirectsDoc);

  return { slug: cleanSlug, status: params.status ?? (params.redirectTo ? 301 : 410) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const argv = process.argv.slice(2);
  const slug = argv.find((a) => !a.startsWith('--'));
  if (!slug) {
    console.error('Usage: npm run blog:unpublish -- <slug> [--redirect /shop] [--dry-run]');
    process.exit(1);
  }
  const redirectIdx = argv.indexOf('--redirect');
  const redirectTo = redirectIdx !== -1 ? argv[redirectIdx + 1] : undefined;
  const dryRun = argv.includes('--dry-run');

  unpublishPost({ slug, redirectTo, dryRun })
    .then((res) => console.log(`[blog:unpublish] Removed ${res.slug} (HTTP ${res.status} logged).`))
    .catch((err) => {
      console.error('[blog:unpublish] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
