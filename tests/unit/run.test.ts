import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHECKS, HISTORY, JOBS, run } from '../../scripts/lib/run.ts';
import type { DataStore } from '../../scripts/lib/store.ts';
import { jobId } from '../../shared/ids.ts';
import type { ChecksFile, Config, HistoryFile, Job, JobsFile } from '../../shared/types.ts';
import baseConfig from '../../data/config.json' with { type: 'json' };

const T0 = '2026-12-03T10:00:00.000Z';
const T1 = '2026-12-03T11:00:00.000Z';
const config: Config = {
  ...(baseConfig as Config),
  scanBoards: false,
  check: { ...baseConfig.check, delayMs: 0, timeoutMs: 2000 },
  boards: [{ id: 'jh', name: 'JH', url: 'https://jobhound.mt/jobs/catalog/admin', parser: 'jobhound', enabled: true }],
};
const filler = '<p>' + 'A busy office in Malta needs an organised person. '.repeat(8) + '</p>';

/** In-memory store; `beforeWrite` simulates the user committing from the dashboard between our read and write. */
class MemStore implements DataStore {
  label = 'memory';
  writes: string[] = [];
  constructor(public files: Record<string, unknown>, public beforeWrite?: (path: string, files: Record<string, unknown>) => void) {}
  async get<T>(p: string) {
    return structuredClone(this.files[p]) as T;
  }
  async update<T>(p: string, mutate: (c: T) => T) {
    this.beforeWrite?.(p, this.files);
    const before = JSON.stringify(this.files[p]);
    const next = mutate(structuredClone(this.files[p]) as T);
    if (JSON.stringify(next) !== before) {
      this.files[p] = next;
      this.writes.push(p);
    }
    return next;
  }
}

const job = (id: string, url: string, over: Partial<Job> = {}): Job => ({ id, category: 'pa', title: id, company: 'Acme', url, addedAt: T0, status: 'To apply', dateApplied: null, notes: '', ...over });

function setup(pages: Record<string, { status: number; body: string } | 'throw'>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const p = pages[url];
      if (!p || p === 'throw') throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
      return Object.assign(new Response(p.body, { status: p.status }), {}) as Response;
    }),
  );
  const jobs = [
    job('a', 'https://jobs.grsrecruitment.com/job/a-1.aspx'),
    job('b', 'https://jobhound.mt/jobs/b-2', { status: 'Applied', dateApplied: '2026-12-01', notes: 'mine' }),
    job('c', 'https://down.example.com/jobs/c-3'),
    job('d', 'https://www.linkedin.com/jobs/view/4'),
  ];
  const checks: ChecksFile = {
    version: 1,
    updatedAt: T0,
    checks: Object.fromEntries(jobs.map((j) => [j.id, { listingStatus: 'open', lastChecked: T0, httpStatus: 200, reason: 'ok' }])),
  };
  const history: HistoryFile = { version: 1, entries: [] };
  const jobsFile: JobsFile = { version: 1, updatedAt: T0, jobs, companies: [] };
  return { [JOBS]: jobsFile, [CHECKS]: checks, [HISTORY]: history } as Record<string, unknown>;
}

afterEach(() => vi.unstubAllGlobals());

describe('run (check-listings driver)', () => {
  it('records results, flags, never touches user fields, merges with a concurrent user edit, and is a no-op on rerun', async () => {
    const files = setup({
      'https://jobs.grsrecruitment.com/job/a-1.aspx': { status: 410, body: `<h1>Shipping Administrator</h1>${filler}` },
      'https://jobhound.mt/jobs/b-2': { status: 200, body: `<h1>B</h1><div>Job Status:</div><div>Closed</div>${filler}` },
      'https://down.example.com/jobs/c-3': 'throw',
    });
    // While the check runs, the user edits job c's notes in the dashboard.
    const store = new MemStore(files, (p, f) => {
      if (p === JOBS || p === CHECKS) {
        const jf = f[JOBS] as JobsFile;
        jf.jobs = jf.jobs.map((j) => (j.id === 'c' ? { ...j, notes: 'edited meanwhile' } : j));
      }
    });
    const s = await run({ title: 't', store, config, doScan: false, doChecks: true, limit: null, now: T1, log: () => {}, summary: false });
    const jf = store.files[JOBS] as JobsFile;
    const cf = store.files[CHECKS] as ChecksFile;
    expect(store.writes).toEqual([CHECKS, HISTORY]); // jobs.json untouched (no new jobs)
    expect(jf.jobs.find((j) => j.id === 'a')!.status).toBe('To apply');
    expect(jf.jobs.find((j) => j.id === 'b')).toMatchObject({ status: 'Applied', dateApplied: '2026-12-01', notes: 'mine' });
    expect(jf.jobs.find((j) => j.id === 'c')!.notes).toBe('edited meanwhile');
    expect(cf.checks.a).toMatchObject({ listingStatus: 'closed', reason: 'http-410', flag: 'closed-while-to-apply', closedSince: T1 });
    expect(cf.checks.b).toMatchObject({ listingStatus: 'closed', reason: 'phrase:job status: closed' });
    expect(cf.checks.b!.flag).toBeUndefined();
    expect(cf.checks.c).toMatchObject({ listingStatus: 'unknown', reason: 'network-error' });
    expect(cf.checks.d).toMatchObject({ listingStatus: 'unknown', reason: 'skipped-host' });
    expect(s).toMatchObject({ checked: 4, closed: 2, unknown: 2, skipped: 1 });
    expect(s.errorsByHost['down.example.com']).toEqual({ 'network-error': 1 });
    expect((store.files[HISTORY] as HistoryFile).entries).toHaveLength(1);

    // Second run with identical results: only lastChecked would change, so nothing is written.
    store.writes = [];
    store.beforeWrite = undefined;
    await run({ title: 't', store, config, doScan: false, doChecks: true, limit: null, now: '2026-12-03T12:00:00.000Z', log: () => {}, summary: false });
    expect(store.writes).toEqual([]);
  });

  it('board scan adds new "New – review" jobs, never existing ones, and appends job-added entries', async () => {
    const files = setup({
      'https://jobhound.mt/jobs/catalog/admin': {
        status: 200,
        body: `<a href="/jobs/b-2">B</a><a href="/jobs/executive-assistant-to-ceo-900">Executive Assistant to CEO</a><a href="/jobs/software-developer-901">Software Developer</a><a href="/jobs/legal-secretary-902">Legal Secretary</a>`,
      },
      'https://jobhound.mt/jobs/executive-assistant-to-ceo-900': { status: 200, body: `<h1>Executive Assistant to CEO</h1><div>Mizzi Ltd</div><p>Apply by: December 20, 2026</p><p>€30,000 to €35,000 annually</p><p>Maltese is a must.</p><div>Job Status: Active</div>${filler}` },
      'https://jobhound.mt/jobs/legal-secretary-902': { status: 200, body: `<h1>Legal Secretary</h1><div>Job Status: Closed</div>${filler}` },
    });
    const store = new MemStore(files);
    const s = await run({ title: 't', store, config, doScan: true, doChecks: false, limit: null, now: T1, log: () => {}, summary: false });
    const jf = store.files[JOBS] as JobsFile;
    expect(jf.jobs).toHaveLength(5);
    const added = jf.jobs[4]!;
    expect(added).toMatchObject({
      id: jobId({ url: 'https://jobhound.mt/jobs/executive-assistant-to-ceo-900' }),
      title: 'Executive Assistant to CEO',
      company: 'Mizzi Ltd',
      category: 'pa',
      status: 'New – review',
      source: 'scan:jh',
      closingDate: '2026-12-20',
      salaryMin: 30000,
      salaryMax: 35000,
      fitNote: 'Maltese required',
    });
    expect(s.added).toHaveLength(1);
    const h = (store.files[HISTORY] as HistoryFile).entries;
    expect(h[0]).toMatchObject({ type: 'job-added', jobId: added.id, source: 'scan:jh' });
    expect(h[1]).toMatchObject({ type: 'snapshot', counts: { 'To apply': 3, Applied: 1, 'New – review': 1 } });
    expect(store.writes).toEqual([JOBS, HISTORY]);
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock.mock.calls.map((c) => c[0])).not.toContain('https://jobhound.mt/jobs/software-developer-901');
  });
});
