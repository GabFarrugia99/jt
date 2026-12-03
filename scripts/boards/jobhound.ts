// Parser for jobhound.mt.
// Catalog pages (e.g. /jobs/catalog/administrative-and-clerical-jobs-in-malta) are server-rendered with
// <a href="/jobs/<slug>-<id>"> links. Job pages carry "Job Status: Active|Closed", "Apply by: Month DD, YYYY",
// salaries like "€30,000 to €35,000 annually", and usually a JSON-LD JobPosting block (used first when present).
import { decodeEntities, htmlToText, normaliseText } from '../../shared/detect.ts';

export interface CatalogLink {
  url: string;
  /** Best guess from the link text (falls back to the slug). */
  title: string;
  /** Title derived from the URL slug. */
  slugTitle: string;
}

export interface ParsedJobPage {
  title: string | null;
  company: string | null;
  location: string | null;
  closingDate: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  jobStatus: 'active' | 'closed' | null;
  malteseRequired: boolean;
}

const EXCLUDED = /^\/jobs\/(catalog|for-you|saved_jobs)(\/|$)/i;
const JOB_PATH = /^\/jobs\/([a-z0-9][a-z0-9-]*?)-(\d+)\/?$/i;
const GENERIC_TEXT = /^(apply|apply now|view|view job|more|read more|details|see more|save|saved)$/i;

export function titleFromSlug(slug: string): string {
  const words = slug
    .replace(/(-\d+)+$/, '')
    .split('-')
    .filter(Boolean);
  return words
    .map((w, i) => {
      if (/^(and)$/.test(w)) return '&';
      if (i > 0 && /^(a|an|the|of|to|for|in|at|on|with|or)$/.test(w)) return w;
      if (/^(pa|kyc|aml|hr|it|ceo|coo|cfo|csp|mlro)$/.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

export function parseCatalog(html: string, baseUrl: string): CatalogLink[] {
  const base = new URL(baseUrl);
  const byUrl = new Map<string, { slugTitle: string; texts: string[] }>();
  const re = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
  for (const m of html.matchAll(re)) {
    const href = decodeEntities((m[1] ?? m[2] ?? '').trim());
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
    if (EXCLUDED.test(u.pathname)) continue;
    const pm = JOB_PATH.exec(u.pathname);
    if (!pm) continue;
    const url = `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
    const entry = byUrl.get(url) ?? { slugTitle: titleFromSlug(pm[1]!), texts: [] };
    const text = htmlToText(m[3] ?? '').replace(/\n+/g, ' ').trim();
    if (text.length >= 3 && text.length <= 120 && !GENERIC_TEXT.test(text)) entry.texts.push(text);
    byUrl.set(url, entry);
  }
  return [...byUrl.entries()].map(([url, e]) => {
    // Shortest meaningful link text: a card-wide anchor would include company/location too.
    const best = e.texts.sort((a, b) => a.length - b.length)[0];
    return { url, title: best ?? e.slugTitle, slugTitle: e.slugTitle };
  });
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** "December 17, 2026" / "17 December 2026" / "2026-12-17" -> "2026-12-17". */
export function parseHumanDate(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  let y: number, mo: number | undefined, d: number;
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(t);
  if (m) {
    mo = MONTHS[m[1]!.toLowerCase().slice(0, 3)];
    d = +m[2]!;
    y = +m[3]!;
  } else {
    m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})/i.exec(t);
    if (!m) return null;
    d = +m[1]!;
    mo = MONTHS[m[2]!.toLowerCase().slice(0, 3)];
    y = +m[3]!;
  }
  if (!mo || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function money(raw: string, k?: string): number | null {
  const n = Number(raw.replace(/[,\s]/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(k ? n * 1000 : n);
}

/** "€30,000 to €35,000 annually", "€28,000 annually", "€25k - €30k per annum". Hourly/monthly amounts are ignored. */
export function parseSalary(text: string): { min: number | null; max: number | null } {
  const range = /€\s?(\d[\d,.]*)\s*(k)?\s*(?:to|-|–|—)\s*€?\s?(\d[\d,.]*)\s*(k)?(?:\s*(annually|per annum|per year|a year|yearly|p\.a\.|gross|per hour|hourly|an hour|per month|monthly|a month))?/i.exec(text);
  if (range) {
    if (/hour|month/i.test(range[5] ?? '')) return { min: null, max: null };
    const min = money(range[1]!, range[2]);
    const max = money(range[3]!, range[4] ?? range[2]);
    if (min !== null && max !== null && min >= 1000) return { min, max };
  }
  const single = /€\s?(\d[\d,.]*)\s*(k)?\s*(annually|per annum|per year|a year|yearly)/i.exec(text);
  if (single) {
    const v = money(single[1]!, single[2]);
    if (v !== null && v >= 1000) return { min: v, max: v };
  }
  return { min: null, max: null };
}

const MALTESE_REQUIRED = [
  /\bmaltese\b[^.!?\n]{0,40}?\b(is|are)?\s*(required|a must|essential|mandatory|compulsory)\b/i,
  /\b(must|required to|need to|essential to)\s+(be able to\s+)?(speak|read|write|communicate in)\b[^.!?\n]{0,25}\bmaltese\b/i,
  /\b(fluency|fluent|proficiency|proficient)\s+(in\s+)?(both\s+)?maltese\b[^.!?\n]{0,40}\b(required|a must|essential|mandatory)\b/i,
  /\bmaltese[- ]speaking\b[^.!?\n]{0,20}\b(only|required|essential)\b/i,
];

export function mentionsMalteseRequired(text: string): boolean {
  const lines = text.split(/(?<=[.!?])\s+|\n/);
  return lines.some((l) => !/\b(not|no)\s+(required|essential|a must|mandatory)\b|\bnot necessary\b|\badvantage\b|\basset\b/i.test(l) && MALTESE_REQUIRED.some((re) => re.test(l)));
}

function jsonLdJobPosting(html: string): Record<string, any> | null {
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      const data = JSON.parse(m[1]!.trim());
      const items: any[] = Array.isArray(data) ? data : data['@graph'] ? data['@graph'] : [data];
      const jp = items.find((x) => x && (x['@type'] === 'JobPosting' || (Array.isArray(x['@type']) && x['@type'].includes('JobPosting'))));
      if (jp) return jp;
    } catch {
      /* ignore broken JSON-LD */
    }
  }
  return null;
}

function labelValue(lines: string[], labels: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const label of labels) {
      const re = new RegExp(`^${label}\\s*:\\s*(.*)$`, 'i');
      const m = re.exec(line);
      if (m) {
        const v = (m[1] ?? '').trim() || (lines[i + 1] ?? '').trim();
        if (v && v.length <= 120) return v;
      }
    }
  }
  return null;
}

const cleanTitle = (t: string) => decodeEntities(t).replace(/\s*[|–-]\s*jobhound.*$/i, '').replace(/\s+/g, ' ').trim();

export function parseJobPage(html: string, _url: string): ParsedJobPage {
  const text = htmlToText(html);
  const lines = text.split('\n');
  const norm = normaliseText(text);
  const ld = jsonLdJobPosting(html);

  let title: string | null = null;
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) title = htmlToText(h1[1]!).replace(/\n+/g, ' ').trim() || null;
  if (!title && ld?.title) title = cleanTitle(String(ld.title));
  if (!title) {
    const og = /<meta\b[^>]*property\s*=\s*["']og:title["'][^>]*content\s*=\s*["']([^"']*)["']/i.exec(html);
    const tt = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    title = og?.[1] ? cleanTitle(og[1]) : tt?.[1] ? cleanTitle(tt[1]) : null;
  }

  let company: string | null = ld?.hiringOrganization?.name ? String(ld.hiringOrganization.name).trim() : null;
  company ??= labelValue(lines, ['company', 'employer', 'hiring company', 'organisation', 'organization']);
  if (!company) {
    const m = /\b(?:posted by|offered by|recruiter)\s*:?\s*([^\n]{2,80})/i.exec(text);
    if (m) company = m[1]!.trim();
  }
  if (!company && title) {
    // Commonly the line right after the title is the company name.
    const idx = lines.findIndex((l) => l === title);
    const next = idx >= 0 ? lines[idx + 1] : undefined;
    if (next && next.length <= 80 && !next.includes(':') && !/€|apply|status/i.test(next)) company = next;
  }

  let location: string | null = null;
  const loc = ld?.jobLocation;
  const addr = (Array.isArray(loc) ? loc[0] : loc)?.address;
  if (addr) location = (typeof addr === 'string' ? addr : addr.addressLocality || addr.addressRegion || addr.addressCountry || null) as string | null;
  location ??= labelValue(lines, ['location', 'locality', 'work location']);

  let closingDate: string | null = null;
  const applyBy = /\bapply by\s*:?\s*([a-z]+\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}\s+[a-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i.exec(text.replace(/\n/g, ' '));
  if (applyBy) closingDate = parseHumanDate(applyBy[1]!);
  if (!closingDate && ld?.validThrough) closingDate = parseHumanDate(String(ld.validThrough));

  const sal = parseSalary(text.replace(/\n/g, ' '));

  const st = /\bjob status: ?(active|closed)\b/.exec(norm);
  return {
    title,
    company,
    location,
    closingDate,
    salaryMin: sal.min,
    salaryMax: sal.max,
    jobStatus: st ? (st[1] as 'active' | 'closed') : null,
    malteseRequired: mentionsMalteseRequired(text),
  };
}
