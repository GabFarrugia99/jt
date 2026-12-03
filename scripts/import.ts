// Import jobs from a CSV file into data/jobs.json (local file mode only).
// No xlsx dependency: in Excel/Numbers/Google Sheets use "Save as / Download → CSV" first.
//
//   npx tsx scripts/import.ts path/to/jobs.csv [--dry-run]
//
// Columns (case-insensitive headers): category, title, company, location, salary min, salary max, experience,
// closing date, url, status, date applied, notes. Ids come from shared/ids.ts jobId, so re-importing the same
// sheet updates listing fields of existing jobs and NEVER their status, dateApplied or notes.
// New jobs also get a 'job-added' entry in data/history.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toJsonText } from '../shared/github.ts';
import { appendHistory } from '../shared/merge.ts';
import type { Config, HistoryFile, JobsFile } from '../shared/types.ts';
import { csvToRecords, importRecords } from './lib/import-csv.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function main(): void {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const file = argv.find((a) => !a.startsWith('--'));
  if (!file) throw new Error('usage: tsx scripts/import.ts <file.csv> [--dry-run]');
  const config = JSON.parse(readFileSync(resolve(ROOT, 'data/config.json'), 'utf8')) as Config;
  const jobsPath = resolve(ROOT, 'data/jobs.json');
  const historyPath = resolve(ROOT, 'data/history.json');
  const jobs = JSON.parse(readFileSync(jobsPath, 'utf8')) as JobsFile;
  const now = new Date().toISOString();
  const res = importRecords(jobs, csvToRecords(readFileSync(resolve(file), 'utf8')), config, now);

  console.log(`added ${res.added.length}, updated ${res.updated.length}, skipped/warnings ${res.skipped.length}`);
  for (const s of res.skipped) console.log(`  row ${s.row}: ${s.reason}`);
  if (dryRun || (!res.added.length && !res.updated.length)) return;

  writeFileSync(jobsPath, toJsonText(res.file));
  if (res.added.length) {
    const history = JSON.parse(readFileSync(historyPath, 'utf8')) as HistoryFile;
    writeFileSync(historyPath, toJsonText(appendHistory(history, res.added.map((j) => ({ type: 'job-added' as const, at: now, jobId: j.id, source: 'import' })))));
  }
}

try {
  main();
} catch (e) {
  console.error('import failed:', e instanceof Error ? e.message : e);
  process.exit(1);
}
