// Hourly job: optional board scan, then checks every job's listing (open / closed / unknown).
//
//   npx tsx scripts/check-listings.ts [--local] [--dry-run] [--limit N] [--no-scan]
//
// In GitHub Actions (GITHUB_TOKEN + GITHUB_REPOSITORY set) data files are read and written through the
// Contents API so writes merge with the user's concurrent dashboard commits; otherwise (or with --local)
// data/*.json are read and written directly. It never touches status, dateApplied or notes.
// Exit code: 0 even when individual sites fail; 1 only on programming/config/API errors.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../shared/types.ts';
import { run } from './lib/run.ts';
import { makeStore, parseArgs, readConfigFile } from './lib/store.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = readConfigFile<Config>(ROOT);
  if (config.version !== 1 || !config.check) throw new Error('data/config.json: unsupported or incomplete config');
  const store = makeStore(args, ROOT, config.repo.branch);
  console.log(`check-listings: ${store.label}`);
  await run({
    title: 'Listing check',
    store,
    config,
    doScan: config.scanBoards && !args.noScan,
    doChecks: true,
    limit: args.limit,
  });
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error('check-listings failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
