import { SEO_DIR } from './config';
import { extractMarkdownLinks, readJsonOrNull, stripMarkdownToWords } from './io';
import type {
  BlogConfig,
  GateCheckResult,
  GateReport,
  GeneratedDraft,
  ProcessedImageAsset,
  TopicItem,
} from './types';
import path from 'path';

const COMPETITOR_TERMS = [
  'oxford peptides',
  'dr peptides',
  'pure peptides uk',
  'express peptides',
  'river peptides',
  'pendragon peptides',
  'peptide sciences',
  'uk peptides',
  'apex peptides',
  'nordic peptides',
];

const SENSITIVE_CLAIM_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'human dosing / dosage instruction',
    regex: /\b(?:take|inject|administer|dose|dosage|dosing)\s+(?:of\s+)?\d+(?:\.\d+)?\s*(?:mg|mcg|iu|ml)\b/i,
  },
  {
    label: 'route of administration instruction (subcutaneous / intramuscular)',
    regex: /\b(?:subcutaneous|intramuscular|subq|sub-q|pinning|injection\s+site|inject\s+daily|weekly\s+injection)\b/i,
  },
  {
    label: 'medical / clinical / therapeutic claim',
    regex: /\b(?:(?:cures?|treats?|prevents?|heals?|diagnos(?:es?|is))\s+(?:[a-z]+\s+){0,2}(?:disease|illness|cancer|diabetes|obesity|infection|pain|symptoms?|patients?|aging|conditions?)|weight\s+loss\s+guarantees?|fat\s+loss\s+results?|clinical\s+treatment\s+for|prescribed\s+for\s+patients)\b/i,
  },
  {
    label: 'banned bodybuilding / grey-market framing',
    regex: /\b(?:bodybuilding\s+cycle|pct\s+protocol|telegram\s+vendor|guaranteed\s+muscle\s+growth|human\s+consumption\s+safe)\b/i,
  },
  {
    label: 'legal / financial advice',
    regex: /\b(?:legal\s+advice|financial\s+advice|tax\s+advice|guaranteed\s+roi)\b/i,
  },
];

const AI_CLICHE_PATTERNS = [
  /\bin today'?s fast-paced world\b/i,
  /\bin conclusion,\s+it is clear that\b/i,
  /\bunlock the full potential\b/i,
  /\bdelve into the fascinating world\b/i,
  /\bgame-?changer\b/i,
];

const FORBIDDEN_INTERNAL_PATHS = ['/admin', '/cart', '/checkout', '/login', '/profile', '/orders'];

function buildFourGrams(words: string[]): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i <= words.length - 4; i += 1) {
    grams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]} ${words[i + 3]}`);
  }
  return grams;
}

export function jaccardFourGramSimilarity(textA: string, textB: string): number {
  const a = buildFourGrams(stripMarkdownToWords(textA));
  const b = buildFourGrams(stripMarkdownToWords(textB));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const gram of a) {
    if (b.has(gram)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countKeywordOccurrences(text: string, keyword: string): number {
  const normalized = keyword.trim().toLowerCase();
  if (!normalized) return 0;
  const regex = new RegExp(`\\b${escapeRegExp(normalized)}\\b`, 'gi');
  return (text.match(regex) || []).length;
}

async function isUrlReachableHttps(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
    if (res.status >= 200 && res.status < 400) return true;
    const getRes = await fetch(url, { method: 'GET', redirect: 'follow', signal: controller.signal });
    return getRes.status >= 200 && getRes.status < 400;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface GateRunOptions {
  draft: GeneratedDraft;
  topic: TopicItem;
  images: ProcessedImageAsset[];
  config: BlogConfig;
  existingPosts: Array<{ slug: string; title: string; content: string; primaryKeyword?: string; intent?: string }>;
  verifyHttp?: boolean;
}

/**
 * Runs all 10 mandatory quality gates before a post can publish.
 * Any failed gate blocks publishing and sends the draft to quarantine.
 */
export async function runQualityGates(options: GateRunOptions): Promise<GateReport> {
  const { draft, topic, images, config, existingPosts } = options;
  const results: GateCheckResult[] = [];
  const combinedText = `${draft.title}\n${draft.metaDescription}\n${draft.quickAnswer?.answer || ''}\n${draft.bodyMarkdown}`;
  const words = stripMarkdownToWords(draft.bodyMarkdown);
  const wordCount = words.length;

  // Load curated facts & outbound whitelist
  const factsDoc = readJsonOrNull<{ verifiedFacts?: string[] }>(path.join(SEO_DIR, 'facts.json'));
  const hasFactsDoc = Boolean(factsDoc?.verifiedFacts?.length);

  // Gate 1: Relevance & intent
  {
    const kwTokens = stripMarkdownToWords(topic.keyword);
    const bodyLower = combinedText.toLowerCase();
    const matchedTokens = kwTokens.filter((t) => bodyLower.includes(t));
    const ratio = kwTokens.length ? matchedTokens.length / kwTokens.length : 1;
    const isCompetitorPost = COMPETITOR_TERMS.some((term) => draft.title.toLowerCase().includes(term));
    const passed = ratio >= 0.7 && !isCompetitorPost && Boolean(draft.title.trim()) && Boolean(draft.targetPage);
    results.push({
      gate: 1,
      name: 'Relevance & Intent',
      passed,
      reason: passed ? undefined : 'Draft does not match target topic keyword tokens or includes off-brand competitor focus.',
    });
  }

  // Gate 2: Accuracy & grounding
  {
    const pendingClaims = (draft.claimsToVerify || []).filter((c) => String(c).trim().length > 0);
    const hasResearchDisclaimer = /research\s+only|in-vitro|laboratory/i.test(draft.bodyMarkdown);
    const passed = pendingClaims.length === 0 && hasFactsDoc && hasResearchDisclaimer;
    results.push({
      gate: 2,
      name: 'Accuracy & Grounding',
      passed,
      reason:
        pendingClaims.length > 0
          ? `Unverified claims remain: ${pendingClaims.join('; ')}`
          : !hasResearchDisclaimer
            ? 'Missing explicit laboratory/in-vitro research-only grounding disclaimer.'
            : undefined,
    });
  }

  // Gate 3: Sensitive-claims detector
  {
    const hits: string[] = [];
    for (const rule of SENSITIVE_CLAIM_PATTERNS) {
      const m = rule.regex.exec(combinedText);
      if (m) hits.push(`${rule.label} ("${m[0]}")`);
    }
    const passed = hits.length === 0;
    results.push({
      gate: 3,
      name: 'Sensitive-Claims Compliance',
      passed,
      reason: passed ? undefined : `Blocked sensitive/non-compliant claim(s): ${hits.join(', ')}`,
      details: hits,
    });
  }

  // Gate 4: Originality
  let maxSimilarityScore = 0;
  {
    for (const post of existingPosts) {
      if (post.slug === draft.slug) continue;
      const sim = jaccardFourGramSimilarity(draft.bodyMarkdown, post.content || '');
      if (sim > maxSimilarityScore) maxSimilarityScore = sim;
    }
    const passed = maxSimilarityScore < config.maxSimilarity;
    results.push({
      gate: 4,
      name: 'Originality',
      passed,
      reason: passed
        ? undefined
        : `4-gram similarity (${maxSimilarityScore.toFixed(2)}) exceeds threshold (${config.maxSimilarity}).`,
    });
  }

  // Gate 5: SEO checks
  const kwCount = countKeywordOccurrences(draft.bodyMarkdown, topic.keyword);
  const kwWords = Math.max(1, stripMarkdownToWords(topic.keyword).length);
  const keywordDensityPercent = wordCount > 0 ? Number((((kwCount * kwWords) / wordCount) * 100).toFixed(2)) : 0;
  {
    const failures: string[] = [];
    if (draft.title.length < 35 || draft.title.length > 72) {
      failures.push(`title length ${draft.title.length} outside 35–72`);
    }
    if (draft.metaDescription.length < 110 || draft.metaDescription.length > 170) {
      failures.push(`metaDescription length ${draft.metaDescription.length} outside 110–170`);
    }
    if (/^#\s+/m.test(draft.bodyMarkdown)) {
      failures.push('bodyMarkdown contains raw # H1 (BlogPost template renders the single H1)');
    }
    const h2Count = (draft.bodyMarkdown.match(/^##\s+/gm) || []).length;
    if (h2Count < 4) failures.push(`only ${h2Count} H2 sections (minimum 4)`);
    if (wordCount < config.minWords || wordCount > config.maxWords) {
      failures.push(`word count ${wordCount} outside ${config.minWords}–${config.maxWords}`);
    }
    if (!draft.faq || draft.faq.length < 3 || draft.faq.length > 6) {
      failures.push(`FAQ count ${draft.faq?.length ?? 0} outside 3–6`);
    }
    if (keywordDensityPercent > config.maxKeywordDensityPercent) {
      failures.push(`keyword density ${keywordDensityPercent}% exceeds ${config.maxKeywordDensityPercent}%`);
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug)) {
      failures.push(`invalid slug "${draft.slug}"`);
    }
    const first100 = stripMarkdownToWords(draft.bodyMarkdown).slice(0, 110).join(' ');
    const introHasTerm =
      first100.includes(topic.keyword.toLowerCase()) ||
      topic.secondaryKeywords.some((s) => first100.includes(s.toLowerCase()));
    if (!introHasTerm) failures.push('primary keyword or variant missing from opening ~100 words');

    const passed = failures.length === 0;
    results.push({
      gate: 5,
      name: 'SEO & GEO Structure',
      passed,
      reason: passed ? undefined : failures.join('; '),
      details: failures,
    });
  }

  // Gate 6: Links
  {
    const links = extractMarkdownLinks(draft.bodyMarkdown);
    const internal = links.filter((l) => l.href.startsWith('/'));
    const outbound = links.filter((l) => /^https:\/\//i.test(l.href));
    const insecure = links.filter((l) => /^http:\/\//i.test(l.href));
    const linkFailures: string[] = [];

    if (insecure.length > 0) linkFailures.push('insecure http:// outbound link found');
    if (internal.length < 3) linkFailures.push(`only ${internal.length} internal links (need >= 3)`);
    if (!internal.some((l) => l.href === topic.targetPage || l.href.startsWith(`${topic.targetPage}?`))) {
      linkFailures.push(`missing internal link to targetPage ${topic.targetPage}`);
    }
    if (internal.some((l) => FORBIDDEN_INTERNAL_PATHS.some((bad) => l.href.startsWith(bad)))) {
      linkFailures.push('links to noindex/private path (/admin, /cart, /checkout, /login)');
    }
    if (outbound.length < 2 || outbound.length > 4) {
      linkFailures.push(`outbound link count ${outbound.length} outside 2–4`);
    }
    for (const out of outbound) {
      const lowerUrl = out.href.toLowerCase();
      if (COMPETITOR_TERMS.some((c) => lowerUrl.includes(c.replace(/\s+/g, '')))) {
        linkFailures.push(`competitor outbound link blocked: ${out.href}`);
      }
    }
    if (options.verifyHttp ?? config.verifyOutboundHttp) {
      for (const out of outbound) {
        const ok = await isUrlReachableHttps(out.href);
        if (!ok) linkFailures.push(`outbound URL unreachable: ${out.href}`);
      }
    }

    const passed = linkFailures.length === 0;
    results.push({
      gate: 6,
      name: 'Internal & Outbound Links',
      passed,
      reason: passed ? undefined : linkFailures.join('; '),
      details: linkFailures,
    });
  }

  // Gate 7: Images
  {
    const imgFailures: string[] = [];
    const featured = images.find((img) => img.role === 'featured');
    const inPost = images.filter((img) => img.role === 'in-post');
    if (!featured) imgFailures.push('missing featured image');
    if (inPost.length < 1 || inPost.length > 2) {
      imgFailures.push(`expected 1–2 in-post images, found ${inPost.length}`);
    }
    for (const img of images) {
      if (!img.alt || img.alt.trim().length < 10) imgFailures.push(`missing descriptive alt text for ${img.fileName}`);
      if (!img.width || !img.height) imgFailures.push(`missing explicit dimensions for ${img.fileName}`);
      const limit = img.role === 'featured' ? 250 * 1024 : 150 * 1024;
      if (img.bytes > limit) imgFailures.push(`${img.fileName} size ${img.bytes}B exceeds ${limit}B budget`);
    }
    const passed = imgFailures.length === 0;
    results.push({
      gate: 7,
      name: 'Images & Budgets',
      passed,
      reason: passed ? undefined : imgFailures.join('; '),
      details: imgFailures,
    });
  }

  // Gate 8: Schema & technical
  {
    const hasQuickAnswer = Boolean(draft.quickAnswer?.question && draft.quickAnswer?.answer);
    const faqSectionOk = /^##\s+(?:Frequently Asked Questions|FAQ)/im.test(draft.bodyMarkdown);
    const faqMatchCount = (draft.bodyMarkdown.match(/^###\s+.+\?/gm) || []).length;
    const passed = hasQuickAnswer && faqSectionOk && faqMatchCount >= 3;
    results.push({
      gate: 8,
      name: 'Schema & Technical Parity',
      passed,
      reason: passed
        ? undefined
        : 'Quick Answer or visible FAQ ### questions missing for BlogPosting + FAQPage JSON-LD parity.',
    });
  }

  // Gate 9: Duplication & cannibalization
  {
    const duplicate = existingPosts.find(
      (p) =>
        p.slug === draft.slug ||
        (p.primaryKeyword?.toLowerCase() === topic.keyword.toLowerCase() &&
          p.intent === topic.intent),
    );
    const passed = !duplicate;
    results.push({
      gate: 9,
      name: 'Duplication & Cannibalization',
      passed,
      reason: passed
        ? undefined
        : `Duplicate slug or keyword+intent already published (${duplicate?.slug || draft.slug}).`,
    });
  }

  // Gate 10: Tone & language
  {
    const cliche = AI_CLICHE_PATTERNS.find((rx) => rx.test(draft.bodyMarkdown));
    const passed = !cliche && Boolean(draft.excerpt?.trim());
    results.push({
      gate: 10,
      name: 'Tone & Language',
      passed,
      reason: passed ? undefined : `AI cliché filler detected (${cliche?.source || 'tone check'}).`,
    });
  }

  const failures = results.filter((r) => !r.passed).map((r) => `Gate ${r.gate} (${r.name}): ${r.reason || 'Failed'}`);

  return {
    passed: failures.length === 0,
    checkedAt: new Date().toISOString(),
    wordCount,
    keywordDensityPercent,
    maxSimilarityScore: Number(maxSimilarityScore.toFixed(3)),
    results,
    failures,
  };
}
