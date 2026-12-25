import 'dotenv/config';
import path from 'path';
import { getDateInTimezone, loadBlogConfig } from './config';
import { runGenerator } from './generate';
import { runPublish } from './publish';

export async function runDuePipeline(options?: {
  today?: string;
  dryRun?: boolean;
  mock?: boolean;
  regenerate?: boolean;
}) {
  const config = loadBlogConfig();
  const today = options?.today || getDateInTimezone(config.timezone);
  console.log(`[blog:run-due] Checking scheduled posts due on or before ${today} (${config.timezone})...`);

  const genResult = await runGenerator({
    dueOnly: true,
    dryRun: options?.dryRun ?? false,
    mock: options?.mock ?? false,
    regenerate: options?.regenerate ?? false,
    today,
  });
  console.log(
    `[blog:run-due] Generation step complete: staged=${genResult.staged.length} quarantined=${genResult.quarantined.length}`,
  );

  const pubResult = await runPublish({
    today,
    allDue: true,
    dryRun: options?.dryRun ?? false,
  });
  console.log(
    `[blog:run-due] Publish step complete: published=${pubResult.publishedSlugs.length} (${pubResult.publishedSlugs.join(', ') || 'none'}) skipped=${pubResult.skippedReasons.length}`,
  );
  for (const reason of pubResult.skippedReasons) {
    console.log(`  SKIP: ${reason}`);
  }

  return { today, genResult, pubResult };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const mock = argv.includes('--mock');
  const regenerate = argv.includes('--regenerate');
  const todayIdx = argv.indexOf('--today');
  const today = todayIdx !== -1 ? argv[todayIdx + 1] : undefined;

  runDuePipeline({ today, dryRun, mock, regenerate }).catch((err) => {
    console.error('[blog:run-due] Failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
