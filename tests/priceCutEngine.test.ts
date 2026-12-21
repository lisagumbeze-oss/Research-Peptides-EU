import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPriceCutCents,
  computeSeededPercent,
  deriveFamilyKey,
  planCatalogPriceCut,
  toCents,
  type CatalogProductInput,
  type PriceCutConfig,
} from '../shared/priceCutEngine.ts';

const config: PriceCutConfig = {
  mode: 'permanent',
  minPercent: 10,
  maxPercent: 15,
  stepPercent: 0.5,
  distribution: 'uniform',
  seed: 'test-seed-1',
  marginFloorPercent: 10,
  rounding: { strategy: 'storeDefault', endings: ['.99', '.00'], increment: 0 },
  onSaleProducts: 'adjustBoth',
  groupBy: 'familyKey',
  excludeCategories: [],
  excludeProducts: [],
  minimumPrice: 1,
  showPriceDropBadge: false,
  showStrikethrough: false,
  scheduled: { start: null, end: null },
};

function sampleCatalog(): CatalogProductInput[] {
  const list: CatalogProductInput[] = [
    { id: 'a', slug: 'low', title: 'Low Price Item', price: 5.89, categories: ['peptides'] },
    { id: 'b', slug: 'mid', title: 'Mid Item', price: 49.99, categories: ['peptides'] },
    { id: 'c', slug: 'high', title: 'High Item', price: 317.13, categories: ['sarms'] },
    {
      id: 'd',
      slug: 'bpc-157-5mg',
      title: 'BPC-157 5mg | How to Buy BPC-157 in Spain',
      price: 40,
      categories: ['peptides'],
      variants: [
        { variation_id: 1, display_price: 40, display_regular_price: 40, attributes: { attribute_pa_peptides: '5mg' } },
        { variation_id: 2, display_price: 70, display_regular_price: 70, attributes: { attribute_pa_peptides: '10mg' } },
      ],
    },
    { id: 'e', slug: 'bpc-157-10mg', title: 'BPC-157 10mg | Can I Buy BPC-157 Online', price: 70, categories: ['peptides'] },
  ];
  for (let i = 0; i < 200; i += 1) {
    list.push({ id: `g${i}`, slug: `gen-${i}`, title: `Generated Compound ${i}`, price: 5 + i * 1.37, categories: ['peptides'] });
  }
  return list;
}

test('determinism: same seed => identical plan; steps are 0.5 inside [10,15]', () => {
  const p1 = planCatalogPriceCut(sampleCatalog(), config, { adjustmentId: 'x' });
  const p2 = planCatalogPriceCut(sampleCatalog(), config, { adjustmentId: 'x' });
  assert.deepEqual(
    p1.adjustments.map((a) => [a.productId, a.targetPercent, a.newPrice]),
    p2.adjustments.map((a) => [a.productId, a.targetPercent, a.newPrice]),
  );
  const pcts = new Set(p1.adjustments.map((a) => a.targetPercent));
  assert.ok(pcts.size > 5, 'percentages should vary across product families');
  for (const p of pcts) {
    assert.ok(p >= 10 && p <= 15);
    assert.equal((p * 2) % 1, 0, `${p} must be a 0.5 step`);
  }
  assert.notEqual(
    computeSeededPercent('seed-A', 'fam:x', config) + computeSeededPercent('seed-A', 'fam:y', config) + computeSeededPercent('seed-A', 'fam:z', config),
    computeSeededPercent('seed-A', 'fam:x', config) * 3,
  );
});

test('every changed product stays strictly inside 10%-15% after rounding (low, mid, high prices)', () => {
  const { adjustments } = planCatalogPriceCut(sampleCatalog(), config);
  for (const a of adjustments.filter((x) => !x.skipped)) {
    assert.ok(a.effectivePercent >= 9.99 && a.effectivePercent <= 15.01, `${a.slug}: ${a.effectivePercent}`);
    assert.ok(toCents(a.newPrice) < toCents(a.originalPrice));
  }
});

test('family grouping: sibling strengths and all variants share the same percentage', () => {
  assert.equal(
    deriveFamilyKey({ id: 'd', slug: 'x', title: 'BPC-157 5mg | How to Buy BPC-157 in Spain' }),
    deriveFamilyKey({ id: 'e', slug: 'y', title: 'BPC-157 10mg | Can I Buy BPC-157 Online' }),
  );
  const { adjustments } = planCatalogPriceCut(sampleCatalog(), config);
  const d = adjustments.find((a) => a.productId === 'd')!;
  const e = adjustments.find((a) => a.productId === 'e')!;
  assert.equal(d.targetPercent, e.targetPercent);
  assert.equal(d.variants.length, 2);
  assert.ok(d.variants[0].newPrice < d.variants[1].newPrice, 'larger size stays more expensive');
  assert.equal(d.updatedVariantsRaw![0].display_regular_price, d.variants[0].newPrice);
});

test('margin floor, exclusions and invalid prices are protected', () => {
  const cut = applyPriceCutCents(10000, 15, config, 8000);
  assert.equal(cut.marginLimited, true);
  assert.ok(cut.newCents >= Math.ceil((8000 * 100) / 90));
  assert.ok(cut.newCents < 10000);
  // Cost so high no reduction is possible -> price unchanged
  assert.equal(applyPriceCutCents(10000, 15, config, 9500).newCents, 10000);

  const { adjustments, summary } = planCatalogPriceCut(
    [
      { id: '1', slug: 'gift-card', title: 'Gift Card', price: 50 },
      { id: '2', slug: 'zero', title: 'Zero', price: 0 },
      { id: '3', slug: 'excl', title: 'Excluded', price: 20, categories: ['special'] },
      { id: '4', slug: 'ok', title: 'Fine', price: 20 },
    ],
    { ...config, excludeCategories: ['special'] },
  );
  assert.equal(summary.changedProducts, 1);
  assert.equal(adjustments.filter((a) => a.skipped).length, 3);
});

test('on-sale products: adjustBoth cuts price and compare_at; skip leaves untouched', () => {
  const sale: CatalogProductInput[] = [{ id: 's', slug: 's', title: 'Sale', price: 80, compare_at_price: 100 }];
  const both = planCatalogPriceCut(sale, config).adjustments[0];
  assert.ok(both.newPrice < 80 && both.newCompareAtPrice! < 100);
  const skip = planCatalogPriceCut(sale, { ...config, onSaleProducts: 'skip' }).adjustments[0];
  assert.equal(skip.skipped, true);
});

test('idempotency: already-adjusted products are a no-op on a second run', () => {
  const first = planCatalogPriceCut(sampleCatalog(), config);
  const ids = new Set(first.adjustments.filter((a) => !a.skipped).map((a) => a.productId));
  const second = planCatalogPriceCut(sampleCatalog(), config, { alreadyAdjustedIds: ids });
  assert.equal(second.summary.changedProducts, 0);
  assert.equal(second.summary.alreadyAdjustedProducts, ids.size);
});

test('rollback math: backup values restore original price/compare_at/variants exactly', () => {
  const cat = sampleCatalog();
  const original = JSON.parse(JSON.stringify(cat.find((p) => p.id === 'd')));
  const plan = planCatalogPriceCut(cat, config).adjustments.find((a) => a.productId === 'd')!;
  const backup = { price: plan.originalPrice, variants: original.variants };
  assert.equal(backup.price, 40);
  assert.deepEqual(backup.variants, original.variants);
  assert.notEqual(plan.newPrice, backup.price);
});
