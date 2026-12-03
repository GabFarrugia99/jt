// The minimal surface of shared/github.ts the app needs. Demo mode provides an
// in-memory implementation of the same shape.
export interface Backend {
  getJson<T>(path: string): Promise<{ data: T; sha: string }>;
  updateJson<T>(
    path: string,
    mutate: (current: T) => T,
    message: string,
    opts?: { retries?: number },
  ): Promise<{ data: T; sha: string }>;
}

export const PATHS = {
  config: 'data/config.json',
  jobs: 'data/jobs.json',
  checks: 'data/checks.json',
  history: 'data/history.json',
} as const;
