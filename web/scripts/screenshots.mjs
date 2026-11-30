import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Read-only browser review. No intercepted responses, test customer data, token,
// or submitted service requests. Run with the Vite server already listening.
const base = process.env.SITESIGHT_REVIEW_URL || 'http://127.0.0.1:5173';
const output = fileURLToPath(new URL('../artifacts/screenshots/', import.meta.url));
await mkdir(output, { recursive: true });

const linuxChromium = '/usr/bin/chromium';
const launchOptions = existsSync(linuxChromium)
  ? {
      headless: true,
      executablePath: linuxChromium,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    }
  : { headless: true };

const browser = await chromium.launch(launchOptions);
const report = {
  base,
  generated_at: new Date().toISOString(),
  mock_responses: false,
  submissions: 0,
  screenshots: [],
  checks: [],
  errors: [],
};

try {
  for (const [name, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => report.errors.push(error.message));
    page.on('request', (request) => {
      if (request.method() === 'POST') report.submissions++;
    });

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /Home, in/ }).waitFor();
    assert.equal(
      await page.locator('a[href^="tel:"], a[href^="sms:"]').count(),
      0,
      'Unconfigured phone links must remain hidden',
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      `${name}: horizontal overflow`,
    );

    await page.screenshot({ path: `${output}${name}-home.png`, fullPage: true });
    report.screenshots.push(`${name}-home.png`);

    await page.screenshot({ path: `${output}${name}-hero.png` });
    report.screenshots.push(`${name}-hero.png`);

    await page.getByRole('link', { name: 'Request plumbing service' }).click();
    assert.equal(await page.getByLabel(/Service type/).inputValue(), 'plumbing');
    await page.locator('.form-card').screenshot({ path: `${output}${name}-request-form.png` });
    report.screenshots.push(`${name}-request-form.png`);

    // Exercise a real local preview without sending the image or customer data.
    await page.getByLabel(/Add a photo/).setInputFiles({
      name: 'preview-check.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    });
    await page.getByAltText('Selected service request attachment').waitFor();
    assert.equal(
      await page
        .getByAltText('Selected service request attachment')
        .evaluate((img) => img.complete && img.naturalWidth > 0),
      true,
    );
    await page.getByRole('button', { name: 'Remove photo' }).click();
    assert.equal(await page.getByAltText('Selected service request attachment').count(), 0);

    if (name === 'mobile') {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'How it works' }).click();
      assert.equal(await page.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'), 'false');
    }

    await page.goto(`${base}/contractor`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      `${name} login: horizontal overflow`,
    );
    await page.screenshot({ path: `${output}${name}-contractor-login.png`, fullPage: true });
    report.screenshots.push(`${name}-contractor-login.png`);

    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    report.checks.push(
      `${name}: layout, service selection, image preview/removal, hidden phone links, contractor route, no browser storage`,
    );
    await context.close();
  }

  const page = await browser.newPage();
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base, { waitUntil: 'networkidle' });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      `Overflow at ${width}px`,
    );
    report.checks.push(`No horizontal overflow at ${width}px`);
  }

  assert.deepEqual(report.errors, []);
  assert.equal(report.submissions, 0);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await writeFile(`${output}review.json`, `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}
