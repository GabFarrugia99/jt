import { describe, expect, it } from 'vitest';
import { daysToClose, relativeTime, todayISO } from '../../app/src/lib/dates.ts';
import { formatSalary, isHttpUrl, maskToken } from '../../app/src/lib/format.ts';
import { EMPTY_FILTERS, filterJobs, isClosingSoon, sortJobs, summarize } from '../../app/src/lib/jobs.ts';
import type { Job } from '../../shared/types.ts';

const job = (over: Partial<Job>): Job => ({
  id: over.id ?? over.title ?? 'j',
  category: 'pa',
  title: 'Job',
  company: 'Co',
  addedAt: '2026-12-01T00:00:00Z',
  status: 'To apply',
  ...over,
});

describe('formatSalary', () => {
  it('formats ranges, open ends and unknown', () => {
    expect(formatSalary(30000, 35000)).toBe('€30k–€35k');
    expect(formatSalary(32500, null)).toBe('€32.5k+');
    expect(formatSalary(null, 24000)).toBe('up to €24k');
    expect(formatSalary(25000, 25000)).toBe('€25k');
    expect(formatSalary(undefined, undefined)).toBe('');
    expect(formatSalary(0, 0)).toBe('');
  });
});

describe('dates', () => {
  it('daysToClose counts calendar days from the given today', () => {
    expect(daysToClose('2026-12-10', '2026-12-03')).toBe(7);
    expect(daysToClose('2026-12-03', '2026-12-03')).toBe(0);
    expect(daysToClose('2026-12-01', '2026-12-03')).toBe(-2);
    expect(daysToClose('2027-01-01', '2026-12-31')).toBe(1);
    expect(daysToClose(null, '2026-12-03')).toBeNull();
    expect(daysToClose('soon', '2026-12-03')).toBeNull();
  });
  it('todayISO uses the local calendar date', () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('relativeTime is coarse', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    expect(relativeTime('2026-12-03T11:59:30Z', now)).toBe('just now');
    expect(relativeTime('2026-12-03T11:15:00Z', now)).toBe('45 min ago');
    expect(relativeTime('2026-12-03T09:00:00Z', now)).toBe('3 h ago');
    expect(relativeTime('2026-11-29T12:00:00Z', now)).toBe('4 days ago');
    expect(relativeTime(null, now)).toBe('never');
  });
});

describe('isHttpUrl / maskToken', () => {
  it('only accepts http(s)', () => {
    expect(isHttpUrl('https://jobhound.mt/x')).toBe(true);
    expect(isHttpUrl('http://a.b')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('data:text/html,hi')).toBe(false);
    expect(isHttpUrl('jobhound.mt/x')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });
  it('shows only the last 4 characters', () => {
    expect(maskToken('github_pat_abcdef1234')).toBe('••••1234');
    expect(maskToken('abc')).toBe('••••');
  });
});

describe('filterJobs', () => {
  const today = '2026-12-03';
  const jobs = [
    job({ title: 'A', salaryMin: 30000, salaryMax: 35000, closingDate: '2026-12-08' }),
    job({ title: 'B', salaryMin: 20000, salaryMax: 24000, closingDate: '2026-12-25', status: 'Applied' }),
    job({ title: 'C', closingDate: '2026-11-30', company: 'Mizzi Motors' }),
    job({ title: 'D', salaryMax: 28000 }),
  ];
  const titles = (js: Job[]) => js.map((j) => j.title);

  it('min salary matches on max or min and keeps no-salary jobs unless hidden', () => {
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, minSalary: 25000 }, today))).toEqual(['A', 'C', 'D']);
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, minSalary: 25000, hideNoSalary: true }, today))).toEqual(['A', 'D']);
  });
  it('filters by status, closing window, past closing and text', () => {
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, statuses: ['Applied'] }, today))).toEqual(['B']);
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, closingWithin: 7 }, today))).toEqual(['A']);
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, hidePastClosing: true }, today))).toEqual(['A', 'B', 'D']);
    expect(titles(filterJobs(jobs, { ...EMPTY_FILTERS, search: 'mizzi' }, today))).toEqual(['C']);
  });
  it('sorts with missing values last in both directions', () => {
    expect(titles(sortJobs(jobs, 'salary', 'asc'))).toEqual(['B', 'D', 'A', 'C']);
    expect(titles(sortJobs(jobs, 'salary', 'desc'))).toEqual(['A', 'D', 'B', 'C']);
    expect(titles(sortJobs(jobs, 'closingDate', 'asc'))).toEqual(['C', 'A', 'B', 'D']);
  });
  it('summarises', () => {
    const checks = { C: { listingStatus: 'closed' as const, lastChecked: '2026-12-03T00:00:00Z' } };
    expect(summarize(jobs, checks, today)).toEqual({
      total: 4,
      applied: 1,
      interviews: 0,
      offers: 0,
      closingSoon: 1,
      offline: 1,
    });
    expect(isClosingSoon(job({ closingDate: '2026-12-05', status: 'Rejected' }), today)).toBe(false);
  });
});
