export type KeywordIntent = 'commercial' | 'transactional' | 'informational';

export type ContentType =
  | 'buying-guide'
  | 'how-to-guide'
  | 'comparison'
  | 'faq-explainer'
  | 'glossary-explainer'
  | 'product-spotlight'
  | 'where-to-buy';

export type TopicStatus =
  | 'queued'
  | 'scheduled'
  | 'drafting'
  | 'published'
  | 'quarantined'
  | 'needs-refresh'
  | 'archived';

export interface KeywordRecord {
  keyword: string;
  variants: string[];
  priority: number;
  intent: KeywordIntent;
  target: string;
  source: string;
  market?: string;
}

export interface KeywordRegistryFile {
  version: string;
  mode: 'provided' | 'discovered';
  updatedAt: string;
  notes?: string;
  keywords: KeywordRecord[];
}

export interface TopicItem {
  id: string;
  keyword: string;
  secondaryKeywords: string[];
  intent: KeywordIntent;
  contentType: ContentType;
  workingTitle: string;
  angle: string;
  questionsToAnswer: string[];
  targetPage: string;
  priority: number;
  status: TopicStatus;
  publishAt: string | null;
  url: string | null;
  lastError?: string | null;
  updatedAt?: string;
}

export interface TopicQueueFile {
  version: string;
  keywordsHash: string;
  updatedAt: string;
  topics: TopicItem[];
}

export interface BlogConfig {
  enabled: boolean;
  postsPerWeek: number;
  publishDays: string[];
  publishTime: string;
  timezone: string;
  generateLeadDays: number;
  requireApproval: boolean;
  minWords: number;
  maxWords: number;
  languages: string[];
  author: {
    name: string;
    role: string;
    profilePath: string;
  };
  aiDisclosure: boolean;
  llmProvider: 'gemini' | 'openai' | 'anthropic';
  llmModel: string;
  imageProvider: 'gemini' | 'openai';
  imageModel: string;
  searchProvider: 'tavily' | 'serper' | 'brave' | 'none';
  maxPostsPerRun: number;
  maxRetriesPerTopic: number;
  maxSimilarity: number;
  maxKeywordDensityPercent: number;
  refreshAgeDays: number;
  verifyOutboundHttp: boolean;
  caps: {
    weeklyTokenCap: number;
    weeklyImageCap: number;
    weeklyBudgetEur: number;
  };
  notifications: {
    email: string;
    deadManHours: number;
  };
}

export interface ProcessedImageAsset {
  role: 'featured' | 'in-post';
  fileName: string;
  publicUrl: string;
  avifUrl: string;
  fallbackPngUrl: string;
  width: number;
  height: number;
  bytes: number;
  alt: string;
  caption?: string;
  dominantColor: string;
  provider: string;
  prompt: string;
  aiGenerated: boolean;
  isCatalogPhoto?: boolean;
}

export interface ImagePromptSpec {
  role: 'featured' | 'in-post';
  prompt: string;
  alt: string;
  caption?: string;
}

export interface GeneratedDraft {
  topicId: string;
  primaryKeyword: string;
  intent: KeywordIntent;
  contentType: ContentType;
  targetPage: string;
  title: string;
  slug: string;
  metaDescription: string;
  excerpt: string;
  quickAnswer: {
    question: string;
    answer: string;
  };
  bodyMarkdown: string;
  faq: Array<{ question: string; answer: string }>;
  internalLinkSuggestions: Array<{ anchor: string; path: string }>;
  outboundSources: Array<{ name: string; url: string }>;
  imagePrompts: ImagePromptSpec[];
  claimsToVerify: string[];
  tokensUsed?: number;
  estimatedCostEur?: number;
}

export interface GateCheckResult {
  gate: number;
  name: string;
  passed: boolean;
  reason?: string;
  details?: string[];
}

export interface GateReport {
  passed: boolean;
  checkedAt: string;
  wordCount: number;
  keywordDensityPercent: number;
  maxSimilarityScore: number;
  results: GateCheckResult[];
  failures: string[];
}

export interface StagedPostArtifact {
  topic: TopicItem;
  draft: GeneratedDraft;
  images: ProcessedImageAsset[];
  gateReport: GateReport;
  researchSources: Array<{ name: string; url: string; snippet?: string }>;
  generatedAt: string;
  attempts: number;
  mode: 'live' | 'mock';
}

export interface PromotionChecklist {
  socialLinkedInX: boolean;
  emailDigest: boolean;
  whatsappBroadcast: boolean;
  note: string;
}

export interface CalendarEntry {
  week: number;
  date: string;
  topicId: string;
  topic: string;
  workingTitle: string;
  title?: string;
  primaryKeyword: string;
  contentType: ContentType;
  intent: KeywordIntent;
  targetPage: string;
  status: 'planned' | 'drafting' | 'published' | 'quarantined' | 'needs-refresh' | 'archived';
  url: string | null;
  slug?: string | null;
  excerpt?: string | null;
  wordCount?: number | null;
  gateResults?: {
    passed: boolean;
    failedGates: string[];
    checkedAt: string;
  } | null;
  quarantineReason?: string | null;
  featuredImage?: string | null;
  imageLinks?: string[];
  publishedAt?: string | null;
  updatedAt?: string | null;
  promotionChecklist: PromotionChecklist;
}

export interface ContentCalendarFile {
  version: string;
  generatedAt: string;
  timezone: string;
  postsPerWeek: number;
  totalWeeks: number;
  entries: CalendarEntry[];
}

export interface ImageManifestEntry {
  id: string;
  slug: string;
  role: 'featured' | 'in-post';
  publicUrl: string;
  avifUrl: string;
  fallbackPngUrl: string;
  width: number;
  height: number;
  bytes: number;
  provider: string;
  prompt: string;
  alt: string;
  dominantColor: string;
  aiGenerated: boolean;
  createdAt: string;
}

export interface RunState {
  lastPlanAt: string | null;
  lastGenerateAt: string | null;
  lastPublishAt: string | null;
  lastRunStatus: 'idle' | 'ok' | 'quarantined' | 'blocked' | 'error';
  lastError: string | null;
  weeklyUsage: {
    weekKey: string;
    tokensUsed: number;
    imagesGenerated: number;
    estimatedCostEur: number;
    postsPublishedThisWeek: number;
  };
  monthlyUsage: {
    monthKey: string;
    tokensUsed: number;
    imagesGenerated: number;
    estimatedCostEur: number;
    postsPublished: number;
  };
}
