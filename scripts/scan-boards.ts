// Board scan on its own: adds new "New – review" jobs from config.boards. Same modes and flags as check-listings
// (--local, --dry-run); runs even when config.scanBoards is false, since you asked for it explicitly.
//
//   npx tsx scripts/scan-boards.ts [--local] [--dry-run]
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../shared/types.ts';
import { run } from './lib/run.ts';
import { makeStore, parseArgs, readConfigFile } from './lib/store.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = readConfigFile<Config>(ROOT);
  if (config.version !== 1 || !Array.isArray(config.boards)) throw new Error('data/config.json: unsupported or incomplete config');
  const store = makeStore(args, ROOT, config.repo.branch);
  console.log(`scan-boards: ${store.label}`);
  await run({ title: 'Board scan', store, config, doScan: true, doChecks: false, limit: null });
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error('scan-boards failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
