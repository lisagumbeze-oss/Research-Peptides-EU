import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  SEO_DIR,
  assertKillSwitchActive,
  loadBlogConfig,
  loadRunState,
  recordUsage,
  saveRunState,
} from './config';
import { runQualityGates } from './gates';
import { readJsonFile, readJsonOrNull, withFileLock, writeJsonFile } from './io';
import { CALENDAR_JSON_PATH, CALENDAR_MD_PATH, TOPIC_QUEUE_PATH, writeReadableCalendarMarkdown } from './planner';
import { DRAFTS_DIR } from './generate';
import type { ContentCalendarFile, StagedPostArtifact, TopicQueueFile } from './types';

const LOCK_PATH = path.join(SEO_DIR, '.publish.lock');
const RECIPROCAL_START = '<!-- auto-blog:reciprocal:start -->';
const RECIPROCAL_END = '<!-- auto-blog:reciprocal:end -->';

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function assemblePublishMarkdown(artifact: StagedPostArtifact, configAiDisclosure: boolean): string {
  const inPost = artifact.images.filter((i) => i.role === 'in-post');
  let body = artifact.draft.bodyMarkdown.trim();

  // Insert first in-post figure cleanly after the first H2 section if not already referenced
  if (inPost[0] && !body.includes(inPost[0].publicUrl)) {
    const figureMd = `\n\n![${inPost[0].alt}](${inPost[0].publicUrl})\n${inPost[0].caption ? `*${inPost[0].caption}*\n` : ''}`;
    const firstH2 = body.indexOf('\n## ');
    if (firstH2 !== -1) {
      const nextParagraphEnd = body.indexOf('\n\n', firstH2 + 5);
      if (nextParagraphEnd !== -1) {
        body = `${body.slice(0, nextParagraphEnd)}${figureMd}${body.slice(nextParagraphEnd)}`;
      }
    }
  }

  if (configAiDisclosure && !/editorial transparency|ai-assisted/i.test(body)) {
    body += `\n\n---\n*Editorial transparency: Structured from verified analytical specifications with AI-assisted drafting and automated compliance verification by the Research Peptides EU Editorial Board.*`;
  }

  return body;
}

export function injectReciprocalLink(
  existingContent: string,
  newPost: { title: string; url: string },
): string {
  const linkBullet = `- [${newPost.title}](${newPost.url})`;
  const startIdx = existingContent.indexOf(RECIPROCAL_START);
  const endIdx = existingContent.indexOf(RECIPROCAL_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const block = existingContent.slice(startIdx, endIdx + RECIPROCAL_END.length);
    if (block.includes(newPost.url)) return existingContent;
    const inner = block
      .replace(RECIPROCAL_START, '')
      .replace(RECIPROCAL_END, '')
      .trim();
    const updatedBlock = `${RECIPROCAL_START}\n## Related Research Briefs\n${inner}\n${linkBullet}\n${RECIPROCAL_END}`;
    return `${existingContent.slice(0, startIdx)}${updatedBlock}${existingContent.slice(endIdx + RECIPROCAL_END.length)}`;
  }

  return `${existingContent.trimEnd()}\n\n${RECIPROCAL_START}\n## Related Research Briefs\n${linkBullet}\n${RECIPROCAL_END}\n`;
}

async function pingIndexNow(urls: string[]): Promise<boolean> {
  const key = process.env.INDEXNOW_KEY;
  if (!key || urls.length === 0) return false;
  const host = new URL(process.env.VITE_SITE_URL || 'https://www.researchpeptide.eu').host;
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host, key, urlList: urls }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function triggerVercelDeployHook(): Promise<boolean> {
  const hookUrl = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!hookUrl) return false;
  try {
    const res = await fetch(hookUrl, { method: 'POST' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function runPublish(options?: {
  slug?: string;
  forceApprovalOverride?: boolean;
  dryRun?: boolean;
}): Promise<{ publishedSlugs: string[]; skippedReasons: string[] }> {
  const config = loadBlogConfig();
  assertKillSwitchActive(config);

  if (config.requireApproval && !options?.forceApprovalOverride) {
    return {
      publishedSlugs: [],
      skippedReasons: ['requireApproval=true in seo/blog.config.json — awaiting manual approval.'],
    };
  }

  return withFileLock(LOCK_PATH, async () => {
    const runState = loadRunState();
    const queue = readJsonOrNull<TopicQueueFile>(TOPIC_QUEUE_PATH);
    const calendar = readJsonFile<ContentCalendarFile>(CALENDAR_JSON_PATH);
    if (!queue || !fs.existsSync(DRAFTS_DIR)) {
      return { publishedSlugs: [], skippedReasons: ['No topic queue or staged drafts directory found.'] };
    }

    const draftFiles = fs
      .readdirSync(DRAFTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJsonFile<StagedPostArtifact>(path.join(DRAFTS_DIR, f)))
      .filter((art) => {
        if (options?.slug && art.draft.slug !== options.slug) return false;
        const t = queue.topics.find((x) => x.id === art.topic.id);
        return t?.status === 'drafting' || t?.status === 'needs-refresh';
      });

    if (draftFiles.length === 0) {
      return { publishedSlugs: [], skippedReasons: ['No drafting artifacts ready to publish.'] };
    }

    const supabase = options?.dryRun ? null : getSupabaseAdmin();
    if (!options?.dryRun && !supabase) {
      throw new Error(
        'Missing SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY; cannot publish to live blog_posts table (use --dry-run for local test).',
      );
    }

    const publishedSlugs: string[] = [];
    const skippedReasons: string[] = [];
    const indexNowUrls: string[] = [];
    const siteOrigin = (process.env.VITE_SITE_URL || 'https://www.researchpeptide.eu').replace(/\/+$/, '');

    for (const artifact of draftFiles.slice(0, config.maxPostsPerRun || 1)) {
      const { slug } = artifact.draft;
      // Idempotency guard: never re-publish an already-published calendar entry unless explicitly needs-refresh
      const calEntry = calendar.entries.find((e) => e.topicId === artifact.topic.id);
      if (calEntry?.status === 'published') {
        skippedReasons.push(`${slug} already published (idempotent skip).`);
        continue;
      }

      // Mandatory final quality-gate verification right before publishing (never bypass quarantine)
      const recheck = await runQualityGates({
        draft: artifact.draft,
        topic: artifact.topic,
        images: artifact.images,
        config,
        existingPosts: [],
        verifyHttp: false,
      });
      if (!recheck.passed) {
        const reason = recheck.failures.join(' | ');
        skippedReasons.push(`${slug} blocked at publish gate: ${reason}`);
        if (calEntry) {
          calEntry.status = 'quarantined';
          calEntry.quarantineReason = reason;
        }
        continue;
      }

      const finalMarkdown = assemblePublishMarkdown(artifact, config.aiDisclosure);
      const nowIso = new Date().toISOString();
      const publicPath = `/blog/${slug}`;

      if (!options?.dryRun && supabase) {
        const { error: upsertErr } = await supabase.from('blog_posts').upsert(
          {
            id: slug,
            title: artifact.draft.title,
            content: finalMarkdown,
            image_url: artifact.images[0]?.publicUrl || null,
            updated_at: nowIso,
          },
          { onConflict: 'id' },
        );
        if (upsertErr) {
          throw new Error(`Supabase upsert failed for ${slug}: ${upsertErr.message}`);
        }

        // Reciprocal links inside 2-3 older posts
        const { data: olderPosts } = await supabase
          .from('blog_posts')
          .select('id, title, content')
          .neq('id', slug)
          .order('created_at', { ascending: false })
          .limit(3);

        for (const older of olderPosts ?? []) {
          const updatedBody = injectReciprocalLink(String(older.content || ''), {
            title: artifact.draft.title,
            url: publicPath,
          });
          if (updatedBody !== older.content) {
            await supabase
              .from('blog_posts')
              .update({ content: updatedBody, updated_at: nowIso })
              .eq('id', older.id);
          }
        }
      }

      const qTopic = queue.topics.find((t) => t.id === artifact.topic.id);
      if (qTopic) {
        qTopic.status = 'published';
        qTopic.url = publicPath;
        qTopic.publishAt = nowIso.slice(0, 10);
        qTopic.updatedAt = nowIso;
      }
      if (calEntry) {
        calEntry.status = 'published';
        calEntry.title = artifact.draft.title;
        calEntry.slug = slug;
        calEntry.url = publicPath;
        calEntry.publishedAt = nowIso;
        calEntry.updatedAt = nowIso;
      }

      publishedSlugs.push(slug);
      indexNowUrls.push(`${siteOrigin}/en${publicPath}`);
      recordUsage(runState, { published: 1 });
    }

    if (publishedSlugs.length > 0 && !options?.dryRun) {
      await pingIndexNow(indexNowUrls);
      await triggerVercelDeployHook();
    }

    writeJsonFile(TOPIC_QUEUE_PATH, { ...queue, updatedAt: new Date().toISOString() });
    writeJsonFile(CALENDAR_JSON_PATH, { ...calendar, generatedAt: new Date().toISOString() });
    writeReadableCalendarMarkdown(calendar, CALENDAR_MD_PATH);

    runState.lastPublishAt = publishedSlugs.length > 0 ? new Date().toISOString() : runState.lastPublishAt;
    runState.lastRunStatus = 'ok';
    saveRunState(runState);

    return { publishedSlugs, skippedReasons };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const forceApprovalOverride = argv.includes('--force-approval-override');
  const slugIdx = argv.indexOf('--slug');
  const slug = slugIdx !== -1 ? argv[slugIdx + 1] : undefined;

  runPublish({ slug, dryRun, forceApprovalOverride })
    .then((res) => {
      console.log(
        `[blog:publish] Published=${res.publishedSlugs.length} (${res.publishedSlugs.join(', ') || 'none'}) | Skipped=${res.skippedReasons.length}`,
      );
      for (const reason of res.skippedReasons) {
        console.log(`  SKIP: ${reason}`);
      }
    })
    .catch((err) => {
      console.error('[blog:publish] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
