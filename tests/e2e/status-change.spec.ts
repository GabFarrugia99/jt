import { expect, test, type Page } from '@playwright/test';
import type { HistoryFile, Job, JobsFile } from '../../shared/types.ts';
import { login, PASSWORD, serveData, tokenSignIn, TOKEN } from './auth.ts';
import { FakeGitHub } from './fake-github.ts';
import { initialFiles } from './fixtures.ts';

async function setup(page: Page, opts: { data?: 'ok' | 'missing' } = {}) {
  const fake = new FakeGitHub(initialFiles());
  await fake.install(page);
  await serveData(page, opts.data ?? 'ok');
  const allUrls: string[] = [];
  const cspErrors: string[] = [];
  page.on('request', (r) => allUrls.push(r.url()));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) cspErrors.push(m.text());
  });
  return { fake, allUrls, cspErrors };
}

/** Owner: open the site and sign in with a GitHub token (editable live mode). */
async function openAsOwner(page: Page, keep = false) {
  await page.goto('/');
  await tokenSignIn(page, { keep });
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible({ timeout: 15_000 });
}

/** Viewer: simple login, read-only published data. */
async function openAsViewer(page: Page, keep = false) {
  await page.goto('/');
  await login(page, { keep });
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible({ timeout: 15_000 });
}

test('status change saves through the API, survives a 409 conflict and logs history', async ({ page }) => {
  const { fake, allUrls, cspErrors } = await setup(page);

  const botJob: Job = {
    id: 'j_bot',
    category: 'pa',
    title: 'Office Administrator (found by scan)',
    company: 'Delta Group',
    addedAt: new Date().toISOString(),
    status: 'New – review',
  };
  // First PUT of jobs.json: pretend the hourly job committed in between -> stale sha -> 409.
  fake.beforePut = (path, nth, f) => {
    if (path === 'data/jobs.json' && nth === 1) {
      const cur = f.read<JobsFile>('data/jobs.json');
      f.write('data/jobs.json', { ...cur, jobs: [...cur.jobs, botJob] });
      return { status: 409, message: 'is at sha-new but expected sha-old' };
    }
  };

  await openAsOwner(page);

  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.locator('.summary-card').first()).toContainText('3');
  await expect(summary).toContainText('Total jobs');
  await expect(summary.locator('.summary-card', { hasText: 'Closing ≤ 7 days' })).toContainText('1');
  await expect(summary.locator('.summary-card', { hasText: 'Listings offline' })).toContainText('1');
  await expect(page.getByText('Last check ran 20 min ago')).toBeVisible();
  // Flag warning + non-http URL rendered as text, not a link.
  await expect(page.getByText(/Listing closed .* while still “To apply”/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Shipping Administrator' })).toHaveCount(0);
  const link = page.getByRole('link', { name: 'PA to the Managing Director' });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');

  await page.getByLabel('Status: PA to the Managing Director').selectOption('Applied');
  await expect(page.locator('.save-ind')).toHaveText('Saved', { timeout: 15_000 });

  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const stored = fake.read<JobsFile>('data/jobs.json');
  const alpha = stored.jobs.find((j) => j.id === 'j_alpha')!;
  expect(alpha.status).toBe('Applied');
  expect(alpha.dateApplied).toBe(today);
  // The bot's concurrent change survived the retry.
  expect(stored.jobs.map((j) => j.id)).toContain('j_bot');
  expect(stored.jobs).toHaveLength(4);
  // Untouched jobs are untouched.
  expect(stored.jobs.find((j) => j.id === 'j_beta')!.notes).toBe('Ask about hybrid');

  const jobPuts = fake.puts.filter((p) => p.path === 'data/jobs.json');
  expect(jobPuts.map((p) => p.status)).toEqual([409, 200]);
  expect(jobPuts[1]!.message).toBe('Update status: PA to the Managing Director → Applied');

  const history = fake.read<HistoryFile>('data/history.json');
  const change = history.entries.filter((e) => e.type === 'status-change');
  expect(change).toHaveLength(1);
  expect(change[0]).toMatchObject({ type: 'status-change', jobId: 'j_alpha', from: 'To apply', to: 'Applied' });
  expect(history.entries.filter((e) => e.type === 'snapshot')).toHaveLength(2);

  // UI reflects the server copy, including the bot's job, and the applied date.
  await expect(page.getByText('Office Administrator (found by scan)')).toBeVisible();
  await expect(page.getByLabel('Date applied: PA to the Managing Director')).toHaveValue(today);
  await expect(page.locator('.summary-card', { hasText: 'Applied' }).first()).toContainText('1');

  // The token is sent only as a header, never in a URL.
  expect(fake.authHeaders.every((h) => h === `Bearer ${TOKEN}`)).toBe(true);
  for (const u of [...allUrls, ...fake.urls]) expect(u).not.toContain(TOKEN);
  expect(await page.content()).not.toContain(TOKEN);
  expect(await page.content()).not.toContain(PASSWORD);
  expect(cspErrors).toEqual([]);
  // Without "keep me signed in" the session lives in sessionStorage only.
  const where = await page.evaluate(() => ({ local: localStorage.getItem('jt.token'), session: sessionStorage.getItem('jt.token') }));
  expect(where).toEqual({ local: null, session: TOKEN });
});

test('failed save rolls back and shows an inline error', async ({ page }) => {
  const { fake } = await setup(page);
  fake.beforePut = (path) => (path === 'data/jobs.json' ? { status: 500, message: 'boom' } : undefined);
  await openAsOwner(page);
  const select = page.getByLabel('Status: Legal Secretary');
  await select.selectOption('Interview');
  await expect(page.locator('.save-ind')).toHaveText('Save failed');
  await expect(select).toHaveValue('To apply');
  await expect(page.getByRole('alert')).toContainText('Could not save status');
  expect(fake.read<JobsFile>('data/jobs.json').jobs.find((j) => j.id === 'j_gamma')!.status).toBe('To apply');
});

test('the simple login shows everything read-only from data.json, without the API', async ({ page }) => {
  const { fake, allUrls, cspErrors } = await setup(page);
  await page.goto('/');
  await login(page, { username: ' Lisinda ' });
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
  await expect(page.getByText('PA to the Managing Director')).toBeVisible();
  // Status and notes are visible as text; nothing is editable.
  await expect(page.getByText('Ask about hybrid')).toBeVisible();
  // (The closing-date filter is the only select left.)
  await expect(page.locator('select.status-select')).toHaveCount(0);
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.locator('.status-badge').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add job' })).toHaveCount(0);
  await expect(page.getByText(/Updated 5 min ago/)).toBeVisible();
  expect(fake.urls).toHaveLength(0);
  expect(allUrls.filter((u) => u.includes('api.github.com'))).toHaveLength(0);
  expect(await page.content()).not.toContain(PASSWORD);
  expect(cspErrors).toEqual([]);
});

test('wrong password or username shows a generic error and loads no data', async ({ page }) => {
  const { fake, allUrls } = await setup(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

  const t0 = Date.now();
  await login(page, { password: 'not-the-password' });
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password');
  expect(Date.now() - t0).toBeGreaterThanOrEqual(600);

  await login(page, { username: 'someone-else' });
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password');

  await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Alpha Ltd');
  expect(fake.urls).toHaveLength(0);
  expect(allUrls.filter((u) => u.includes('data.json') || u.includes('api.github.com'))).toHaveLength(0);
});

test('keep me signed in survives a reload, and Sign out clears storage', async ({ page }) => {
  await setup(page);
  await openAsViewer(page, true);
  expect(await page.evaluate(() => localStorage.getItem('jt.viewer'))).toBe('1');

  await page.reload();
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  const left = await page.evaluate(() =>
    ['jt.token', 'jt.repo', 'jt.viewer'].flatMap((k) => [localStorage.getItem(k), sessionStorage.getItem(k)]),
  );
  expect(left).toEqual([null, null, null, null, null, null]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('a missing data.json shows a friendly error', async ({ page }) => {
  await setup(page, { data: 'missing' });
  await page.goto('/');
  await login(page);
  await expect(page.getByRole('alert')).toContainText("couldn't be loaded");
});

test('a token GitHub rejects explains the problem and offers Sign out', async ({ page }) => {
  const { fake } = await setup(page);
  fake.failAll = 401;
  await page.goto('/');
  await tokenSignIn(page);
  await expect(page.getByRole('alert')).toContainText('401');
  expect(await page.content()).not.toContain(TOKEN);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });

  test('login screen fits without horizontal scroll', async ({ page }) => {
    await setup(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    const h = await page.getByRole('button', { name: 'Sign in' }).evaluate((b) => b.getBoundingClientRect().height);
    expect(h).toBeGreaterThanOrEqual(40);
  });

  test('renders stacked cards without horizontal scroll', async ({ page }) => {
    await setup(page);
    await openAsViewer(page);
    await expect(page.locator('.job-card').first()).toBeVisible();
    await expect(page.locator('tr[data-job-id]')).toHaveCount(0);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    // Summary cards sit in two columns.
    const boxes = await page.locator('.summary-card').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().top));
    expect(boxes[0]).toBe(boxes[1]);
  });
});
