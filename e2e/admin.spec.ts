import { test, expect } from '@playwright/test';

/**
 * Read-only admin panel checks. Signing in is the only write. Runs only when a login is given:
 *   E2E_ADMIN_USER=... E2E_ADMIN_PASS=... npm run test:e2e
 */
const user = process.env.E2E_ADMIN_USER;
const pass = process.env.E2E_ADMIN_PASS;

const PAGES = ['', '/bookings', '/blocks', '/catalog', '/coupons', '/enquiries', '/gallery', '/promotions', '/revenue', '/settings', '/staff', '/website', '/whatsapp'];

test('admin: sign in, then every page loads quickly and cleanly', async ({ page }) => {
  test.skip(!user || !pass, 'set E2E_ADMIN_USER and E2E_ADMIN_PASS');
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${page.url()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error ${page.url()}: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });

  await page.goto('/admin/login', { waitUntil: 'networkidle' });
  await page.locator('input:not([type=password])').first().fill(user!);
  await page.locator('input[type=password]').fill(pass!);
  await page.locator('button[type=submit]').click();
  await expect(page).not.toHaveURL(/login/);

  const timings: string[] = [];
  for (const p of PAGES) {
    const t = Date.now();
    await page.goto(`/admin${p}`, { waitUntil: 'networkidle' });
    const ms = Date.now() - t;
    await expect(page).not.toHaveURL(/login/);
    await expect(page.locator('h1').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) problems.push(`/admin${p} is ${overflow}px wider than the screen`);
    const text = await page.locator('body').innerText();
    if (/recliner|\b4K\b/i.test(text)) problems.push(`/admin${p} still says recliner or 4K`);
    timings.push(`/admin${p} ${ms}ms`);
  }
  console.log(timings.join('\n'));
  expect(problems).toEqual([]);
});
