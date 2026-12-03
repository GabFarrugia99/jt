// Shared driver for scripts/check-listings.ts and scripts/scan-boards.ts.
import { detectListing, type DetectResult } from '../../shared/detect.ts';
import { normaliseUrl } from '../../shared/ids.ts';
import {
  appendHistory,
  applyCheckResults,
  makeSnapshot,
  mergeScannedJobs,
  snapshotDiffers,
  type CheckResult,
} from '../../shared/merge.ts';
import type { ChecksFile, Config, HistoryEntry, HistoryFile, Job, JobsFile } from '../../shared/types.ts';
import { LazyBrowser } from './browser.ts';
import { hostOf, isSkippedHost, PoliteClient, type FetchResult } from './http.ts';
import { scanBoards, DEFAULT_SCAN_CAP } from './scan.ts';
import type { DataStore } from './store.ts';
import { addHostError, emptySummary, writeSummary, type RunSummary } from './summary.ts';

export const JOBS = 'data/jobs.json';
export const CHECKS = 'data/checks.json';
export const HISTORY = 'data/history.json';

export interface RunOptions {
  title: string;
  store: DataStore;
  config: Config;
  doScan: boolean;
  doChecks: boolean;
  limit: number | null;
  scanCap?: number;
  now?: string;
  log?: (m: string) => void;
  /** Write the markdown summary (default true). */
  summary?: boolean;
}

interface Ctx {
  config: Config;
  client: PoliteClient;
  browser: LazyBrowser;
}

/**
 * Check one job's listing. Never throws.
 * Strategy: plain fetch first. Jobs with needsJs: true go straight to Playwright.
 * If a plain fetch returns a 2xx JS shell (almost no visible text), we retry ONCE with Playwright: this is the
 * only case where a URL is requested twice in a run, and it lets JS-rendered boards such as keepmeposted
 * ("Job Not Found" / "Oops that job doesn't exist!") be detected instead of staying unknown forever.
 * If the rendered page is still a shell, the result is unknown ("js-shell").
 */
export async function checkJob(job: Job, ctx: Ctx): Promise<CheckResult> {
  const url = job.url!;
  try {
    if (isSkippedHost(url, ctx.config.check.skipHosts)) return { listingStatus: 'unknown', reason: 'skipped-host', httpStatus: null };
    const viaBrowser = async (): Promise<FetchResult> => {
      await ctx.client.wait();
      const r = await ctx.browser.fetch(url);
      ctx.client.touch();
      return r;
    };
    let res = job.needsJs ? await viaBrowser() : await ctx.client.fetch(url);
    let det: DetectResult = detectListing({ originalUrl: url, finalUrl: res.finalUrl, status: res.status, body: res.body, error: res.error }, ctx.config.closedPhrases);
    if (!job.needsJs && det.reason === 'js-shell') {
      const r2 = await viaBrowser();
      if (!r2.error || r2.status !== null) {
        res = r2;
        const d2 = detectListing({ originalUrl: url, finalUrl: r2.finalUrl, status: r2.status, body: r2.body, error: r2.error }, ctx.config.closedPhrases);
        det = d2.reason === 'js-shell' ? d2 : { ...d2, reason: d2.reason + ' (rendered)' };
      }
    }
    return { listingStatus: det.listingStatus, reason: det.reason, httpStatus: res.status };
  } catch (e) {
    return { listingStatus: 'unknown', reason: 'internal-error:' + (e instanceof Error ? e.message : String(e)).slice(0, 60), httpStatus: null };
  }
}

function brief(job: Job | undefined, id: string) {
  return { id, title: job?.title ?? id, company: job?.company ?? '' };
}

export async function run(opts: RunOptions): Promise<RunSummary> {
  const { store, config } = opts;
  const log = opts.log ?? ((m: string) => console.log(m));
  const now = opts.now ?? new Date().toISOString();
  const summary = emptySummary(opts.title, store.label);

  const jobsFile = await store.get<JobsFile>(JOBS);
  const checksFile = await store.get<ChecksFile>(CHECKS);
  const historyFile = await store.get<HistoryFile>(HISTORY);

  const client = new PoliteClient({ userAgent: config.check.userAgent, timeoutMs: config.check.timeoutMs, delayMs: config.check.delayMs });
  const browser = new LazyBrowser({ userAgent: config.check.userAgent, timeoutMs: config.check.timeoutMs });
  const ctx: Ctx = { config, client, browser };

  let candidates: Job[] = [];
  const results: Record<string, CheckResult> = {};
  try {
    if (opts.doScan) {
      const scan = await scanBoards(config, jobsFile, client, { now, cap: opts.scanCap ?? DEFAULT_SCAN_CAP, log });
      candidates = scan.candidates;
      for (const e of scan.errors) addHostError(summary, e.host, `scan:${e.reason}`);
      log(`scan: ${scan.linksSeen} links, ${scan.detailFetched} detail pages, ${candidates.length} candidates`);
    }

    if (opts.doChecks) {
      let toCheck = jobsFile.jobs.filter((j) => j.url);
      if (opts.limit !== null) toCheck = toCheck.slice(0, opts.limit);
      const byUrl = new Map<string, CheckResult>(); // one request per URL per run
      for (const job of toCheck) {
        const key = normaliseUrl(job.url!);
        const r = byUrl.get(key) ?? (await checkJob(job, ctx));
        byUrl.set(key, r);
        results[job.id] = r;
        summary.checked++;
        summary[r.listingStatus]++;
        if (r.reason === 'skipped-host') summary.skipped++;
        else if (r.listingStatus === 'unknown') addHostError(summary, hostOf(job.url!), r.reason);
        log(`check ${job.id} ${r.listingStatus.padEnd(7)} ${r.reason}${r.httpStatus ? ` (${r.httpStatus})` : ''}  ${job.url}`);
      }
    }
  } finally {
    await browser.close();
  }
  if (browser.launched) summary.notes.push(`Playwright used for ${browser.requests} page(s).`);

  // Decide whether anything worth committing changed. lastChecked-only changes do NOT count
  // (applyCheckResults().changed ignores them): otherwise the hourly job would commit every hour for nothing.
  const pre = mergeScannedJobs(jobsFile, candidates, now);
  let checksRes = applyCheckResults(checksFile, pre.file.jobs, results, now);
  const snapChanged = snapshotDiffers(historyFile, makeSnapshot(pre.file.jobs, checksRes.checks, now));
  let added = pre.added;
  let finalJobs = pre.file;

  if (!pre.added.length && !checksRes.changed && !snapChanged) {
    log('no changes: skipping all writes');
  } else {
    // Each write re-reads the freshest file and re-applies our changes inside the mutate callback, so the user's
    // concurrent edits from the dashboard (status/dateApplied/notes) are never lost and never overwritten.
    if (pre.added.length) {
      finalJobs = await store.update<JobsFile>(
        JOBS,
        (cur) => {
          const r = mergeScannedJobs(cur, candidates, now);
          added = r.added;
          return r.file;
        },
        `scan: add ${pre.added.length} job(s) from boards`,
      );
      if (added.length) summary.wrote.push(JOBS);
    } else {
      finalJobs = await store.get<JobsFile>(JOBS); // fresh user statuses for the flags
    }

    const hasResults = Object.keys(results).length > 0;
    let checksTouched = false;
    let historyEntries = 0;
    const finalChecks = await store.update<ChecksFile>(
      CHECKS,
      (cur) => {
        const r = applyCheckResults(cur, finalJobs.jobs, results, now);
        checksRes = r;
        // Rewrite (refreshing lastChecked) only when something changed in this run.
        checksTouched = r.changed || hasResults;
        return checksTouched ? r.checks : cur;
      },
      `check: listing check ${now.slice(0, 16)}Z (${checksRes.newlyClosed.length} newly closed)`,
    );
    if (checksTouched) summary.wrote.push(CHECKS);

    await store.update<HistoryFile>(
      HISTORY,
      (cur) => {
        const entries: HistoryEntry[] = added.map((j) => ({ type: 'job-added', at: now, jobId: j.id, source: j.source ?? 'scan' }));
        const snap = makeSnapshot(finalJobs.jobs, finalChecks, now);
        if (snapshotDiffers(cur, snap)) entries.push(snap);
        historyEntries = entries.length;
        return appendHistory(cur, entries);
      },
      `history: snapshot ${now.slice(0, 16)}Z`,
    );
    if (historyEntries) summary.wrote.push(HISTORY);
  }

  const jobById = new Map(finalJobs.jobs.map((j) => [j.id, j]));
  summary.newlyClosed = checksRes.newlyClosed.map((id) => ({ ...brief(jobById.get(id), id), reason: results[id]?.reason ?? '' }));
  summary.flagged = checksRes.flagged.map((id) => brief(jobById.get(id), id));
  summary.added = added.map((j) => ({ id: j.id, title: j.title, company: j.company, source: j.source ?? '' }));
  if (store.label.includes('dry run')) summary.wrote = summary.wrote.map((w) => `${w} (dry run, not written)`);
  if (opts.summary !== false) writeSummary(summary);
  return summary;
}
