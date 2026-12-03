// Writes <outDir>/data.json (default dist/) from data/*.json. Run by `npm run build` after vite build.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPublishedData } from '../shared/publish.ts';
import type { ChecksFile, Config, HistoryFile, JobsFile } from '../shared/types.ts';

const outDir = process.argv[2] ?? 'dist';
const read = <T>(p: string): T | null => (existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null);

const config = read<Config>('data/config.json');
const jobs = read<JobsFile>('data/jobs.json');
if (!config || !jobs) throw new Error('data/config.json and data/jobs.json are required');
const data = buildPublishedData(config, jobs, read<ChecksFile>('data/checks.json'), read<HistoryFile>('data/history.json'), new Date().toISOString());
writeFileSync(join(outDir, 'data.json'), JSON.stringify(data));
console.log(`wrote ${join(outDir, 'data.json')} (${jobs.jobs.length} jobs)`);
