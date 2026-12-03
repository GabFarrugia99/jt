import { describe, expect, it } from 'vitest';
import { companyId, jobId, normaliseUrl } from '../../shared/ids.ts';
import jobs from '../../data/jobs.json' with { type: 'json' };

describe('ids', () => {
  it('normalises URLs: host case, www, hash, tracking params, trailing slash', () => {
    expect(normaliseUrl('http://WWW.Example.com/jobs/pa-1?utm_source=x&b=2&a=1#top')).toBe('https://example.com/jobs/pa-1?a=1&b=2');
    expect(normaliseUrl('https://example.com/jobs/pa-1/')).toBe('https://example.com/jobs/pa-1');
    // Known quirk (kept for id stability): a trailing slash is only stripped when there is no query string.
    expect(normaliseUrl('https://example.com/jobs/pa-1/?a=1')).toBe('https://example.com/jobs/pa-1/?a=1');
  });
  it('same job, same id', () => {
    expect(jobId({ url: 'https://jobhound.mt/jobs/pa-1?utm_campaign=z' })).toBe(jobId({ url: 'https://www.jobhound.mt/jobs/pa-1/' }));
    expect(jobId({ category: 'pa', company: 'Acme  Ltd', title: 'PA!' })).toBe(jobId({ category: 'PA', company: 'acme ltd', title: 'pa' }));
  });
  it('url wins over category/company/title', () => {
    expect(jobId({ url: 'https://a.com/j/1', title: 'x' })).toBe(jobId({ url: 'https://a.com/j/1', title: 'y' }));
  });
  it('format and stability against the seeded data', () => {
    for (const j of jobs.jobs) expect(jobId({ url: j.url })).toBe(j.id);
    expect(jobId({ url: 'https://x.com/1' })).toMatch(/^j_[0-9a-z]+$/);
    expect(companyId('GVZH Advocates')).toBe(jobs.companies[0]!.id);
  });
});
