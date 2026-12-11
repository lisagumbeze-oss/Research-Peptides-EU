import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { SEO_DIR, loadBlogConfig, loadRunState, saveRunState } from './config';
import { appendLogLine, readJsonFile, readJsonOrNull, sha256, slugify, writeJsonFile } from './io';
import type {
  BlogConfig,
  CalendarEntry,
  ContentCalendarFile,
  ContentType,
  KeywordRecord,
  KeywordRegistryFile,
  TopicItem,
  TopicQueueFile,
} from './types';

export const KEYWORDS_PATH = path.join(SEO_DIR, 'keywords.json');
export const TOPIC_QUEUE_PATH = path.join(SEO_DIR, 'topic-queue.json');
export const CALENDAR_JSON_PATH = path.join(SEO_DIR, 'content-calendar.json');
export const CALENDAR_MD_PATH = path.resolve(process.cwd(), 'CONTENT_CALENDAR.md');
export const KEYWORD_CHANGES_LOG_PATH = path.join(SEO_DIR, 'keyword-changes.log');

const ANGLE_BLUEPRINTS: Array<{
  contentType: ContentType;
  titlePattern: (kw: string) => string;
  angle: string;
}> = [
  {
    contentType: 'buying-guide',
    titlePattern: (kw) => `${capitalize(kw)}: European Laboratory Procurement Guide`,
    angle: 'analytical purity specifications, EUR transparency, and Netherlands EU dispatch criteria',
  },
  {
    contentType: 'how-to-guide',
    titlePattern: (kw) => `How Labs Verify ${capitalize(kw)} Stability, COAs & Dilution`,
    angle: 'step-by-step HPLC chromatogram reading, ESI-MS checks, and reconstitution math',
  },
  {
    contentType: 'comparison',
    titlePattern: (kw) => `${capitalize(kw)} Formats & Bulk Tiers Compared for EU Labs`,
    angle: 'lyophilized vials vs pen/capsule formats and 5%/10%/15% wholesale tier scaling',
  },
  {
    contentType: 'faq-explainer',
    titlePattern: (kw) => `${capitalize(kw)}: Frequently Asked Technical & Sourcing Questions`,
    angle: 'compliance boundaries, UK-to-EU EUR ordering clarity, and cold-storage handling FAQ',
  },
];

function capitalize(value: string): string {
  return String(value || '')
    .split(/\s+/)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function buildTopicsForKeyword(record: KeywordRecord): TopicItem[] {
  return ANGLE_BLUEPRINTS.slice(0, 3).map((bp, idx) => {
    const workingTitle = bp.titlePattern(record.keyword);
    const id = `${slugify(record.keyword, 36)}-${bp.contentType}`;
    return {
      id,
      keyword: record.keyword,
      secondaryKeywords: record.variants || [],
      intent: idx === 0 ? record.intent : idx === 1 ? 'informational' : 'commercial',
      contentType: bp.contentType,
      workingTitle,
      angle: bp.angle,
      questionsToAnswer: [
        `How do EU laboratories verify purity and batch COAs for ${record.keyword}?`,
        `What EUR pricing and bulk tiers apply to ${record.keyword}?`,
        `How should ${record.keyword} reagents be stored in a research facility?`,
      ],
      targetPage: record.target || '/shop',
      priority: Math.max(1, record.priority - idx * 4),
      status: 'queued',
      publishAt: null,
      url: null,
      updatedAt: new Date().toISOString(),
    };
  });
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

export function nextPublishDates(config: BlogConfig, totalSlots: number, fromDate = new Date()): string[] {
  const targetDays = new Set(config.publishDays.map((d) => WEEKDAY_INDEX[d] ?? 1));
  if (targetDays.size === 0) targetDays.add(1).add(3).add(5);
  const dates: string[] = [];
  const cursor = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate()));

  while (dates.length < totalSlots) {
    if (targetDays.has(cursor.getUTCDay())) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Syncs keyword additions/removals into the persistent topic queue without dropping
 * published history or manually queued topics, logs changes, and emits a 12-week plan.
 */
export function runPlanner(options?: {
  keywordsPath?: string;
  queuePath?: string;
  calendarJsonPath?: string;
  calendarMdPath?: string;
  logPath?: string;
  config?: BlogConfig;
  now?: Date;
}): {
  queue: TopicQueueFile;
  calendar: ContentCalendarFile;
  changes: { added: string[]; removed: string[]; refreshed: string[] };
} {
  const config = options?.config ?? loadBlogConfig();
  const keywordsPath = options?.keywordsPath ?? KEYWORDS_PATH;
  const queuePath = options?.queuePath ?? TOPIC_QUEUE_PATH;
  const calendarJsonPath = options?.calendarJsonPath ?? CALENDAR_JSON_PATH;
  const calendarMdPath = options?.calendarMdPath ?? CALENDAR_MD_PATH;
  const logPath = options?.logPath ?? KEYWORD_CHANGES_LOG_PATH;
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();

  const registry = readJsonFile<KeywordRegistryFile>(keywordsPath);
  const keywordsHash = sha256(JSON.stringify(registry.keywords));

  const existingQueue = readJsonOrNull<TopicQueueFile>(queuePath) ?? {
    version: '1.0',
    keywordsHash: '',
    updatedAt: nowIso,
    topics: [],
  };

  const activeKeywordSet = new Set(registry.keywords.map((k) => k.keyword.toLowerCase()));
  const existingTopicById = new Map(existingQueue.topics.map((t) => [t.id, t]));
  const existingCalendar = readJsonOrNull<ContentCalendarFile>(calendarJsonPath);
  const existingCalByTopicId = new Map((existingCalendar?.entries ?? []).map((e) => [e.topicId, e]));

  const added: string[] = [];
  const removed: string[] = [];
  const refreshed: string[] = [];

  // 1. Add missing keywords / topics without discarding existing items
  const existingKeywordsPresent = new Set(existingQueue.topics.map((t) => t.keyword.toLowerCase()));
  for (const record of registry.keywords) {
    const generated = buildTopicsForKeyword(record);
    if (!existingKeywordsPresent.has(record.keyword.toLowerCase())) {
      added.push(record.keyword);
      appendLogLine(
        logPath,
        `[${nowIso}] ADD keyword="${record.keyword}" | priority=${record.priority} target=${record.target}`,
      );
    }
    for (const topic of generated) {
      const prev = existingTopicById.get(topic.id);
      if (!prev) {
        existingTopicById.set(topic.id, topic);
      } else {
        // Reactivate if keyword returned and topic was archived; keep published/quarantined untouched
        if (prev.status === 'archived') {
          prev.status = 'queued';
        }
        prev.priority = Math.max(prev.priority, topic.priority);
        prev.secondaryKeywords = record.variants || prev.secondaryKeywords;
        prev.targetPage = record.target || prev.targetPage;
      }
    }
  }

  // 2. Archive unpublished topics whose keyword was removed; NEVER touch published posts
  for (const topic of existingTopicById.values()) {
    if (!activeKeywordSet.has(topic.keyword.toLowerCase())) {
      if (topic.status !== 'published' && topic.status !== 'archived') {
        topic.status = 'archived';
        topic.publishAt = null;
        topic.updatedAt = nowIso;
        if (!removed.includes(topic.keyword)) {
          removed.push(topic.keyword);
          appendLogLine(
            logPath,
            `[${nowIso}] ARCHIVE_UNPUBLISHED keyword="${topic.keyword}" | published posts preserved`,
          );
        }
      }
    }
  }

  // 3. Flag aging published posts for refresh (separate from weekly 3 new slots)
  const refreshCutoffMs = config.refreshAgeDays * 86400000;
  for (const topic of existingTopicById.values()) {
    if (topic.status === 'published' && topic.publishAt) {
      const ageMs = now.getTime() - Date.parse(topic.publishAt);
      if (Number.isFinite(ageMs) && ageMs >= refreshCutoffMs) {
        topic.status = 'needs-refresh';
        topic.updatedAt = nowIso;
        refreshed.push(topic.id);
      }
    }
  }

  // 4. Deduplicate & sort schedulable candidates by highest priority first, rotating weekly mix
  const schedulable = Array.from(existingTopicById.values())
    .filter((t) => t.status === 'queued' || t.status === 'scheduled' || t.status === 'drafting')
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));

  const totalWeeks = 12;
  const totalSlots = totalWeeks * config.postsPerWeek;
  const dates = nextPublishDates(config, totalSlots, now);

  // Weekly mix order: slot 0 commercial/transactional, slot 1 how-to/informational, slot 2 comparison/guide/faq
  const chosenForCalendar: TopicItem[] = [];
  const usedIds = new Set<string>();
  const usedKeywordsPerWeek = new Map<number, Set<string>>();

  for (let slot = 0; slot < totalSlots; slot += 1) {
    const weekIdx = Math.floor(slot / config.postsPerWeek);
    if (!usedKeywordsPerWeek.has(weekIdx)) usedKeywordsPerWeek.set(weekIdx, new Set());
    const weekKeywords = usedKeywordsPerWeek.get(weekIdx)!;

    const slotInWeek = slot % config.postsPerWeek;
    const desiredPredicate = (t: TopicItem): boolean => {
      if (slotInWeek === 0) return t.contentType === 'buying-guide' && (t.intent === 'commercial' || t.intent === 'transactional');
      if (slotInWeek === 1) return t.contentType === 'how-to-guide';
      return t.contentType === 'comparison' || t.contentType === 'faq-explainer';
    };

    const pick =
      schedulable.find((t) => !usedIds.has(t.id) && !weekKeywords.has(t.keyword) && desiredPredicate(t)) ??
      schedulable.find((t) => !usedIds.has(t.id) && !weekKeywords.has(t.keyword)) ??
      schedulable.find((t) => !usedIds.has(t.id));

    if (!pick) break;
    usedIds.add(pick.id);
    weekKeywords.add(pick.keyword);
    if (pick.status === 'queued') pick.status = 'scheduled';
    pick.publishAt = dates[slot];
    pick.updatedAt = nowIso;
    chosenForCalendar.push(pick);
  }

  // Keep already published / quarantined / needs-refresh entries + 12-week planned entries
  const preservedEntries = (existingCalendar?.entries ?? []).filter(
    (e) => e.status === 'published' || e.status === 'quarantined' || e.status === 'needs-refresh',
  );
  const preservedIds = new Set(preservedEntries.map((e) => e.topicId));

  const plannedEntries: CalendarEntry[] = chosenForCalendar
    .filter((t) => !preservedIds.has(t.id))
    .map((topic, index) => {
      const existing = existingCalByTopicId.get(topic.id);
      const week = Math.floor(index / config.postsPerWeek) + 1;
      return {
        week,
        date: topic.publishAt || dates[index],
        topicId: topic.id,
        topic: topic.angle,
        workingTitle: topic.workingTitle,
        title: existing?.title ?? topic.workingTitle,
        primaryKeyword: topic.keyword,
        contentType: topic.contentType,
        intent: topic.intent,
        targetPage: topic.targetPage,
        status: existing?.status === 'drafting' ? 'drafting' : 'planned',
        url: existing?.url ?? null,
        slug: existing?.slug ?? null,
        excerpt: existing?.excerpt ?? null,
        wordCount: existing?.wordCount ?? null,
        gateResults: existing?.gateResults ?? null,
        quarantineReason: existing?.quarantineReason ?? null,
        featuredImage: existing?.featuredImage ?? null,
        imageLinks: existing?.imageLinks ?? [],
        publishedAt: existing?.publishedAt ?? null,
        updatedAt: nowIso,
        promotionChecklist: existing?.promotionChecklist ?? {
          socialLinkedInX: false,
          emailDigest: false,
          whatsappBroadcast: false,
          note: `Share ${topic.workingTitle} with EUR laboratory buyers; highlight ${topic.targetPage} & COA proof.`,
        },
      };
    });

  const allTopics = Array.from(existingTopicById.values()).sort(
    (a, b) => b.priority - a.priority || a.id.localeCompare(b.id),
  );
  const queueFile: TopicQueueFile = {
    version: '1.0',
    keywordsHash,
    updatedAt: nowIso,
    topics: allTopics,
  };
  writeJsonFile(queuePath, queueFile);

  const calendarFile: ContentCalendarFile = {
    version: '1.0',
    generatedAt: nowIso,
    timezone: config.timezone,
    postsPerWeek: config.postsPerWeek,
    totalWeeks,
    entries: [...preservedEntries, ...plannedEntries],
  };
  writeJsonFile(calendarJsonPath, calendarFile);
  writeReadableCalendarMarkdown(calendarFile, calendarMdPath);

  if (!options) {
    const state = loadRunState();
    state.lastPlanAt = nowIso;
    saveRunState(state);
  }

  return { queue: queueFile, calendar: calendarFile, changes: { added, removed, refreshed } };
}

export function writeReadableCalendarMarkdown(calendar: ContentCalendarFile, mdPath = CALENDAR_MD_PATH): void {
  const lines: string[] = [
    '# Research Peptides EU — Auto Blog Content Calendar',
    '',
    `- **Generated:** ${calendar.generatedAt}`,
    `- **Cadence:** ${calendar.postsPerWeek} posts/week (${calendar.timezone})`,
    `- **Horizon:** ${calendar.totalWeeks} weeks (${calendar.entries.length} entries)`,
    '',
    '## Schedule & Publication Status',
    '',
    '| Week | Date | Status | Primary Keyword | Content Type | Title / Topic | Target | URL |',
    '|---:|---|---|---|---|---|---|---|',
  ];

  for (const e of calendar.entries) {
    lines.push(
      `| ${e.week} | ${e.date} | \`${e.status}\` | ${e.primaryKeyword} | ${e.contentType} | ${(e.title || e.workingTitle).replace(/\|/g, '/')} | \`${e.targetPage}\` | ${e.url ? `[view](${e.url})` : '—'} |`,
    );
  }

  lines.push('', '## Weekly PM Promotion Checklists (Next 6 Planned)', '');
  for (const e of calendar.entries.filter((x) => x.status === 'planned' || x.status === 'drafting').slice(0, 6)) {
    lines.push(`### Week ${e.week} · ${e.date} — ${e.title || e.workingTitle}`);
    lines.push(`- Target page: \`${e.targetPage}\` | Keyword: \`${e.primaryKeyword}\``);
    lines.push(`- [${e.promotionChecklist.socialLinkedInX ? 'x' : ' '}] Social post (LinkedIn / X)`);
    lines.push(`- [${e.promotionChecklist.emailDigest ? 'x' : ' '}] Customer laboratory email digest`);
    lines.push(`- [${e.promotionChecklist.whatsappBroadcast ? 'x' : ' '}] B2B wholesale WhatsApp update`);
    lines.push(`- Note: ${e.promotionChecklist.note}`, '');
  }

  fs.writeFileSync(mdPath, `${lines.join('\n')}\n`, 'utf8');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const result = runPlanner();
  console.log(
    `[blog:plan] Queue size: ${result.queue.topics.length} topics | Calendar entries: ${result.calendar.entries.length} | Added keywords: ${result.changes.added.length} | Archived removed: ${result.changes.removed.length}`,
  );
}
