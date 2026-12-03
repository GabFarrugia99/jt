// Listing open/closed detection. Pure functions, no I/O: used by scripts/check-listings.ts and the unit tests.
import type { ListingStatus } from './types.ts';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
  euro: '€',
  pound: '£',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, ent: string) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      try {
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      } catch {
        return m;
      }
    }
    return NAMED_ENTITIES[ent.toLowerCase()] ?? m;
  });
}

const BLOCK_TAGS =
  'address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|title|tr|ul|label|option|button';

/**
 * Visible text of an HTML page. Drops <script>, <style>, <noscript>, <template>, <svg> and comments,
 * turns block-level tags into line breaks, strips the remaining tags and decodes entities.
 * Spaces are collapsed inside each line; line breaks between blocks are kept (collapsed to one),
 * so line-oriented parsers can use them. Use normaliseText() for phrase matching.
 * The <title> text is kept (it is what Keepmeposted uses for "Job Not Found").
 */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style)\b[^>]*\/>/gi, ' ');
  s = s.replace(new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, 'gi'), '\n');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  return s
    .split(/\r?\n|\r/)
    .map((line) => line.replace(/[\s ​]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Lower-case, unify apostrophes/quotes/dashes and collapse ALL whitespace (incl. newlines) to one space. */
export function normaliseText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’‛′`]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/[\s ​]+/g, ' ')
    .trim();
}

const CHALLENGE_MARKERS = [
  'just a moment...',
  'cf-chl',
  'attention required',
  'cf-browser-verification',
  'challenge-platform',
  'checking your browser before accessing',
  'enable javascript and cookies to continue',
  'ddos protection by',
];

/** Cloudflare (and similar) bot walls. Checked on the raw HTML, because markers such as cf-chl live in scripts. */
export function looksLikeChallenge(html: string): boolean {
  const h = html.toLowerCase();
  return CHALLENGE_MARKERS.some((m) => h.includes(m));
}

/** Pages under this many characters of visible text are treated as client-rendered shells. */
export const JS_SHELL_MAX_TEXT = 200;

/** True when a 2xx page has (almost) no visible text: a single-page-app shell that needs JavaScript. */
export function looksLikeJsShell(html: string): boolean {
  return htmlToText(html).length < JS_SHELL_MAX_TEXT;
}

const LISTING_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs?|vacanc(?:y|ies)|careers?|search|job-?search|search-?jobs|find-?jobs?|listings?|opportunities|positions|openings|all-?jobs|jobs\/(?:search|catalog|list|all))\/?$/i;

function hostOf(u: URL): string {
  return u.hostname.toLowerCase().replace(/^www\./, '');
}

/**
 * Conservative "the specific job page redirected to the homepage or a generic listing" test.
 * Only true when the final path is "/" or clearly a search/listing page, and differs from the original.
 */
export function isRedirectToListing(originalUrl: string, finalUrl: string | undefined): boolean {
  if (!finalUrl) return false;
  let a: URL, b: URL;
  try {
    a = new URL(originalUrl);
    b = new URL(finalUrl);
  } catch {
    return false;
  }
  const aPath = a.pathname.replace(/\/+$/, '') || '/';
  const bPath = b.pathname.replace(/\/+$/, '') || '/';
  if (aPath === '/' || (aPath === bPath && hostOf(a) === hostOf(b))) return false;
  // A redirect to an unrelated domain (e.g. an ATS) is not evidence of closure.
  const ha = hostOf(a);
  const hb = hostOf(b);
  const sameSite = ha === hb || ha.endsWith('.' + hb) || hb.endsWith('.' + ha);
  if (!sameSite) return false;
  if (bPath === '/') return true;
  if (LISTING_PATH.test(bPath)) return true;
  // Generic search pages such as /search?q= or /jobs?keyword=
  if (/(^|\/)(search|results)(\/|$)/i.test(bPath) && !/\d{3,}/.test(bPath)) return true;
  return false;
}

export interface DetectInput {
  originalUrl: string;
  finalUrl?: string;
  status: number | null;
  body: string | null;
  error?: string;
}

export interface DetectResult {
  listingStatus: ListingStatus;
  reason: string;
}

/**
 * Decide whether a listing is open, closed or unknown from one fetch.
 * Rule of thumb: only CLOSED on positive evidence (404/410, a closed phrase, a redirect to a listing page);
 * anything that smells like blocking, rate limiting or a transient failure is UNKNOWN, never closed.
 *
 * Reasons: "timeout", "network-error", "error:<msg>", "no-response", "cloudflare-challenge",
 * "http-<code>", "redirected-to-listing", "phrase:<phrase>", "job-status:active", "js-shell", "empty-body", "ok".
 */
export function detectListing(input: DetectInput, closedPhrases: string[]): DetectResult {
  const { status, body, error } = input;

  if (error) {
    const e = error.toLowerCase();
    if (e.includes('timeout') || e.includes('aborted')) return { listingStatus: 'unknown', reason: 'timeout' };
    if (e.startsWith('network-error') || e.includes('fetch failed') || /enotfound|econn|eai_again|socket|tls|certificate/.test(e))
      return { listingStatus: 'unknown', reason: 'network-error' };
    return { listingStatus: 'unknown', reason: 'error:' + error.slice(0, 80) };
  }
  if (status === null || status === undefined) return { listingStatus: 'unknown', reason: 'no-response' };

  // Bot walls first: a challenge page is never evidence of anything.
  if (body && looksLikeChallenge(body) && status !== 404 && status !== 410)
    return { listingStatus: 'unknown', reason: 'cloudflare-challenge' };

  // GRS Recruitment serves closed jobs as HTTP 410 with a full normal-looking page.
  if (status === 404 || status === 410) return { listingStatus: 'closed', reason: `http-${status}` };
  if (status < 200 || status >= 300) return { listingStatus: 'unknown', reason: `http-${status}` };

  if (isRedirectToListing(input.originalUrl, input.finalUrl))
    return { listingStatus: 'closed', reason: 'redirected-to-listing' };

  if (!body || !body.trim()) return { listingStatus: 'unknown', reason: 'empty-body' };

  const text = htmlToText(body);
  const norm = normaliseText(text);
  for (const phrase of closedPhrases) {
    const p = normaliseText(phrase);
    if (p && norm.includes(p)) return { listingStatus: 'closed', reason: 'phrase:' + p };
  }
  // Jobhound shows "Job Status: Active" on open listings.
  if (/\bjob status: ?active\b/.test(norm)) return { listingStatus: 'open', reason: 'job-status:active' };

  if (text.length < JS_SHELL_MAX_TEXT) return { listingStatus: 'unknown', reason: 'js-shell' };

  return { listingStatus: 'open', reason: 'ok' };
}
