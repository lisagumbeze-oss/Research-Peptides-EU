import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertKillSwitchActive,
  getDateInTimezone,
  isDueOnOrBefore,
  loadBlogConfig,
  scheduledPublishTimestampIso,
} from '../scripts/auto-blog/config';
import { runQualityGates } from '../scripts/auto-blog/gates';
import { generateAndProcessPostImages } from '../scripts/auto-blog/images';
import { runPlanner } from '../scripts/auto-blog/planner';
import { runPublish } from '../scripts/auto-blog/publish';
import { generateStructuredDraft, researchTopic } from '../scripts/auto-blog/providers';
import type {
  ContentCalendarFile,
  KeywordRegistryFile,
  StagedPostArtifact,
  TopicItem,
  TopicQueueFile,
} from '../scripts/auto-blog/types';

function sampleTopic(overrides?: Partial<TopicItem>): TopicItem {
  return {
    id: 'test-coa-guide',
    keyword: 'peptide testing uk',
    secondaryKeywords: ['tested peptides uk', 'hplc peptide coa verification'],
    intent: 'informational',
    contentType: 'how-to-guide',
    workingTitle: 'How EU Labs Verify Peptide Testing & COA Purity',
    angle: 'analytical HPLC verification and mass spectrometry confirmation',
    questionsToAnswer: ['How do laboratories verify peptide purity on a COA?'],
    targetPage: '/coas',
    priority: 95,
    status: 'scheduled',
    publishAt: '2026-12-14',
    url: null,
    ...overrides,
  };
}

test('Image pipeline outage fallback generates valid Sharp WebP/AVIF within byte budgets', async () => {
  const config = loadBlogConfig();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-img-test-'));
  try {
    const res = await generateAndProcessPostImages({
      slug: 'outage-fallback-test',
      imagePrompts: [
        {
          role: 'featured',
          prompt: 'Sterile borosilicate glass laboratory vial scene',
          alt: 'Sterile glass research vials in a European analytical laboratory',
        },
        {
          role: 'in-post',
          prompt: 'Minimalist HPLC chromatography laboratory bench',
          alt: 'Chromatography analytical setup for verifying peptide purity',
        },
      ],
      config,
      simulateProviderOutage: true,
      outputRoot: tmpRoot,
    });

    assert.equal(res.assets.length, 2);
    assert.equal(res.assets[0].provider, 'sharp-branded-fallback');
    assert.equal(res.assets[0].width, 1200);
    assert.equal(res.assets[0].height, 630);
    assert.ok(res.assets[0].bytes <= 250 * 1024, 'featured webp within 250KB budget');
    assert.ok(res.assets[1].bytes <= 150 * 1024, 'in-post webp within 150KB budget');
    assert.ok(fs.existsSync(path.join(tmpRoot, 'outage-fallback-test', res.assets[0].fileName)));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('All 10 quality gates pass a grounded mock draft and quarantine non-compliant drafts', async () => {
  const config = loadBlogConfig();
  const topic = sampleTopic();
  const research = await researchTopic(topic, config, true);
  const validDraft = await generateStructuredDraft({ topic, research, config, mock: true });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-gate-img-'));
  try {
    const { assets } = await generateAndProcessPostImages({
      slug: validDraft.slug,
      imagePrompts: validDraft.imagePrompts,
      config,
      mock: true,
      outputRoot: tmpRoot,
    });

    const cleanReport = await runQualityGates({
      draft: validDraft,
      topic,
      images: assets,
      config,
      existingPosts: [],
      verifyHttp: false,
    });
    assert.equal(cleanReport.passed, true, `Expected all gates to pass, failures: ${cleanReport.failures.join('; ')}`);

    // 1) Sensitive medical / dosing claim -> Gate 3 quarantine
    const medDraft = {
      ...validDraft,
      bodyMarkdown: `${validDraft.bodyMarkdown}\n\nSubcutaneous injection of 2.5 mg twice weekly treats clinical obesity.`,
    };
    const medReport = await runQualityGates({
      draft: medDraft,
      topic,
      images: assets,
      config,
      existingPosts: [],
      verifyHttp: false,
    });
    assert.equal(medReport.passed, false);
    assert.ok(medReport.results.find((r) => r.gate === 3)?.passed === false, 'Gate 3 must quarantine dosing/medical text');

    // 2) Unverified claim -> Gate 2 quarantine
    const unverifiedDraft = {
      ...validDraft,
      claimsToVerify: ['Unverified synthetic yield percentage claim'],
    };
    const unverifiedReport = await runQualityGates({
      draft: unverifiedDraft,
      topic,
      images: assets,
      config,
      existingPosts: [],
      verifyHttp: false,
    });
    assert.equal(unverifiedReport.passed, false);
    assert.ok(unverifiedReport.results.find((r) => r.gate === 2)?.passed === false, 'Gate 2 must quarantine unverified claims');

    // 3) Competitor outbound link / private route -> Gate 6 quarantine
    const badLinkDraft = {
      ...validDraft,
      bodyMarkdown: `${validDraft.bodyMarkdown}\n\nCheck [vendor](https://oxfordpeptides.example/test) and [admin](/admin).`,
    };
    const badLinkReport = await runQualityGates({
      draft: badLinkDraft,
      topic,
      images: assets,
      config,
      existingPosts: [],
      verifyHttp: false,
    });
    assert.equal(badLinkReport.passed, false);
    assert.ok(badLinkReport.results.find((r) => r.gate === 6)?.passed === false, 'Gate 6 must reject competitor & /admin links');

    // 4) Duplicate keyword + intent -> Gate 9 quarantine
    const dupReport = await runQualityGates({
      draft: validDraft,
      topic,
      images: assets,
      config,
      existingPosts: [
        {
          slug: 'different-slug',
          title: 'Older COA Verification Post',
          content: 'Unique archival body text without 4-gram collision.',
          primaryKeyword: topic.keyword,
          intent: topic.intent,
        },
      ],
      verifyHttp: false,
    });
    assert.equal(dupReport.passed, false);
    assert.ok(dupReport.results.find((r) => r.gate === 9)?.passed === false, 'Gate 9 must prevent keyword+intent cannibalization');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Keyword planner prioritizes newly added keywords and preserves published history on removal', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-plan-test-'));
  try {
    const config = loadBlogConfig();
    const keywordsPath = path.join(tmpDir, 'keywords.json');
    const queuePath = path.join(tmpDir, 'topic-queue.json');
    const calJsonPath = path.join(tmpDir, 'content-calendar.json');
    const calMdPath = path.join(tmpDir, 'CONTENT_CALENDAR.md');
    const logPath = path.join(tmpDir, 'keyword-changes.log');

    const initialRegistry: KeywordRegistryFile = {
      version: '1.0',
      mode: 'provided',
      updatedAt: '2026-12-11T00:00:00Z',
      keywords: [
        {
          keyword: 'alpha research peptide',
          variants: ['alpha peptide'],
          priority: 50,
          intent: 'informational',
          target: '/shop',
          source: 'test',
        },
        {
          keyword: 'beta research peptide',
          variants: ['beta peptide'],
          priority: 40,
          intent: 'commercial',
          target: '/shop',
          source: 'test',
        },
      ],
    };
    fs.writeFileSync(keywordsPath, JSON.stringify(initialRegistry, null, 2));

    const first = runPlanner({
      keywordsPath,
      queuePath,
      calendarJsonPath: calJsonPath,
      calendarMdPath: calMdPath,
      logPath,
      config,
    });
    assert.equal(first.changes.added.length, 2);

    // Simulate one topic published for 'alpha research peptide'
    const queue = JSON.parse(fs.readFileSync(queuePath, 'utf8')) as TopicQueueFile;
    const publishedTopic = queue.topics.find((t) => t.keyword === 'alpha research peptide')!;
    publishedTopic.status = 'published';
    publishedTopic.url = '/blog/alpha-guide';
    fs.writeFileSync(queuePath, JSON.stringify(queue, null, 2));

    const cal = JSON.parse(fs.readFileSync(calJsonPath, 'utf8')) as ContentCalendarFile;
    const calEntry = cal.entries.find((e) => e.topicId === publishedTopic.id)!;
    calEntry.status = 'published';
    calEntry.url = '/blog/alpha-guide';
    fs.writeFileSync(calJsonPath, JSON.stringify(cal, null, 2));

    // Add higher-priority keyword & remove 'alpha research peptide'
    const updatedRegistry: KeywordRegistryFile = {
      ...initialRegistry,
      keywords: [
        {
          keyword: 'gamma high priority peptide',
          variants: ['gamma peptide'],
          priority: 99,
          intent: 'commercial',
          target: '/wholesale',
          source: 'test',
        },
        initialRegistry.keywords[1],
      ],
    };
    fs.writeFileSync(keywordsPath, JSON.stringify(updatedRegistry, null, 2));

    const second = runPlanner({
      keywordsPath,
      queuePath,
      calendarJsonPath: calJsonPath,
      calendarMdPath: calMdPath,
      logPath,
      config,
    });

    assert.ok(second.changes.added.includes('gamma high priority peptide'));
    assert.ok(second.changes.removed.includes('alpha research peptide'));
    assert.equal(
      second.calendar.entries.find((e) => e.topicId === publishedTopic.id)?.status,
      'published',
      'Published post must stay published after keyword removal',
    );
    const archivedAlpha = second.queue.topics.filter(
      (t) => t.keyword === 'alpha research peptide' && t.id !== publishedTopic.id,
    );
    assert.ok(archivedAlpha.every((t) => t.status === 'archived'), 'Unpublished topics for removed keyword must archive');
    assert.equal(
      second.calendar.entries.find((e) => e.status === 'planned')?.primaryKeyword,
      'gamma high priority peptide',
      'Newly added high-priority keyword schedules ahead of lower-priority topics',
    );
    const logText = fs.readFileSync(logPath, 'utf8');
    assert.ok(logText.includes('gamma high priority peptide'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Kill switch throws cleanly when disabled', () => {
  const cfg = loadBlogConfig();
  assert.doesNotThrow(() => assertKillSwitchActive({ ...cfg, enabled: true }));
  assert.throws(() => assertKillSwitchActive({ ...cfg, enabled: false }), /kill switch/i);
});

test('Timezone date helpers compute exact YYYY-MM-DD and CET/CEST UTC publish timestamps', () => {
  // 2026-12-25 23:30 UTC is already 2026-12-26 00:30 CET in Europe/Amsterdam
  const lateUtcWinter = new Date('2026-12-25T23:30:00Z');
  assert.equal(getDateInTimezone('Europe/Amsterdam', lateUtcWinter), '2026-12-26');
  assert.equal(getDateInTimezone('UTC', lateUtcWinter), '2026-12-25');

  assert.equal(isDueOnOrBefore('2026-12-21', '2026-12-25'), true);
  assert.equal(isDueOnOrBefore('2026-12-25', '2026-12-25'), true);
  assert.equal(isDueOnOrBefore('2026-12-26', '2026-12-25'), false);
  assert.equal(isDueOnOrBefore(null, '2026-12-25'), false);

  // CET (+01:00) in December -> 09:00 Europe/Amsterdam == 08:00 UTC
  assert.equal(
    scheduledPublishTimestampIso('2026-12-25', '09:00', 'Europe/Amsterdam'),
    '2026-12-25T08:00:00.000Z',
  );
  // CEST (+02:00) in July -> 09:00 Europe/Amsterdam == 07:00 UTC
  assert.equal(
    scheduledPublishTimestampIso('2026-07-15', '09:00', 'Europe/Amsterdam'),
    '2026-07-15T07:00:00.000Z',
  );
});

test('Planner pins overdue and drafting entries instead of shifting their scheduled dates forward', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-plan-pin-'));
  try {
    const config = loadBlogConfig();
    const keywordsPath = path.join(tmpDir, 'keywords.json');
    const queuePath = path.join(tmpDir, 'topic-queue.json');
    const calJsonPath = path.join(tmpDir, 'content-calendar.json');
    const calMdPath = path.join(tmpDir, 'CONTENT_CALENDAR.md');
    const logPath = path.join(tmpDir, 'keyword-changes.log');
    const draftsDir = path.join(tmpDir, 'drafts');
    fs.mkdirSync(draftsDir, { recursive: true });

    const registry: KeywordRegistryFile = {
      version: '1.0',
      mode: 'provided',
      updatedAt: '2026-12-20T00:00:00Z',
      keywords: [
        {
          keyword: 'buy research peptides',
          variants: ['research peptides eu'],
          priority: 100,
          intent: 'commercial',
          target: '/shop',
          source: 'test',
        },
        {
          keyword: 'peptide wholesale',
          variants: ['bulk peptides eu'],
          priority: 90,
          intent: 'transactional',
          target: '/wholesale',
          source: 'test',
        },
      ],
    };
    fs.writeFileSync(keywordsPath, JSON.stringify(registry, null, 2));

    const first = runPlanner({
      keywordsPath,
      queuePath,
      calendarJsonPath: calJsonPath,
      calendarMdPath: calMdPath,
      logPath,
      draftsDir,
      config,
      now: new Date('2026-12-20T12:00:00Z'),
    });

    const overdueEntry = first.calendar.entries[0]!;
    const futureEntry = first.calendar.entries[1]!;

    // Pin overdueEntry to 2026-12-21 with status 'planned' AND a passing staged draft on disk
    const queue = JSON.parse(fs.readFileSync(queuePath, 'utf8')) as TopicQueueFile;
    const overdueTopic = queue.topics.find((t) => t.id === overdueEntry.topicId)!;
    overdueTopic.status = 'scheduled';
    overdueTopic.publishAt = '2026-12-21';
    fs.writeFileSync(queuePath, JSON.stringify(queue, null, 2));

    const cal = JSON.parse(fs.readFileSync(calJsonPath, 'utf8')) as ContentCalendarFile;
    const calOverdue = cal.entries.find((e) => e.topicId === overdueEntry.topicId)!;
    calOverdue.date = '2026-12-21';
    calOverdue.status = 'planned';
    const calFutureDrafting = cal.entries.find((e) => e.topicId === futureEntry.topicId)!;
    calFutureDrafting.date = '2026-12-28';
    calFutureDrafting.status = 'drafting';
    fs.writeFileSync(calJsonPath, JSON.stringify(cal, null, 2));

    const stagedArtifact: StagedPostArtifact = {
      topic: overdueTopic,
      draft: {
        topicId: overdueTopic.id,
        primaryKeyword: overdueTopic.keyword,
        intent: overdueTopic.intent,
        contentType: overdueTopic.contentType,
        targetPage: overdueTopic.targetPage,
        title: overdueTopic.workingTitle,
        slug: 'pinned-overdue-slug',
        metaDescription: 'Meta',
        excerpt: 'Excerpt',
        quickAnswer: { question: 'Q?', answer: 'A.' },
        bodyMarkdown: 'Body',
        faq: [],
        internalLinkSuggestions: [],
        outboundSources: [],
        imagePrompts: [],
        claimsToVerify: [],
      },
      images: [],
      gateReport: {
        passed: true,
        checkedAt: '2026-12-21T08:00:00Z',
        wordCount: 1100,
        keywordDensityPercent: 0.8,
        maxSimilarityScore: 0.1,
        results: [],
        failures: [],
      },
      researchSources: [],
      generatedAt: '2026-12-21T08:00:00Z',
      attempts: 1,
      mode: 'mock',
    };
    fs.writeFileSync(path.join(draftsDir, 'pinned-overdue-slug.json'), JSON.stringify(stagedArtifact, null, 2));

    // Run planner again on 2026-12-25: must NOT shift 2026-12-21 or reset drafting status
    const second = runPlanner({
      keywordsPath,
      queuePath,
      calendarJsonPath: calJsonPath,
      calendarMdPath: calMdPath,
      logPath,
      draftsDir,
      config,
      now: new Date('2026-12-25T12:00:00Z'),
    });

    const reloadedOverdue = second.calendar.entries.find((e) => e.topicId === overdueEntry.topicId)!;
    assert.equal(reloadedOverdue.date, '2026-12-21', 'Overdue scheduled date must remain pinned');
    assert.equal(reloadedOverdue.status, 'drafting', 'Passing staged draft must promote/preserve drafting status');
    assert.equal(reloadedOverdue.slug, 'pinned-overdue-slug');

    const reloadedDrafting = second.calendar.entries.find((e) => e.topicId === futureEntry.topicId)!;
    assert.equal(reloadedDrafting.date, '2026-12-28', 'Drafting entry date must remain pinned');
    assert.equal(reloadedDrafting.status, 'drafting');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runPublish enforces exact scheduled dates and publishes overdue/today drafts in order while holding future drafts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-pub-exact-'));
  try {
    const config = { ...loadBlogConfig(), requireApproval: false };
    const draftsDir = path.join(tmpDir, 'drafts');
    const imgDir = path.join(tmpDir, 'imgs');
    fs.mkdirSync(draftsDir, { recursive: true });
    fs.mkdirSync(imgDir, { recursive: true });

    const queuePath = path.join(tmpDir, 'topic-queue.json');
    const calJsonPath = path.join(tmpDir, 'content-calendar.json');
    const calMdPath = path.join(tmpDir, 'CONTENT_CALENDAR.md');
    const runStatePath = path.join(tmpDir, 'run-state.json');
    const lockPath = path.join(tmpDir, '.publish.lock');

    const specs: Array<{ id: string; keyword: string; contentType: TopicItem['contentType']; date: string; status: TopicItem['status'] }> = [
      { id: 't-overdue', keyword: 'peptide testing uk', contentType: 'buying-guide', date: '2026-12-21', status: 'scheduled' },
      { id: 't-today', keyword: 'peptide storage stability', contentType: 'how-to-guide', date: '2026-12-25', status: 'drafting' },
      { id: 't-future', keyword: 'peptide wholesale', contentType: 'comparison', date: '2026-12-28', status: 'drafting' },
    ];

    const topics: TopicItem[] = [];
    const entries: ContentCalendarFile['entries'] = [];

    for (const spec of specs) {
      const topic = sampleTopic({
        id: spec.id,
        keyword: spec.keyword,
        contentType: spec.contentType,
        workingTitle: `${spec.id} Analytical Research Guide for EU Labs`,
        publishAt: spec.date,
        status: spec.status,
      });
      topics.push(topic);

      const research = await researchTopic(topic, config, true);
      const draft = await generateStructuredDraft({ topic, research, config, mock: true });
      const { assets } = await generateAndProcessPostImages({
        slug: draft.slug,
        imagePrompts: draft.imagePrompts,
        config,
        mock: true,
        outputRoot: imgDir,
      });
      const gateReport = await runQualityGates({
        draft,
        topic,
        images: assets,
        config,
        existingPosts: [],
        verifyHttp: false,
      });
      assert.equal(gateReport.passed, true, `Fixture ${spec.id} must pass gates: ${gateReport.failures.join('; ')}`);

      const artifact: StagedPostArtifact = {
        topic,
        draft,
        images: assets,
        gateReport,
        researchSources: research.sources,
        generatedAt: '2026-12-21T08:00:00Z',
        attempts: 1,
        mode: 'mock',
      };
      fs.writeFileSync(path.join(draftsDir, `${draft.slug}.json`), JSON.stringify(artifact, null, 2));

      entries.push({
        week: 1,
        date: spec.date,
        topicId: spec.id,
        topic: topic.angle,
        workingTitle: topic.workingTitle,
        title: draft.title,
        primaryKeyword: topic.keyword,
        contentType: topic.contentType,
        intent: topic.intent,
        targetPage: topic.targetPage,
        status: spec.status === 'drafting' ? 'drafting' : 'planned',
        url: `/blog/${draft.slug}`,
        slug: draft.slug,
        promotionChecklist: {
          socialLinkedInX: false,
          emailDigest: false,
          whatsappBroadcast: false,
          note: 'test',
        },
      });
    }

    fs.writeFileSync(queuePath, JSON.stringify({ version: '1.0', keywordsHash: 'x', updatedAt: '2026-12-25T00:00:00Z', topics }, null, 2));
    fs.writeFileSync(
      calJsonPath,
      JSON.stringify({ version: '1.0', generatedAt: '2026-12-25T00:00:00Z', timezone: 'Europe/Amsterdam', postsPerWeek: 3, totalWeeks: 12, entries }, null, 2),
    );
    fs.writeFileSync(
      runStatePath,
      JSON.stringify({
        lastPlanAt: null,
        lastGenerateAt: null,
        lastPublishAt: null,
        lastRunStatus: 'idle',
        lastError: null,
        weeklyUsage: { weekKey: '2026-W52', tokensUsed: 0, imagesGenerated: 0, estimatedCostEur: 0, postsPublishedThisWeek: 0 },
        monthlyUsage: { monthKey: '2026-12', tokensUsed: 0, imagesGenerated: 0, estimatedCostEur: 0, postsPublished: 0 },
      }, null, 2),
    );

    const res = await runPublish({
      dryRun: true,
      today: '2026-12-25',
      allDue: true,
      config,
      queuePath,
      calendarJsonPath: calJsonPath,
      calendarMdPath: calMdPath,
      draftsDir,
      runStatePath,
      lockPath,
    });

    assert.equal(res.publishedSlugs.length, 2, `Expected overdue + today published, got: ${res.publishedSlugs.join(', ')}`);
    assert.ok(res.publishedSlugs[0].includes('t-overdue'), 'Overdue post must publish first');
    assert.ok(res.publishedSlugs[1].includes('t-today'), 'Today post must publish second');
    assert.ok(res.skippedReasons.some((r) => r.includes('2026-12-28') && r.includes('waiting for exact scheduled date')));

    const updatedCal = JSON.parse(fs.readFileSync(calJsonPath, 'utf8')) as ContentCalendarFile;
    assert.equal(updatedCal.entries.find((e) => e.topicId === 't-overdue')?.status, 'published');
    assert.equal(updatedCal.entries.find((e) => e.topicId === 't-overdue')?.publishedAt, '2026-12-21T08:00:00.000Z');
    assert.equal(updatedCal.entries.find((e) => e.topicId === 't-today')?.status, 'published');
    assert.equal(updatedCal.entries.find((e) => e.topicId === 't-today')?.publishedAt, '2026-12-25T08:00:00.000Z');
    assert.equal(updatedCal.entries.find((e) => e.topicId === 't-future')?.status, 'drafting', 'Future draft must NOT publish early');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
