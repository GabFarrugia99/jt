// Stable job ids that work the same in Node and in the browser (no crypto APIs needed).

/** cyrb53: a fast, well-distributed 53-bit string hash. */
export function hash53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|ref$|refid$|trk$|trackingid$|job_tab$|source$)/i;

/** Normalise a listing URL so the same job found twice gets the same id. */
export function normaliseUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.protocol = 'https:';
    const keep = [...u.searchParams.entries()]
      .filter(([k]) => !TRACKING_PARAMS.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    u.search = '';
    for (const [k, v] of keep) u.searchParams.append(k, v);
    let s = u.toString();
    if (s.endsWith('/') && u.pathname !== '/') s = s.slice(0, -1);
    return s;
  } catch {
    return raw.trim().toLowerCase();
  }
}

function norm(s: string | undefined | null): string {
  return (s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Job id: "j_" + base36 hash of the normalised URL, or of category|company|title when there is no URL. */
export function jobId(input: { url?: string | null; category?: string; company?: string; title?: string }): string {
  const basis = input.url
    ? 'url:' + normaliseUrl(input.url)
    : `ctc:${norm(input.category)}|${norm(input.company)}|${norm(input.title)}`;
  return 'j_' + hash53(basis).toString(36);
}

export function companyId(name: string): string {
  return 'c_' + hash53('company:' + norm(name)).toString(36);
}
