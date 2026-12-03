import { describe, expect, it } from 'vitest';
import { detectListing, htmlToText, isRedirectToListing, normaliseText } from '../../shared/detect.ts';
import config from '../../data/config.json' with { type: 'json' };

const phrases = config.closedPhrases;
const filler = '<p>' + 'We are looking for an organised person to join our busy team in Malta. '.repeat(6) + '</p>';
const page = (inner: string, title = 'Job') => `<!doctype html><html><head><title>${title}</title><style>.x{color:red}</style><script>var closed = "job has expired";</script></head><body><nav>Home</nav>${inner}${filler}</body></html>`;
const det = (o: Partial<Parameters<typeof detectListing>[0]>) =>
  detectListing({ originalUrl: 'https://example.com/jobs/pa-123', status: 200, body: page('<h1>PA</h1>'), ...o }, phrases);

describe('htmlToText', () => {
  it('strips scripts, styles, comments and tags, decodes entities, collapses spaces', () => {
    const t = htmlToText('<html><head><style>a{}</style><script>alert("x")</script></head><body><!-- hi --><h1>Gżira &amp; Sliema</h1><p>Salary:   &euro;30,000&nbsp;annually</p></body></html>');
    expect(t).toBe('Gżira & Sliema\nSalary: €30,000 annually');
    expect(t).not.toContain('alert');
  });
  it('normaliseText unifies whitespace and apostrophes', () => {
    expect(normaliseText('Oops that job doesn’t\n  exist!')).toBe("oops that job doesn't exist!");
  });
});

describe('detectListing: real-world cases', () => {
  it('GRS Recruitment: HTTP 410 with a full normal page is closed (http-410)', () => {
    const r = det({ originalUrl: 'https://jobs.grsrecruitment.com/job/shipping-administrator-11746.aspx', status: 410, body: page('<h1>Shipping Administrator</h1><a>Apply now</a>') });
    expect(r).toEqual({ listingStatus: 'closed', reason: 'http-410' });
  });
  it('Jobhound: "Job Status:\\nClosed" with HTTP 200 is closed', () => {
    const r = det({ originalUrl: 'https://jobhound.mt/jobs/pa-to-the-chief-operating-officer-11961', body: page('<h1>PA to the COO</h1><div><span>Job Status:</span>\n<span>Closed</span></div>') });
    expect(r.listingStatus).toBe('closed');
    expect(r.reason).toBe('phrase:job status: closed');
  });
  it('Jobhound: "Job Status: Active" is open', () => {
    const r = det({ body: page('<h1>PA</h1><div><span>Job Status:</span>\n<span>Active</span></div>') });
    expect(r).toEqual({ listingStatus: 'open', reason: 'job-status:active' });
  });
  it('Keepmeposted: "Job Not Found" / "Oops that job doesn\'t exist!" is closed', () => {
    const r = det({ originalUrl: 'https://keepmeposted.com.mt/jobs/x-KMP111516', body: page('<h2>Oops that job doesn&#39;t exist!</h2>', 'Job Not Found') });
    expect(r.listingStatus).toBe('closed');
    expect(r.reason).toMatch(/^phrase:/);
    const r2 = det({ body: '<html><head><title>Job Not Found</title></head><body><h2>Oops that job doesn’t exist!</h2></body></html>' });
    expect(r2.listingStatus).toBe('closed');
  });
  it('404 is closed', () => {
    expect(det({ status: 404, body: 'nope' })).toEqual({ listingStatus: 'closed', reason: 'http-404' });
  });
  it.each([403, 429, 500, 502, 503])('HTTP %i is unknown, never closed', (status) => {
    expect(det({ status, body: page('<h1>Error</h1>') })).toEqual({ listingStatus: 'unknown', reason: `http-${status}` });
  });
  it('timeouts and network errors are unknown', () => {
    expect(det({ status: null, body: null, error: 'timeout' })).toEqual({ listingStatus: 'unknown', reason: 'timeout' });
    expect(det({ status: null, body: null, error: 'network-error: ENOTFOUND' })).toEqual({ listingStatus: 'unknown', reason: 'network-error' });
    expect(det({ status: null, body: null })).toEqual({ listingStatus: 'unknown', reason: 'no-response' });
  });
  it.each([
    ['<title>Just a moment...</title><body>Checking</body>', 403],
    ['<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=1"></script><div id="cf-chl-widget"></div>', 503],
    ['<title>Attention Required! | Cloudflare</title>' + filler, 200],
  ])('Cloudflare challenge is unknown (%#)', (body, status) => {
    expect(det({ status, body })).toEqual({ listingStatus: 'unknown', reason: 'cloudflare-challenge' });
  });
  it('closed phrase match is case-insensitive on visible text only', () => {
    expect(det({ body: page('<p>This Vacancy Has   EXPIRED.</p>') })).toEqual({ listingStatus: 'closed', reason: 'phrase:this vacancy has expired' });
    // the phrase inside <script> must not count
    expect(det({ body: page('<h1>PA</h1>') }).listingStatus).toBe('open');
  });
  it('a JS shell (tiny body) is unknown', () => {
    const shell = '<!doctype html><html><head><title>KMP</title><script src="/app.js"></script></head><body><div id="root"></div></body></html>';
    expect(det({ body: shell })).toEqual({ listingStatus: 'unknown', reason: 'js-shell' });
  });
  it('an ordinary page is open', () => {
    expect(det({})).toEqual({ listingStatus: 'open', reason: 'ok' });
  });
});

describe('redirects', () => {
  it('specific job URL redirected to homepage or listing is closed', () => {
    expect(det({ originalUrl: 'https://www.example.com/jobs/pa-123', finalUrl: 'https://example.com/' })).toEqual({ listingStatus: 'closed', reason: 'redirected-to-listing' });
    expect(det({ originalUrl: 'https://example.com/job/pa-123.aspx', finalUrl: 'https://example.com/jobs' }).reason).toBe('redirected-to-listing');
    expect(det({ originalUrl: 'https://example.com/job/pa-123', finalUrl: 'https://example.com/search?q=pa' }).reason).toBe('redirected-to-listing');
  });
  it('is conservative', () => {
    expect(isRedirectToListing('https://example.com/jobs/pa-123', 'https://example.com/jobs/pa-123/')).toBe(false);
    expect(isRedirectToListing('https://example.com/jobs/pa-123', 'https://example.com/jobs/personal-assistant-123')).toBe(false);
    expect(isRedirectToListing('https://example.com/jobs/pa-123', 'https://ats.other.com/')).toBe(false);
    expect(isRedirectToListing('https://example.com/', 'https://example.com/')).toBe(false);
    expect(isRedirectToListing('https://example.com/jobs/pa-123', undefined)).toBe(false);
  });
  it('a redirect to the listing page with 404 is still just http-404', () => {
    expect(det({ status: 404, finalUrl: 'https://example.com/' }).reason).toBe('http-404');
  });
});
