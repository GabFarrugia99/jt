import { expect, test, type Page } from '@playwright/test';
import type { HistoryFile, Job, JobsFile } from '../../shared/types.ts';
import { FakeGitHub } from './fake-github.ts';
import { initialFiles } from './fixtures.ts';

const TOKEN = 'github_pat_TESTONLY_0123456789abcdefSECRET';

async function setup(page: Page, opts: { token?: string | null } = {}) {
  const token = opts.token === undefined ? TOKEN : opts.token;
  const fake = new FakeGitHub(initialFiles());
  await fake.install(page);
  if (token) await page.addInitScript((t) => localStorage.setItem('jt.token', t), token);
  const allUrls: string[] = [];
  const cspErrors: string[] = [];
  page.on('request', (r) => allUrls.push(r.url()));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) cspErrors.push(m.text());
  });
  return { fake, allUrls, cspErrors };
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

  await page.goto('/');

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
  expect(cspErrors).toEqual([]);
});

test('failed save rolls back and shows an inline error', async ({ page }) => {
  const { fake } = await setup(page);
  fake.beforePut = (path) => (path === 'data/jobs.json' ? { status: 500, message: 'boom' } : undefined);
  await page.goto('/');
  const select = page.getByLabel('Status: Legal Secretary');
  await select.selectOption('Interview');
  await expect(page.locator('.save-ind')).toHaveText('Save failed');
  await expect(select).toHaveValue('To apply');
  await expect(page.getByRole('alert')).toContainText('Could not save status');
  expect(fake.read<JobsFile>('data/jobs.json').jobs.find((j) => j.id === 'j_gamma')!.status).toBe('To apply');
});

test('no token shows the connect screen with no data', async ({ page }) => {
  const { fake } = await setup(page, { token: null });
  await page.goto('/');
  await expect(page.getByText('Connect your token')).toBeVisible();
  await expect(page.getByRole('link', { name: /fine-grained token/ }).first()).toHaveAttribute(
    'href',
    'https://github.com/settings/personal-access-tokens/new',
  );
  expect(fake.urls).toHaveLength(0);
  await expect(page.locator('body')).not.toContainText('Alpha Ltd');
});

test('a rejected token explains the problem', async ({ page }) => {
  const { fake } = await setup(page);
  fake.failAll = 401;
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('401');
  // Only the last 4 characters of the saved token are ever shown.
  await expect(page.getByPlaceholder(/Saved token ••••CRET/)).toBeVisible();
  expect(await page.content()).not.toContain(TOKEN);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });

  test('renders stacked cards without horizontal scroll', async ({ page }) => {
    await setup(page);
    await page.goto('/');
    await expect(page.locator('.job-card').first()).toBeVisible();
    await expect(page.locator('tr[data-job-id]')).toHaveCount(0);
    await expect(page.getByLabel('Status: PA to the Managing Director')).toBeVisible();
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
