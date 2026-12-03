// Polite HTTP fetching for the listing check and the board scan.
// - one request per URL per run (results are cached by normalised URL)
// - config.check.delayMs between consecutive network requests
// - config.check.timeoutMs per request (covers the body download too)
// - config.check.userAgent on every request
// Never throws for network problems: failures come back as { status: null, error }.
import { normaliseUrl } from '../../shared/ids.ts';

export interface FetchResult {
  status: number | null;
  finalUrl: string;
  body: string | null;
  error?: string;
}

export interface FetchOptions {
  userAgent: string;
  timeoutMs: number;
  /** Bodies larger than this are truncated (default 3 MB). */
  maxBytes?: number;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function describeError(e: unknown, timedOut: boolean): string {
  if (timedOut) return 'timeout';
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') return 'timeout';
  const code = err?.cause?.code ?? err?.cause?.message ?? err?.message ?? String(e);
  return `network-error: ${code}`.slice(0, 120);
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const all = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, all.length - off);
    all.set(c.subarray(0, take), off);
    off += take;
    if (off >= all.length) break;
  }
  return new TextDecoder('utf-8').decode(all);
}

/** One GET with timeout, UA header and redirect following. Never throws. */
export async function politeFetch(url: string, opts: FetchOptions): Promise<FetchResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': opts.userAgent,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-GB,en;q=0.8',
      },
    });
    const body = await readCapped(res, opts.maxBytes ?? 3_000_000);
    return { status: res.status, finalUrl: res.url || url, body };
  } catch (e) {
    return { status: null, finalUrl: url, body: null, error: describeError(e, timedOut) };
  } finally {
    clearTimeout(timer);
  }
}

export type Fetcher = (url: string) => Promise<FetchResult>;

/**
 * Shared per-run client: spaces requests by delayMs and never requests the same (normalised) URL twice.
 * `fetcher` is injectable for tests.
 */
export class PoliteClient {
  private last = 0;
  private cache = new Map<string, Promise<FetchResult>>();
  requests = 0;

  constructor(
    private opts: FetchOptions & { delayMs: number },
    private fetcher: Fetcher = (u) => politeFetch(u, opts),
  ) {}

  /** Wait until delayMs has passed since the previous network request (shared with the browser). */
  async wait(): Promise<void> {
    if (this.last) {
      const remaining = this.last + this.opts.delayMs - Date.now();
      if (remaining > 0) await sleep(remaining);
    }
    this.last = Date.now();
  }

  /** Mark that a request happened outside this client (e.g. via Playwright) so the delay still applies. */
  touch(): void {
    this.last = Date.now();
  }

  fetch(url: string): Promise<FetchResult> {
    const key = normaliseUrl(url);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const p = (async () => {
      await this.wait();
      this.requests++;
      const r = await this.fetcher(url);
      this.touch();
      return r;
    })();
    this.cache.set(key, p);
    return p;
  }
}

/** host without "www.", lower-case; '' when the URL is invalid. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** True when the URL's host is one of skipHosts or a subdomain of one. */
export function isSkippedHost(url: string, skipHosts: string[]): boolean {
  const h = hostOf(url);
  return skipHosts.some((s) => {
    const k = s.toLowerCase().replace(/^www\./, '');
    return h === k || h.endsWith('.' + k);
  });
}
