import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { SEO_DIR, checkWeeklyCaps, getDateInTimezone, isDueOnOrBefore, loadBlogConfig, loadRunState } from './config';
import { readJsonOrNull } from './io';
import { CALENDAR_JSON_PATH, KEYWORDS_PATH, TOPIC_QUEUE_PATH } from './planner';
import type { ContentCalendarFile, KeywordRegistryFile, TopicQueueFile } from './types';

function presentEnv(name: string): string {
  return process.env[name] ? 'SET' : 'MISSING';
}

export function runHealthCheck() {
  const config = loadBlogConfig();
  const state = loadRunState();
  const registry = readJsonOrNull<KeywordRegistryFile>(KEYWORDS_PATH);
  const queue = readJsonOrNull<TopicQueueFile>(TOPIC_QUEUE_PATH);
  const calendar = readJsonOrNull<ContentCalendarFile>(CALENDAR_JSON_PATH);
  const capErr = checkWeeklyCaps(config, state);

  const counts = (queue?.topics ?? []).reduce<Record<string, number>>((acc, t) => {
    acc[t.status] = (acc[t.status] ?? 0) + 1;
    return acc;
  }, {});

  let deadManWarning: string | null = null;
  if (state.lastPublishAt) {
    const hoursSince = (Date.now() - Date.parse(state.lastPublishAt)) / 3600000;
    if (hoursSince > config.notifications.deadManHours) {
      deadManWarning = `No post published in ${Math.round(hoursSince)}h (threshold ${config.notifications.deadManHours}h).`;
    }
  }

  const todayInTimezone = getDateInTimezone(config.timezone);
  const overdueEntries = (calendar?.entries ?? [])
    .filter(
      (e) =>
        isDueOnOrBefore(e.date, todayInTimezone) &&
        e.status !== 'published' &&
        e.status !== 'archived',
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => ({
      date: e.date,
      topicId: e.topicId,
      title: e.title || e.workingTitle,
      status: e.status,
    }));

  return {
    enabled: config.enabled,
    requireApproval: config.requireApproval,
    todayInTimezone,
    dueUnpublishedCount: overdueEntries.length,
    overdueEntries,
    cadence: `${config.postsPerWeek}/week (${config.publishDays.join(', ')} @ ${config.publishTime} ${config.timezone})`,
    keywordMode: registry?.mode ?? 'missing',
    keywordCount: registry?.keywords.length ?? 0,
    topicQueueCount: queue?.topics.length ?? 0,
    statusCounts: counts,
    calendarEntries: calendar?.entries.length ?? 0,
    weeklyCapsOk: !capErr,
    weeklyCapWarning: capErr,
    deadManWarning,
    secrets: {
      SUPABASE_URL: presentEnv('SUPABASE_URL') === 'SET' ? 'SET' : presentEnv('VITE_SUPABASE_URL'),
      SUPABASE_SERVICE_ROLE_KEY: presentEnv('SUPABASE_SERVICE_ROLE_KEY'),
      GEMINI_API_KEY: presentEnv('GEMINI_API_KEY'),
      OPENAI_API_KEY: presentEnv('OPENAI_API_KEY'),
      ANTHROPIC_API_KEY: presentEnv('ANTHROPIC_API_KEY'),
      TAVILY_API_KEY: presentEnv('TAVILY_API_KEY'),
      INDEXNOW_KEY: presentEnv('INDEXNOW_KEY'),
      VERCEL_DEPLOY_HOOK_URL: presentEnv('VERCEL_DEPLOY_HOOK_URL'),
    },
    promptPresent: fs.existsSync(path.join(SEO_DIR, 'prompts', 'blog-writer.md')),
    brandStylePresent: fs.existsSync(path.join(SEO_DIR, 'brand-style.md')),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const report = runHealthCheck();
  console.log('[blog:check]', JSON.stringify(report, null, 2));
}
