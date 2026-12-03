import { describe, expect, it } from 'vitest';
import { csvToRecords, importRecords, parseCsv, parseDate, parseMoney } from '../../scripts/lib/import-csv.ts';
import { jobId } from '../../shared/ids.ts';
import type { JobsFile } from '../../shared/types.ts';
import config from '../../data/config.json' with { type: 'json' };

const T0 = '2026-12-01T00:00:00.000Z';
const T1 = '2026-12-03T00:00:00.000Z';

describe('parseCsv', () => {
  it('handles quoted fields with commas, newlines and escaped quotes, CRLF and BOM', () => {
    const rows = parseCsv('﻿a,b,c\r\n1,"x, y","say ""hi""\nline 2"\r\n\r\n2,,last\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, y', 'say "hi"\nline 2'],
      ['2', '', 'last'],
    ]);
  });
  it('detects ; as delimiter', () => {
    expect(parseCsv('a;b\n"1;2";3')).toEqual([['a', 'b'], ['1;2', '3']]);
  });
  it('maps headers case-insensitively', () => {
    const recs = csvToRecords('Title,COMPANY,Salary Min,Closing Date,Date Applied\nPA,Acme,"€30,000",17/12/2026,2026-12-02');
    expect(recs).toEqual([{ title: 'PA', company: 'Acme', salaryMin: '€30,000', closingDate: '17/12/2026', dateApplied: '2026-12-02' }]);
  });
  it('money and dates', () => {
    expect(parseMoney('€30,000')).toBe(30000);
    expect(parseMoney('30k')).toBe(30000);
    expect(parseDate('17/12/2026')).toBe('2026-12-17');
    expect(parseDate('2026-12-17')).toBe('2026-12-17');
    expect(parseDate('December 17, 2026')).toBe('2026-12-17');
    expect(parseDate('nope')).toBe(null);
  });
});

describe('importRecords', () => {
  const csv1 = `category,title,company,location,salary min,salary max,experience,closing date,url,status,date applied,notes
PA & Executive Assistant,PA to the CEO,Acme,Gżira,"€30,000",35000,3+ years,17/12/2026,https://example.com/jobs/pa-1,Applied,2026-12-02,"Sent CV, waiting"
compliance,KYC Officer,Beta Ltd,Sliema,,,,,,,,`;
  const empty: JobsFile = { version: 1, updatedAt: T0, jobs: [], companies: [] };

  it('imports new jobs with stable ids and user fields', () => {
    const r = importRecords(empty, csvToRecords(csv1), config, T0);
    expect(r.added).toHaveLength(2);
    const pa = r.added[0]!;
    expect(pa).toMatchObject({
      id: jobId({ url: 'https://example.com/jobs/pa-1' }),
      category: 'pa',
      location: 'Gżira',
      salaryMin: 30000,
      salaryMax: 35000,
      closingDate: '2026-12-17',
      status: 'Applied',
      dateApplied: '2026-12-02',
      notes: 'Sent CV, waiting',
      source: 'import',
      addedAt: T0,
    });
    expect(r.added[1]).toMatchObject({ id: jobId({ category: 'compliance', company: 'Beta Ltd', title: 'KYC Officer' }), status: 'To apply' });
  });

  it('re-import updates listing fields only and keeps the user fields', () => {
    const first = importRecords(empty, csvToRecords(csv1), config, T0).file;
    // the user worked on the jobs in the dashboard
    const edited: JobsFile = {
      ...first,
      jobs: first.jobs.map((j) => ({ ...j, status: 'Interview' as const, dateApplied: '2026-12-02', notes: 'interview Friday' })),
    };
    const csv2 = `title,company,url,closing date,salary max,status,notes,date applied
PA to the CEO,Acme,https://example.com/jobs/pa-1,20/12/2026,40000,To apply,overwritten?,2020-01-01`;
    const r = importRecords(edited, csvToRecords(csv2), config, T1);
    expect(r.added).toHaveLength(0);
    expect(r.updated).toHaveLength(1);
    const j = r.file.jobs[0]!;
    expect(j).toMatchObject({ closingDate: '2026-12-20', salaryMax: 40000, salaryMin: 30000, location: 'Gżira', status: 'Interview', dateApplied: '2026-12-02', notes: 'interview Friday', addedAt: T0 });
    expect(r.file.jobs[1]).toBe(edited.jobs[1]);
  });

  it('skips rows without title/company', () => {
    const r = importRecords(empty, csvToRecords('title,company\n,Acme\nPA,'), config, T0);
    expect(r.added).toHaveLength(0);
    expect(r.skipped.map((s) => s.row)).toEqual([2, 3]);
  });
});
