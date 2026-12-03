// Pure merge helpers shared by the dashboard (app/) and the scripts. No I/O.
//
// Ownership rules (see shared/types.ts):
//  - The hourly check writes ONLY data/checks.json. It never touches status, dateApplied or notes.
//  - The board scan only ADDS jobs to data/jobs.json, never edits existing ones.
//  - The dashboard edits status/dateApplied/notes (applyUserEdit), adds jobs and edits companies.
//  - data/history.json is append-only.
// Every function returns new objects and never mutates its inputs.
import type {
  ChecksFile,
  Company,
  HistoryEntry,
  HistoryFile,
  Job,
  JobsFile,
  ListingCheck,
  ListingStatus,
  Status,
  StatusCounts,
} from './types.ts';
import { STATUSES } from './types.ts';

export interface CheckResult {
  listingStatus: ListingStatus;
  reason: string;
  httpStatus: number | null;
}

export type SnapshotEntry = Extract<HistoryEntry, { type: 'snapshot' }>;

/** Compare two checks ignoring lastChecked (and treating undefined like null). */
export function sameCheck(a: ListingCheck | undefined, b: ListingCheck | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.listingStatus === b.listingStatus &&
    (a.httpStatus ?? null) === (b.httpStatus ?? null) &&
    (a.reason ?? null) === (b.reason ?? null) &&
    (a.flag ?? null) === (b.flag ?? null) &&
    (a.closedSince ?? null) === (b.closedSince ?? null)
  );
}

function buildCheck(base: Omit<ListingCheck, 'flag' | 'closedSince'>, flag: ListingCheck['flag'], closedSince: string | null | undefined): ListingCheck {
  const c: ListingCheck = { ...base };
  if (closedSince) c.closedSince = closedSince;
  if (flag) c.flag = flag;
  return c;
}

/**
 * Merge one run's listing results into checks.json.
 *
 * - closedSince is kept when the listing was already closed (and while a closed listing is temporarily "unknown").
 * - flag 'closed-while-to-apply' is set only when the listing is closed AND job.status === 'To apply'.
 *   It is cleared when the listing is seen open again or the user moves the job off 'To apply'.
 *   An 'unknown' result keeps the previous flag (we did not learn anything new about the listing).
 *   The job's status is NEVER changed.
 * - Jobs without a result this run (no url, --limit, ...) keep their entry; only their flag is re-evaluated.
 * - Entries for jobs no longer in jobs.json are dropped.
 *
 * `changed` deliberately ignores lastChecked-only differences: the hourly job would otherwise commit every hour
 * just to bump timestamps. When something else changed, every checked entry still gets a fresh lastChecked.
 */
export function applyCheckResults(
  prev: ChecksFile,
  jobs: Job[],
  results: Record<string, CheckResult>,
  now: string,
): { checks: ChecksFile; changed: boolean; newlyClosed: string[]; flagged: string[] } {
  const out: Record<string, ListingCheck> = {};
  const newlyClosed: string[] = [];
  const flagged: string[] = [];
  let changed = false;
  const jobIds = new Set(jobs.map((j) => j.id));

  for (const job of jobs) {
    const old = prev.checks[job.id];
    const r = results[job.id];
    let next: ListingCheck | undefined;

    if (r) {
      const toApply = job.status === 'To apply';
      let closedSince: string | null = null;
      let flag: ListingCheck['flag'] = null;
      if (r.listingStatus === 'closed') {
        closedSince = (old && old.listingStatus !== 'open' && old.closedSince) || now;
        flag = toApply ? 'closed-while-to-apply' : null;
        if (old?.listingStatus !== 'closed' && closedSince === now) newlyClosed.push(job.id);
      } else if (r.listingStatus === 'unknown') {
        closedSince = old?.closedSince ?? null;
        flag = toApply ? (old?.flag ?? null) : null;
      }
      next = buildCheck({ listingStatus: r.listingStatus, lastChecked: now, httpStatus: r.httpStatus, reason: r.reason }, flag, closedSince);
    } else if (old) {
      const { flag: oldFlag, closedSince, ...rest } = old;
      const keepFlag = oldFlag && job.status === 'To apply' && old.listingStatus !== 'open' ? oldFlag : null;
      next = buildCheck(rest, keepFlag, closedSince);
    }

    if (next) {
      out[job.id] = next;
      if (next.flag) flagged.push(job.id);
      if (!sameCheck(old, next)) changed = true;
    }
  }
  for (const id of Object.keys(prev.checks)) if (!jobIds.has(id)) changed = true;

  return { checks: { version: 1, updatedAt: now, checks: out }, changed, newlyClosed, flagged };
}

/** Add scanned jobs whose id is not already present. Existing jobs are never altered; duplicates are ignored. */
export function mergeScannedJobs(file: JobsFile, candidates: Job[], now?: string): { file: JobsFile; added: Job[] } {
  const ids = new Set(file.jobs.map((j) => j.id));
  const added: Job[] = [];
  for (const c of candidates) {
    if (ids.has(c.id)) continue;
    ids.add(c.id);
    added.push(c);
  }
  if (!added.length) return { file, added };
  return { file: { ...file, updatedAt: now ?? added[0]!.addedAt, jobs: [...file.jobs, ...added] }, added };
}

export type UserEditPatch = Partial<Pick<Job, 'status' | 'dateApplied' | 'notes'>>;

/**
 * Apply the user's edit to one job. Touches ONLY status/dateApplied/notes of that job (plus file.updatedAt).
 * Safe to re-apply on a freshly fetched file after a SHA conflict: everything the bot changed meanwhile is kept.
 * `from`/`to` are the status before/after (null when the job does not exist; the file is then returned unchanged).
 * Use them to append a 'status-change' history entry when from !== to.
 */
export function applyUserEdit(
  file: JobsFile,
  jobId: string,
  patch: UserEditPatch,
  now: string = new Date().toISOString(),
): { file: JobsFile; from: Status | null; to: Status | null } {
  const idx = file.jobs.findIndex((j) => j.id === jobId);
  if (idx < 0) return { file, from: null, to: null };
  const job = file.jobs[idx]!;
  const next: Job = { ...job };
  if ('status' in patch && patch.status !== undefined) next.status = patch.status;
  if ('dateApplied' in patch) next.dateApplied = patch.dateApplied ?? null;
  if ('notes' in patch) next.notes = patch.notes ?? '';
  const jobs = file.jobs.slice();
  jobs[idx] = next;
  return { file: { ...file, updatedAt: now, jobs }, from: job.status, to: next.status };
}

/** Add a job the user typed in. Idempotent: if a job with that id already exists the file is returned unchanged. */
export function addUserJob(file: JobsFile, job: Job, now: string = new Date().toISOString()): JobsFile {
  if (file.jobs.some((j) => j.id === job.id)) return file;
  return { ...file, updatedAt: now, jobs: [...file.jobs, job] };
}

/** Add a company. Idempotent by id. */
export function addCompany(file: JobsFile, company: Company, now: string = new Date().toISOString()): JobsFile {
  if (file.companies.some((c) => c.id === company.id)) return file;
  return { ...file, updatedAt: now, companies: [...file.companies, company] };
}

/** Patch one company (never its id). Unknown id: file returned unchanged. */
export function updateCompany(
  file: JobsFile,
  id: string,
  patch: Partial<Omit<Company, 'id'>>,
  now: string = new Date().toISOString(),
): JobsFile {
  const idx = file.companies.findIndex((c) => c.id === id);
  if (idx < 0) return file;
  const companies = file.companies.slice();
  const { id: _ignored, ...rest } = patch as Partial<Company>;
  companies[idx] = { ...companies[idx]!, ...rest, id };
  return { ...file, updatedAt: now, companies };
}

/** Count jobs per user status (zero counts are omitted). */
export function countStatuses(jobs: Job[]): StatusCounts {
  const counts: StatusCounts = {};
  for (const j of jobs) counts[j.status] = (counts[j.status] ?? 0) + 1;
  return counts;
}

/**
 * Listing counts across jobs: a job with a check entry counts by its listingStatus;
 * a job with a url but no check yet counts as unknown; jobs with neither are not counted.
 */
export function listingCounts(checks: ChecksFile, jobs: Job[]): { open: number; closed: number; unknown: number } {
  const out = { open: 0, closed: 0, unknown: 0 };
  for (const j of jobs) {
    const c = checks.checks[j.id];
    if (c) out[c.listingStatus]++;
    else if (j.url) out.unknown++;
  }
  return out;
}

export function makeSnapshot(jobs: Job[], checks: ChecksFile, now: string): SnapshotEntry {
  return { type: 'snapshot', at: now, counts: countStatuses(jobs), listings: listingCounts(checks, jobs) };
}

export function latestSnapshot(history: HistoryFile): SnapshotEntry | undefined {
  for (let i = history.entries.length - 1; i >= 0; i--) {
    const e = history.entries[i]!;
    if (e.type === 'snapshot') return e;
  }
  return undefined;
}

/** True when `snap` differs from the latest snapshot in history (ignoring `at`), or there is none. */
export function snapshotDiffers(history: HistoryFile, snap: SnapshotEntry): boolean {
  const last = latestSnapshot(history);
  if (!last) return true;
  for (const s of STATUSES) if ((last.counts[s] ?? 0) !== (snap.counts[s] ?? 0)) return true;
  return (
    last.listings.open !== snap.listings.open ||
    last.listings.closed !== snap.listings.closed ||
    last.listings.unknown !== snap.listings.unknown
  );
}

/** Append-only: existing entries are never reordered or removed. */
export function appendHistory(history: HistoryFile, entries: HistoryEntry[]): HistoryFile {
  if (!entries.length) return history;
  return { version: 1, entries: [...history.entries, ...entries] };
}
