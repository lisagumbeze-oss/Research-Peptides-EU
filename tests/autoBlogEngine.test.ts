import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertKillSwitchActive, loadBlogConfig } from '../scripts/auto-blog/config';
import { runQualityGates } from '../scripts/auto-blog/gates';
import { generateAndProcessPostImages } from '../scripts/auto-blog/images';
import { runPlanner } from '../scripts/auto-blog/planner';
import { generateStructuredDraft, researchTopic } from '../scripts/auto-blog/providers';
import type { ContentCalendarFile, KeywordRegistryFile, TopicItem, TopicQueueFile } from '../scripts/auto-blog/types';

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
