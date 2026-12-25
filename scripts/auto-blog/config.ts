import path from 'path';
import type { BlogConfig, RunState } from './types';
import { readJsonFile, writeJsonFile } from './io';

export const SEO_DIR = path.resolve(process.cwd(), 'seo');
export const CONFIG_PATH = path.join(SEO_DIR, 'blog.config.json');
export const RUN_STATE_PATH = path.join(SEO_DIR, 'run-state.json');

export function isoWeekKey(date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isoMonthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Formats a Date as YYYY-MM-DD inside the requested IANA timezone (e.g. Europe/Amsterdam).
 */
export function getDateInTimezone(timezone = 'Europe/Amsterdam', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback to UTC date if runtime lacks timezone data or timezone string is invalid
  }
  return now.toISOString().slice(0, 10);
}

/**
 * Returns true iff scheduledDate is a valid YYYY-MM-DD date on or before todayYmd.
 */
export function isDueOnOrBefore(scheduledDate: string | null | undefined, todayYmd: string): boolean {
  if (!scheduledDate || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayYmd)) return false;
  return scheduledDate <= todayYmd;
}

/**
 * Converts a local scheduled calendar date (YYYY-MM-DD) + HH:MM time in an IANA timezone
 * into the exact UTC ISO timestamp (handles CET +01:00 and CEST +02:00 accurately).
 */
export function scheduledPublishTimestampIso(
  scheduledDate: string,
  publishTime = '09:00',
  timezone = 'Europe/Amsterdam',
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
    return new Date().toISOString();
  }
  const [y, m, d] = scheduledDate.split('-').map(Number);
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(String(publishTime || '').trim());
  const hh = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 9;
  const mm = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;

  const naiveUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(naiveUtcMs));
    const py = Number(parts.find((p) => p.type === 'year')?.value);
    const pm = Number(parts.find((p) => p.type === 'month')?.value);
    const pd = Number(parts.find((p) => p.type === 'day')?.value);
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value);
    const ph = rawHour === 24 ? 0 : rawHour;
    const pmin = Number(parts.find((p) => p.type === 'minute')?.value);
    const psec = Number(parts.find((p) => p.type === 'second')?.value);

    const tzAsUtcMs = Date.UTC(py, pm - 1, pd, ph, pmin, psec);
    const offsetMs = tzAsUtcMs - naiveUtcMs;
    return new Date(naiveUtcMs - offsetMs).toISOString();
  } catch {
    return new Date(naiveUtcMs).toISOString();
  }
}

function parseBoolEnv(raw: string | undefined): boolean | undefined {
  if (raw == null || raw === '') return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'false' || v === '0' || v === 'no' || v === 'off') return false;
  if (v === 'true' || v === '1' || v === 'yes' || v === 'on') return true;
  return undefined;
}

/**
 * Loads seo/blog.config.json with runtime environment overrides.
 * BLOG_AUTOMATION_ENABLED=false acts as the hard kill switch regardless of file settings.
 */
export function loadBlogConfig(customPath = CONFIG_PATH): BlogConfig {
  const base = readJsonFile<BlogConfig>(customPath);
  const envEnabled = parseBoolEnv(process.env.BLOG_AUTOMATION_ENABLED);
  const envApproval = parseBoolEnv(process.env.BLOG_REQUIRE_APPROVAL);

  return {
    ...base,
    enabled: envEnabled !== undefined ? envEnabled : base.enabled,
    requireApproval: envApproval !== undefined ? envApproval : base.requireApproval,
    llmProvider:
      (process.env.BLOG_LLM_PROVIDER as BlogConfig['llmProvider']) || base.llmProvider,
    llmModel: process.env.BLOG_LLM_MODEL || base.llmModel,
    imageProvider:
      (process.env.BLOG_IMAGE_PROVIDER as BlogConfig['imageProvider']) || base.imageProvider,
    imageModel: process.env.BLOG_IMAGE_MODEL || base.imageModel,
    searchProvider:
      (process.env.BLOG_SEARCH_PROVIDER as BlogConfig['searchProvider']) || base.searchProvider,
  };
}

export function assertKillSwitchActive(config: BlogConfig): void {
  if (!config.enabled) {
    throw new Error(
      'Auto Blog Engine is disabled by kill switch (BLOG_AUTOMATION_ENABLED=false or seo/blog.config.json enabled=false).',
    );
  }
}

export function loadRunState(customPath = RUN_STATE_PATH): RunState {
  const state = readJsonFile<RunState>(customPath);
  const currentWeek = isoWeekKey();
  const currentMonth = isoMonthKey();

  if (state.weeklyUsage?.weekKey !== currentWeek) {
    state.weeklyUsage = {
      weekKey: currentWeek,
      tokensUsed: 0,
      imagesGenerated: 0,
      estimatedCostEur: 0,
      postsPublishedThisWeek: 0,
    };
  }
  if (state.monthlyUsage?.monthKey !== currentMonth) {
    state.monthlyUsage = {
      monthKey: currentMonth,
      tokensUsed: 0,
      imagesGenerated: 0,
      estimatedCostEur: 0,
      postsPublished: 0,
    };
  }
  return state;
}

export function saveRunState(state: RunState, customPath = RUN_STATE_PATH): void {
  writeJsonFile(customPath, state);
}

export function checkWeeklyCaps(config: BlogConfig, state: RunState): string | null {
  if (state.weeklyUsage.tokensUsed >= config.caps.weeklyTokenCap) {
    return `Weekly token cap reached (${state.weeklyUsage.tokensUsed} >= ${config.caps.weeklyTokenCap})`;
  }
  if (state.weeklyUsage.imagesGenerated >= config.caps.weeklyImageCap) {
    return `Weekly image cap reached (${state.weeklyUsage.imagesGenerated} >= ${config.caps.weeklyImageCap})`;
  }
  if (state.weeklyUsage.estimatedCostEur >= config.caps.weeklyBudgetEur) {
    return `Weekly budget cap reached (€${state.weeklyUsage.estimatedCostEur.toFixed(2)} >= €${config.caps.weeklyBudgetEur.toFixed(2)})`;
  }
  return null;
}

export function recordUsage(
  state: RunState,
  delta: { tokens?: number; images?: number; costEur?: number; published?: number },
): void {
  const tokens = Math.max(0, Math.round(delta.tokens ?? 0));
  const images = Math.max(0, Math.round(delta.images ?? 0));
  const costEur = Math.max(0, Number(delta.costEur ?? 0));
  const published = Math.max(0, Math.round(delta.published ?? 0));

  state.weeklyUsage.tokensUsed += tokens;
  state.weeklyUsage.imagesGenerated += images;
  state.weeklyUsage.estimatedCostEur = Number((state.weeklyUsage.estimatedCostEur + costEur).toFixed(4));
  state.weeklyUsage.postsPublishedThisWeek += published;

  state.monthlyUsage.tokensUsed += tokens;
  state.monthlyUsage.imagesGenerated += images;
  state.monthlyUsage.estimatedCostEur = Number((state.monthlyUsage.estimatedCostEur + costEur).toFixed(4));
  state.monthlyUsage.postsPublished += published;
}
