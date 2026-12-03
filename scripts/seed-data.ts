// One-off: writes the initial data/*.json from listings verified live on 2026-12-03.
// Safe to re-run: it never overwrites an existing data/jobs.json (use import.ts to merge more).
import { existsSync, writeFileSync } from 'node:fs';
import { jobId, companyId } from '../shared/ids.ts';
import type { Job, JobsFile, ChecksFile, HistoryFile, Company } from '../shared/types.ts';

const NOW = '2026-12-03T19:30:00.000Z';
type Seed = Omit<Job, 'id' | 'addedAt' | 'status'>;

const seeds: Seed[] = [
  // PA & Executive Assistant
  { category: 'pa', title: 'PA to the Chief Operating Officer', company: 'Mizzi Motors Ltd', location: 'Gżira', closingDate: '2026-12-17', url: 'https://jobhound.mt/jobs/pa-to-the-chief-operating-officer-11961', source: 'jobhound.mt', fitNote: 'Maltese and Italian required' },
  { category: 'pa', title: 'Personal Assistant & Business Support Executive', company: 'AIMS International Malta (CSP client)', location: 'Malta', salaryMin: 30000, salaryMax: 35000, experience: 'Associate', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/personal-assistant-and-business-support-executive-13443', source: 'jobhound.mt', fitNote: 'Fluent Maltese required' },
  { category: 'pa', title: 'Personal Assistant to a Notary', company: 'Agius Smith La Rosa Notaries', location: 'Valletta', closingDate: '2027-01-02', url: 'https://keepmeposted.com.mt/jobs/Agius-Smith-La-Rosa-Notaries-Personal-Assistant-to-a-Notary-KMP111516', source: 'keepmeposted.com.mt', fitNote: 'Maltese and English required' },
  { category: 'pa', title: 'Legal Office Administrator', company: 'Heroix (boutique law firm client)', location: 'Malta', salaryMin: 20000, salaryMax: 24000, experience: 'Entry level', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/legal-office-administrator-11009', source: 'jobhound.mt' },
  { category: 'pa', title: 'Administrative Secretary (full/part time)', company: 'Dynamic Events Malta', location: 'Malta', closingDate: '2026-12-25', url: 'https://jobhound.mt/jobs/administrative-secretary-full-time-part-time-11635', source: 'jobhound.mt' },
  // Corporate & Maritime Administration
  { category: 'corporate', title: 'Shipping Administrator', company: 'Heroix (maritime services client)', location: 'Malta (hybrid)', salaryMin: 20000, salaryMax: 25000, url: 'https://jobhound.mt/jobs/shipping-administrator-12629-12629', source: 'jobhound.mt', fitNote: 'Malta-flag vessel registration: direct match to current role' },
  { category: 'corporate', title: 'Shipping Administrator', company: 'GRS Recruitment (law firm client)', location: 'Malta', url: 'https://jobs.grsrecruitment.com/job/shipping-administrator-11746.aspx', source: 'grsrecruitment.com', fitNote: 'Direct match to current role' },
  { category: 'corporate', title: 'Senior Officer – Company Secretarial Services', company: 'Heroix', location: 'Malta', salaryMin: 35000, salaryMax: 40000, experience: 'Mid-senior level', closingDate: '2026-12-30', url: 'https://jobhound.mt/jobs/senior-officer-company-secretarial-services-13428', source: 'jobhound.mt' },
  { category: 'corporate', title: 'Corporate Services Administrator', company: 'AIMS International Malta (law firm client)', location: 'Malta', salaryMax: 30000, experience: 'Mid-senior level', closingDate: '2026-12-28', url: 'https://jobhound.mt/jobs/corporate-services-administrator-11395', source: 'jobhound.mt' },
  { category: 'corporate', title: 'Private Clients Executive', company: 'AIMS International Malta (law firm client)', location: 'Malta', salaryMin: 28000, salaryMax: 28000, experience: 'Mid-senior level', closingDate: '2026-12-31', url: 'https://jobhound.mt/jobs/private-clients-executive-12665', source: 'jobhound.mt' },
  { category: 'corporate', title: 'Private Client & Residency Senior Administrator', company: 'AIMS International Malta', location: 'Malta', salaryMin: 32000, salaryMax: 37000, experience: 'Mid-senior level', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/private-client-and-residency-senior-administrator-13439', source: 'jobhound.mt' },
  { category: 'corporate', title: 'Private Client & Residency Junior Administrator', company: 'AIMS International Malta', location: 'Malta', salaryMin: 27000, salaryMax: 32000, experience: 'Entry level', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/private-client-and-residency-junior-administrator-13438', source: 'jobhound.mt' },
  // Compliance, KYC & Onboarding
  { category: 'compliance', title: 'Corporate & Compliance Officer (onboarding)', company: 'GRS Recruitment (CSP client)', location: 'Malta', url: 'https://jobs.grsrecruitment.com/job/corporate-and-compliance-officer-10879.aspx', source: 'grsrecruitment.com' },
  { category: 'compliance', title: 'Corporate Services Officer – Onboarding Team', company: 'AIMS International Malta (CSP client)', location: 'Malta', url: 'https://www.aims-malta.com/job/corporate-services-officer-onboarding-team-5863641', source: 'aims-malta.com', fitNote: 'KYC/AML onboarding and MBR filings' },
  { category: 'compliance', title: 'AML Administration Assistant', company: 'Finco Trust Services Limited', location: 'Floriana', experience: 'Entry level', closingDate: '2026-12-27', url: 'https://jobhound.mt/jobs/aml-administration-assistant-13389', source: 'jobhound.mt' },
  // Accounts & Office Management
  { category: 'accounts', title: 'Accounts Administrator', company: 'Heroix', location: 'Malta', salaryMin: 27000, salaryMax: 30000, experience: 'Entry level', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/accounts-administrator-12244', source: 'jobhound.mt' },
  { category: 'accounts', title: 'Payroll Administrator', company: 'Heroix', location: 'Malta (hybrid)', salaryMin: 21000, salaryMax: 25000, experience: 'Associate', closingDate: '2027-01-01', url: 'https://jobhound.mt/jobs/payroll-administrator-maltese-speaking-10946', source: 'jobhound.mt', fitNote: 'Maltese speaking' },
  { category: 'accounts', title: 'Administrative and Book Keeping Clerk', company: 'ChillisChilli Ltd', location: 'San Ġwann', salaryMin: 18000, salaryMax: 40000, closingDate: '2026-12-09', url: 'https://jobhound.mt/jobs/administrative-and-book-keeping-clerk-13120', source: 'jobhound.mt' },
  { category: 'accounts', title: 'Accounts & Customer Support Officer', company: 'MZ Investment Services Limited', location: 'Rabat', experience: 'Associate', closingDate: '2026-12-11', url: 'https://jobhound.mt/jobs/accounts-and-customer-support-officer-13154', source: 'jobhound.mt', fitNote: 'Maltese required' },
  { category: 'accounts', title: 'Projects Office Administrator', company: 'KG Developments Co. Ltd.', location: 'Malta', experience: 'Associate', closingDate: '2026-12-11', url: 'https://jobhound.mt/jobs/projects-office-administrator-13150', source: 'jobhound.mt', fitNote: 'Maltese required' },
];

const companies: Company[] = [
  { name: 'GVZH Advocates', what: 'Corporate, financial services and maritime law firm', url: 'https://gvzh.mt/careers-malta-legal-jobs/' },
  { name: 'WH Partners', what: 'Law firm (corporate, tax, gaming); hires PAs to partners', url: 'https://whpartners.eu' },
  { name: 'Camilleri Preziosi', what: 'Law firm with a shipping and yachting practice', url: 'https://www.camilleripreziosi.com' },
  { name: 'Fenech & Fenech Advocates', what: 'Law firm with a large maritime and yacht registration team', url: 'https://www.fenechlaw.com' },
  { name: 'CSB Group', what: 'Corporate services provider (company admin, onboarding)', url: 'https://www.csbgroup.com' },
].map((c) => ({ ...c, id: companyId(c.name), status: 'To research' as const, notes: '' }));

const jobs: Job[] = seeds.map((s) => ({ ...s, id: jobId(s), addedAt: NOW, status: 'To apply', dateApplied: null, notes: '' }));
const ids = new Set(jobs.map((j) => j.id));
if (ids.size !== jobs.length) throw new Error('duplicate job ids in seed');

const jobsFile: JobsFile = { version: 1, updatedAt: NOW, jobs, companies };
const checks: ChecksFile = {
  version: 1,
  updatedAt: NOW,
  checks: Object.fromEntries(jobs.map((j) => [j.id, { listingStatus: 'open' as const, lastChecked: NOW, httpStatus: 200, reason: 'verified-manually' }])),
};
const history: HistoryFile = {
  version: 1,
  entries: [
    ...jobs.map((j) => ({ type: 'job-added' as const, at: NOW, jobId: j.id, source: 'seed' })),
    { type: 'snapshot', at: NOW, counts: { 'To apply': jobs.length }, listings: { open: jobs.length, closed: 0, unknown: 0 } },
  ],
};

if (existsSync('data/jobs.json')) {
  console.log('data/jobs.json exists, not overwriting');
} else {
  writeFileSync('data/jobs.json', JSON.stringify(jobsFile, null, 2) + '\n');
  writeFileSync('data/checks.json', JSON.stringify(checks, null, 2) + '\n');
  writeFileSync('data/history.json', JSON.stringify(history, null, 2) + '\n');
  console.log(`wrote ${jobs.length} jobs, ${companies.length} companies`);
}
