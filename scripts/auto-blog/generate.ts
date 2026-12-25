import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  SEO_DIR,
  assertKillSwitchActive,
  checkWeeklyCaps,
  getDateInTimezone,
  isDueOnOrBefore,
  loadBlogConfig,
  loadRunState,
  recordUsage,
  saveRunState,
} from './config';
import { runQualityGates } from './gates';
import { generateAndProcessPostImages } from './images';
import { readJsonFile, readJsonOrNull, slugify, writeJsonFile } from './io';
import { CALENDAR_JSON_PATH, CALENDAR_MD_PATH, TOPIC_QUEUE_PATH, runPlanner, writeReadableCalendarMarkdown } from './planner';
import { generateStructuredDraft, researchTopic } from './providers';
import type {
  ContentCalendarFile,
  StagedPostArtifact,
  TopicItem,
  TopicQueueFile,
} from './types';

export const DRAFTS_DIR = path.join(SEO_DIR, 'drafts');

function parseArgs(argv: string[]) {
  let count = 1;
  let dryRun = false;
  let mock = false;
  let dueOnly = false;
  let regenerate = false;
  let topicId: string | undefined;
  let today: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--mock') mock = true;
    else if (arg === '--due') dueOnly = true;
    else if (arg === '--regenerate') regenerate = true;
    else if (arg === '--count' && argv[i + 1]) {
      count = Math.max(1, Math.min(10, Number(argv[++i]) || 1));
    } else if (arg === '--topic' && argv[i + 1]) {
      topicId = argv[++i];
    } else if (arg === '--today' && argv[i + 1]) {
      today = argv[++i];
    }
  }
  return { count, dryRun, mock, dueOnly, regenerate, topicId, today };
}

function findPassingDraftByTopicId(draftsDir: string, topicId: string): { path: string; artifact: StagedPostArtifact } | null {
  if (!fs.existsSync(draftsDir)) return null;
  let latest: { path: string; artifact: StagedPostArtifact } | null = null;
  for (const file of fs.readdirSync(draftsDir)) {
    if (!file.endsWith('.json')) continue;
    const fullPath = path.join(draftsDir, file);
    const artifact = readJsonOrNull<StagedPostArtifact>(fullPath);
    if (!artifact || artifact.topic?.id !== topicId || !artifact.gateReport?.passed) continue;
    if (!latest || String(artifact.generatedAt || '') >= String(latest.artifact.generatedAt || '')) {
      latest = { path: fullPath, artifact };
    }
  }
  return latest;
}

function loadExistingCorpus(): Array<{ slug: string; title: string; content: string; primaryKeyword?: string; intent?: string }> {
  const calendar = readJsonOrNull<ContentCalendarFile>(CALENDAR_JSON_PATH);
  const corpus: Array<{ slug: string; title: string; content: string; primaryKeyword?: string; intent?: string }> = [];
  for (const entry of calendar?.entries ?? []) {
    if (entry.status !== 'published' || !entry.slug) continue;
    const draft = readJsonOrNull<StagedPostArtifact>(path.join(DRAFTS_DIR, `${entry.slug}.json`));
    corpus.push({
      slug: entry.slug,
      title: entry.title || entry.workingTitle,
      content: draft?.draft.bodyMarkdown || entry.excerpt || '',
      primaryKeyword: entry.primaryKeyword,
      intent: entry.intent,
    });
  }
  return corpus;
}

export async function runGenerator(options?: {
  count?: number;
  dryRun?: boolean;
  mock?: boolean;
  dueOnly?: boolean;
  regenerate?: boolean;
  topicId?: string;
  today?: string;
}): Promise<{
  staged: StagedPostArtifact[];
  quarantined: Array<{ topicId: string; failures: string[] }>;
}> {
  const config = loadBlogConfig();
  assertKillSwitchActive(config);

  const runState = loadRunState();
  const capError = checkWeeklyCaps(config, runState);
  if (capError) {
    throw new Error(`Generation halted by cap protection: ${capError}`);
  }

  const dryRun = options?.dryRun ?? false;
  const mock = options?.mock ?? false;
  const dueOnly = options?.dueOnly ?? false;
  const regenerate = options?.regenerate ?? false;
  const todayYmd = options?.today || getDateInTimezone(config.timezone);

  // Ensure queue & calendar exist
  let queue = readJsonOrNull<TopicQueueFile>(TOPIC_QUEUE_PATH);
  if (!queue || queue.topics.length === 0) {
    queue = runPlanner().queue;
  }

  const calendar = readJsonFile<ContentCalendarFile>(CALENDAR_JSON_PATH);
  const existingCorpus = loadExistingCorpus();

  let candidates: TopicItem[] = [];
  if (options?.topicId) {
    candidates = queue.topics.filter((t) => t.id === options.topicId);
  } else if (dueOnly) {
    const dueEntries = calendar.entries
      .filter(
        (e) =>
          isDueOnOrBefore(e.date, todayYmd) &&
          e.status !== 'published' &&
          e.status !== 'quarantined' &&
          e.status !== 'archived',
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.topicId.localeCompare(b.topicId));

    if (dueEntries.length === 0) {
      return { staged: [], quarantined: [] };
    }

    const topicById = new Map(queue.topics.map((t) => [t.id, t]));
    candidates = dueEntries
      .map((e) => {
        const t = topicById.get(e.topicId);
        if (!t) return null;
        return { ...t, publishAt: e.date };
      })
      .filter((t): t is TopicItem => Boolean(t));
  } else {
    candidates = queue.topics
      .filter((t) => t.status === 'scheduled' || t.status === 'queued' || t.status === 'needs-refresh')
      .sort((a, b) => {
        const aScheduled = a.publishAt ? Date.parse(a.publishAt) : Number.MAX_SAFE_INTEGER;
        const bScheduled = b.publishAt ? Date.parse(b.publishAt) : Number.MAX_SAFE_INTEGER;
        if (aScheduled !== bScheduled) return aScheduled - bScheduled;
        return b.priority - a.priority;
      });
  }

  if (candidates.length === 0) {
    if (dueOnly) return { staged: [], quarantined: [] };
    throw new Error('No scheduled or queued topics found in seo/topic-queue.json.');
  }

  const rawTargetCount = options?.count ?? (dueOnly ? Math.max(candidates.length, config.maxPostsPerRun ?? 1) : config.maxPostsPerRun ?? 1);
  const targetCount = dueOnly ? Math.min(10, Math.max(candidates.length, rawTargetCount)) : rawTargetCount;

  const staged: StagedPostArtifact[] = [];
  const quarantined: Array<{ topicId: string; failures: string[] }> = [];
  let cursor = 0;

  const maxIterations = dryRun ? Math.min(candidates.length, targetCount + 4) : candidates.length;

  // Try candidates until targetCount passing drafts are staged (quarantining failures and advancing)
  while (staged.length < targetCount && cursor < maxIterations) {
    const candidate = candidates[cursor];
    cursor += 1;

    const topic = queue.topics.find((t) => t.id === candidate.id) ?? candidate;
    const calEntry = calendar.entries.find((e) => e.topicId === topic.id);

    // When dueOnly is active and not regenerating, reuse valid passing staged drafts on disk
    if (dueOnly && !regenerate) {
      const existingDraft = findPassingDraftByTopicId(DRAFTS_DIR, topic.id);
      if (existingDraft) {
        const recheck = await runQualityGates({
          draft: existingDraft.artifact.draft,
          topic: existingDraft.artifact.topic,
          images: existingDraft.artifact.images,
          config,
          existingPosts: existingCorpus,
          verifyHttp: false,
        });
        if (recheck.passed) {
          const syncIso = new Date().toISOString();
          if (!dryRun) {
            topic.status = 'drafting';
            topic.url = `/blog/${existingDraft.artifact.draft.slug}`;
            if (calEntry?.date) topic.publishAt = calEntry.date;
            topic.updatedAt = syncIso;
            if (calEntry) {
              calEntry.status = 'drafting';
              calEntry.title = existingDraft.artifact.draft.title;
              calEntry.slug = existingDraft.artifact.draft.slug;
              calEntry.url = `/blog/${existingDraft.artifact.draft.slug}`;
              calEntry.excerpt = existingDraft.artifact.draft.excerpt;
              calEntry.wordCount = recheck.wordCount;
              calEntry.featuredImage = existingDraft.artifact.images[0]?.publicUrl || null;
              calEntry.imageLinks = existingDraft.artifact.images.map((i) => i.publicUrl);
              calEntry.gateResults = { passed: true, failedGates: [], checkedAt: recheck.checkedAt };
              calEntry.quarantineReason = null;
              calEntry.updatedAt = syncIso;
            }
          }
          existingCorpus.push({
            slug: existingDraft.artifact.draft.slug,
            title: existingDraft.artifact.draft.title,
            content: existingDraft.artifact.draft.bodyMarkdown,
            primaryKeyword: topic.keyword,
            intent: topic.intent,
          });
          staged.push(existingDraft.artifact);
          console.log(`[blog:generate] Reusing passing staged draft for due topic "${topic.id}" (${existingDraft.artifact.draft.slug})`);
          continue;
        }
      }
    }

    const nowIso = new Date().toISOString();
    const research = await researchTopic(topic, config, mock);
    const maxAttempts = Math.max(1, (config.maxRetriesPerTopic ?? 2) + 1);

    let feedback: string[] | undefined;
    let passedArtifact: StagedPostArtifact | null = null;
    let lastFailures: string[] = [];

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const draft = await generateStructuredDraft({ topic, research, config, feedback, mock });
      const slug = slugify(draft.slug || topic.workingTitle, 64);
      draft.slug = slug;

      const imgResult = await generateAndProcessPostImages({
        slug,
        imagePrompts: draft.imagePrompts,
        config,
        mock,
      });

      const gateReport = await runQualityGates({
        draft,
        topic,
        images: imgResult.assets,
        config,
        existingPosts: existingCorpus,
        verifyHttp: !dryRun && !mock && config.verifyOutboundHttp,
      });

      if (!dryRun) {
        recordUsage(runState, {
          tokens: draft.tokensUsed ?? 0,
          images: imgResult.generatedCount,
          costEur: draft.estimatedCostEur ?? 0,
        });
      }

      if (gateReport.passed) {
        passedArtifact = {
          topic: { ...topic, publishAt: calEntry?.date ?? topic.publishAt },
          draft,
          images: imgResult.assets,
          gateReport,
          researchSources: research.sources,
          generatedAt: nowIso,
          attempts: attempt,
          mode: mock ? 'mock' : 'live',
        };
        break;
      }

      lastFailures = gateReport.failures;
      feedback = gateReport.failures;
      console.warn(
        `[blog:generate] Attempt ${attempt}/${maxAttempts} failed gates for "${topic.id}": ${lastFailures.join(' | ')}`,
      );
    }

    if (passedArtifact) {
      const outPath = path.join(DRAFTS_DIR, `${passedArtifact.draft.slug}.json`);
      writeJsonFile(outPath, passedArtifact);
      staged.push(passedArtifact);

      // Update similarity corpus so a second batch post in the same run cannot cannibalize
      existingCorpus.push({
        slug: passedArtifact.draft.slug,
        title: passedArtifact.draft.title,
        content: passedArtifact.draft.bodyMarkdown,
        primaryKeyword: topic.keyword,
        intent: topic.intent,
      });

      if (!dryRun) {
        topic.status = 'drafting';
      }
      topic.url = `/blog/${passedArtifact.draft.slug}`;
      topic.lastError = null;
      topic.updatedAt = nowIso;

      if (calEntry) {
        calEntry.title = passedArtifact.draft.title;
        calEntry.slug = passedArtifact.draft.slug;
        calEntry.url = `/blog/${passedArtifact.draft.slug}`;
        calEntry.excerpt = passedArtifact.draft.excerpt;
        calEntry.wordCount = passedArtifact.gateReport.wordCount;
        calEntry.featuredImage = passedArtifact.images[0]?.publicUrl || null;
        calEntry.imageLinks = passedArtifact.images.map((i) => i.publicUrl);
        calEntry.gateResults = {
          passed: true,
          failedGates: [],
          checkedAt: passedArtifact.gateReport.checkedAt,
        };
        calEntry.quarantineReason = null;
        calEntry.status = dryRun ? calEntry.status : 'drafting';
        calEntry.updatedAt = nowIso;
      }
    } else {
      if (!dryRun) {
        quarantined.push({ topicId: topic.id, failures: lastFailures });
        topic.status = 'quarantined';
        topic.lastError = lastFailures.join(' | ');
        topic.updatedAt = nowIso;
        if (calEntry) {
          calEntry.status = 'quarantined';
          calEntry.quarantineReason = lastFailures.join(' | ');
          calEntry.gateResults = {
            passed: false,
            failedGates: lastFailures,
            checkedAt: nowIso,
          };
          calEntry.updatedAt = nowIso;
        }
      } else {
        quarantined.push({ topicId: topic.id, failures: lastFailures });
      }
    }
  }

  if (!dryRun) {
    writeJsonFile(TOPIC_QUEUE_PATH, { ...queue, updatedAt: new Date().toISOString() });
    runState.lastGenerateAt = new Date().toISOString();
    runState.lastRunStatus = quarantined.length > 0 && staged.length === 0 ? 'quarantined' : 'ok';
    saveRunState(runState);
  }
  writeJsonFile(CALENDAR_JSON_PATH, { ...calendar, generatedAt: new Date().toISOString() });
  writeReadableCalendarMarkdown(calendar, CALENDAR_MD_PATH);

  return { staged, quarantined };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  runGenerator(args)
    .then((res) => {
      console.log(
        `[blog:generate] Staged=${res.staged.length} (mode=${args.mock ? 'mock' : 'live'}, dryRun=${args.dryRun}) | Quarantined=${res.quarantined.length}`,
      );
      for (const s of res.staged) {
        console.log(
          `  OK: ${s.draft.slug} | ${s.gateReport.wordCount} words | density=${s.gateReport.keywordDensityPercent}% | images=${s.images.length}`,
        );
      }
      for (const q of res.quarantined) {
        console.warn(`  QUARANTINED: ${q.topicId} -> ${q.failures.join('; ')}`);
      }
    })
    .catch((err) => {
      console.error('[blog:generate] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
