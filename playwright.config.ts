import { createHash } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// Must match PASSWORD in tests/e2e/auth.ts.
const TEST_PASSWORD_SHA256 = createHash('sha256').update('test-pass-123').digest('hex');

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'off',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    env: { JT_LOGIN_PASSWORD_SHA256: TEST_PASSWORD_SHA256 },
    timeout: 120_000,
  },
});
