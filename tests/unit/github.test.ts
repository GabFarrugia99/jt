import { describe, expect, it, vi } from 'vitest';
import { GitHubContents, GitHubError, base64ToUtf8, utf8ToBase64 } from '../../shared/github.ts';

const TOKEN = 'ghp_SECRET_TOKEN_123';

/** A fake repo with one file; PUT fails with 409 the first `conflicts` times, simulating a concurrent commit. */
function fakeRepo(initial: unknown, opts: { conflicts?: number; status?: number; concurrent?: (d: any) => any; conflictStatus?: number } = {}) {
  let content = JSON.stringify(initial, null, 2) + '\n';
  let sha = 'sha0';
  let n = 0;
  let conflicts = opts.conflicts ?? 0;
  const calls: { method: string; url: string; body?: any; headers: Record<string, string> }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body, headers: init.headers as Record<string, string> });
    if (opts.status) return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: opts.status });
    if (method === 'GET') {
      return new Response(JSON.stringify({ type: 'file', encoding: 'base64', sha, size: content.length, content: utf8ToBase64(content).replace(/(.{60})/g, '$1\n') }), { status: 200 });
    }
    if (conflicts > 0) {
      conflicts--;
      // someone else committed in between
      if (opts.concurrent) content = JSON.stringify(opts.concurrent(JSON.parse(content)), null, 2) + '\n';
      sha = `sha${++n}`;
      return new Response(JSON.stringify({ message: 'is at x but expected y' }), { status: opts.conflictStatus ?? 409 });
    }
    if (body.sha !== sha) return new Response(JSON.stringify({ message: 'sha mismatch' }), { status: 409 });
    content = base64ToUtf8(body.content);
    sha = `sha${++n}`;
    return new Response(JSON.stringify({ content: { sha } }), { status: 200 });
  });
  return { f: f as unknown as typeof fetch, calls, get content() { return content; } };
}

const client = (f: typeof fetch, token: string | undefined) => new GitHubContents({ owner: 'me', repo: 'jt', branch: 'main', token, fetch: f });

describe('GitHubContents', () => {
  it('GET uses the right URL, headers and no-store; encodes path segments', async () => {
    const repo = fakeRepo({ a: 1 });
    const { data, sha } = await client(repo.f, TOKEN).getJson<{ a: number }>('data/my file.json');
    expect(data).toEqual({ a: 1 });
    expect(sha).toBe('sha0');
    const c = repo.calls[0]!;
    expect(c.url).toBe('https://api.github.com/repos/me/jt/contents/data/my%20file.json?ref=main');
    expect(c.headers.Accept).toBe('application/vnd.github+json');
    expect(c.headers['X-GitHub-Api-Version']).toBe('2022-11-28');
    expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect((repo.f as any).mock.calls[0][1].cache).toBe('no-store');
  });

  it('no Authorization header without a token', async () => {
    const repo = fakeRepo({});
    await client(repo.f, '').getJson('data/x.json');
    expect(repo.calls[0]!.headers.Authorization).toBeUndefined();
  });

  it('UTF-8 round trip with "Gżira" and "€"', async () => {
    const repo = fakeRepo({ location: 'Gżira', salary: '€30,000' });
    const c = client(repo.f, TOKEN);
    const { data, sha } = await c.getJson<any>('data/jobs.json');
    expect(data.location).toBe('Gżira');
    await c.putJson('data/jobs.json', { ...data, notes: 'Ħamrun – €35k 👍' }, sha, 'edit');
    expect(repo.content).toBe(JSON.stringify({ location: 'Gżira', salary: '€30,000', notes: 'Ħamrun – €35k 👍' }, null, 2) + '\n');
    const put = repo.calls.find((x) => x.method === 'PUT')!;
    expect(put.body).toMatchObject({ message: 'edit', sha: 'sha0', branch: 'main' });
    expect((await c.getJson<any>('data/jobs.json')).data.notes).toBe('Ħamrun – €35k 👍');
  });

  it('falls back to git/blobs for files over 1 MB (encoding "none")', async () => {
    const big = { big: 'ż'.repeat(10) };
    const f = vi.fn(async (url: string) => {
      if (url.includes('/git/blobs/')) return new Response(JSON.stringify({ content: utf8ToBase64(JSON.stringify(big)), encoding: 'base64' }));
      return new Response(JSON.stringify({ type: 'file', encoding: 'none', content: '', sha: 'bigsha', size: 2_000_000 }));
    });
    const r = await client(f as unknown as typeof fetch, TOKEN).getJson('data/history.json');
    expect(r).toEqual({ data: big, sha: 'bigsha' });
    expect(f.mock.calls[1]![0]).toBe('https://api.github.com/repos/me/jt/git/blobs/bigsha');
  });

  it('updateJson: 409 then success re-fetches and re-applies mutate on the fresh data', async () => {
    const repo = fakeRepo({ jobs: ['a'], notes: {} }, { conflicts: 1, concurrent: (d) => ({ ...d, jobs: [...d.jobs, 'from-bot'] }) });
    const mutate = vi.fn((cur: any) => ({ ...cur, notes: { ...cur.notes, a: 'mine' } }));
    const r = await client(repo.f, TOKEN).updateJson('data/jobs.json', mutate, 'note');
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1]![0].jobs).toEqual(['a', 'from-bot']);
    expect(r.data).toEqual({ jobs: ['a', 'from-bot'], notes: { a: 'mine' } });
    expect(JSON.parse(repo.content)).toEqual(r.data);
    expect(repo.calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  it('updateJson: also retries on 422 and gives up after `retries`', async () => {
    const repo = fakeRepo({ n: 0 }, { conflicts: 10, conflictStatus: 422 });
    await expect(client(repo.f, TOKEN).updateJson<any>('d.json', (c) => ({ n: c.n + 1 }), 'm', { retries: 2 })).rejects.toMatchObject({ status: 422 });
    expect(repo.calls.filter((c) => c.method === 'PUT')).toHaveLength(3);
  });

  it('updateJson: no PUT when mutate changes nothing', async () => {
    const repo = fakeRepo({ n: 1 });
    await client(repo.f, TOKEN).updateJson<any>('d.json', (c) => ({ ...c }), 'm');
    expect(repo.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('never puts the token in error messages', async () => {
    const repo = fakeRepo({}, { status: 401 });
    const err = await client(repo.f, TOKEN).getJson('data/x.json').catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.status).toBe(401);
    expect(err.message).toContain('401');
    expect(err.message).not.toContain(TOKEN);
    // even if the server or network echoes it back
    const echo = vi.fn(async () => {
      throw new Error(`connect failed for Bearer ${TOKEN}`);
    });
    const err2 = await client(echo as unknown as typeof fetch, TOKEN).getJson('x.json').catch((e) => e);
    expect(err2.message).not.toContain(TOKEN);
    expect(JSON.stringify(client(echo as unknown as typeof fetch, TOKEN))).not.toContain(TOKEN);
  });
});
