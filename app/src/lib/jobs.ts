// Filtering, sorting and summarising jobs. Pure functions so they can be unit-tested.
import type { ChecksFile, Job, Status } from '../../../shared/types.ts';
import { daysToClose } from './dates.ts';

export type SortKey = 'title' | 'company' | 'salary' | 'closingDate' | 'status' | 'lastChecked';
export type SortDir = 'asc' | 'desc';
export type Checks = ChecksFile['checks'];

export interface JobFilters {
  statuses: Status[]; // empty = all
  minSalary: number | null;
  hideNoSalary: boolean;
  closingWithin: number | null; // days; null = any
  hidePastClosing: boolean;
  search: string;
}

export const EMPTY_FILTERS: JobFilters = {
  statuses: [],
  minSalary: null,
  hideNoSalary: false,
  closingWithin: null,
  hidePastClosing: false,
  search: '',
};

export const APPLIED_OR_LATER: readonly Status[] = ['Applied', 'Interview', 'Offer'];
const DONE: readonly Status[] = ['Rejected', 'Closed'];

export function hasSalary(job: Job): boolean {
  return (job.salaryMin ?? 0) > 0 || (job.salaryMax ?? 0) > 0;
}

export function filterJobs(jobs: Job[], f: JobFilters, today: string): Job[] {
  const q = f.search.trim().toLowerCase();
  return jobs.filter((job) => {
    if (f.statuses.length && !f.statuses.includes(job.status)) return false;
    if (!hasSalary(job)) {
      if (f.hideNoSalary) return false;
    } else if (f.minSalary !== null && f.minSalary > 0) {
      if (Math.max(job.salaryMin ?? 0, job.salaryMax ?? 0) < f.minSalary) return false;
    }
    const d = daysToClose(job.closingDate, today);
    if (f.hidePastClosing && d !== null && d < 0) return false;
    if (f.closingWithin !== null && (d === null || d < 0 || d > f.closingWithin)) return false;
    if (q) {
      const hay = [job.title, job.company, job.location, job.fitNote, job.notes, job.experience]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const STATUS_ORDER: Record<Status, number> = {
  'New – review': 0,
  'To apply': 1,
  Applied: 2,
  Interview: 3,
  Offer: 4,
  Rejected: 5,
  Closed: 6,
};

/** Sort a copy. Missing values (no salary, no closing date, never checked) always sort last. */
export function sortJobs(jobs: Job[], key: SortKey, dir: SortDir, checks: Checks = {}): Job[] {
  const val = (j: Job): string | number | null => {
    switch (key) {
      case 'title':
        return j.title.toLowerCase();
      case 'company':
        return j.company.toLowerCase();
      case 'salary':
        return hasSalary(j) ? Math.max(j.salaryMin ?? 0, j.salaryMax ?? 0) : null;
      case 'closingDate':
        return j.closingDate || null;
      case 'status':
        return STATUS_ORDER[j.status] ?? 99;
      case 'lastChecked':
        return checks[j.id]?.lastChecked ?? null;
    }
  };
  const sign = dir === 'asc' ? 1 : -1;
  return [...jobs].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va === null && vb === null) return a.title.localeCompare(b.title);
    if (va === null) return 1;
    if (vb === null) return -1;
    const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
    return c === 0 ? a.title.localeCompare(b.title) : c * sign;
  });
}

export function isClosingSoon(job: Job, today: string, days = 7): boolean {
  const d = daysToClose(job.closingDate, today);
  return d !== null && d >= 0 && d <= days && !DONE.includes(job.status);
}

export interface Summary {
  total: number;
  applied: number;
  interviews: number;
  offers: number;
  closingSoon: number;
  offline: number;
}

export function summarize(jobs: Job[], checks: Checks, today: string): Summary {
  return {
    total: jobs.length,
    applied: jobs.filter((j) => APPLIED_OR_LATER.includes(j.status)).length,
    interviews: jobs.filter((j) => j.status === 'Interview').length,
    offers: jobs.filter((j) => j.status === 'Offer').length,
    closingSoon: jobs.filter((j) => isClosingSoon(j, today)).length,
    offline: jobs.filter((j) => checks[j.id]?.listingStatus === 'closed').length,
  };
}
