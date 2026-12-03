// CSV import (no xlsx dependency: export your spreadsheet from Excel/Numbers/Sheets as CSV first).
// Columns, case-insensitive: category, title, company, location, salary min, salary max, experience,
// closing date, url, status, date applied, notes.
// Re-importing updates only the LISTING fields of existing jobs and never their status/dateApplied/notes.
import { jobId } from '../../shared/ids.ts';
import { STATUSES, type Config, type Job, type JobsFile, type Status } from '../../shared/types.ts';
import { parseHumanDate } from '../boards/jobhound.ts';

/** RFC 4180-ish parser: quoted fields with commas, newlines and "" escapes; CRLF/LF; BOM; ',' or ';' delimiter. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = delimiter ?? (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const HEADER_MAP: Record<string, keyof ImportRecord> = {
  category: 'category',
  title: 'title',
  jobtitle: 'title',
  role: 'title',
  company: 'company',
  employer: 'company',
  location: 'location',
  salarymin: 'salaryMin',
  minsalary: 'salaryMin',
  salarymax: 'salaryMax',
  maxsalary: 'salaryMax',
  experience: 'experience',
  closingdate: 'closingDate',
  closing: 'closingDate',
  deadline: 'closingDate',
  url: 'url',
  link: 'url',
  status: 'status',
  dateapplied: 'dateApplied',
  applied: 'dateApplied',
  notes: 'notes',
};

export interface ImportRecord {
  category?: string;
  title?: string;
  company?: string;
  location?: string;
  salaryMin?: string;
  salaryMax?: string;
  experience?: string;
  closingDate?: string;
  url?: string;
  status?: string;
  dateApplied?: string;
  notes?: string;
}

export function csvToRecords(text: string): ImportRecord[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const keys = rows[0]!.map((h) => HEADER_MAP[h.toLowerCase().replace(/[^a-z]/g, '')]);
  return rows.slice(1).map((r) => {
    const rec: ImportRecord = {};
    keys.forEach((k, i) => {
      const v = (r[i] ?? '').trim();
      if (k && v) rec[k] = v;
    });
    return rec;
  });
}

/** "€30,000", "30k", "30 000" -> 30000. */
export function parseMoney(s: string | undefined): number | null {
  if (!s) return null;
  const m = /(\d[\d,.\s]*)\s*(k)?/i.exec(s);
  if (!m) return null;
  let n = Number(m[1]!.replace(/[,\s]/g, ''));
  if (!Number.isFinite(n)) return null;
  if (m[2]) n *= 1000;
  return Math.round(n);
}

/** ISO, D/M/YYYY (day first, as in Malta), D-M-YYYY, D.M.YYYY, "December 17, 2026", "17 Dec 2026". */
export function parseDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (dmy) {
    const y = dmy[3]!.length === 2 ? 2000 + +dmy[3]! : +dmy[3]!;
    const d = +dmy[1]!;
    const mo = +dmy[2]!;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return parseHumanDate(t);
}

export function parseStatus(s: string | undefined): Status | null {
  if (!s) return null;
  const k = s.toLowerCase().replace(/[\s–—-]+/g, ' ').trim();
  return STATUSES.find((x) => x.toLowerCase().replace(/[\s–—-]+/g, ' ') === k) ?? null;
}

function resolveCategory(raw: string | undefined, config: Pick<Config, 'categories'>): string {
  if (!raw) return config.categories[0]?.id ?? 'other';
  const k = raw.toLowerCase().trim();
  const c = config.categories.find((c) => c.id.toLowerCase() === k || c.label.toLowerCase() === k);
  return c?.id ?? k;
}

export interface ImportOutcome {
  file: JobsFile;
  added: Job[];
  updated: Job[];
  skipped: { row: number; reason: string }[];
}

/** Listing fields an import may set on an existing job (never status, dateApplied or notes). */
const LISTING_FIELDS = ['category', 'title', 'company', 'location', 'salaryMin', 'salaryMax', 'experience', 'closingDate', 'url'] as const;

export function importRecords(file: JobsFile, records: ImportRecord[], config: Pick<Config, 'categories'>, now: string): ImportOutcome {
  const jobs = file.jobs.slice();
  const index = new Map(jobs.map((j, i) => [j.id, i]));
  const out: ImportOutcome = { file, added: [], updated: [], skipped: [] };

  records.forEach((r, i) => {
    const rowNo = i + 2; // 1-based, after the header
    if (!r.title || !r.company) {
      out.skipped.push({ row: rowNo, reason: 'title and company are required' });
      return;
    }
    const listing: Partial<Pick<Job, (typeof LISTING_FIELDS)[number]>> = {
      category: resolveCategory(r.category, config),
      title: r.title,
      company: r.company,
    };
    if (r.location) listing.location = r.location;
    const min = parseMoney(r.salaryMin);
    const max = parseMoney(r.salaryMax);
    if (min !== null) listing.salaryMin = min;
    if (max !== null) listing.salaryMax = max;
    if (r.experience) listing.experience = r.experience;
    const closing = parseDate(r.closingDate);
    if (closing) listing.closingDate = closing;
    if (r.url) listing.url = r.url;

    const id = jobId({ url: r.url, category: listing.category, company: r.company, title: r.title });
    const at = index.get(id);
    if (at !== undefined) {
      const existing = jobs[at]!;
      const next: Job = { ...existing };
      let changed = false;
      for (const f of LISTING_FIELDS) {
        // Only non-empty cells overwrite; a blank cell never erases data.
        if (listing[f] !== undefined && next[f] !== listing[f]) {
          (next as unknown as Record<string, unknown>)[f] = listing[f];
          changed = true;
        }
      }
      if (changed) {
        jobs[at] = next;
        out.updated.push(next);
      }
      return;
    }
    const job: Job = {
      id,
      ...listing,
      category: listing.category!,
      title: r.title,
      company: r.company,
      source: 'import',
      addedAt: now,
      status: parseStatus(r.status) ?? 'To apply',
      dateApplied: parseDate(r.dateApplied),
      notes: r.notes ?? '',
    };
    if (r.status && !parseStatus(r.status)) out.skipped.push({ row: rowNo, reason: `unknown status "${r.status}", used "To apply"` });
    index.set(id, jobs.length);
    jobs.push(job);
    out.added.push(job);
  });

  if (out.added.length || out.updated.length) out.file = { ...file, updatedAt: now, jobs };
  return out;
}
