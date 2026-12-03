// In-memory stand-in for the GitHub Contents API, wired in with page.route().
import type { Page, Route } from '@playwright/test';

export interface PutHookResult {
  status: number;
  message?: string;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, PUT, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version',
  'access-control-max-age': '600',
};

export class FakeGitHub {
  private files = new Map<string, { text: string; sha: string }>();
  private seq = 0;
  readonly urls: string[] = [];
  readonly authHeaders: (string | undefined)[] = [];
  readonly puts: { path: string; status: number; message: string }[] = [];
  /** Called before each PUT is applied; return a status to short-circuit it (e.g. a 409). */
  beforePut?: (path: string, nthPutForPath: number, fake: FakeGitHub) => PutHookResult | void;
  /** Force every request to fail with this status (simulates a bad token / wrong repo). */
  failAll: number | null = null;

  constructor(initial: Record<string, unknown>) {
    for (const [p, data] of Object.entries(initial)) this.write(p, data);
  }

  private nextSha(): string {
    return `sha${++this.seq}`.padEnd(40, '0');
  }

  write(path: string, data: unknown): void {
    this.files.set(path, { text: JSON.stringify(data, null, 2) + '\n', sha: this.nextSha() });
  }

  read<T = any>(path: string): T {
    const f = this.files.get(path);
    if (!f) throw new Error(`no such file ${path}`);
    return JSON.parse(f.text) as T;
  }

  async install(page: Page, owner = 'GabFarrugia99', repo = 'jt'): Promise<void> {
    await page.route('https://api.github.com/**', (route) => this.handle(route, owner, repo));
  }

  private json(route: Route, status: number, body: unknown) {
    return route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  private async handle(route: Route, owner: string, repo: string) {
    const req = route.request();
    this.urls.push(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    this.authHeaders.push(req.headers()['authorization']);
    if (this.failAll) return this.json(route, this.failAll, { message: 'Bad credentials' });

    const url = new URL(req.url());
    const prefix = `/repos/${owner}/${repo}/contents/`;
    if (!url.pathname.startsWith(prefix)) return this.json(route, 404, { message: 'Not Found' });
    const path = decodeURIComponent(url.pathname.slice(prefix.length));

    if (req.method() === 'GET') {
      const f = this.files.get(path);
      if (!f) return this.json(route, 404, { message: 'Not Found' });
      const content = Buffer.from(f.text, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n');
      return this.json(route, 200, { type: 'file', encoding: 'base64', path, sha: f.sha, size: f.text.length, content });
    }

    if (req.method() === 'PUT') {
      const body = req.postDataJSON() as { message: string; content: string; sha?: string; branch?: string };
      const nth = this.puts.filter((p) => p.path === path).length + 1;
      const hooked = this.beforePut?.(path, nth, this);
      if (hooked) {
        this.puts.push({ path, status: hooked.status, message: body.message });
        return this.json(route, hooked.status, { message: hooked.message ?? 'hooked' });
      }
      const cur = this.files.get(path);
      if ((cur?.sha ?? undefined) !== body.sha) {
        this.puts.push({ path, status: 409, message: body.message });
        return this.json(route, 409, { message: `${path} does not match ${body.sha}` });
      }
      const text = Buffer.from(body.content, 'base64').toString('utf8');
      JSON.parse(text); // must be valid JSON
      const sha = this.nextSha();
      this.files.set(path, { text, sha });
      this.puts.push({ path, status: 200, message: body.message });
      return this.json(route, 200, { content: { path, sha }, commit: { sha: this.nextSha() } });
    }
    return this.json(route, 405, { message: 'Method not allowed' });
  }
}
