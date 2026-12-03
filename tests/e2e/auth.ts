import { expect, type Page } from '@playwright/test';
import { buildPublishedData } from '../../shared/publish.ts';
import { checks, config, history, jobs } from './fixtures.ts';

export const TOKEN = 'github_pat_TEST_e2e_0123456789';

export const PUBLISHED_AT = new Date(Date.now() - 5 * 60_000).toISOString();

/** Serve ./data.json (the published copy) from the fixtures, or a 404. */
export async function serveData(page: Page, mode: 'ok' | 'missing' = 'ok') {
  await page.route('**/data.json', (route) =>
    mode === 'missing'
      ? route.fulfill({ status: 404, body: 'not found' })
      : route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(buildPublishedData(config, jobs, checks, history, PUBLISHED_AT)),
        }),
  );
}

/** Owner path: open the owner dialog from the public view (or the error screen) and sign in with a token. */
export async function tokenSignIn(page: Page, opts: { keep?: boolean } = {}) {
  await page.getByRole('button', { name: /^(Owner: )?Edit( with a GitHub token)?$/ }).click();
  const field = page.getByLabel('GitHub token');
  await expect(field).toBeVisible();
  await field.fill(TOKEN);
  if (opts.keep) await page.locator('.advanced').getByLabel('Keep me signed in on this device').check();
  await page.getByRole('button', { name: 'Use this token' }).click();
}
