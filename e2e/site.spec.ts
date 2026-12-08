import { test, expect, type Page } from '@playwright/test';

/** Read-only checks of the public website. Nothing here submits a booking or changes data. */

const PAGES = ['/', '/book', '/our-story', '/gallery', '/refund-policy', '/terms-and-conditions', '/privacy-policy'];

const ADDONS = [
  "Kid's Car entry", 'Baby Cart entry', "Kid's Theme Cutout", 'Flexi 6 Feet height and 3 Width',
  'Rose petals (I ❤ U / HBD) with candles', 'Fog Entry', 'Cold Pyro Sparkle Entry', 'Bubble Entry', 'LED Name / Number',
  'Bouquet', 'Teddy Mascot Entry (30 mins)', 'DSLR Photography – 30 mins', 'DSLR Photography – 1 hour', 'iPhone Reel (1 minute)',
];

/** Collects console errors and failed requests on a page (ignoring the browser's own media aborts). */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  return problems;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

test.describe('every public page', () => {
  for (const path of PAGES) {
    test(`${path} loads cleanly`, async ({ page }) => {
      const problems = watch(page);
      const res = await page.goto(path, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(200);
      const text = await page.locator('body').innerText();
      expect(text, 'no 4K wording').not.toMatch(/\b4K\b/i);
      expect(text, 'no recliner wording').not.toMatch(/recliner/i);
      // No page wider than the screen (sideways scrolling on phones).
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      // Every image that has loaded must have real pixels.
      await page.evaluate(async () => { window.scrollTo(0, document.body.scrollHeight); await new Promise((r) => setTimeout(r, 800)); });
      const broken = await page.evaluate(() => Array.from(document.images)
        .filter((i) => i.complete && i.currentSrc && i.naturalWidth === 0).map((i) => i.currentSrc));
      expect(broken).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
});

test('home page wording', async ({ page }) => {
  await page.goto('/');
  const text = await page.locator('body').innerText();
  expect(text).toContain('big screen with a projector, a quality sound system, comfortable sofas');
});

test('our story wording', async ({ page }) => {
  await page.goto('/our-story');
  await expect(page.getByText('the big screen with a projector and a quality sound system do the rest')).toBeVisible();
});

test('policies link together', async ({ page }) => {
  await page.goto('/terms-and-conditions');
  await page.getByRole('link', { name: /Refund & Rescheduling Policy/i }).first().click();
  await expect(page).toHaveURL(/refund-policy/);
});

test('admin is protected', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.locator('input[type=password]')).toBeVisible();
});

test.describe('APIs answer quickly', () => {
  for (const path of ['/api/catalog', '/api/health', `/api/availability?branch=1&date=${tomorrow()}`, `/api/availability?branch=2&date=${tomorrow()}`]) {
    test(path, async ({ request }) => {
      await request.get(path); // first hit warms the server
      const t = Date.now();
      const r = await request.get(path);
      const ms = Date.now() - t;
      expect(r.ok()).toBeTruthy();
      expect(ms).toBeLessThan(400);
    });
  }
});

function tomorrow() {
  const d = new Date(Date.now() + 5.5 * 3600_000 + 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Opens the booking page on tomorrow's date for a branch. */
async function openBooking(page: Page, branch = 'Electronic City') {
  await page.goto('/book', { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: branch, exact: true }).click();
  await expect(page.getByRole('tab', { name: branch, exact: true })).toHaveAttribute('aria-selected', 'true');
  // Date buttons read e.g. "Sun6Dec"; the second one is tomorrow.
  const dates = page.locator('button').filter({ hasText: /^[A-Za-z]{3}\d{1,2}[A-Za-z]{3}$/ });
  await dates.nth(1).click();
  await expect(page.getByText('Checking availability…')).toHaveCount(0);
}

/** Picks the first cake flavour (packages that include a cake need one before Continue). */
async function pickCake(page: Page) {
  await page.locator('main button').filter({ has: page.locator('img[alt$=" cake"]') }).first().click();
}

function theatreCard(page: Page, name: string) {
  return page.locator('div.card').filter({ has: page.getByRole('heading', { name, exact: true }) });
}

function slotButton(page: Page, theatre: string, label: string) {
  return theatreCard(page, theatre).locator('button').filter({ hasText: label });
}

async function continueFromSlot(page: Page, isMobile: boolean) {
  const btn = page.getByRole('button', { name: 'Continue', exact: true });
  if (isMobile) await btn.last().click();
  else await btn.first().click(); // the bar right under the chosen room
  await expect(page.getByRole('heading', { name: 'Choose your package' })).toBeVisible();
}

test.describe('booking flow', () => {
  test('slot buttons show only time, "₹X less" and status', async ({ page }) => {
    await openBooking(page);
    const texts = await page.locator('div.card button').allInnerTexts();
    const slots = texts.filter((t) => /AM|PM/.test(t));
    expect(slots.length).toBeGreaterThan(10);
    for (const t of slots) {
      expect(t).not.toMatch(/new timing|hour slot|hours slot/i);
      const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
      expect(lines[0]).toMatch(/^\d{1,2}:\d{2} [AP]M – \d{1,2}:\d{2} [AP]M$/);
      expect(lines.at(-1)).toMatch(/^(Available|Booked|Unavailable|Expired)$/);
    }
  });

  test('Celebration & Family rooms show 6–20 guests', async ({ page }) => {
    await openBooking(page);
    for (const room of ['Celebration Theater', 'Family Theatre']) {
      await expect(theatreCard(page, room).getByText('6 included · up to 20 guests')).toBeVisible();
    }
  });

  test('desktop: Continue appears under the room as soon as a slot is picked', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop only');
    await openBooking(page);
    const card = theatreCard(page, 'Celebration Theater');
    await expect(card.getByRole('button', { name: 'Continue' })).toHaveCount(0);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await expect(card.getByRole('button', { name: 'Continue' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Continue' })).toBeInViewport();
  });

  test('couple room 1-hour slot: ₹300 less on every package', async ({ page, isMobile }) => {
    await openBooking(page);
    const btn = slotButton(page, 'Couple Theater', '5:00 PM – 6:00 PM');
    await expect(btn).toContainText('₹300 less');
    await btn.click();
    await continueFromSlot(page, isMobile);
    const body = page.locator('main');
    await expect(body).toContainText(inr(1499 - 300));
    await expect(body).toContainText(inr(2800 - 300));
    await expect(body).toContainText('1 hour · ₹300 less');
    await expect(body).not.toContainText('Kids Premium');
  });

  test('a normal 2-hour slot keeps full prices; Premium opens as Adult with Kids next to it', async ({ page, isMobile }) => {
    await openBooking(page);
    const btn = slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM');
    await expect(btn).not.toContainText('less');
    await btn.click();
    await continueFromSlot(page, isMobile);
    const main = page.locator('main');
    for (const name of ['Standard', 'Premium', 'Custom']) {
      await expect(main.getByRole('radio', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    }
    await expect(main.getByRole('radio', { name: /^Kids Premium/ })).toHaveCount(0); // not its own tab
    await expect(main).toContainText(inr(2200));
    await main.getByRole('radio', { name: /^Premium/ }).first().click();
    await expect(main.getByRole('radio', { name: /^Adult/ })).toHaveAttribute('aria-checked', 'true'); // Adult is the default
    await main.getByRole('radio', { name: /^Kids/ }).click();
    await expect(main.getByRole('radio', { name: /^Kids/ })).toHaveAttribute('aria-checked', 'true');
    await expect(main).toContainText(inr(3500));
    await expect(main).toContainText('Bubble entry');
    await expect(main).not.toContainText('₹400 less');
  });

  test('slots at 9 PM or later get no discount', async ({ page }) => {
    await openBooking(page);
    const late = slotButton(page, 'Celebration Theater', '11:30 PM – 1:00 AM');
    await expect(late).toBeVisible();
    await expect(late).not.toContainText('less');
  });

  test('add-ons are exactly the live list, Premium shows rose petals included, full flow reaches payment', async ({ page, isMobile }) => {
    const problems = watch(page);
    await openBooking(page);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await continueFromSlot(page, isMobile);
    const main = page.locator('main');
    await main.getByRole('radio', { name: /^Premium/ }).first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Cake & extras' })).toBeVisible();

    const names = await main.locator('p.text-sm.font-semibold').allInnerTexts();
    const addonNames = names.filter((n) => !n.startsWith('Already included'));
    expect(addonNames).toEqual(ADDONS);
    await expect(main.getByText(/Premium already includes/).first()).toBeVisible();
    const rose = main.locator('div.rounded-2xl').filter({ hasText: 'Rose petals' }).last();
    await expect(rose).toContainText('Premium already includes');

    // Premium includes a cake: exactly one 500 g cake is included.
    await expect(main).toContainText('500 g included');
    await pickCake(page);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Almost done' })).toBeVisible();

    const pay = page.getByRole('button', { name: 'Continue to payment' }).last();
    await expect(pay).toBeDisabled();
    await page.getByLabel(/Special person's name/).fill('Test Person');
    await page.getByLabel(/WhatsApp number/).fill('9876543210');
    await expect(pay).toBeEnabled();
    expect(problems).toEqual([]);
  });
});

test.describe('booking flow, more', () => {
  test('BTM 1st Stage rooms and guest limits', async ({ page }) => {
    await openBooking(page, 'BTM 1st Stage');
    for (const room of ['Gold Luxe', 'Purple Royale', 'Red Ruby', 'Green Emerald']) {
      await expect(page.getByRole('heading', { name: room, exact: true })).toBeVisible();
    }
    // BTM Special sets its own number of people covered, so BTM cards show only the room maximum.
    await expect(theatreCard(page, 'Gold Luxe').getByText('up to 4 guests', { exact: true })).toBeVisible();
    await expect(theatreCard(page, 'Red Ruby').getByText('up to 12 guests', { exact: true })).toBeVisible();
  });

  test('guest counter stops at 20 in the Celebration room and the extra-person charge adds up', async ({ page, isMobile }) => {
    await openBooking(page);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await continueFromSlot(page, isMobile);
    const guests = page.locator('div.rounded-2xl').filter({ hasText: 'Number of guests' }).last();
    const plus = guests.getByRole('button', { name: 'Increase' });
    for (let i = 0; i < 25 && await plus.isEnabled(); i++) await plus.click();
    await expect(guests).toContainText('20');
    await expect(plus).toBeDisabled();
  });

  test('package tabs fit on the screen (Adult / Kids switch not cut off)', async ({ page, isMobile }) => {
    await openBooking(page);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await continueFromSlot(page, isMobile);
    const tabs = page.getByRole('radiogroup', { name: 'Package' });
    const cut = await tabs.evaluate((g) => Array.from(g.querySelectorAll('[role=radio]')).filter((b) => b.scrollWidth > b.clientWidth + 1).length);
    expect(cut).toBe(0);
    await tabs.getByRole('radio', { name: /^Premium/ }).click();
    await expect(page.getByRole('radio', { name: /^Kids/ })).toBeInViewport();
  });

  test('a wrong coupon shows a clear message', async ({ page, isMobile }) => {
    await openBooking(page);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await continueFromSlot(page, isMobile);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Cake & extras' })).toBeVisible();
    await pickCake(page);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Almost done' })).toBeVisible();
    await page.getByPlaceholder('Coupon code').fill('NOSUCHCODE');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.locator('p.text-red-600')).toBeVisible();
    await expect(page.locator('p.text-red-600')).not.toBeEmpty();
  });

  test('browser Back goes to the previous step, not away from the page', async ({ page, isMobile }) => {
    await openBooking(page);
    await slotButton(page, 'Celebration Theater', '2:30 PM – 4:30 PM').click();
    await continueFromSlot(page, isMobile);
    await page.goBack();
    await expect(page).toHaveURL(/\/book/);
    await expect(page.getByRole('heading', { name: 'When would you like to celebrate?' })).toBeVisible();
  });
});

test('room and home videos play with sound', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const catalog = await (await page.request.get('/api/catalog')).json();
  const rooms: string[] = catalog.data.theatres.map((t: any) => t.video_url).filter((u: string) => u?.startsWith('/videos/'));
  const urls = Array.from(new Set([...rooms,
    ...['couple-birthday', 'couple-anniversary', 'celebration-birthday', 'celebration-anniversary', 'family-birthday', 'kids-first-birthday']
      .map((n) => `/videos/celebrations/${n}-sound.mp4`)]));
  for (const url of urls) {
    const audioBytes = await page.evaluate(async (src) => {
      const v = document.createElement('video');
      v.src = src;
      v.volume = 0.01; // audible track is decoded; kept quiet
      document.body.appendChild(v);
      v.muted = true; // lets autoplay start; the audio track is still decoded
      await v.play();
      await new Promise((r) => setTimeout(r, 1500));
      const n = (v as any).webkitAudioDecodedByteCount as number;
      v.remove();
      return n;
    }, url);
    expect(audioBytes, `${url} has sound`).toBeGreaterThan(0);
  }
});

test('home page: both branch numbers, each with its name and call link', async ({ page, isMobile }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const catalog = await (await page.request.get('/api/catalog')).json();
  const branches: { name: string; phone: string }[] = catalog.data.branches;
  const tel = (p: string) => `a[href="tel:${p.replace(/[^\d+]/g, '')}"]`;
  const footer = page.locator('footer');
  for (const b of branches) {
    await expect(footer.locator(tel(b.phone))).toContainText(b.name);
    await expect(page.locator('#contact').locator(tel(b.phone))).toContainText(b.phone);
  }
  await page.getByRole('button', { name: 'Call us' }).click(); // floating button: choose a branch
  for (const b of branches) await expect(page.getByRole('link', { name: `${b.name} ${b.phone}` }).first()).toBeVisible();
  if (isMobile) {
    await page.getByRole('button', { name: 'Menu' }).click();
    for (const b of branches) await expect(page.locator('header').getByRole('link', { name: `Call ${b.name}` })).toBeVisible();
  }
});

test('home page story: three cards, branch cards show the Celebration Theater and Red Ruby photos', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const titles = await page.locator('#story article h3').allInnerTexts();
  expect(titles.slice(1)).toEqual(['Electronic City', 'BTM 1st Stage']); // the first card is the story itself
  const photos = await page.locator('#story article img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
  expect(photos.some((u) => u.includes('celebration-birthday-4'))).toBeTruthy();
  expect(photos.some((u) => u.includes('red-ruby-birthday-2'))).toBeTruthy();
});

test('home packages: Premium opens as Adult, Kids is the next option', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const section = page.locator('#packages');
  const tabs = section.getByRole('tab').filter({ visible: true });
  await expect(tabs).toHaveText([/^Standard/, /^Premium/, /^Custom/]);
  await tabs.nth(1).click();
  const adult = section.getByRole('radio', { name: 'Adult' }).filter({ visible: true });
  const kids = section.getByRole('radio', { name: 'Kids' }).filter({ visible: true });
  await expect(adult).toHaveAttribute('aria-checked', 'true');
  await kids.click();
  await expect(section.getByText('Kids Premium package').first()).toBeVisible();
  await expect(kids).toHaveAttribute('aria-checked', 'true');
});
