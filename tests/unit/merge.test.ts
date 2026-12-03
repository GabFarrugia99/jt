import { describe, expect, it } from 'vitest';
import {
  addUserJob,
  appendHistory,
  applyCheckResults,
  applyUserEdit,
  countStatuses,
  listingCounts,
  makeSnapshot,
  mergeScannedJobs,
  snapshotDiffers,
  updateCompany,
} from '../../shared/merge.ts';
import type { ChecksFile, HistoryFile, Job, JobsFile } from '../../shared/types.ts';

const T0 = '2026-12-03T10:00:00.000Z';
const T1 = '2026-12-03T11:00:00.000Z';
const T2 = '2026-12-03T12:00:00.000Z';

const job = (id: string, over: Partial<Job> = {}): Job => ({
  id,
  category: 'pa',
  title: `Job ${id}`,
  company: 'Acme',
  url: `https://example.com/jobs/${id}`,
  addedAt: T0,
  status: 'To apply',
  dateApplied: null,
  notes: '',
  ...over,
});
const jobsFile = (jobs: Job[]): JobsFile => ({ version: 1, updatedAt: T0, jobs, companies: [{ id: 'c1', name: 'Acme', what: 'x', status: 'To research' }] });
const emptyChecks: ChecksFile = { version: 1, updatedAt: T0, checks: {} };
const open = { listingStatus: 'open' as const, reason: 'ok', httpStatus: 200 };
const closed = { listingStatus: 'closed' as const, reason: 'http-410', httpStatus: 410 };
const unknown = { listingStatus: 'unknown' as const, reason: 'timeout', httpStatus: null };

describe('applyCheckResults: the hourly job vs the user', () => {
  it('never changes status, dateApplied or notes (does not even touch jobs)', () => {
    const jobs = [job('a', { status: 'Applied', dateApplied: '2026-12-01', notes: 'called them' }), job('b')];
    const frozen = JSON.stringify(jobs);
    applyCheckResults(emptyChecks, jobs, { a: closed, b: closed }, T1);
    expect(JSON.stringify(jobs)).toBe(frozen);
  });

  it("flags 'closed-while-to-apply' without changing status", () => {
    const jobs = [job('a'), job('b', { status: 'Applied' })];
    const r = applyCheckResults(emptyChecks, jobs, { a: closed, b: closed }, T1);
    expect(r.checks.checks.a).toMatchObject({ listingStatus: 'closed', flag: 'closed-while-to-apply', closedSince: T1, httpStatus: 410, reason: 'http-410' });
    expect(r.checks.checks.b!.flag).toBeUndefined();
    expect(jobs[0]!.status).toBe('To apply');
    expect(r.newlyClosed.sort()).toEqual(['a', 'b']);
    expect(r.flagged).toEqual(['a']);
    expect(r.changed).toBe(true);
  });

  it('keeps closedSince when already closed, and is not newly closed again', () => {
    const jobs = [job('a')];
    const r1 = applyCheckResults(emptyChecks, jobs, { a: closed }, T1);
    const r2 = applyCheckResults(r1.checks, jobs, { a: closed }, T2);
    expect(r2.checks.checks.a!.closedSince).toBe(T1);
    expect(r2.checks.checks.a!.lastChecked).toBe(T2);
    expect(r2.newlyClosed).toEqual([]);
    expect(r2.changed).toBe(false);
    // a transient unknown in between keeps closedSince and the flag
    const r3 = applyCheckResults(r2.checks, jobs, { a: unknown }, T2);
    expect(r3.checks.checks.a).toMatchObject({ listingStatus: 'unknown', closedSince: T1, flag: 'closed-while-to-apply' });
    const r4 = applyCheckResults(r3.checks, jobs, { a: closed }, T2);
    expect(r4.checks.checks.a!.closedSince).toBe(T1);
    expect(r4.newlyClosed).toEqual([]);
  });

  it('clears the flag after the user moves the job to Applied (even without a new result)', () => {
    const r1 = applyCheckResults(emptyChecks, [job('a')], { a: closed }, T1);
    expect(r1.checks.checks.a!.flag).toBe('closed-while-to-apply');
    const moved = [job('a', { status: 'Applied' })];
    const r2 = applyCheckResults(r1.checks, moved, { a: closed }, T2);
    expect(r2.checks.checks.a!.flag).toBeUndefined();
    expect(r2.changed).toBe(true);
    const r3 = applyCheckResults(r1.checks, moved, {}, T2);
    expect(r3.checks.checks.a!.flag).toBeUndefined();
  });

  it('clears the flag and closedSince when the listing reopens', () => {
    const r1 = applyCheckResults(emptyChecks, [job('a')], { a: closed }, T1);
    const r2 = applyCheckResults(r1.checks, [job('a')], { a: open }, T2);
    expect(r2.checks.checks.a).toEqual({ listingStatus: 'open', lastChecked: T2, httpStatus: 200, reason: 'ok' });
  });

  it('changed=false when only lastChecked differs', () => {
    const prev: ChecksFile = { version: 1, updatedAt: T0, checks: { a: { listingStatus: 'open', lastChecked: T0, httpStatus: 200, reason: 'ok' } } };
    const r = applyCheckResults(prev, [job('a')], { a: open }, T1);
    expect(r.changed).toBe(false);
    expect(r.checks.checks.a!.lastChecked).toBe(T1);
  });

  it('drops entries for jobs that are gone and keeps unchecked ones', () => {
    const prev: ChecksFile = {
      version: 1,
      updatedAt: T0,
      checks: { gone: { listingStatus: 'open', lastChecked: T0 }, b: { listingStatus: 'open', lastChecked: T0, httpStatus: 200, reason: 'ok' } },
    };
    const r = applyCheckResults(prev, [job('b')], {}, T1);
    expect(Object.keys(r.checks.checks)).toEqual(['b']);
    expect(r.checks.checks.b!.lastChecked).toBe(T0);
    expect(r.changed).toBe(true);
  });
});

describe('applyUserEdit', () => {
  it('touches only status/dateApplied/notes of one job', () => {
    const f = jobsFile([job('a'), job('b')]);
    const r = applyUserEdit(f, 'a', { status: 'Applied', dateApplied: '2026-12-03', notes: 'sent CV' }, T1);
    expect(r.from).toBe('To apply');
    expect(r.to).toBe('Applied');
    expect(r.file.jobs[0]).toEqual({ ...f.jobs[0], status: 'Applied', dateApplied: '2026-12-03', notes: 'sent CV' });
    expect(r.file.jobs[1]).toBe(f.jobs[1]);
    expect(f.jobs[0]!.status).toBe('To apply'); // input not mutated
  });

  it('re-applied on a file the bot changed meanwhile keeps the bot changes (SHA conflict)', () => {
    const base = jobsFile([job('a')]);
    const scanned = job('n', { status: 'New – review', source: 'scan:jobhound-admin' });
    const botVersion = mergeScannedJobs(base, [scanned], T1).file;
    const r = applyUserEdit(botVersion, 'a', { notes: 'follow up Monday' }, T2);
    expect(r.file.jobs.map((j) => j.id)).toEqual(['a', 'n']);
    expect(r.file.jobs[1]).toEqual(scanned);
    expect(r.file.jobs[0]!.notes).toBe('follow up Monday');
    expect(r.from).toBe('To apply');
    expect(r.to).toBe('To apply');
  });

  it('unknown job: unchanged, from/to null', () => {
    const f = jobsFile([job('a')]);
    expect(applyUserEdit(f, 'zz', { status: 'Offer' })).toEqual({ file: f, from: null, to: null });
  });
});

describe('mergeScannedJobs / addUserJob / updateCompany', () => {
  it('never duplicates or alters existing jobs', () => {
    const f = jobsFile([job('a', { status: 'Interview', notes: 'mine' })]);
    const r = mergeScannedJobs(f, [job('a', { status: 'New – review', title: 'Changed' }), job('n'), job('n')], T1);
    expect(r.added.map((j) => j.id)).toEqual(['n']);
    expect(r.file.jobs).toHaveLength(2);
    expect(r.file.jobs[0]).toBe(f.jobs[0]);
    expect(mergeScannedJobs(r.file, [job('a'), job('n')]).added).toEqual([]);
  });
  it('addUserJob is idempotent; updateCompany patches one company', () => {
    const f = jobsFile([job('a')]);
    const g = addUserJob(f, job('m'), T1);
    expect(g.jobs).toHaveLength(2);
    expect(addUserJob(g, job('m'), T2)).toBe(g);
    const h = updateCompany(g, 'c1', { status: 'Contacted', notes: 'emailed' }, T1);
    expect(h.companies[0]).toMatchObject({ id: 'c1', name: 'Acme', status: 'Contacted', notes: 'emailed' });
    expect(updateCompany(g, 'nope', { notes: 'x' })).toBe(g);
  });
});

describe('snapshots and history', () => {
  const jobs = [job('a'), job('b', { status: 'Applied' }), job('c', { url: null })];
  const checks: ChecksFile = { version: 1, updatedAt: T0, checks: { a: { listingStatus: 'closed', lastChecked: T0 } } };
  it('counts', () => {
    expect(countStatuses(jobs)).toEqual({ 'To apply': 2, Applied: 1 });
    expect(listingCounts(checks, jobs)).toEqual({ open: 0, closed: 1, unknown: 1 });
  });
  it('snapshotDiffers compares with the latest snapshot ignoring `at`', () => {
    const snap = makeSnapshot(jobs, checks, T1);
    const empty: HistoryFile = { version: 1, entries: [] };
    expect(snapshotDiffers(empty, snap)).toBe(true);
    const h = appendHistory(empty, [{ ...snap, at: T0 }, { type: 'job-added', at: T0, jobId: 'a', source: 'seed' }]);
    expect(snapshotDiffers(h, snap)).toBe(false);
    expect(snapshotDiffers(h, makeSnapshot([...jobs, job('d')], checks, T2))).toBe(true);
    // zero counts and missing keys are equivalent
    expect(snapshotDiffers(h, { ...snap, counts: { ...snap.counts, Offer: 0 } })).toBe(false);
  });
  it('appendHistory is append-only', () => {
    const h: HistoryFile = { version: 1, entries: [{ type: 'job-added', at: T0, jobId: 'a', source: 'seed' }] };
    const h2 = appendHistory(h, [{ type: 'status-change', at: T1, jobId: 'a', from: 'To apply', to: 'Applied' }]);
    expect(h2.entries[0]).toBe(h.entries[0]);
    expect(h2.entries).toHaveLength(2);
    expect(h.entries).toHaveLength(1);
    expect(appendHistory(h, [])).toBe(h);
  });
});
