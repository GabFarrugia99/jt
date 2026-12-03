import type { ChecksFile, Config, HistoryFile, JobsFile } from '../../shared/types.ts';

const NOW = new Date();
const iso = (d: Date) => d.toISOString();
const inDays = (n: number) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const config: Config = {
  version: 1,
  repo: { owner: 'GabFarrugia99', name: 'jt', branch: 'main' },
  categories: [
    { id: 'pa', label: 'PA & Executive Assistant', keywords: [] },
    { id: 'corporate', label: 'Corporate & Maritime Admin', keywords: [] },
  ],
  closedPhrases: [],
  scanBoards: false,
  boards: [],
  excludeKeywords: [],
  check: { userAgent: 'test', delayMs: 0, timeoutMs: 1000, skipHosts: [] },
};

export const jobs: JobsFile = {
  version: 1,
  updatedAt: iso(NOW),
  jobs: [
    {
      id: 'j_alpha',
      category: 'pa',
      title: 'PA to the Managing Director',
      company: 'Alpha Ltd',
      location: 'Gżira',
      salaryMin: 30000,
      salaryMax: 35000,
      closingDate: inDays(3),
      url: 'https://example.com/jobs/alpha',
      fitNote: 'Maltese required',
      addedAt: iso(NOW),
      status: 'To apply',
      dateApplied: null,
      notes: '',
    },
    {
      id: 'j_beta',
      category: 'corporate',
      title: 'Shipping Administrator',
      company: 'Beta Shipping',
      closingDate: inDays(20),
      url: 'javascript:alert(1)',
      addedAt: iso(NOW),
      status: 'New – review',
      notes: 'Ask about hybrid',
    },
    {
      id: 'j_gamma',
      category: 'pa',
      title: 'Legal Secretary',
      company: 'Gamma Advocates',
      url: 'https://example.com/jobs/gamma',
      addedAt: iso(NOW),
      status: 'To apply',
    },
  ],
  companies: [{ id: 'c_one', name: 'One Advocates', what: 'Law firm', url: 'https://example.com', status: 'To research', notes: '' }],
};

export const checks: ChecksFile = {
  version: 1,
  updatedAt: new Date(NOW.getTime() - 20 * 60_000).toISOString(),
  checks: {
    j_alpha: { listingStatus: 'open', lastChecked: iso(NOW), httpStatus: 200 },
    j_gamma: {
      listingStatus: 'closed',
      lastChecked: iso(NOW),
      httpStatus: 410,
      reason: 'http-410',
      flag: 'closed-while-to-apply',
      closedSince: iso(NOW),
    },
  },
};

export const history: HistoryFile = {
  version: 1,
  entries: [
    { type: 'snapshot', at: '2026-11-20T06:00:00.000Z', counts: { 'To apply': 2 }, listings: { open: 2, closed: 0, unknown: 0 } },
    {
      type: 'snapshot',
      at: '2026-11-27T06:00:00.000Z',
      counts: { 'To apply': 2, 'New – review': 1 },
      listings: { open: 2, closed: 1, unknown: 0 },
    },
  ],
};

export const initialFiles = () => ({
  'data/config.json': structuredClone(config),
  'data/jobs.json': structuredClone(jobs),
  'data/checks.json': structuredClone(checks),
  'data/history.json': structuredClone(history),
});
