/**
 * Phase 3 DRY-RUN: read-only. Changes ZERO rows. Writes CSV + HTML report to /seo.
 * Usage: npm run prices:preview
 */
import fs from 'node:fs';
import path from 'node:path';
import { planCatalogPriceCut } from '../../shared/priceCutEngine.ts';
import {
  SEO_DIR,
  csvCell,
  fetchCatalog,
  htmlEscape,
  loadConfig,
  neonSqlOrNull,
  supabaseFromEnv,
  today,
} from './shared.ts';

async function loadAlreadyAdjusted(seed: string): Promise<Set<string>> {
  const set = new Set<string>();
  const sql = neonSqlOrNull();
  if (!sql) return set;
  try {
    const rows = (await sql.query(
      'SELECT DISTINCT product_id FROM public.price_adjustments WHERE seed_id = $1 AND rolled_back = FALSE',
      [seed],
    )) as Array<{ product_id: string }>;
    rows.forEach((r) => set.add(String(r.product_id)));
  } catch {
    // table does not exist yet -> nothing adjusted
  }
  return set;
}

async function main() {
  const config = loadConfig();
  const sb = supabaseFromEnv();
  const products = await fetchCatalog(sb);
  const already = await loadAlreadyAdjusted(config.seed);
  const { adjustments, summary } = planCatalogPriceCut(products, config, {
    alreadyAdjustedIds: already,
    adjustmentId: `cut-${config.seed}`,
  });

  const tagArg = process.argv.find((a) => a.startsWith('--tag='))?.slice('--tag='.length);
  const date = tagArg || today();
  const header = [
    'Product ID', 'Slug', 'Title', 'Family Group', 'Variant', 'SKU', 'Category', 'Currency',
    'Old Price', 'Target %', 'New Price', 'Effective %', 'Margin Before %', 'Margin After %', 'Flags',
  ].join(',');
  const rows: string[] = [];
  for (const a of adjustments) {
    const base = [
      csvCell(a.productId), csvCell(a.slug), csvCell(a.title), csvCell(a.familyKey),
    ];
    const cat = csvCell(a.categories.join(' > '));
    const flags = csvCell(a.skipped ? `SKIPPED: ${a.skipReason}` : a.flags.join('|'));
    const m = [a.marginBeforePercent ?? '', a.marginAfterPercent ?? ''];
    rows.push([...base, csvCell(''), csvCell(a.slug), cat, a.currency, a.originalPrice.toFixed(2),
      a.targetPercent, a.newPrice.toFixed(2), a.effectivePercent, ...m, flags].join(','));
    for (const v of a.variants) {
      rows.push([...base, csvCell(v.label), csvCell(v.sku), cat, a.currency, v.originalPrice.toFixed(2),
        a.targetPercent, v.newPrice.toFixed(2), v.effectivePercent, '', '', csvCell(v.roundingNote)].join(','));
    }
  }
  fs.mkdirSync(SEO_DIR, { recursive: true });
  const csvPath = path.join(SEO_DIR, `price-cut-preview-${date}.csv`);
  fs.writeFileSync(csvPath, `\uFEFF${[header, ...rows].join('\r\n')}`);

  const maxHist = Math.max(1, ...summary.histogram.map((h) => h.count));
  const tableRows = adjustments
    .map(
      (a) => `<tr class="${a.skipped ? 'skip' : ''}"><td>${htmlEscape(a.title)}</td><td>${htmlEscape(a.familyKey)}</td>
<td class="n">${a.originalPrice.toFixed(2)}</td><td class="n">${a.skipped ? '—' : a.targetPercent.toFixed(1) + '%'}</td>
<td class="n">${a.newPrice.toFixed(2)}</td><td class="n">${a.skipped ? '—' : a.effectivePercent.toFixed(2) + '%'}</td>
<td>${a.variants.length}</td><td>${htmlEscape(a.skipped ? a.skipReason : a.flags.join(', '))}</td></tr>`,
    )
    .join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Price cut preview ${date}</title>
<style>body{font-family:system-ui,Arial;margin:24px;color:#0f172a}h1{margin:0 0 4px}.cards{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}
.card{border:1px solid #d0e8e4;border-radius:10px;padding:12px 16px;background:#f4faf9;min-width:150px}.card b{display:block;font-size:20px}
table{border-collapse:collapse;width:100%;font-size:12px}td,th{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}th{background:#0f2744;color:#fff}
.n{text-align:right;font-variant-numeric:tabular-nums}.skip{color:#94a3b8}.bar{background:#2db5a3;height:12px;display:inline-block;border-radius:3px}
.warn{background:#fffbeb;border:1px solid #fde68a;padding:8px 12px;border-radius:8px;margin:6px 0;font-size:13px}</style></head><body>
<h1>Catalog price cut — DRY RUN (nothing changed)</h1><p>Seed <code>${htmlEscape(summary.seed)}</code> · range ${summary.minPercent}–${summary.maxPercent}% step ${summary.stepPercent} · ${summary.mode} · ${summary.distribution}</p>
<div class="cards">
<div class="card">Products changed<b>${summary.changedProducts} / ${summary.totalProducts}</b></div>
<div class="card">Variants changed<b>${summary.changedVariants}</b></div>
<div class="card">Skipped<b>${summary.skippedProducts}</b></div>
<div class="card">Avg / median effective %<b>${summary.averageEffectivePercent} / ${summary.medianEffectivePercent}</b></div>
<div class="card">Min / max effective %<b>${summary.minEffectivePercent} / ${summary.maxEffectivePercent}</b></div>
<div class="card">Catalog value (base prices)<b>€${summary.totalCatalogValueBefore.toFixed(2)} → €${summary.totalCatalogValueAfter.toFixed(2)}</b></div>
<div class="card">Avg price<b>€${summary.averagePriceBefore.toFixed(2)} → €${summary.averagePriceAfter.toFixed(2)}</b></div></div>
<h2>Distribution</h2>${summary.histogram.map((h) => `<div>${h.bucket.padEnd(6)} <span class="bar" style="width:${Math.round((h.count / maxHist) * 300)}px"></span> ${h.count}</div>`).join('')}
<h2>Skipped reasons</h2><pre>${htmlEscape(JSON.stringify(summary.skippedReasons, null, 2))}</pre>
<h2>Anomalies &amp; notes</h2>${summary.anomalies.map((x) => `<div class="warn"><b>${x.type}</b>: ${htmlEscape(x.message)}</div>`).join('') || 'None'}
<h2>Products</h2><table><thead><tr><th>Product</th><th>Family</th><th>Old €</th><th>Target</th><th>New €</th><th>Effective</th><th>Variants</th><th>Flags</th></tr></thead><tbody>${tableRows}</tbody></table>
<p>Full per-variant detail: <code>${htmlEscape(path.basename(csvPath))}</code></p></body></html>`;
  const htmlPath = path.join(SEO_DIR, `price-cut-preview-${date}.html`);
  fs.writeFileSync(htmlPath, html);

  console.log('DRY RUN — no prices were changed.');
  console.log(JSON.stringify({ ...summary, anomalies: summary.anomalies.map((a) => a.message) }, null, 2));
  console.log(`CSV : ${csvPath}\nHTML: ${htmlPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
