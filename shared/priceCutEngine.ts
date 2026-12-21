/**
 * Deterministic Catalog Price Cut Engine (Pure TypeScript, Integer Minor Units).
 *
 * - Random across product families, NEVER across visitors, sessions, or time.
 * - Uses SHA-256 of `${seed}::${groupKey}` for auditable, reproducible percentages.
 * - All arithmetic runs in integer cents to eliminate floating-point drift.
 * - Smart rounding checks candidate endings (.99, .00) and falls back cleanly if
 *   an ending would push the effective cut outside [minPercent, maxPercent].
 * - Idempotent: tracks `alreadyAdjustedIds` so prices can never be cut twice.
 */
import crypto from 'node:crypto';

export type PriceCutMode = 'permanent' | 'scheduled';
export type PriceCutDistribution = 'uniform' | 'marginWeighted';
export type PriceCutGroupBy = 'familyKey' | 'productId' | 'category';
export type OnSaleHandling = 'adjustBoth' | 'skip';

export type PriceCutConfig = {
  mode: PriceCutMode;
  minPercent: number;
  maxPercent: number;
  stepPercent: number;
  distribution: PriceCutDistribution;
  seed: string;
  marginFloorPercent: number;
  rounding: {
    strategy: 'storeDefault' | 'plain';
    endings: string[];
    increment: number;
  };
  onSaleProducts: OnSaleHandling;
  groupBy: PriceCutGroupBy;
  excludeCategories: string[];
  excludeProducts: string[];
  minimumPrice: number;
  showPriceDropBadge: boolean;
  showStrikethrough: boolean;
  scheduled: {
    start: string | null;
    end: string | null;
  };
};

export type CatalogVariantInput = {
  variation_id?: string | number | null;
  sku?: string | null;
  display_name?: string | null;
  display_price?: number | string | null;
  display_regular_price?: number | string | null;
  regular_price?: number | string | null;
  original_price?: number | string | null;
  attributes?: Record<string, unknown> | null;
  [key: string]: unknown;
};

export type CatalogProductInput = {
  id: string;
  slug?: string | null;
  title: string;
  price: number | string | null;
  compare_at_price?: number | string | null;
  cost_price?: number | string | null;
  currency?: string | null;
  categories?: string[] | null;
  variants?: CatalogVariantInput[] | null;
  [key: string]: unknown;
};

export type PlannedVariantAdjustment = {
  index: number;
  variationId: string;
  sku: string;
  label: string;
  originalPrice: number;
  originalRegularPrice: number | null;
  newPrice: number;
  newRegularPrice: number | null;
  effectivePercent: number;
  roundingNote: string;
};

export type AdjustmentFlag =
  | 'ok'
  | 'skipped_invalid_price'
  | 'skipped_excluded_category'
  | 'skipped_excluded_product'
  | 'skipped_price_controlled'
  | 'skipped_on_sale'
  | 'skipped_already_adjusted'
  | 'skipped_margin_floor'
  | 'skipped_min_price'
  | 'margin_limited'
  | 'on_sale_adjusted'
  | 'plain_rounded_in_range';

export type PlannedProductAdjustment = {
  productId: string;
  slug: string;
  title: string;
  familyKey: string;
  categories: string[];
  currency: string;
  isOnSale: boolean;
  costPrice: number | null;
  originalPrice: number;
  originalCompareAtPrice: number | null;
  targetPercent: number;
  newPrice: number;
  newCompareAtPrice: number | null;
  effectivePercent: number;
  marginBeforePercent: number | null;
  marginAfterPercent: number | null;
  variants: PlannedVariantAdjustment[];
  updatedVariantsRaw: CatalogVariantInput[] | null;
  skipped: boolean;
  skipReason: string | null;
  flags: AdjustmentFlag[];
};

export type PriceCutAnomaly = {
  type: 'price_collision' | 'wholesale_stack_note' | 'rounding_fallback';
  message: string;
  productIds?: string[];
};

export type PriceCutPlanSummary = {
  adjustmentId: string;
  seed: string;
  mode: PriceCutMode;
  distribution: PriceCutDistribution;
  minPercent: number;
  maxPercent: number;
  stepPercent: number;
  totalProducts: number;
  changedProducts: number;
  changedVariants: number;
  skippedProducts: number;
  skippedReasons: Record<string, number>;
  marginLimitedProducts: number;
  alreadyAdjustedProducts: number;
  averageTargetPercent: number;
  averageEffectivePercent: number;
  medianEffectivePercent: number;
  minEffectivePercent: number;
  maxEffectivePercent: number;
  histogram: Array<{ bucket: string; count: number }>;
  totalCatalogValueBefore: number;
  totalCatalogValueAfter: number;
  totalCatalogDelta: number;
  averagePriceBefore: number;
  averagePriceAfter: number;
  averageMarginBefore: number | null;
  averageMarginAfter: number | null;
  anomalies: PriceCutAnomaly[];
};

export type PriceBackupItem = {
  id: string;
  slug: string | null;
  title: string;
  currency: string;
  price: number;
  compare_at_price: number | null;
  variants: CatalogVariantInput[] | null;
  targetPercent: number;
  newPrice: number;
  effectivePercent: number;
};

export type PriceBackupFile = {
  adjustmentId: string;
  createdAt: string;
  seed: string;
  mode: PriceCutMode;
  config: PriceCutConfig;
  items: PriceBackupItem[];
};

export function toCents(amount: number | string | null | undefined): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

const EXCLUDED_KEYWORDS_RE = /\b(gift\s*card|voucher|subscription|custom\s*quote|deposit)\b/i;

/**
 * Derive a deterministic family grouping key so sibling strengths/pack sizes
 * receive the exact same percentage reduction and preserve logical price ladders.
 */
export function deriveFamilyKey(
  product: Pick<CatalogProductInput, 'id' | 'slug' | 'title' | 'categories'>,
  groupBy: PriceCutGroupBy = 'familyKey',
): string {
  if (groupBy === 'productId') {
    return `prod:${product.id}`;
  }
  if (groupBy === 'category') {
    const firstCat = String(product.categories?.[0] || '').trim().toLowerCase();
    return `cat:${firstCat || product.id}`;
  }

  // Strip SEO pipe suffixes ("| How to Buy ..."), dosages ("5mg", "10mg", "250mcg"),
  // pack counts ("× 10 vials", "x 60 capsules"), and trailing whitespace/hyphens.
  const baseTitle = String(product.title || product.slug || product.id)
    .split('|')[0]
    .toLowerCase()
    .replace(/[×x]\s*\d+\s*(vials?|capsules?|caps?|pens?|kits?|bottles?|ml|mg)?/gi, ' ')
    .replace(/\b\d+(\.\d+)?\s*(mg|mcg|iu|ml|g|capsules?|caps?|vials?|pens?)\b/gi, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  return `fam:${baseTitle || String(product.slug || product.id).toLowerCase()}`;
}

/**
 * Deterministically map (seed, groupKey) → percentage in [minPercent, maxPercent]
 * quantized to stepPercent (e.g., 10.0, 10.5, ..., 15.0).
 */
export function computeSeededPercent(
  seed: string,
  groupKey: string,
  config: Pick<PriceCutConfig, 'minPercent' | 'maxPercent' | 'stepPercent' | 'distribution'>,
  marginRankPercentile?: number | null,
): number {
  const minP = Math.max(0, Number(config.minPercent) || 10);
  const maxP = Math.max(minP, Number(config.maxPercent) || 15);
  const step = Math.max(0.1, Number(config.stepPercent) || 0.5);

  const hashHex = crypto.createHash('sha256').update(`${seed}::${groupKey}`).digest('hex');
  const rawInt = parseInt(hashHex.slice(0, 8), 16);
  let u = rawInt / 0xffffffff; // [0, 1]

  if (config.distribution === 'marginWeighted' && marginRankPercentile != null) {
    const rank = Math.min(1, Math.max(0, marginRankPercentile));
    u = 0.65 * rank + 0.35 * u;
  }

  const rawPercent = minP + u * (maxP - minP);
  const stepped = minP + Math.round((rawPercent - minP) / step) * step;
  const clamped = Math.min(maxP, Math.max(minP, stepped));
  return Math.round(clamped * 100) / 100;
}

function calcNetMarginPercent(priceCents: number, costCents: number): number {
  if (priceCents <= 0) return 0;
  return Math.round((((priceCents - costCents) / priceCents) * 100) * 100) / 100;
}

function isEffectiveCutInRange(
  originalCents: number,
  newCents: number,
  minPercent: number,
  maxPercent: number,
): boolean {
  if (originalCents <= 0 || newCents <= 0 || newCents >= originalCents) return false;
  const effPct = ((originalCents - newCents) / originalCents) * 100;
  return effPct >= minPercent - 0.001 && effPct <= maxPercent + 0.001;
}

function parseEndingCents(ending: string): number | null {
  const match = String(ending || '').trim().match(/^\.?(\d{2})$/);
  if (!match) return null;
  const val = parseInt(match[1], 10);
  return val >= 0 && val <= 99 ? val : null;
}

/**
 * Compute new integer-cent price with smart rounding, margin floor guardrail,
 * minimum price check, and strict [minPercent, maxPercent] compliance.
 */
export function applyPriceCutCents(
  originalCents: number,
  targetPercent: number,
  config: PriceCutConfig,
  costCents?: number | null,
): {
  newCents: number;
  effectivePercent: number;
  marginLimited: boolean;
  belowMinPrice: boolean;
  usedPlainFallback: boolean;
  roundingNote: string;
} {
  const minFloorCents = toCents(config.minimumPrice || 0);
  const bps = Math.round(targetPercent * 100);
  let rawCents = Math.round((originalCents * (10000 - bps)) / 10000);
  let marginLimited = false;
  let effectiveMinAllowed = config.minPercent;

  // Enforce margin floor when cost data is present
  if (costCents != null && costCents > 0) {
    const floorPct = Math.min(90, Math.max(0, Number(config.marginFloorPercent) || 10));
    // price * (1 - floorPct/100) >= cost  =>  price >= cost / (1 - floorPct/100)
    const minPriceForMargin = Math.ceil((costCents * 100) / (100 - floorPct));
    if (rawCents < minPriceForMargin) {
      marginLimited = true;
      rawCents = minPriceForMargin;
      effectiveMinAllowed = 0; // Allowed to drop below target minPercent to protect margin floor
    }
  }

  if (rawCents >= originalCents) {
    return {
      newCents: originalCents,
      effectivePercent: 0,
      marginLimited,
      belowMinPrice: false,
      usedPlainFallback: false,
      roundingNote: 'Margin floor prevents reduction',
    };
  }

  if (minFloorCents > 0 && rawCents < minFloorCents) {
    return {
      newCents: rawCents,
      effectivePercent: Math.round(((originalCents - rawCents) / originalCents) * 10000) / 100,
      marginLimited,
      belowMinPrice: true,
      usedPlainFallback: false,
      roundingNote: 'Below minimum price guardrail',
    };
  }

  let chosenCents = rawCents;
  let usedPlainFallback = false;
  let roundingNote = 'plain_cents';

  if (config.rounding?.strategy === 'storeDefault' && !marginLimited) {
    const candidates: Array<{ cents: number; note: string }> = [];
    const baseWhole = Math.floor(rawCents / 100);

    if (config.rounding.increment && config.rounding.increment > 0) {
      const incCents = toCents(config.rounding.increment);
      if (incCents > 0) {
        for (let k = -2; k <= 2; k += 1) {
          const c = (Math.floor(rawCents / incCents) + k) * incCents;
          if (c > 0) candidates.push({ cents: c, note: `inc_${config.rounding.increment}` });
        }
      }
    }

    const endings = Array.isArray(config.rounding.endings) ? config.rounding.endings : [];
    for (const endStr of endings) {
      const endCents = parseEndingCents(endStr);
      if (endCents == null) continue;
      for (const delta of [-2, -1, 0, 1, 2]) {
        const c = (baseWhole + delta) * 100 + endCents;
        if (c > 0) candidates.push({ cents: c, note: `ending_${endStr}` });
      }
    }

    const valid = candidates
      .filter((cand) => {
        if (minFloorCents > 0 && cand.cents < minFloorCents) return false;
        if (costCents != null && costCents > 0) {
          const floorPct = Math.min(90, Math.max(0, Number(config.marginFloorPercent) || 10));
          const minPriceForMargin = Math.ceil((costCents * 100) / (100 - floorPct));
          if (cand.cents < minPriceForMargin) return false;
        }
        return isEffectiveCutInRange(
          originalCents,
          cand.cents,
          effectiveMinAllowed,
          config.maxPercent,
        );
      })
      .sort((a, b) => Math.abs(a.cents - rawCents) - Math.abs(b.cents - rawCents));

    if (valid.length > 0) {
      chosenCents = valid[0].cents;
      roundingNote = valid[0].note;
    } else {
      usedPlainFallback = true;
      roundingNote = 'plain_fallback_to_stay_in_range';
    }
  } else if (marginLimited) {
    roundingNote = 'margin_floor_capped';
  }

  const effectivePercent =
    Math.round(((originalCents - chosenCents) / originalCents) * 10000) / 100;

  return {
    newCents: chosenCents,
    effectivePercent,
    marginLimited,
    belowMinPrice: minFloorCents > 0 && chosenCents < minFloorCents,
    usedPlainFallback,
    roundingNote,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

export function planCatalogPriceCut(
  products: CatalogProductInput[],
  config: PriceCutConfig,
  options?: {
    alreadyAdjustedIds?: Set<string>;
    adjustmentId?: string;
  },
): {
  adjustments: PlannedProductAdjustment[];
  summary: PriceCutPlanSummary;
} {
  const adjustmentId =
    options?.adjustmentId ||
    `pc-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  const alreadyAdjustedIds = options?.alreadyAdjustedIds ?? new Set<string>();
  const excludedCats = new Set(
    (config.excludeCategories ?? []).map((c) => String(c).trim().toLowerCase()).filter(Boolean),
  );
  const excludedProds = new Set(
    (config.excludeProducts ?? []).map((p) => String(p).trim().toLowerCase()).filter(Boolean),
  );

  // Pre-compute margin rank percentiles per family if marginWeighted
  const familyMarginRanks = new Map<string, number>();
  if (config.distribution === 'marginWeighted') {
    const familyMargins: Array<{ key: string; margin: number }> = [];
    const seen = new Set<string>();
    for (const p of products) {
      const key = deriveFamilyKey(p, config.groupBy);
      if (seen.has(key)) continue;
      const priceC = toCents(p.price);
      const costC = p.cost_price != null ? toCents(p.cost_price) : 0;
      if (priceC > 0 && costC > 0) {
        familyMargins.push({ key, margin: calcNetMarginPercent(priceC, costC) });
        seen.add(key);
      }
    }
    familyMargins.sort((a, b) => a.margin - b.margin);
    familyMargins.forEach((fm, idx) => {
      familyMarginRanks.set(
        fm.key,
        familyMargins.length > 1 ? idx / (familyMargins.length - 1) : 0.5,
      );
    });
  }

  const adjustments: PlannedProductAdjustment[] = [];
  const skippedReasons: Record<string, number> = {};
  const addSkip = (reason: string) => {
    skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
  };

  for (const product of products) {
    const productId = String(product.id);
    const slug = String(product.slug || productId);
    const title = String(product.title || slug);
    const categories = Array.isArray(product.categories)
      ? product.categories.map((c) => String(c))
      : [];
    const currency = String(product.currency || 'EUR').toUpperCase();
    const familyKey = deriveFamilyKey(product, config.groupBy);
    const originalCents = toCents(product.price);
    const compareAtCents = product.compare_at_price != null ? toCents(product.compare_at_price) : 0;
    const costCents = product.cost_price != null ? toCents(product.cost_price) : null;
    const isOnSale = compareAtCents > originalCents && originalCents > 0;

    const marginBeforePercent =
      costCents != null && costCents > 0 && originalCents > 0
        ? calcNetMarginPercent(originalCents, costCents)
        : null;

    const makeSkipped = (flag: AdjustmentFlag, reason: string): PlannedProductAdjustment => {
      addSkip(reason);
      return {
        productId,
        slug,
        title,
        familyKey,
        categories,
        currency,
        isOnSale,
        costPrice: costCents != null ? fromCents(costCents) : null,
        originalPrice: fromCents(originalCents),
        originalCompareAtPrice: compareAtCents > 0 ? fromCents(compareAtCents) : null,
        targetPercent: 0,
        newPrice: fromCents(originalCents),
        newCompareAtPrice: compareAtCents > 0 ? fromCents(compareAtCents) : null,
        effectivePercent: 0,
        marginBeforePercent,
        marginAfterPercent: marginBeforePercent,
        variants: [],
        updatedVariantsRaw: null,
        skipped: true,
        skipReason: reason,
        flags: [flag],
      };
    };

    if (alreadyAdjustedIds.has(productId)) {
      adjustments.push(makeSkipped('skipped_already_adjusted', 'Already adjusted (idempotent skip)'));
      continue;
    }
    if (originalCents <= 0) {
      adjustments.push(makeSkipped('skipped_invalid_price', 'Invalid or missing price'));
      continue;
    }
    if (
      excludedProds.has(productId.toLowerCase()) ||
      excludedProds.has(slug.toLowerCase())
    ) {
      adjustments.push(makeSkipped('skipped_excluded_product', 'Excluded by product config'));
      continue;
    }
    if (categories.some((c) => excludedCats.has(c.trim().toLowerCase()))) {
      adjustments.push(makeSkipped('skipped_excluded_category', 'Excluded by category config'));
      continue;
    }
    if (EXCLUDED_KEYWORDS_RE.test(title) || EXCLUDED_KEYWORDS_RE.test(slug)) {
      adjustments.push(makeSkipped('skipped_price_controlled', 'Gift card / subscription / custom quote'));
      continue;
    }
    if (isOnSale && config.onSaleProducts === 'skip') {
      adjustments.push(makeSkipped('skipped_on_sale', 'On-sale product (onSaleProducts=skip)'));
      continue;
    }

    const targetPercent = computeSeededPercent(
      config.seed,
      familyKey,
      config,
      familyMarginRanks.get(familyKey) ?? null,
    );

    const cut = applyPriceCutCents(originalCents, targetPercent, config, costCents);
    if (cut.belowMinPrice) {
      adjustments.push(makeSkipped('skipped_min_price', `Would fall below €${config.minimumPrice.toFixed(2)} minimum`));
      continue;
    }
    if (cut.newCents >= originalCents) {
      adjustments.push(makeSkipped('skipped_margin_floor', `Margin floor (${config.marginFloorPercent}%) leaves no room to cut`));
      continue;
    }

    let newCompareAtCents: number | null = compareAtCents > 0 ? compareAtCents : null;
    if (isOnSale && config.onSaleProducts === 'adjustBoth' && compareAtCents > 0) {
      const compCut = applyPriceCutCents(compareAtCents, targetPercent, config, null);
      newCompareAtCents = compCut.newCents;
    }

    const flags: AdjustmentFlag[] = ['ok'];
    if (cut.marginLimited) flags.push('margin_limited');
    if (isOnSale && config.onSaleProducts === 'adjustBoth') flags.push('on_sale_adjusted');
    if (cut.usedPlainFallback) flags.push('plain_rounded_in_range');

    const variantAdjustments: PlannedVariantAdjustment[] = [];
    let updatedVariantsRaw: CatalogVariantInput[] | null = null;

    if (Array.isArray(product.variants) && product.variants.length > 0) {
      updatedVariantsRaw = product.variants.map((v, idx) => {
        const cloned: CatalogVariantInput = { ...v };
        const vPriceCents = toCents(v.display_price);
        if (vPriceCents <= 0) return cloned;

        const vRegRaw = v.display_regular_price ?? v.regular_price ?? v.original_price;
        const vRegCents = vRegRaw != null ? toCents(vRegRaw) : 0;
        const vCut = applyPriceCutCents(vPriceCents, targetPercent, config, null);

        cloned.display_price = fromCents(vCut.newCents);

        let newReg: number | null = vRegCents > 0 ? fromCents(vRegCents) : null;
        if (vRegCents > 0) {
          if (vRegCents === vPriceCents || config.mode === 'permanent') {
            const regCut =
              vRegCents === vPriceCents
                ? vCut
                : applyPriceCutCents(vRegCents, targetPercent, config, null);
            newReg = fromCents(regCut.newCents);
            if ('display_regular_price' in v) cloned.display_regular_price = newReg;
            if ('regular_price' in v) cloned.regular_price = newReg;
            if ('original_price' in v) cloned.original_price = newReg;
          }
        }

        const attrs = (v.attributes && typeof v.attributes === 'object' ? v.attributes : {}) as Record<string, unknown>;
        variantAdjustments.push({
          index: idx,
          variationId: String(v.variation_id ?? idx + 1),
          sku: String(v.sku || attrs.catalog_sku || slug),
          label: String(attrs.attribute_pa_peptides || v.display_name || `Variant ${idx + 1}`),
          originalPrice: fromCents(vPriceCents),
          originalRegularPrice: vRegCents > 0 ? fromCents(vRegCents) : null,
          newPrice: fromCents(vCut.newCents),
          newRegularPrice: newReg,
          effectivePercent: vCut.effectivePercent,
          roundingNote: vCut.roundingNote,
        });

        return cloned;
      });
    }

    const marginAfterPercent =
      costCents != null && costCents > 0
        ? calcNetMarginPercent(cut.newCents, costCents)
        : null;

    adjustments.push({
      productId,
      slug,
      title,
      familyKey,
      categories,
      currency,
      isOnSale,
      costPrice: costCents != null ? fromCents(costCents) : null,
      originalPrice: fromCents(originalCents),
      originalCompareAtPrice: compareAtCents > 0 ? fromCents(compareAtCents) : null,
      targetPercent,
      newPrice: fromCents(cut.newCents),
      newCompareAtPrice: newCompareAtCents != null ? fromCents(newCompareAtCents) : null,
      effectivePercent: cut.effectivePercent,
      marginBeforePercent,
      marginAfterPercent,
      variants: variantAdjustments,
      updatedVariantsRaw,
      skipped: false,
      skipReason: null,
      flags,
    });
  }

  // --- Summary stats & anomaly detection ---
  const changed = adjustments.filter((a) => !a.skipped);
  const skipped = adjustments.filter((a) => a.skipped);
  const targetPcts = changed.map((a) => a.targetPercent);
  const effPcts = changed.map((a) => a.effectivePercent);
  const totalBeforeCents = changed.reduce((sum, a) => sum + toCents(a.originalPrice), 0);
  const totalAfterCents = changed.reduce((sum, a) => sum + toCents(a.newPrice), 0);
  const changedVariants = changed.reduce((sum, a) => sum + a.variants.length, 0);

  const histMap = new Map<string, number>();
  const step = Math.max(0.1, Number(config.stepPercent) || 0.5);
  for (let p = config.minPercent; p <= config.maxPercent + 0.001; p += step) {
    histMap.set(`${(Math.round(p * 10) / 10).toFixed(1)}%`, 0);
  }
  for (const a of changed) {
    const key = `${(Math.round(a.targetPercent * 10) / 10).toFixed(1)}%`;
    histMap.set(key, (histMap.get(key) || 0) + 1);
  }

  // Collision anomalies: two products that had distinct original prices now share the same new price
  const anomalies: PriceCutAnomaly[] = [];
  const byNewPrice = new Map<number, PlannedProductAdjustment[]>();
  for (const a of changed) {
    const nc = toCents(a.newPrice);
    const list = byNewPrice.get(nc) ?? [];
    list.push(a);
    byNewPrice.set(nc, list);
  }
  for (const [newCents, group] of byNewPrice.entries()) {
    const distinctOrig = new Set(group.map((g) => toCents(g.originalPrice)));
    if (distinctOrig.size > 1) {
      anomalies.push({
        type: 'price_collision',
        message: `${group.length} products with distinct original prices converge to €${fromCents(newCents).toFixed(2)} (${group.map((g) => g.slug).join(', ')})`,
        productIds: group.map((g) => g.productId),
      });
    }
  }

  const fallbackCount = changed.filter((a) => a.flags.includes('plain_rounded_in_range')).length;
  if (fallbackCount > 0) {
    anomalies.push({
      type: 'rounding_fallback',
      message: `${fallbackCount} product(s) used plain cent rounding (instead of .99/.00) so the effective reduction stayed strictly inside ${config.minPercent}%–${config.maxPercent}%.`,
    });
  }

  anomalies.push({
    type: 'wholesale_stack_note',
    message:
      'Wholesale tiers (10%–30%) and seasonal promo codes (10%–15%) apply on top of the NEW base catalog price. Without COGS data, verify that a 15% catalog cut + 30% Bulk 5 tier (= 40.5% combined off original) meets your landed margin floor.',
  });

  const marginsBefore = changed.map((a) => a.marginBeforePercent).filter((m): m is number => m != null);
  const marginsAfter = changed.map((a) => a.marginAfterPercent).filter((m): m is number => m != null);

  return {
    adjustments,
    summary: {
      adjustmentId,
      seed: config.seed,
      mode: config.mode,
      distribution: config.distribution,
      minPercent: config.minPercent,
      maxPercent: config.maxPercent,
      stepPercent: config.stepPercent,
      totalProducts: products.length,
      changedProducts: changed.length,
      changedVariants,
      skippedProducts: skipped.length,
      skippedReasons,
      marginLimitedProducts: changed.filter((a) => a.flags.includes('margin_limited')).length,
      alreadyAdjustedProducts: skipped.filter((a) => a.flags.includes('skipped_already_adjusted')).length,
      averageTargetPercent: targetPcts.length
        ? Math.round((targetPcts.reduce((s, v) => s + v, 0) / targetPcts.length) * 100) / 100
        : 0,
      averageEffectivePercent: effPcts.length
        ? Math.round((effPcts.reduce((s, v) => s + v, 0) / effPcts.length) * 100) / 100
        : 0,
      medianEffectivePercent: median(effPcts),
      minEffectivePercent: effPcts.length ? Math.min(...effPcts) : 0,
      maxEffectivePercent: effPcts.length ? Math.max(...effPcts) : 0,
      histogram: Array.from(histMap.entries()).map(([bucket, count]) => ({ bucket, count })),
      totalCatalogValueBefore: fromCents(totalBeforeCents),
      totalCatalogValueAfter: fromCents(totalAfterCents),
      totalCatalogDelta: fromCents(totalAfterCents - totalBeforeCents),
      averagePriceBefore: changed.length ? fromCents(Math.round(totalBeforeCents / changed.length)) : 0,
      averagePriceAfter: changed.length ? fromCents(Math.round(totalAfterCents / changed.length)) : 0,
      averageMarginBefore: marginsBefore.length
        ? Math.round((marginsBefore.reduce((s, v) => s + v, 0) / marginsBefore.length) * 100) / 100
        : null,
      averageMarginAfter: marginsAfter.length
        ? Math.round((marginsAfter.reduce((s, v) => s + v, 0) / marginsAfter.length) * 100) / 100
        : null,
      anomalies,
    },
  };
}
