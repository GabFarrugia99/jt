// Board scan: finds new listings on the boards in config.boards and turns them into "New – review" jobs.
// It never modifies existing jobs (merging happens in shared/merge.ts mergeScannedJobs).
import { jobId } from '../../shared/ids.ts';
import { normaliseText } from '../../shared/detect.ts';
import type { Config, Job, JobsFile } from '../../shared/types.ts';
import * as jobhound from '../boards/jobhound.ts';
import type { CatalogLink, ParsedJobPage } from '../boards/jobhound.ts';
import { hostOf, isSkippedHost, type PoliteClient } from './http.ts';

export interface BoardParser {
  parseCatalog(html: string, baseUrl: string): CatalogLink[];
  parseJobPage(html: string, url: string): ParsedJobPage;
}

export const PARSERS: Record<string, BoardParser> = { jobhound };

export const DEFAULT_SCAN_CAP = 15;

function hasKeyword(normText: string, keyword: string): boolean {
  const k = normaliseText(keyword);
  if (!k) return false;
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'u').test(normText);
}

/** Best category for a title: most keyword hits, ties broken by the longest matching keyword. null when none match. */
export function matchCategory(title: string, config: Pick<Config, 'categories'>): string | null {
  const t = normaliseText(title);
  let best: { id: string; hits: number; len: number } | null = null;
  for (const c of config.categories) {
    let hits = 0;
    let len = 0;
    for (const k of c.keywords) {
      if (hasKeyword(t, k)) {
        hits++;
        len = Math.max(len, k.length);
      }
    }
    if (hits && (!best || hits > best.hits || (hits === best.hits && len > best.len))) best = { id: c.id, hits, len };
  }
  return best?.id ?? null;
}

export function isExcluded(title: string, config: Pick<Config, 'excludeKeywords'>): boolean {
  const t = normaliseText(title);
  return config.excludeKeywords.some((k) => hasKeyword(t, k));
}

export interface ScanOutcome {
  candidates: Job[];
  linksSeen: number;
  detailFetched: number;
  errors: { board: string; host: string; reason: string }[];
}

export async function scanBoards(
  config: Config,
  existing: JobsFile,
  client: PoliteClient,
  opts: { now: string; cap?: number; log?: (m: string) => void },
): Promise<ScanOutcome> {
  const log = opts.log ?? (() => {});
  const cap = opts.cap ?? DEFAULT_SCAN_CAP;
  const known = new Set(existing.jobs.map((j) => j.id));
  const out: ScanOutcome = { candidates: [], linksSeen: 0, detailFetched: 0, errors: [] };

  for (const board of config.boards) {
    if (!board.enabled) continue;
    if (out.candidates.length >= cap) break;
    const parser = PARSERS[board.parser];
    const host = hostOf(board.url);
    if (!parser) {
      out.errors.push({ board: board.id, host, reason: `unknown-parser:${board.parser}` });
      continue;
    }
    if (isSkippedHost(board.url, config.check.skipHosts)) continue;
    try {
      const res = await client.fetch(board.url);
      if (res.error || res.status === null || res.status < 200 || res.status >= 300 || !res.body) {
        out.errors.push({ board: board.id, host, reason: res.error ? res.error.split(':')[0]! : `http-${res.status}` });
        continue;
      }
      const links = parser.parseCatalog(res.body, res.finalUrl || board.url);
      out.linksSeen += links.length;
      log(`scan ${board.id}: ${links.length} job links`);
      for (const link of links) {
        if (out.candidates.length >= cap) break;
        const id = jobId({ url: link.url });
        if (known.has(id)) continue;
        const listTitle = `${link.title} ${link.slugTitle}`;
        if (!matchCategory(listTitle, config) || isExcluded(listTitle, config)) continue;
        known.add(id); // one detail fetch per candidate per run
        const page = await client.fetch(link.url);
        out.detailFetched++;
        if (page.error || page.status === null || page.status < 200 || page.status >= 300 || !page.body) {
          out.errors.push({ board: board.id, host: hostOf(link.url), reason: page.error ? page.error.split(':')[0]! : `http-${page.status}` });
          continue;
        }
        const p = parser.parseJobPage(page.body, link.url);
        if (p.jobStatus === 'closed') continue;
        const title = p.title || link.title;
        const category = matchCategory(title, config) ?? matchCategory(listTitle, config);
        if (!category || isExcluded(title, config)) continue;
        const job: Job = {
          id,
          category,
          title,
          company: p.company || 'Unknown',
          url: link.url,
          source: `scan:${board.id}`,
          addedAt: opts.now,
          status: 'New – review',
          dateApplied: null,
          notes: '',
        };
        if (p.location) job.location = p.location;
        if (p.salaryMin !== null) job.salaryMin = p.salaryMin;
        if (p.salaryMax !== null) job.salaryMax = p.salaryMax;
        if (p.closingDate) job.closingDate = p.closingDate;
        if (p.malteseRequired) job.fitNote = 'Maltese required';
        out.candidates.push(job);
      }
    } catch (e) {
      out.errors.push({ board: board.id, host, reason: 'parser-error:' + (e instanceof Error ? e.message : String(e)).slice(0, 60) });
    }
  }
  return out;
}
