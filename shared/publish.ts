// Builds the published copy of the data (dist/data.json) shown read-only after the simple login.
// The owner chose to publish the job data (including status, dates applied and notes) behind a
// cosmetic login. Config is whitelisted: only the categories go out, never repo, checker or
// login settings.
import type { ChecksFile, Config, HistoryFile, JobsFile } from './types.ts';

export interface PublishedData {
  version: 1;
  generatedAt: string;
  config: { categories: Config['categories'] };
  jobs: JobsFile;
  checks: ChecksFile;
  history: HistoryFile;
}

export function buildPublishedData(
  config: Config,
  jobs: JobsFile,
  checks: ChecksFile | null,
  history: HistoryFile | null,
  now: string,
): PublishedData {
  return {
    version: 1,
    generatedAt: now,
    config: { categories: config.categories.map(({ id, label, keywords }) => ({ id, label, keywords })) },
    jobs,
    checks: checks ?? { version: 1, updatedAt: '', checks: {} },
    history: history ?? { version: 1, entries: [] },
  };
}
