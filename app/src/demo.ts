// DEV-ONLY demo mode (?demo=1). Only ever imported behind `import.meta.env.DEV`,
// so neither this module nor the JSON it pulls in reaches a production build.
import type { Backend } from './backend.ts';

export async function createDemoBackend(): Promise<Backend> {
  const [config, jobs, checks, history] = await Promise.all([
    import('../../data/config.json'),
    import('../../data/jobs.json'),
    import('../../data/checks.json'),
    import('../../data/history.json'),
  ]);
  const files = new Map<string, unknown>([
    ['data/config.json', structuredClone(config.default)],
    ['data/jobs.json', structuredClone(jobs.default)],
    ['data/checks.json', structuredClone(checks.default)],
    ['data/history.json', structuredClone(history.default)],
  ]);
  let rev = 0;
  const wait = () => new Promise((r) => setTimeout(r, 250));
  const read = <T>(path: string): T => {
    if (!files.has(path)) throw Object.assign(new Error(`Not found: ${path}`), { status: 404 });
    return structuredClone(files.get(path)) as T;
  };
  return {
    async getJson<T>(path: string) {
      await wait();
      return { data: read<T>(path), sha: `demo-${rev}` };
    },
    async updateJson<T>(path: string, mutate: (c: T) => T) {
      await wait();
      const next = mutate(read<T>(path));
      files.set(path, structuredClone(next));
      rev++;
      return { data: next, sha: `demo-${rev}` };
    },
  };
}
