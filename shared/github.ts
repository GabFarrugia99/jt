// Tiny GitHub Contents API client that runs in the browser AND in Node 22.
// Only uses global fetch, TextEncoder/TextDecoder and btoa/atob (no Buffer).
// The token is kept in a private field and never put into error messages or logs.

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

export interface GitHubContentsOptions {
  owner: string;
  repo: string;
  branch: string;
  token?: string;
  fetch?: typeof fetch;
  apiBase?: string;
}

/** UTF-8 string -> base64 (works for "Gżira", "€", emoji...). */
export function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** base64 (GitHub wraps it at 60 chars with \n) -> UTF-8 string. */
export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

/** The exact text written to the repo for a JSON file: 2-space indent and a trailing newline. */
export function toJsonText(data: unknown): string {
  return JSON.stringify(data, null, 2) + '\n';
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class GitHubContents {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly apiBase: string;
  #token: string | undefined;
  #fetch: typeof fetch | undefined;

  constructor(opts: GitHubContentsOptions) {
    this.owner = opts.owner;
    this.repo = opts.repo;
    this.branch = opts.branch;
    this.apiBase = (opts.apiBase ?? 'https://api.github.com').replace(/\/+$/, '');
    this.#token = opts.token || undefined;
    this.#fetch = opts.fetch;
  }

  get hasToken(): boolean {
    return !!this.#token;
  }

  #headers(json = false): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (json) h['Content-Type'] = 'application/json';
    if (this.#token) h.Authorization = `Bearer ${this.#token}`;
    return h;
  }

  #repoUrl(): string {
    return `${this.apiBase}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  #contentsUrl(path: string): string {
    const enc = path
      .split('/')
      .filter((s) => s.length > 0)
      .map(encodeURIComponent)
      .join('/');
    return `${this.#repoUrl()}/contents/${enc}`;
  }

  #scrub(s: string): string {
    return this.#token ? s.split(this.#token).join('***') : s;
  }

  async #request(method: string, url: string, what: string, body?: unknown): Promise<any> {
    const f = this.#fetch ?? globalThis.fetch;
    let res: Response;
    try {
      res = await f(url, {
        method,
        headers: this.#headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new GitHubError(this.#scrub(`GitHub ${what}: network error: ${msg}`), 0);
    }
    if (!res.ok) {
      let detail = '';
      try {
        const j = (await res.json()) as { message?: string };
        if (j && typeof j.message === 'string') detail = `: ${j.message}`;
      } catch {
        /* not JSON */
      }
      throw new GitHubError(this.#scrub(`GitHub ${what} failed with HTTP ${res.status}${detail}`), res.status);
    }
    return res.json();
  }

  /** Read and parse a JSON file. Throws GitHubError (status 404 when the file does not exist). */
  async getJson<T>(path: string): Promise<{ data: T; sha: string }> {
    const url = `${this.#contentsUrl(path)}?ref=${encodeURIComponent(this.branch)}`;
    const meta = await this.#request('GET', url, `GET ${path}`);
    if (Array.isArray(meta) || meta?.type !== 'file') throw new GitHubError(`GitHub GET ${path}: not a file`, 422);
    let b64: string;
    if (meta.encoding === 'base64' && typeof meta.content === 'string' && (meta.content.length > 0 || meta.size === 0)) {
      b64 = meta.content;
    } else {
      // Files over 1 MB come back with encoding "none" and empty content: read the blob instead.
      const blob = await this.#request('GET', `${this.#repoUrl()}/git/blobs/${encodeURIComponent(meta.sha)}`, `GET blob for ${path}`);
      b64 = blob.content ?? '';
    }
    const text = base64ToUtf8(b64);
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch (e) {
      throw new GitHubError(`GitHub GET ${path}: invalid JSON (${e instanceof Error ? e.message : e})`, 422);
    }
    return { data, sha: meta.sha as string };
  }

  /** Write a JSON file (2-space indent + trailing newline). sha=null creates the file. */
  async putJson<T>(path: string, data: T, sha: string | null, message: string): Promise<{ sha: string }> {
    const body: Record<string, unknown> = { message, content: utf8ToBase64(toJsonText(data)), branch: this.branch };
    if (sha) body.sha = sha;
    const res = await this.#request('PUT', this.#contentsUrl(path), `PUT ${path}`, body);
    return { sha: res?.content?.sha as string };
  }

  /**
   * Read-modify-write with optimistic concurrency. `mutate` receives the freshly fetched data and must be pure:
   * on a stale sha (HTTP 409 or 422) the file is re-fetched and `mutate` re-run, up to `retries` times (default 4).
   * If `mutate` returns content identical to what is stored, nothing is written (no empty commit).
   */
  async updateJson<T>(
    path: string,
    mutate: (current: T) => T,
    message: string,
    opts: { retries?: number } = {},
  ): Promise<{ data: T; sha: string }> {
    const retries = opts.retries ?? 4;
    for (let attempt = 0; ; attempt++) {
      const { data, sha } = await this.getJson<T>(path);
      const before = toJsonText(data);
      const next = mutate(data);
      if (toJsonText(next) === before) return { data: next, sha };
      try {
        const res = await this.putJson(path, next, sha, message);
        return { data: next, sha: res.sha };
      } catch (e) {
        const conflict = e instanceof GitHubError && (e.status === 409 || e.status === 422);
        if (!conflict || attempt >= retries) throw e;
        await sleep(200 * (attempt + 1) + Math.floor(Math.random() * 150));
      }
    }
  }
}
