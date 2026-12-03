// Data access for the scripts, in two modes:
//  - GitHub mode (Actions: GITHUB_TOKEN + GITHUB_REPOSITORY set, no --local): reads/writes through the Contents API
//    with updateJson, so our writes merge safely with the user's concurrent commits from the dashboard.
//  - Local mode (dev, or --local): reads/writes data/*.json directly.
// Dry-run wraps either store and only logs what would be written.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GitHubContents, toJsonText } from '../../shared/github.ts';

export interface DataStore {
  readonly label: string;
  get<T>(path: string): Promise<T>;
  /** Read the freshest copy, apply `mutate`, write it back. Returns what was written (or would be). */
  update<T>(path: string, mutate: (current: T) => T, message: string): Promise<T>;
}

export class LocalStore implements DataStore {
  readonly label: string;
  constructor(private root: string) {
    this.label = `local (${root})`;
  }
  async get<T>(path: string): Promise<T> {
    return JSON.parse(readFileSync(resolve(this.root, path), 'utf8')) as T;
  }
  async update<T>(path: string, mutate: (current: T) => T): Promise<T> {
    const cur = await this.get<T>(path);
    const before = toJsonText(cur);
    const next = mutate(cur);
    const text = toJsonText(next);
    if (text !== before) writeFileSync(resolve(this.root, path), text);
    return next;
  }
}

export class GitHubStore implements DataStore {
  readonly label: string;
  constructor(private gh: GitHubContents) {
    this.label = `github (${gh.owner}/${gh.repo}@${gh.branch})`;
  }
  async get<T>(path: string): Promise<T> {
    return (await this.gh.getJson<T>(path)).data;
  }
  async update<T>(path: string, mutate: (current: T) => T, message: string): Promise<T> {
    return (await this.gh.updateJson<T>(path, mutate, message)).data;
  }
}

export class DryRunStore implements DataStore {
  readonly label: string;
  constructor(private inner: DataStore) {
    this.label = `${inner.label}, dry run`;
  }
  get<T>(path: string): Promise<T> {
    return this.inner.get<T>(path);
  }
  async update<T>(path: string, mutate: (current: T) => T, message: string): Promise<T> {
    const next = mutate(await this.inner.get<T>(path));
    console.log(`[dry-run] would write ${path}: ${message}`);
    return next;
  }
}

export interface Args {
  local: boolean;
  dryRun: boolean;
  noScan: boolean;
  limit: number | null;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = { local: false, dryRun: false, noScan: false, limit: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
    if (v === '--local') a.local = true;
    else if (v === '--dry-run') a.dryRun = true;
    else if (v === '--no-scan') a.noScan = true;
    else if (v === '--limit' || v.startsWith('--limit=')) {
      const raw = v.includes('=') ? v.split('=')[1] : argv[++i];
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) throw new Error(`--limit expects a non-negative integer, got ${raw}`);
      a.limit = n;
    } else throw new Error(`unknown argument: ${v}`);
  }
  return a;
}

/** Pick the store from env + flags. Config (data/config.json) is always read from the checkout. */
export function makeStore(args: Args, repoRoot: string, fallbackBranch: string): DataStore {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  let store: DataStore;
  if (!args.local && token && repo && repo.includes('/')) {
    const [owner, name] = repo.split('/') as [string, string];
    const branch =
      process.env.JT_BRANCH || (process.env.GITHUB_REF_TYPE === 'branch' && process.env.GITHUB_REF_NAME) || fallbackBranch;
    store = new GitHubStore(new GitHubContents({ owner, repo: name, branch, token, apiBase: process.env.GITHUB_API_URL }));
  } else {
    store = new LocalStore(repoRoot);
  }
  return args.dryRun ? new DryRunStore(store) : store;
}

export function readConfigFile<T>(repoRoot: string): T {
  return JSON.parse(readFileSync(resolve(repoRoot, 'data/config.json'), 'utf8')) as T;
}
