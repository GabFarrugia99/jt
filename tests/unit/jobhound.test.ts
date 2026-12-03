import { describe, expect, it } from 'vitest';
import { mentionsMalteseRequired, parseCatalog, parseHumanDate, parseJobPage, parseSalary, titleFromSlug } from '../../scripts/boards/jobhound.ts';
import { isExcluded, matchCategory } from '../../scripts/lib/scan.ts';
import config from '../../data/config.json' with { type: 'json' };

const BASE = 'https://jobhound.mt/jobs/catalog/administrative-and-clerical-jobs-in-malta';

const catalog = `
<html><body>
<nav><a href="/jobs/catalog">Catalog</a><a href="/jobs/for-you">For you</a><a href="/jobs/saved_jobs">Saved</a>
<a href="/jobs/catalog/legal-and-compliance-jobs-in-malta">Legal</a></nav>
<div class="card"><a href="/jobs/pa-to-the-chief-operating-officer-11961"><img src="x.png"></a>
  <h3><a href="/jobs/pa-to-the-chief-operating-officer-11961">PA to the Chief Operating Officer</a></h3>
  <a href="/jobs/pa-to-the-chief-operating-officer-11961?ref=list">Apply</a></div>
<div class="card"><a href='https://jobhound.mt/jobs/shipping-administrator-12629-12629'></a></div>
<div class="card"><a href="/jobs/kyc-analyst-13500">KYC Analyst &amp; Onboarding</a></div>
<a href="https://other.com/jobs/pa-1">elsewhere</a>
<a href="/companies/acme-12">Acme</a>
</body></html>`;

describe('parseCatalog', () => {
  it('extracts unique job links and excludes catalog/for-you/saved_jobs', () => {
    const links = parseCatalog(catalog, BASE);
    expect(links).toEqual([
      { url: 'https://jobhound.mt/jobs/pa-to-the-chief-operating-officer-11961', title: 'PA to the Chief Operating Officer', slugTitle: 'PA to the Chief Operating Officer' },
      { url: 'https://jobhound.mt/jobs/shipping-administrator-12629-12629', title: 'Shipping Administrator', slugTitle: 'Shipping Administrator' },
      { url: 'https://jobhound.mt/jobs/kyc-analyst-13500', title: 'KYC Analyst & Onboarding', slugTitle: 'KYC Analyst' },
    ]);
  });
  it('titleFromSlug', () => {
    expect(titleFromSlug('personal-assistant-and-business-support-executive-13443')).toBe('Personal Assistant & Business Support Executive');
  });
});

const jobPage = (status: string, extra = '') => `
<html><head><title>Personal Assistant &amp; Business Support Executive | Jobhound</title></head><body>
<h1>Personal Assistant &amp; Business Support Executive</h1>
<div>AIMS International Malta</div>
<ul><li>Location: Gżira</li><li>Apply by: January 1, 2027</li><li>€30,000 to €35,000 annually</li></ul>
<div><span>Job Status:</span>
<span>${status}</span></div>
<p>Fluency in Maltese and English is a must.</p>${extra}
</body></html>`;

describe('parseJobPage', () => {
  it('parses title, company, apply-by, salary, location, status, Maltese', () => {
    expect(parseJobPage(jobPage('Active'), 'https://jobhound.mt/jobs/x-1')).toEqual({
      title: 'Personal Assistant & Business Support Executive',
      company: 'AIMS International Malta',
      location: 'Gżira',
      closingDate: '2027-01-01',
      salaryMin: 30000,
      salaryMax: 35000,
      jobStatus: 'active',
      malteseRequired: true,
    });
    expect(parseJobPage(jobPage('Closed'), 'u').jobStatus).toBe('closed');
  });
  it('prefers JSON-LD JobPosting for company/location', () => {
    const ld = `<script type="application/ld+json">{"@type":"JobPosting","title":"X","hiringOrganization":{"name":"Heroix"},"jobLocation":{"address":{"addressLocality":"Valletta"}},"validThrough":"2026-12-30T00:00:00"}</script>`;
    const p = parseJobPage(`<html><body><h1>Senior Officer</h1><p>Company: Someone</p>${ld}</body></html>`, 'u');
    expect(p).toMatchObject({ title: 'Senior Officer', company: 'Heroix', location: 'Valletta', closingDate: '2026-12-30', jobStatus: null, malteseRequired: false });
  });
  it('helpers', () => {
    expect(parseHumanDate('December 17, 2026')).toBe('2026-12-17');
    expect(parseHumanDate('17 Sept 2026')).toBe('2026-09-17');
    expect(parseSalary('€28,000 annually')).toEqual({ min: 28000, max: 28000 });
    expect(parseSalary('€25k - €30k per annum')).toEqual({ min: 25000, max: 30000 });
    expect(parseSalary('€12 to €14 per hour')).toEqual({ min: null, max: null });
    expect(mentionsMalteseRequired('Maltese is required.')).toBe(true);
    expect(mentionsMalteseRequired('Candidates must be able to speak Maltese and English.')).toBe(true);
    expect(mentionsMalteseRequired('Knowledge of Maltese is an asset.')).toBe(false);
    expect(mentionsMalteseRequired('Maltese is not required.')).toBe(false);
    expect(mentionsMalteseRequired('English is required. Based in Malta.')).toBe(false);
  });
});

describe('category matching', () => {
  it('best keyword match, word boundaries, excludes', () => {
    expect(matchCategory('PA to the Chief Operating Officer', config)).toBe('pa');
    expect(matchCategory('KYC & Onboarding Officer', config)).toBe('compliance');
    expect(matchCategory('Accounts Assistant (Payroll)', config)).toBe('accounts');
    expect(matchCategory('Gamla Specialist', config)).toBe(null); // "aml" inside a word does not match
    expect(matchCategory('Software Developer', config)).toBe(null);
    expect(isExcluded('Associate Lawyer – Company Secretarial', config)).toBe(true);
    expect(isExcluded('Company Secretarial Officer', config)).toBe(false);
  });
});
