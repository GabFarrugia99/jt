// Shared data contract between the dashboard (app/), the scripts (scripts/) and the tests.
// data/jobs.json     -> JobsFile      (owned by the user + the board scan, which only ADDS jobs)
// data/checks.json   -> ChecksFile    (owned by the hourly listing check)
// data/history.json  -> HistoryFile   (append-only, written by both)
// data/config.json   -> Config

export const STATUSES = [
  'New – review',
  'To apply',
  'Applied',
  'Interview',
  'Offer',
  'Rejected',
  'Closed',
] as const;
export type Status = (typeof STATUSES)[number];

export type ListingStatus = 'open' | 'closed' | 'unknown';

export interface Job {
  /** Stable id: see shared/ids.ts (hash of normalised URL, else category+company+title). */
  id: string;
  /** Category id from config.categories[].id */
  category: string;
  title: string;
  company: string;
  location?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  /** Free text such as "Mid-senior level" or "3+ years". */
  experience?: string;
  /** ISO date (YYYY-MM-DD). daysToClose is computed in the browser, never stored. */
  closingDate?: string | null;
  url?: string | null;
  /** Where the listing came from, e.g. "jobhound.mt", "manual", "scan:keepmeposted". */
  source?: string;
  /** Things the candidate should know, e.g. "Maltese required". Set at import/scan time. */
  fitNote?: string;
  /** ISO timestamp when the job was added. */
  addedAt: string;
  /** Pages that need JavaScript to render: the checker uses Playwright for these. */
  needsJs?: boolean;

  // ---- user-owned fields: ONLY the dashboard writes these ----
  status: Status;
  dateApplied?: string | null;
  notes?: string;
}

export interface Company {
  id: string;
  name: string;
  what: string;
  url?: string | null;
  status: 'To research' | 'To approach' | 'Contacted' | 'Replied' | 'Not interested';
  notes?: string;
}

export interface JobsFile {
  version: 1;
  updatedAt: string;
  jobs: Job[];
  companies: Company[];
}

export interface ListingCheck {
  listingStatus: ListingStatus;
  /** ISO timestamp of the last check. */
  lastChecked: string;
  httpStatus?: number | null;
  /** Short machine-friendly reason, e.g. "http-410", "phrase:no longer accepting", "timeout". */
  reason?: string;
  /** Set when a listing is seen closed while the user's status is "To apply". Never changes status. */
  flag?: 'closed-while-to-apply' | null;
  /** ISO timestamp when the listing was first seen closed. */
  closedSince?: string | null;
}

export interface ChecksFile {
  version: 1;
  updatedAt: string;
  /** Keyed by job id. */
  checks: Record<string, ListingCheck>;
}

export type StatusCounts = Partial<Record<Status, number>>;

export type HistoryEntry =
  | {
      type: 'status-change';
      at: string;
      jobId: string;
      from: Status | null;
      to: Status;
    }
  | {
      type: 'snapshot';
      at: string;
      counts: StatusCounts;
      listings: { open: number; closed: number; unknown: number };
    }
  | {
      type: 'job-added';
      at: string;
      jobId: string;
      source: string;
    };

export interface HistoryFile {
  version: 1;
  entries: HistoryEntry[];
}

export interface Category {
  id: string;
  label: string;
  keywords: string[];
}

export interface Board {
  id: string;
  name: string;
  /** A listing/search page to scan. */
  url: string;
  /** Parser id implemented in scripts/boards/*.ts */
  parser: string;
  enabled: boolean;
}

export interface Config {
  version: 1;
  /** owner/repo the dashboard reads and writes through the GitHub API. */
  repo: { owner: string; name: string; branch: string };
  /** Simple login for the published read-only site (a gate, not access control). */
  login?: { username: string; passwordSha256: string };
  categories: Category[];
  /** Phrases that, when found on a listing page, mean the job is closed. Lower-case. */
  closedPhrases: string[];
  scanBoards: boolean;
  boards: Board[];
  /** Words that make a scanned listing irrelevant even if a keyword matches. */
  excludeKeywords: string[];
  check: {
    userAgent: string;
    delayMs: number;
    timeoutMs: number;
    /** Hosts never fetched (ToS / bot walls). Their listings stay "unknown". */
    skipHosts: string[];
  };
}
