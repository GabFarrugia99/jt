import { createHash } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { buildPublishedData } from '../../shared/publish.ts';
import { checks, config, history, jobs } from './fixtures.ts';

export const TOKEN = 'github_pat_TEST_e2e_0123456789';
export const USERNAME = 'lisinda';
/** The e2e build uses this password: playwright.config.ts passes its hash as JT_LOGIN_PASSWORD_SHA256. */
export const PASSWORD = 'test-pass-123';
export const PASSWORD_SHA256 = createHash('sha256').update(PASSWORD).digest('hex');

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

/** Fill and submit the simple login form. */
export async function login(page: Page, opts: { username?: string; password?: string; keep?: boolean } = {}) {
  const form = page.locator('form.login-form');
  await form.getByLabel('Username').fill(opts.username ?? USERNAME);
  await form.getByLabel('Password').fill(opts.password ?? PASSWORD);
  if (opts.keep) await form.getByLabel('Keep me signed in on this device').check();
  await form.getByRole('button', { name: 'Sign in' }).click();
}

/** Owner path: open the token option on the login screen and sign in with a token. */
export async function tokenSignIn(page: Page, opts: { keep?: boolean } = {}) {
  await page.getByRole('button', { name: 'Owner: edit with a GitHub token' }).click();
  const field = page.getByLabel('GitHub token');
  await expect(field).toBeVisible();
  await field.fill(TOKEN);
  if (opts.keep) await page.locator('.advanced').getByLabel('Keep me signed in on this device').check();
  await page.getByRole('button', { name: 'Use this token' }).click();
}
