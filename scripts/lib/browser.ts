// Lazy Playwright fetch: Chromium is launched on first use and only once per run.
// `playwright` is imported dynamically so runs that never need a browser never load it.
import type { Browser } from 'playwright';
import type { FetchResult } from './http.ts';

export class LazyBrowser {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private launchError: string | null = null;
  launched = false;
  requests = 0;

  constructor(private opts: { userAgent: string; timeoutMs: number }) {}

  private async get(): Promise<Browser> {
    if (this.browser) return this.browser;
    if (this.launchError) throw new Error(this.launchError);
    if (!this.launching) {
      this.launching = (async () => {
        const { chromium } = await import('playwright');
        const b = await chromium.launch({ headless: true });
        this.launched = true;
        return b;
      })();
    }
    try {
      this.browser = await this.launching;
      return this.browser;
    } catch (e) {
      this.launchError = 'browser-launch-failed: ' + (e instanceof Error ? e.message.split('\n')[0] : String(e));
      throw new Error(this.launchError);
    }
  }

  /** Render a page. Never throws: failures come back as { status: null, error }. */
  async fetch(url: string): Promise<FetchResult> {
    let browser: Browser;
    try {
      browser = await this.get();
    } catch (e) {
      return { status: null, finalUrl: url, body: null, error: e instanceof Error ? e.message : String(e) };
    }
    this.requests++;
    const context = await browser.newContext({ userAgent: this.opts.userAgent, locale: 'en-GB' });
    const page = await context.newPage();
    try {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.opts.timeoutMs });
      // Give client-side rendering a moment, but never wait forever on chatty pages.
      await page.waitForLoadState('networkidle', { timeout: Math.min(8000, this.opts.timeoutMs) }).catch(() => {});
      const body = await page.content();
      return { status: res ? res.status() : null, finalUrl: page.url(), body, error: res ? undefined : 'no-response' };
    } catch (e) {
      const msg = e instanceof Error ? e.message.split('\n')[0]! : String(e);
      return { status: null, finalUrl: url, body: null, error: /timeout/i.test(msg) ? 'timeout' : `network-error: ${msg.slice(0, 100)}` };
    } finally {
      await context.close().catch(() => {});
    }
  }

  async close(): Promise<void> {
    const b = this.browser;
    this.browser = null;
    if (b) await b.close().catch(() => {});
  }
}
