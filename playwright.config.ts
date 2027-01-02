import { defineConfig, devices } from '@playwright/test';

// Runs against the built page. Needs scripts/bundle.py and scripts/results.py first.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  workers: 1,
  timeout: 180_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    // BROWSER_CHANNEL=msedge (or chrome) uses an installed browser instead of downloading Playwright's.
    channel: process.env.BROWSER_CHANNEL,
    baseURL: 'http://localhost:4173',
    // So a missing button fails at once. Waits for the download set their own limit.
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
  },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: false },
});
