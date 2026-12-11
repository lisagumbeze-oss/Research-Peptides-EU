import 'dotenv/config';
import path from 'path';
import {
  SEO_DIR,
  assertKillSwitchActive,
  checkWeeklyCaps,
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
  let topicId: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--mock') mock = true;
    else if (arg === '--count' && argv[i + 1]) {
      count = Math.max(1, Math.min(10, Number(argv[++i]) || 1));
    } else if (arg === '--topic' && argv[i + 1]) {
      topicId = argv[++i];
    }
  }
  return { count, dryRun, mock, topicId };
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
  topicId?: string;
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
  const targetCount = options?.count ?? config.maxPostsPerRun ?? 1;

  // Ensure queue & calendar exist
  let queue = readJsonOrNull<TopicQueueFile>(TOPIC_QUEUE_PATH);
  if (!queue || queue.topics.length === 0) {
    queue = runPlanner().queue;
  }

  const calendar = readJsonFile<ContentCalendarFile>(CALENDAR_JSON_PATH);
  const existingCorpus = loadExistingCorpus();

  const candidates: TopicItem[] = (options?.topicId
    ? queue.topics.filter((t) => t.id === options.topicId)
    : queue.topics.filter((t) => t.status === 'scheduled' || t.status === 'queued' || t.status === 'needs-refresh')
  ).sort((a, b) => {
    const aScheduled = a.publishAt ? Date.parse(a.publishAt) : Number.MAX_SAFE_INTEGER;
    const bScheduled = b.publishAt ? Date.parse(b.publishAt) : Number.MAX_SAFE_INTEGER;
    if (aScheduled !== bScheduled) return aScheduled - bScheduled;
    return b.priority - a.priority;
  });

  if (candidates.length === 0) {
    throw new Error('No scheduled or queued topics found in seo/topic-queue.json.');
  }

  const staged: StagedPostArtifact[] = [];
  const quarantined: Array<{ topicId: string; failures: string[] }> = [];
  let cursor = 0;

  const maxIterations = dryRun ? Math.min(candidates.length, targetCount + 4) : candidates.length;

  // Try candidates until targetCount passing drafts are staged (quarantining failures and advancing)
  while (staged.length < targetCount && cursor < maxIterations) {
    const topic = candidates[cursor];
    cursor += 1;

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
          topic,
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

    const calEntry = calendar.entries.find((e) => e.topicId === topic.id);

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
