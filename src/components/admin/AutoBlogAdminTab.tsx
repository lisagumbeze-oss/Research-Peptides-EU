import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Power,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { supabase } from '../../supabase';
import { LocaleLink } from '../../i18n/LocaleLink';
import { useToastStore } from '../../store/useToastStore';
import blogConfigStatic from '../../../seo/blog.config.json';
import calendarStatic from '../../../seo/content-calendar.json';
import topicQueueStatic from '../../../seo/topic-queue.json';
import keywordsStatic from '../../../seo/keywords.json';
import runStateStatic from '../../../seo/run-state.json';

type CalendarItem = {
  week: number;
  date: string;
  topicId: string;
  workingTitle: string;
  title?: string;
  primaryKeyword: string;
  contentType: string;
  targetPage: string;
  status: string;
  url: string | null;
  wordCount?: number | null;
  quarantineReason?: string | null;
  promotionChecklist?: {
    socialLinkedInX: boolean;
    emailDigest: boolean;
    whatsappBroadcast: boolean;
    note: string;
  };
};

type BlogStatusPayload = {
  config: {
    enabled: boolean;
    postsPerWeek: number;
    publishDays: string[];
    publishTime: string;
    timezone: string;
    requireApproval: boolean;
    caps: { weeklyTokenCap: number; weeklyImageCap: number; weeklyBudgetEur: number };
  };
  calendar: { generatedAt: string; totalWeeks: number; entries: CalendarItem[] };
  runState: {
    lastPlanAt: string | null;
    lastGenerateAt: string | null;
    lastPublishAt: string | null;
    lastRunStatus: string;
    monthlyUsage?: { estimatedCostEur: number; tokensUsed: number; imagesGenerated: number; postsPublished: number };
  };
  queueSummary: {
    totalTopics: number;
    queuedCount: number;
    publishedCount: number;
    quarantinedCount: number;
  };
  keywordCoverage: {
    mode: string;
    totalKeywords: number;
    coveredKeywords: number;
  };
};

function buildStaticFallback(): BlogStatusPayload {
  const topics = topicQueueStatic.topics || [];
  const publishedTopics = topics.filter((t: any) => t.status === 'published');
  return {
    config: blogConfigStatic as any,
    calendar: calendarStatic as any,
    runState: runStateStatic as any,
    queueSummary: {
      totalTopics: topics.length,
      queuedCount: topics.filter((t: any) => t.status === 'queued' || t.status === 'scheduled').length,
      publishedCount: publishedTopics.length,
      quarantinedCount: topics.filter((t: any) => t.status === 'quarantined').length,
    },
    keywordCoverage: {
      mode: keywordsStatic.mode || 'provided',
      totalKeywords: (keywordsStatic.keywords || []).length,
      coveredKeywords: new Set(publishedTopics.map((t: any) => String(t.keyword || '').toLowerCase())).size,
    },
  };
}

const STATUS_BADGE: Record<string, string> = {
  published: 'bg-green-100 text-green-700',
  planned: 'bg-brand-100 text-brand-700',
  drafting: 'bg-purple-100 text-purple-700',
  quarantined: 'bg-red-100 text-red-700',
  'needs-refresh': 'bg-amber-100 text-amber-800',
  archived: 'bg-slate-100 text-slate-600',
};

export function AutoBlogAdminTab() {
  const addToast = useToastStore((s) => s.addToast);
  const [data, setData] = useState<BlogStatusPayload>(() => buildStaticFallback());
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [savingSwitch, setSavingSwitch] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/blog/status', { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const json = (await res.json()) as BlogStatusPayload & { success?: boolean };
        if (json?.success && json.calendar?.entries) {
          setData(json);
        }
      } catch {
        // Static bundle fallback remains active
      }
    })();
  }, []);

  const toggleSetting = async (patch: { enabled?: boolean; requireApproval?: boolean }) => {
    setSavingSwitch(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch('/api/blog/status', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((prev) => ({
        ...prev,
        config: {
          ...prev.config,
          ...patch,
        },
      }));
      addToast('Auto Blog setting updated', 'success');
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : 'Failed updating Auto Blog setting', 'error');
    } finally {
      setSavingSwitch(false);
    }
  };

  const entries = data.calendar?.entries ?? [];
  const thisWeekEntries = useMemo(() => entries.filter((e) => e.week === 1).slice(0, 3), [entries]);
  const quarantinedEntries = useMemo(() => entries.filter((e) => e.status === 'quarantined'), [entries]);
  const publishedEntries = useMemo(() => entries.filter((e) => e.status === 'published'), [entries]);
  const filteredEntries = useMemo(
    () => (statusFilter === 'all' ? entries : entries.filter((e) => e.status === statusFilter)),
    [entries, statusFilter],
  );

  const coveragePct = data.keywordCoverage.totalKeywords
    ? Math.round((data.keywordCoverage.coveredKeywords / data.keywordCoverage.totalKeywords) * 100)
    : 0;

  return (
    <div className="space-y-8">
      {/* Control Banner & Kill Switch */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-brand-100 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-brand-600 mb-2">
            <Sparkles className="h-4 w-4" aria-hidden />
            Auto Blog Engine · {data.keywordCoverage.mode.toUpperCase()} Mode
          </div>
          <h2 className="text-2xl font-display font-bold text-navy-950">
            Autonomous Content Production &amp; 12-Week Calendar
          </h2>
          <p className="text-sm text-steel-600 mt-1">
            Schedule: {data.config.postsPerWeek} posts/week ({data.config.publishDays.join(', ')} at{' '}
            {data.config.publishTime} {data.config.timezone})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savingSwitch}
            onClick={() => toggleSetting({ enabled: !data.config.enabled })}
            className={`inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-xs font-black uppercase tracking-wider border transition-colors ${
              data.config.enabled
                ? 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
                : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
            }`}
          >
            <Power className="h-4 w-4" aria-hidden />
            {data.config.enabled ? 'Automation ON (Kill Switch Ready)' : 'Automation OFF (Paused)'}
          </button>

          <button
            type="button"
            disabled={savingSwitch}
            onClick={() => toggleSetting({ requireApproval: !data.config.requireApproval })}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-xs font-bold border border-brand-200 bg-mist-50 text-navy-950 hover:bg-brand-50 transition-colors"
          >
            Approval Mode: {data.config.requireApproval ? 'Manual Review' : 'Auto Publish'}
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-brand-100">
          <BookOpen className="h-6 w-6 text-brand-600 mb-3" aria-hidden />
          <p className="text-xs font-bold uppercase tracking-widest text-steel-600">Topic Queue Depth</p>
          <p className="text-3xl font-black text-navy-950 mt-1">{data.queueSummary.queuedCount}</p>
          <p className="text-xs text-steel-500 mt-1">{data.queueSummary.totalTopics} total topics indexed</p>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-sm border border-brand-100">
          <CheckCircle2 className="h-6 w-6 text-green-600 mb-3" aria-hidden />
          <p className="text-xs font-bold uppercase tracking-widest text-steel-600">Keyword Coverage</p>
          <p className="text-3xl font-black text-navy-950 mt-1">{coveragePct}%</p>
          <p className="text-xs text-steel-500 mt-1">
            {data.keywordCoverage.coveredKeywords} / {data.keywordCoverage.totalKeywords} primary keywords covered
          </p>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-sm border border-brand-100">
          <AlertTriangle className="h-6 w-6 text-red-500 mb-3" aria-hidden />
          <p className="text-xs font-bold uppercase tracking-widest text-steel-600">Quarantined Drafts</p>
          <p className="text-3xl font-black text-navy-950 mt-1">{data.queueSummary.quarantinedCount}</p>
          <p className="text-xs text-steel-500 mt-1">Never published until all 10 gates pass</p>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-sm border border-brand-100">
          <Clock className="h-6 w-6 text-purple-600 mb-3" aria-hidden />
          <p className="text-xs font-bold uppercase tracking-widest text-steel-600">Monthly Spend &amp; Runs</p>
          <p className="text-3xl font-black text-navy-950 mt-1">
            €{(data.runState.monthlyUsage?.estimatedCostEur ?? 0).toFixed(2)}
          </p>
          <p className="text-xs text-steel-500 mt-1">
            Last publish: {data.runState.lastPublishAt ? data.runState.lastPublishAt.slice(0, 10) : 'Pending first run'}
          </p>
        </div>
      </div>

      {/* This Week's 3 Posts + Promotion Checklists */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-brand-100">
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-lg font-bold text-navy-950 flex items-center gap-2">
            <Calendar className="h-5 w-5 text-brand-600" aria-hidden />
            This Week&apos;s Scheduled Trio (PM Promotion Checklist)
          </h3>
          <span className="text-xs font-semibold text-steel-500">
            Updated {data.calendar.generatedAt ? data.calendar.generatedAt.slice(0, 10) : 'today'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {thisWeekEntries.map((item) => (
            <div key={item.topicId} className="rounded-2xl border border-brand-100 bg-mist-50/70 p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-mono text-steel-600">{item.date}</span>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                    STATUS_BADGE[item.status] || 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {item.status}
                </span>
              </div>
              <h4 className="font-bold text-navy-950 text-sm mb-2 leading-snug">
                {item.title || item.workingTitle}
              </h4>
              <p className="text-xs text-steel-600 mb-3">
                Keyword: <span className="font-semibold text-navy-950">{item.primaryKeyword}</span> · Target:{' '}
                <code>{item.targetPage}</code>
              </p>
              {item.promotionChecklist ? (
                <div className="mt-auto pt-3 border-t border-brand-100 text-xs text-steel-600 space-y-1">
                  <p className="font-bold text-navy-950">Promotion checklist:</p>
                  <p>• LinkedIn / X · Email Digest · WhatsApp B2B</p>
                  <p className="text-[11px] text-steel-500">{item.promotionChecklist.note}</p>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {/* Quarantined Posts */}
      {quarantinedEntries.length > 0 ? (
        <div className="bg-red-50/60 p-8 rounded-3xl border border-red-200">
          <h3 className="text-lg font-bold text-red-900 flex items-center gap-2 mb-4">
            <ShieldAlert className="h-5 w-5 text-red-600" aria-hidden />
            Quarantined Topics (Blocked by Quality Gates)
          </h3>
          <div className="space-y-3">
            {quarantinedEntries.map((q) => (
              <div key={q.topicId} className="bg-white rounded-2xl border border-red-200 p-4 text-sm">
                <p className="font-bold text-navy-950">{q.workingTitle}</p>
                <p className="text-xs text-red-700 mt-1">{q.quarantineReason || 'Failed automated gate checks.'}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Full 12-Week Calendar */}
      <div className="bg-white rounded-3xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-6 sm:p-8 border-b border-brand-100 flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-lg font-bold text-navy-950">12-Week Content Calendar ({entries.length} entries)</h3>
          <div className="flex flex-wrap gap-2">
            {['all', 'planned', 'drafting', 'published', 'quarantined', 'needs-refresh'].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold capitalize border ${
                  statusFilter === f
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'bg-mist-50 text-steel-600 border-brand-100 hover:border-brand-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-mist-50 text-[11px] font-black uppercase tracking-wider text-steel-600">
                <th className="px-6 py-3">Week / Date</th>
                <th className="px-6 py-3">Keyword &amp; Type</th>
                <th className="px-6 py-3">Working Title / URL</th>
                <th className="px-6 py-3">Target</th>
                <th className="px-6 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-50">
              {filteredEntries.map((entry) => (
                <tr key={entry.topicId} className="hover:bg-mist-50/60">
                  <td className="px-6 py-3 whitespace-nowrap font-mono text-xs text-steel-600">
                    W{entry.week} · {entry.date}
                  </td>
                  <td className="px-6 py-3">
                    <p className="font-semibold text-navy-950">{entry.primaryKeyword}</p>
                    <p className="text-xs text-steel-500">{entry.contentType}</p>
                  </td>
                  <td className="px-6 py-3 max-w-md">
                    <p className="font-medium text-navy-950 truncate">{entry.title || entry.workingTitle}</p>
                    {entry.url ? (
                      <LocaleLink
                        to={entry.url}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline mt-0.5"
                      >
                        {entry.url}
                        <ExternalLink className="h-3 w-3" aria-hidden />
                      </LocaleLink>
                    ) : null}
                  </td>
                  <td className="px-6 py-3 font-mono text-xs text-steel-600">{entry.targetPage}</td>
                  <td className="px-6 py-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        STATUS_BADGE[entry.status] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {entry.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Published History */}
      {publishedEntries.length > 0 ? (
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-brand-100">
          <h3 className="text-lg font-bold text-navy-950 mb-4">Published History ({publishedEntries.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {publishedEntries.map((pub) => (
              <div key={pub.topicId} className="rounded-2xl border border-brand-100 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm text-navy-950">{pub.title || pub.workingTitle}</p>
                  <p className="text-xs text-steel-500">
                    {pub.date} · {pub.wordCount ? `${pub.wordCount} words` : 'Verified'}
                  </p>
                </div>
                {pub.url ? (
                  <LocaleLink to={pub.url} className="text-xs font-bold text-brand-600 hover:underline shrink-0">
                    Open post
                  </LocaleLink>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
