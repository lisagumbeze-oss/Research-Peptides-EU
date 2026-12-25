import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  RUN_STATE_PATH,
  SEO_DIR,
  assertKillSwitchActive,
  getDateInTimezone,
  isDueOnOrBefore,
  loadBlogConfig,
  loadRunState,
  recordUsage,
  saveRunState,
  scheduledPublishTimestampIso,
} from './config';
import { runQualityGates } from './gates';
import { readJsonFile, readJsonOrNull, withFileLock, writeJsonFile } from './io';
import { CALENDAR_JSON_PATH, CALENDAR_MD_PATH, TOPIC_QUEUE_PATH, writeReadableCalendarMarkdown } from './planner';
import { DRAFTS_DIR } from './generate';
import type { BlogConfig, ContentCalendarFile, StagedPostArtifact, TopicQueueFile } from './types';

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
  const host = new URL(process.env.VITE_SITE_URL || 'https://researchpeptide.eu').host;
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
  today?: string;
  allDue?: boolean;
  forceFuture?: boolean;
  maxPosts?: number;
  config?: BlogConfig;
  queuePath?: string;
  calendarJsonPath?: string;
  calendarMdPath?: string;
  draftsDir?: string;
  runStatePath?: string;
  lockPath?: string;
}): Promise<{ publishedSlugs: string[]; skippedReasons: string[] }> {
  const config = options?.config ?? loadBlogConfig();
  assertKillSwitchActive(config);

  if (config.requireApproval && !options?.forceApprovalOverride) {
    return {
      publishedSlugs: [],
      skippedReasons: ['requireApproval=true in seo/blog.config.json — awaiting manual approval.'],
    };
  }

  const queuePath = options?.queuePath ?? TOPIC_QUEUE_PATH;
  const calendarJsonPath = options?.calendarJsonPath ?? CALENDAR_JSON_PATH;
  const calendarMdPath = options?.calendarMdPath ?? CALENDAR_MD_PATH;
  const draftsDir = options?.draftsDir ?? DRAFTS_DIR;
  const runStatePath = options?.runStatePath ?? RUN_STATE_PATH;
  const lockPath = options?.lockPath ?? LOCK_PATH;
  const todayYmd = options?.today || getDateInTimezone(config.timezone);
  const allDue = options?.allDue ?? true;
  const forceFuture = options?.forceFuture ?? false;

  return withFileLock(lockPath, async () => {
    const runState = fs.existsSync(runStatePath)
      ? loadRunState(runStatePath)
      : {
          lastPlanAt: null,
          lastGenerateAt: null,
          lastPublishAt: null,
          lastRunStatus: 'idle' as const,
          lastError: null,
          weeklyUsage: { weekKey: '', tokensUsed: 0, imagesGenerated: 0, estimatedCostEur: 0, postsPublishedThisWeek: 0 },
          monthlyUsage: { monthKey: '', tokensUsed: 0, imagesGenerated: 0, estimatedCostEur: 0, postsPublished: 0 },
        };
    const queue = readJsonOrNull<TopicQueueFile>(queuePath);
    const calendar = readJsonOrNull<ContentCalendarFile>(calendarJsonPath);
    if (!queue || !calendar || !fs.existsSync(draftsDir)) {
      return { publishedSlugs: [], skippedReasons: ['No topic queue, calendar, or staged drafts directory found.'] };
    }

    const byTopicId = new Map<string, StagedPostArtifact>();
    const bySlug = new Map<string, StagedPostArtifact>();
    for (const file of fs.readdirSync(draftsDir)) {
      if (!file.endsWith('.json')) continue;
      const art = readJsonOrNull<StagedPostArtifact>(path.join(draftsDir, file));
      if (!art?.draft?.slug || !art?.topic?.id) continue;
      const prev = byTopicId.get(art.topic.id);
      if (!prev || String(art.generatedAt || '') >= String(prev.generatedAt || '')) {
        byTopicId.set(art.topic.id, art);
      }
      bySlug.set(art.draft.slug, art);
    }

    const skippedReasons: string[] = [];
    const dueCandidates: Array<{ calEntry: ContentCalendarFile['entries'][number]; artifact: StagedPostArtifact }> = [];

    const orderedEntries = [...calendar.entries].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.topicId.localeCompare(b.topicId);
    });

    for (const calEntry of orderedEntries) {
      if (calEntry.status === 'published') {
        if (options?.slug && calEntry.slug === options.slug) {
          skippedReasons.push(`${options.slug} already published (idempotent skip).`);
        }
        continue;
      }
      if (calEntry.status === 'quarantined' || calEntry.status === 'archived') continue;

      const artifact = byTopicId.get(calEntry.topicId) ?? (calEntry.slug ? bySlug.get(calEntry.slug) : undefined);
      if (options?.slug && artifact?.draft.slug !== options.slug) continue;

      if (!forceFuture && !isDueOnOrBefore(calEntry.date, todayYmd)) {
        if (artifact || options?.slug) {
          skippedReasons.push(
            `${artifact?.draft.slug || calEntry.topicId} scheduled for ${calEntry.date} > ${todayYmd} (${config.timezone}) — waiting for exact scheduled date.`,
          );
        }
        continue;
      }

      if (!artifact) {
        skippedReasons.push(
          `${calEntry.topicId} is due (${calEntry.date}) but has no staged draft yet — run blog:generate --due first.`,
        );
        continue;
      }

      dueCandidates.push({ calEntry, artifact });
    }

    if (dueCandidates.length === 0) {
      return {
        publishedSlugs: [],
        skippedReasons:
          skippedReasons.length > 0
            ? skippedReasons
            : [`No posts due on or before ${todayYmd} (${config.timezone}).`],
      };
    }

    const supabase = options?.dryRun ? null : getSupabaseAdmin();
    if (!options?.dryRun && !supabase) {
      throw new Error(
        'Missing SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY; cannot publish to live blog_posts table (use --dry-run for local test).',
      );
    }

    const publishSlice =
      typeof options?.maxPosts === 'number' && options.maxPosts > 0
        ? dueCandidates.slice(0, options.maxPosts)
        : allDue
          ? dueCandidates
          : dueCandidates.slice(0, config.maxPostsPerRun || 1);

    const publishedSlugs: string[] = [];
    const indexNowUrls: string[] = [];
    const siteOrigin = (process.env.VITE_SITE_URL || 'https://researchpeptide.eu').replace(/\/+$/, '');

    for (const { calEntry, artifact } of publishSlice) {
      const { slug } = artifact.draft;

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
        calEntry.status = 'quarantined';
        calEntry.quarantineReason = reason;
        const qTopic = queue.topics.find((t) => t.id === artifact.topic.id);
        if (qTopic) {
          qTopic.status = 'quarantined';
          qTopic.lastError = reason;
        }
        continue;
      }

      const finalMarkdown = assemblePublishMarkdown(artifact, config.aiDisclosure);
      const nowIso = new Date().toISOString();
      const publishIso = scheduledPublishTimestampIso(calEntry.date, config.publishTime, config.timezone);
      const publicPath = `/blog/${slug}`;

      if (!options?.dryRun && supabase) {
        const { error: upsertErr } = await supabase.from('blog_posts').upsert(
          {
            id: slug,
            title: artifact.draft.title,
            content: finalMarkdown,
            image_url: artifact.images[0]?.publicUrl || null,
            created_at: publishIso,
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
        qTopic.publishAt = calEntry.date;
        qTopic.updatedAt = nowIso;
      }
      calEntry.status = 'published';
      calEntry.title = artifact.draft.title;
      calEntry.slug = slug;
      calEntry.url = publicPath;
      calEntry.excerpt = artifact.draft.excerpt;
      calEntry.wordCount = recheck.wordCount;
      calEntry.featuredImage = artifact.images[0]?.publicUrl || calEntry.featuredImage || null;
      calEntry.imageLinks = artifact.images.map((i) => i.publicUrl);
      calEntry.gateResults = { passed: true, failedGates: [], checkedAt: recheck.checkedAt };
      calEntry.quarantineReason = null;
      calEntry.publishedAt = publishIso;
      calEntry.updatedAt = nowIso;

      publishedSlugs.push(slug);
      indexNowUrls.push(`${siteOrigin}/en${publicPath}`);
      recordUsage(runState, { published: 1 });
    }

    if (publishedSlugs.length > 0 && !options?.dryRun) {
      await pingIndexNow(indexNowUrls);
      await triggerVercelDeployHook();
    }

    writeJsonFile(queuePath, { ...queue, updatedAt: new Date().toISOString() });
    writeJsonFile(calendarJsonPath, { ...calendar, generatedAt: new Date().toISOString() });
    writeReadableCalendarMarkdown(calendar, calendarMdPath);

    runState.lastPublishAt = publishedSlugs.length > 0 ? new Date().toISOString() : runState.lastPublishAt;
    runState.lastRunStatus = 'ok';
    saveRunState(runState, runStatePath);

    return { publishedSlugs, skippedReasons };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const forceApprovalOverride = argv.includes('--force-approval-override');
  const forceFuture = argv.includes('--force-future');
  const allDue = argv.includes('--all-due') || !argv.includes('--single');
  const slugIdx = argv.indexOf('--slug');
  const slug = slugIdx !== -1 ? argv[slugIdx + 1] : undefined;
  const todayIdx = argv.indexOf('--today');
  const today = todayIdx !== -1 ? argv[todayIdx + 1] : undefined;

  runPublish({ slug, dryRun, forceApprovalOverride, allDue, forceFuture, today })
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
