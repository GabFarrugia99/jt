// Test helper: a real auth.json made with shared/vault.ts, served with page.route.
import type { Page } from '@playwright/test';
import { encryptVault, type VaultFile } from '../../shared/vault.ts';

export const USERNAME = 'lisinda';
export const PASSWORD = 'e2e-correct-password-123';
export const TOKEN = 'github_pat_TESTONLY_0123456789abcdefSECRET';

let cached: Promise<VaultFile> | null = null;
export function testVault(): Promise<VaultFile> {
  cached ??= encryptVault({ token: TOKEN, owner: 'GabFarrugia99', repo: 'jt', branch: 'main' }, USERNAME, PASSWORD);
  return cached;
}

/** Serve auth.json: the test vault, or a 404 when the site is "not configured". */
export async function serveAuth(page: Page, mode: 'ok' | 'missing' = 'ok'): Promise<void> {
  const vault = mode === 'ok' ? await testVault() : null;
  await page.route('**/auth.json', (route) =>
    vault
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(vault) })
      : route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }),
  );
}

export async function login(page: Page, opts: { username?: string; password?: string; keep?: boolean } = {}) {
  await page.getByLabel('Username').fill(opts.username ?? USERNAME);
  await page.getByLabel('Password', { exact: true }).fill(opts.password ?? PASSWORD);
  if (opts.keep) await page.getByLabel('Keep me signed in on this device').check();
  await page.getByRole('button', { name: 'Sign in' }).click();
}
