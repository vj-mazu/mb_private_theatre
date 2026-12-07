import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests for the public website. Run against a running server:
 *   E2E_URL=http://localhost:3106 npx playwright test
 * Uses the Microsoft Edge already installed on Windows (no browser download needed).
 * The tests only read: they never submit a booking or change data.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_URL || 'http://localhost:3106',
    channel: 'msedge',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1400, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'msedge' } },
  ],
});
