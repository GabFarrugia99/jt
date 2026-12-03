import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPublishedData } from '../../shared/publish.ts';
import { checkLogin, normaliseUsername } from '../../app/src/lib/login.ts';
import type { Config, JobsFile } from '../../shared/types.ts';

const config: Config = {
  version: 1,
  repo: { owner: 'o', name: 'r', branch: 'main' },
  login: { username: 'lisinda', passwordSha256: 'abc123' },
  categories: [{ id: 'pa', label: 'PA', keywords: ['personal assistant'] }],
  closedPhrases: ['expired'],
  scanBoards: false,
  boards: [],
  excludeKeywords: [],
  check: { userAgent: 'ua-secret', delayMs: 1, timeoutMs: 1, skipHosts: [] },
};
const jobs: JobsFile = {
  version: 1,
  updatedAt: '2026-12-03T00:00:00Z',
  jobs: [{ id: 'j1', category: 'pa', title: 'PA', company: 'Acme', addedAt: '2026-12-03T00:00:00Z', status: 'Applied', notes: 'called them' }],
  companies: [],
};

describe('buildPublishedData', () => {
  it('publishes the jobs, checks and history with empty defaults', () => {
    const d = buildPublishedData(config, jobs, null, null, '2026-12-03T10:00:00Z');
    expect(d.generatedAt).toBe('2026-12-03T10:00:00Z');
    expect(d.jobs.jobs[0]!.notes).toBe('called them');
    expect(d.checks.checks).toEqual({});
    expect(d.history.entries).toEqual([]);
  });
  it('only publishes the categories from the config', () => {
    const text = JSON.stringify(buildPublishedData(config, jobs, null, null, 'now'));
    expect(text).not.toContain('passwordSha256');
    expect(text).not.toContain('abc123');
    expect(text).not.toContain('ua-secret');
    expect(text).not.toContain('"repo"');
    expect(Object.keys(buildPublishedData(config, jobs, null, null, 'now').config)).toEqual(['categories']);
  });
});

describe('checkLogin', () => {
  const expected = { username: 'lisinda', passwordSha256: createHash('sha256').update('pw-1').digest('hex') };
  it('accepts the right username (case and spaces ignored) and password', async () => {
    expect(await checkLogin(' Lisinda ', 'pw-1', expected)).toBe(true);
  });
  it('rejects a wrong password or username, and a missing config', async () => {
    expect(await checkLogin('lisinda', 'pw-2', expected)).toBe(false);
    expect(await checkLogin('gabriel', 'pw-1', expected)).toBe(false);
    expect(await checkLogin('lisinda', 'pw-1', null)).toBe(false);
  });
  it('normalises usernames', () => expect(normaliseUsername('  LiSinda ')).toBe('lisinda'));
});
