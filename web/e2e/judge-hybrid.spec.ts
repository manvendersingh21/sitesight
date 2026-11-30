import { expect, test } from '@playwright/test';

test.describe('Judge flows: /app on desktop, 1-click demo sign-in, and the Dead-Zone simulator', () => {
  test('desktop /app opens the app instead of reloading the landing page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Plumbers, HVAC & electricians near you/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /I need a contractor/i })).toBeVisible();
  });

  test('1-click judge demo sign-in is customer-only and says when it is local-only', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /I need a contractor/i }).click();
    await page.getByTestId('judge-demo-signin-customer').click();
    await expect(page.getByRole('navigation', { name: 'Customer tabs' })).toBeVisible();
    await expect(page.getByTestId('judge-demo-local-only')).toContainText(/local-only/i);

    await page.goto('/contractor', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Contractor sign in' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Judge Demo/i })).toHaveCount(0);
    await expect(page.getByRole('form', { name: 'Developer login' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Hybrid AI Lab Dead-Zone simulator routes strictly on-device', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Hybrid AI Lab', exact: true }).click();

    await page.getByRole('button', { name: 'Simulate Dead-Zone' }).click();
    await expect(page.getByTestId('inspector-connectivity')).toContainText('DeadZone (offline)');
    await expect(page.getByRole('button', { name: 'Dead-Zone Simulated' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('inspector-predicted-source')).not.toHaveText('IN_CLOUD');
    await expect(page.getByTestId('lab-app-check-status')).toContainText(/App Check:/);
  });
});
