// App state + all reads/writes. Writes are optimistic and serialised through one queue
// so two quick edits never race each other (each one is a separate commit).
import { useEffect, useState } from 'preact/hooks';
import { GitHubContents } from '../../shared/github.ts';
import { addCompany, addUserJob, appendHistory, applyUserEdit, updateCompany } from '../../shared/merge.ts';
import type {
  ChecksFile,
  Company,
  Config,
  HistoryEntry,
  HistoryFile,
  Job,
  JobsFile,
  Status,
} from '../../shared/types.ts';
import { jobId } from '../../shared/ids.ts';
import { PATHS, type Backend } from './backend.ts';
import { todayISO } from './lib/dates.ts';
import { loadRepo, loadToken, loadViewer, saveSession, saveViewer, signOut, type RepoSettings } from './storage.ts';
import { checkLogin } from './lib/login.ts';
import type { PublishedData } from '../../shared/publish.ts';

export type Phase = 'login' | 'loading' | 'ready' | 'error';
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export type JobPatch = Partial<Pick<Job, 'status' | 'dateApplied' | 'notes'>>;

export interface LoadError {
  kind: 'auth' | 'forbidden' | 'not-found' | 'network' | 'other';
  status?: number;
  message: string;
}

export interface Toast {
  id: number;
  kind: 'error' | 'info';
  text: string;
}

export interface State {
  phase: Phase;
  /** true = signed in with the simple login: data comes from ./data.json and nothing can be edited. */
  readOnly: boolean;
  generatedAt: string | null;
  demo: boolean;
  error: LoadError | null;
  config: Config | null;
  jobs: JobsFile | null;
  checks: ChecksFile | null;
  history: HistoryFile | null;
  refreshing: boolean;
  save: SaveState;
  toasts: Toast[];
}

const EMPTY_CHECKS: ChecksFile = { version: 1, updatedAt: '', checks: {} };
const EMPTY_HISTORY: HistoryFile = { version: 1, entries: [] };

function statusOf(e: unknown): number | undefined {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : undefined;
}

/** Turn an API error into a message that never echoes the token. */
function describeError(e: unknown): LoadError {
  const status = statusOf(e);
  if (status === 401)
    return { kind: 'auth', status, message: 'GitHub rejected the token (401). It may be mistyped, expired or revoked.' };
  if (status === 403)
    return {
      kind: 'forbidden',
      status,
      message:
        'GitHub refused access (403). The token needs "Contents: Read and write" on this repository, or you hit the API rate limit.',
    };
  if (status === 404)
    return {
      kind: 'not-found',
      status,
      message:
        'Not found (404). Check the repository owner, name and branch, and that the token was granted access to this repository (GitHub answers 404 for private repos a token cannot see).',
    };
  if (status === 0 || e instanceof TypeError) return { kind: 'network', message: 'Network error: could not reach api.github.com.' };
  return { kind: 'other', status, message: e instanceof Error ? e.message : 'Unexpected error.' };
}

function shortError(e: unknown): string {
  const d = describeError(e);
  return d.status === 409 || d.status === 422 ? 'Someone else changed the file at the same time; please retry.' : d.message;
}

export function isDemoRequested(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return new URLSearchParams(location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

export class Store {
  state: State = {
    phase: 'loading',
    readOnly: false,
    generatedAt: null,
    demo: false,
    error: null,
    config: null,
    jobs: null,
    checks: null,
    history: null,
    refreshing: false,
    save: 'idle',
    toasts: [],
  };
  private listeners = new Set<() => void>();
  private backend: Backend | null = null;
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private failedInBatch = false;
  private toastSeq = 0;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  toast(kind: Toast['kind'], text: string): void {
    const id = ++this.toastSeq;
    this.set({ toasts: [...this.state.toasts, { id, kind, text }] });
    setTimeout(() => this.dismissToast(id), kind === 'error' ? 9000 : 4000);
  }

  dismissToast(id: number): void {
    if (this.state.toasts.some((t) => t.id === id)) this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  /** (Re)create the backend from the stored token/repo and load everything. */
  async connect(): Promise<void> {
    if (import.meta.env.DEV && isDemoRequested()) {
      const { createDemoBackend } = await import('./demo.ts');
      this.backend = await createDemoBackend();
      this.set({ demo: true });
      return this.load();
    }
    const token = loadToken();
    if (token) {
      const repo = loadRepo();
      this.backend = new GitHubContents({ owner: repo.owner, repo: repo.name, branch: repo.branch, token });
      this.set({ readOnly: false });
      return this.load();
    }
    this.backend = null;
    if (loadViewer()) return this.loadPublished();
    this.set({ phase: 'login', readOnly: false, error: null, config: null, jobs: null, checks: null, history: null });
  }

  // ---------------------------------------------------------------- sign-in

  /**
   * Simple login (a gate, not access control: data.json is public). Returns null on
   * success, else a message safe to show. Failures are slowed down a little.
   */
  async login(username: string, password: string, keep: boolean): Promise<string | null> {
    if (!(await checkLogin(username, password))) {
      await new Promise((r) => setTimeout(r, 700));
      return 'Wrong username or password';
    }
    saveViewer(keep);
    await this.connect();
    return null;
  }

  /** Load the published read-only copy of the data. */
  async loadPublished(): Promise<void> {
    const first = !this.state.jobs;
    this.set(first ? { phase: 'loading', error: null, readOnly: true } : { refreshing: true });
    try {
      const res = await fetch('./data.json', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const d = (await res.json()) as PublishedData;
      this.set({
        phase: 'ready',
        readOnly: true,
        error: null,
        generatedAt: d.generatedAt,
        config: { categories: d.config.categories } as Config,
        jobs: d.jobs,
        checks: d.checks ?? EMPTY_CHECKS,
        history: d.history ?? EMPTY_HISTORY,
        refreshing: false,
      });
    } catch {
      const error: LoadError = { kind: 'other', message: "The job list couldn't be loaded. Please try again in a minute." };
      if (first) this.set({ phase: 'error', error, refreshing: false });
      else {
        this.set({ refreshing: false });
        this.toast('error', error.message);
      }
    }
  }

  /** Re-fetch from wherever this session reads (GitHub API or data.json). */
  refresh(): Promise<void> {
    return this.state.readOnly ? this.loadPublished() : this.load();
  }

  /** Owner: sign in with their own GitHub token to edit the live data. */
  useToken(token: string, repo: RepoSettings, keep: boolean): Promise<void> {
    saveSession(token, repo, keep);
    return this.connect();
  }

  async signOut(): Promise<void> {
    await this.queue; // let pending saves finish with the old token
    signOut();
    this.backend = null;
    this.set({ phase: 'login', readOnly: false, error: null, config: null, jobs: null, checks: null, history: null, save: 'idle' });
  }

  async load(): Promise<void> {
    const gh = this.backend;
    if (!gh) return;
    const first = !this.state.jobs;
    this.set(first ? { phase: 'loading', error: null } : { refreshing: true });
    // Let queued saves land first so a refresh never resurrects stale values.
    await this.queue;
    const optional = <T>(p: Promise<{ data: T }>, fallback: T) =>
      p.then((r) => r.data).catch((e) => (statusOf(e) === 404 ? fallback : Promise.reject(e)));
    try {
      const [config, jobs, checks, history] = await Promise.all([
        gh.getJson<Config>(PATHS.config).then((r) => r.data),
        gh.getJson<JobsFile>(PATHS.jobs).then((r) => r.data),
        optional(gh.getJson<ChecksFile>(PATHS.checks), EMPTY_CHECKS),
        optional(gh.getJson<HistoryFile>(PATHS.history), EMPTY_HISTORY),
      ]);
      this.set({ phase: 'ready', error: null, config, jobs, checks, history, refreshing: false });
    } catch (e) {
      if (first) this.set({ phase: 'error', error: describeError(e), refreshing: false });
      else {
        this.set({ refreshing: false });
        this.toast('error', `Refresh failed: ${shortError(e)}`);
      }
    }
  }

  // ---------------------------------------------------------------- writes

  private enqueue(op: (gh: Backend) => Promise<void>, onError: (e: unknown) => void): Promise<boolean> {
    const gh = this.backend;
    if (!gh) return Promise.resolve(false);
    this.pending++;
    this.set({ save: 'saving' });
    let ok = true;
    const run = this.queue.then(async () => {
      try {
        await op(gh);
      } catch (e) {
        ok = false;
        this.failedInBatch = true;
        onError(e);
      } finally {
        this.pending--;
        if (this.pending === 0) {
          this.set({ save: this.failedInBatch ? 'error' : 'saved' });
          this.failedInBatch = false;
        }
      }
    });
    this.queue = run;
    return run.then(() => ok);
  }

  /** Adopt the server's copy only when nothing else is queued (keeps later optimistic edits visible). */
  private adoptJobs(data: JobsFile): void {
    if (this.pending <= 1) this.set({ jobs: data });
  }

  private patchLocalJob(id: string, patch: JobPatch): void {
    const jobs = this.state.jobs;
    if (!jobs) return;
    this.set({ jobs: { ...jobs, jobs: jobs.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) } });
  }

  private async appendHistoryEntries(gh: Backend, entries: HistoryEntry[], message: string): Promise<void> {
    try {
      const res = await gh.updateJson<HistoryFile>(PATHS.history, (h) => appendHistory(h ?? EMPTY_HISTORY, entries), message);
      this.set({ history: res.data });
    } catch (e) {
      // The main change is saved; only the log entry failed. Don't roll back.
      this.toast('error', `Saved, but the history entry failed: ${shortError(e)}`);
    }
  }

  editJob(id: string, patch: JobPatch): Promise<boolean> {
    const jobs = this.state.jobs;
    const job = jobs?.jobs.find((j) => j.id === id);
    if (!jobs || !job) return Promise.resolve(false);
    const today = todayISO();
    const withAutoDate = (p: JobPatch, current: Job | undefined): JobPatch =>
      p.status === 'Applied' && p.dateApplied === undefined && !current?.dateApplied ? { ...p, dateApplied: today } : p;

    const effective = withAutoDate(patch, job);
    const prev: JobPatch = {};
    for (const k of Object.keys(effective) as (keyof JobPatch)[]) (prev as Record<string, unknown>)[k] = job[k] ?? null;
    this.patchLocalJob(id, effective);

    const what = patch.status !== undefined ? 'status' : patch.notes !== undefined ? 'notes' : 'date applied';
    const message =
      patch.status !== undefined ? `Update status: ${job.title} → ${patch.status}` : `Update ${what}: ${job.title}`;

    return this.enqueue(
      async (gh) => {
        let from: Status | null = null;
        let to: Status | null = null;
        const res = await gh.updateJson<JobsFile>(
          PATHS.jobs,
          (cur) => {
            const r = applyUserEdit(cur, id, withAutoDate(patch, cur.jobs.find((j) => j.id === id)));
            from = r.from;
            to = r.to;
            return r.file;
          },
          message,
        );
        this.adoptJobs(res.data);
        if (patch.status !== undefined && to !== null && from !== to) {
          const entry: HistoryEntry = { type: 'status-change', at: new Date().toISOString(), jobId: id, from, to };
          await this.appendHistoryEntries(gh, [entry], `History: ${job.title} ${from ?? '–'} → ${to}`);
        }
      },
      (e) => {
        this.patchLocalJob(id, prev);
        this.toast('error', `Could not save ${what} for “${job.title}”: ${shortError(e)}`);
      },
    );
  }

  /** Returns an error message, or null on success. Not optimistic: the form waits for the save. */
  async addJob(input: Omit<Job, 'id' | 'status' | 'addedAt'>): Promise<string | null> {
    const jobs = this.state.jobs;
    if (!jobs) return 'Data is not loaded yet.';
    const id = jobId({ url: input.url, category: input.category, company: input.company, title: input.title });
    const dupMsg = (j: Job) => `That job is already on the list: “${j.title}” at ${j.company}.`;
    const existing = jobs.jobs.find((j) => j.id === id);
    if (existing) return dupMsg(existing);
    const job: Job = { ...input, id, status: 'To apply', addedAt: new Date().toISOString(), dateApplied: null, source: 'manual' };
    let error: string | null = null;
    await this.enqueue(
      async (gh) => {
        const res = await gh.updateJson<JobsFile>(
          PATHS.jobs,
          (cur) => {
            const dup = cur.jobs.find((j) => j.id === id);
            if (dup) throw Object.assign(new Error(dupMsg(dup)), { duplicate: true });
            return addUserJob(cur, job);
          },
          `Add job: ${job.title} (${job.company})`,
        );
        this.adoptJobs(res.data);
        await this.appendHistoryEntries(
          gh,
          [{ type: 'job-added', at: job.addedAt, jobId: id, source: 'manual' }],
          `History: added ${job.title}`,
        );
      },
      (e) => {
        error = (e as { duplicate?: boolean }).duplicate ? (e as Error).message : `Could not add the job: ${shortError(e)}`;
      },
    );
    return error;
  }

  editCompany(id: string, patch: Partial<Company>): Promise<boolean> {
    const jobs = this.state.jobs;
    const company = jobs?.companies.find((c) => c.id === id);
    if (!jobs || !company) return Promise.resolve(false);
    const prev: Partial<Company> = {};
    for (const k of Object.keys(patch) as (keyof Company)[]) (prev as Record<string, unknown>)[k] = company[k];
    const patchLocal = (p: Partial<Company>) => {
      const cur = this.state.jobs;
      if (cur) this.set({ jobs: { ...cur, companies: cur.companies.map((c) => (c.id === id ? { ...c, ...p } : c)) } });
    };
    patchLocal(patch);
    const what = patch.status !== undefined ? `status → ${patch.status}` : 'notes';
    return this.enqueue(
      async (gh) => {
        const res = await gh.updateJson<JobsFile>(PATHS.jobs, (cur) => updateCompany(cur, id, patch), `Update company ${what}: ${company.name}`);
        this.adoptJobs(res.data);
      },
      (e) => {
        patchLocal(prev);
        this.toast('error', `Could not save ${company.name}: ${shortError(e)}`);
      },
    );
  }

  async addCompany(company: Company): Promise<string | null> {
    const jobs = this.state.jobs;
    if (!jobs) return 'Data is not loaded yet.';
    if (jobs.companies.some((c) => c.id === company.id)) return `${company.name} is already on the list.`;
    let error: string | null = null;
    await this.enqueue(
      async (gh) => {
        const res = await gh.updateJson<JobsFile>(
          PATHS.jobs,
          (cur) => {
            if (cur.companies.some((c) => c.id === company.id))
              throw Object.assign(new Error(`${company.name} is already on the list.`), { duplicate: true });
            return addCompany(cur, company);
          },
          `Add company: ${company.name}`,
        );
        this.adoptJobs(res.data);
      },
      (e) => {
        error = (e as { duplicate?: boolean }).duplicate ? (e as Error).message : `Could not add the company: ${shortError(e)}`;
      },
    );
    return error;
  }
}

export const store = new Store();

export function useStore(): State {
  const [state, setState] = useState(store.state);
  useEffect(() => {
    setState(store.state);
    return store.subscribe(() => setState(store.state));
  }, []);
  return state;
}
