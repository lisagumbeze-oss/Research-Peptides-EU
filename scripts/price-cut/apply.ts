/**
 * Phase 4 APPLY. Requires --confirm. Backup first, idempotent, batched.
 * Usage: npm run prices:apply -- --confirm
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  planCatalogPriceCut,
  type PriceBackupFile,
} from '../../shared/priceCutEngine.ts';
import {
  SEO_DIR,
  ensureAdjustmentsTable,
  fetchCatalog,
  loadConfig,
  neonSqlOrNull,
  supabaseFromEnv,
} from './shared.ts';

async function main() {
  if (!process.argv.includes('--confirm')) {
    console.error(
      'Refusing to apply without --confirm. Run `npm run prices:preview`, review seo/price-cut-preview-*.html, then `npm run prices:apply -- --confirm`.',
    );
    process.exit(2);
  }
  const config = loadConfig();
  const sb = supabaseFromEnv({ write: true });
  const sql = neonSqlOrNull();
  if (!sql) throw new Error('Neon connection is required for the price_adjustments audit table / idempotency.');
  await ensureAdjustmentsTable(sql);

  const already = new Set<string>(
    (
      (await sql.query(
        'SELECT DISTINCT product_id FROM public.price_adjustments WHERE seed_id = $1 AND rolled_back = FALSE',
        [config.seed],
      )) as Array<{ product_id: string }>
    ).map((r) => String(r.product_id)),
  );

  const products = await fetchCatalog(sb);
  const { adjustments, summary } = planCatalogPriceCut(products, config, {
    alreadyAdjustedIds: already,
    adjustmentId: `cut-${config.seed}`,
  });
  const todo = adjustments.filter((a) => !a.skipped);
  if (todo.length === 0) {
    console.log('Nothing to apply (all products already adjusted or skipped). No-op.');
    return;
  }

  // 1. BACKUP FIRST (file + audit table) from the ORIGINAL rows.
  const byId = new Map(products.map((p) => [String(p.id), p]));
  const backup: PriceBackupFile = {
    adjustmentId: summary.adjustmentId,
    createdAt: new Date().toISOString(),
    seed: config.seed,
    mode: config.mode,
    config,
    items: todo.map((a) => {
      const orig = byId.get(a.productId)!;
      return {
        id: a.productId,
        slug: orig.slug ?? null,
        title: a.title,
        currency: a.currency,
        price: a.originalPrice,
        compare_at_price: a.originalCompareAtPrice,
        variants: (orig.variants as any) ?? null,
        targetPercent: a.targetPercent,
        newPrice: a.newPrice,
        effectivePercent: a.effectivePercent,
      };
    }),
  };
  fs.mkdirSync(SEO_DIR, { recursive: true });
  const tagArg = process.argv.find((a) => a.startsWith('--tag='))?.slice('--tag='.length);
  const adjFileArg = process.argv.find((a) => a.startsWith('--adjustments-file='))?.slice('--adjustments-file='.length);
  const stamp = tagArg || backup.createdAt.replace(/[:.]/g, '-');
  const backupPath = path.join(SEO_DIR, `price-backup-${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2));
  console.log(`Backup written: ${backupPath}`);

  const recordedRows: Array<Record<string, unknown>> = [];
  for (const a of todo) {
    await sql.query(
      `INSERT INTO public.price_adjustments
        (adjustment_id, product_id, variant_id, currency, original_price, percent, new_price, effective_percent, mode, seed_id)
       VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9)`,
      [summary.adjustmentId, a.productId, a.currency, a.originalPrice, a.targetPercent, a.newPrice, a.effectivePercent, config.mode, config.seed],
    );
    recordedRows.push({
      adjustment_id: summary.adjustmentId,
      product_id: a.productId,
      slug: a.slug,
      title: a.title,
      variant_id: null,
      currency: a.currency,
      original_price: a.originalPrice,
      original_compare_at_price: a.originalCompareAtPrice,
      percent: a.targetPercent,
      new_price: a.newPrice,
      new_compare_at_price: a.newCompareAtPrice,
      effective_percent: a.effectivePercent,
      mode: config.mode,
      seed_id: config.seed,
    });
    for (const v of a.variants) {
      await sql.query(
        `INSERT INTO public.price_adjustments
          (adjustment_id, product_id, variant_id, currency, original_price, percent, new_price, effective_percent, mode, seed_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [summary.adjustmentId, a.productId, v.variationId, a.currency, v.originalPrice, a.targetPercent, v.newPrice, v.effectivePercent, config.mode, config.seed],
      );
      recordedRows.push({
        adjustment_id: summary.adjustmentId,
        product_id: a.productId,
        slug: a.slug,
        title: a.title,
        variant_id: v.variationId,
        variant_label: v.label,
        sku: v.sku,
        currency: a.currency,
        original_price: v.originalPrice,
        percent: a.targetPercent,
        new_price: v.newPrice,
        effective_percent: v.effectivePercent,
        mode: config.mode,
        seed_id: config.seed,
      });
    }
  }
  if (adjFileArg) {
    const adjPath = path.isAbsolute(adjFileArg) ? adjFileArg : path.join(process.cwd(), adjFileArg);
    fs.writeFileSync(
      adjPath,
      JSON.stringify({ adjustmentId: summary.adjustmentId, seed: config.seed, appliedAt: new Date().toISOString(), summary, rows: recordedRows }, null, 2),
    );
    console.log(`Adjustments ledger written: ${adjPath}`);
  }

  // 2. Batched apply (only price fields).
  const BATCH = 20;
  let done = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    for (const a of batch) {
      const patch: Record<string, unknown> = { price: a.newPrice };
      if (a.originalCompareAtPrice != null) patch.compare_at_price = a.newCompareAtPrice;
      if (a.updatedVariantsRaw) patch.variants = a.updatedVariantsRaw;
      const { error } = await sb.from('products').update(patch).eq('id', a.productId);
      if (error) {
        console.error(
          `FAILED on product ${a.productId} (${a.slug}) after ${done} updates: ${error.message}\nRoll back with: npm run prices:rollback -- ${backupPath}`,
        );
        process.exit(1);
      }
      try {
        await sql.query('UPDATE products SET price = $1 WHERE id::text = $2', [a.newPrice, a.productId]);
      } catch {
        // Neon mirror is best-effort
      }
      done += 1;
    }
    console.log(`Batch ${Math.floor(i / BATCH) + 1}: ${done}/${todo.length} products updated`);
  }

  console.log(`Applied ${summary.adjustmentId}. Rollback: npm run prices:rollback -- ${summary.adjustmentId}`);
  console.log('NEXT: npm run build (regenerates prerender/JSON-LD/sitemap), redeploy, then refetch /product-feed.xml in Merchant Center.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
