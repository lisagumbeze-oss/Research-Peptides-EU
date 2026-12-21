/**
 * Phase 7 ROLLBACK. Usage:
 *   npm run prices:rollback -- <adjustmentId | path-to-backup.json | --latest>
 */
import fs from 'node:fs';
import path from 'node:path';
import type { PriceBackupFile } from '../../shared/priceCutEngine.ts';
import { SEO_DIR, neonSqlOrNull, supabaseFromEnv } from './shared.ts';

function findBackup(arg: string): string {
  if (arg && arg !== '--latest' && fs.existsSync(arg)) return arg;
  const files = fs
    .readdirSync(SEO_DIR)
    .filter((f) => f.startsWith('price-backup-') && f.endsWith('.json'))
    .sort();
  if (arg === '--latest' || !arg) {
    if (!files.length) throw new Error('No backup files found in /seo');
    return path.join(SEO_DIR, files[files.length - 1]);
  }
  for (const f of files) {
    const p = path.join(SEO_DIR, f);
    if ((JSON.parse(fs.readFileSync(p, 'utf8')) as PriceBackupFile).adjustmentId === arg) return p;
  }
  throw new Error(`No backup found for "${arg}"`);
}

async function main() {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--') || a === '--latest') ?? '--latest';
  const backupPath = findBackup(arg);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as PriceBackupFile;
  console.log(`Rolling back ${backup.adjustmentId} (${backup.items.length} products) from ${backupPath}`);

  const sb = supabaseFromEnv({ write: true });
  const sql = neonSqlOrNull();
  const BATCH = 20;
  let done = 0;
  for (let i = 0; i < backup.items.length; i += BATCH) {
    for (const it of backup.items.slice(i, i + BATCH)) {
      const { error } = await sb
        .from('products')
        .update({ price: it.price, compare_at_price: it.compare_at_price, variants: it.variants })
        .eq('id', it.id);
      if (error) throw new Error(`Rollback failed on ${it.id}: ${error.message}`);
      if (sql) {
        try {
          await sql.query('UPDATE products SET price = $1 WHERE id::text = $2', [it.price, it.id]);
        } catch {
          // best-effort mirror
        }
      }
      done += 1;
    }
    console.log(`Restored ${done}/${backup.items.length}`);
  }
  if (sql) {
    await sql.query(
      'UPDATE public.price_adjustments SET rolled_back = TRUE, rolled_back_at = NOW() WHERE adjustment_id = $1',
      [backup.adjustmentId],
    );
  }
  console.log('Rollback complete. NEXT: npm run build + redeploy, refetch /product-feed.xml.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
