import { expect, test } from '@playwright/test';
import { signInLocalTestCustomer } from './authHelpers';

test.describe('Mobile SF Directory & Auth', () => {
  test('requires Google for customers (local test customer offline), trade filters, search, and price/rating sorting', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: /Plumbers, HVAC & electricians near you/i })).toBeVisible();
    await signInLocalTestCustomer(page, 'alex');

    const tabs = page.getByRole('navigation', { name: 'Customer tabs' });
    await expect(tabs.getByRole('button')).toHaveText(['Pros', 'Chats', 'Visits']);
    await expect(page.getByRole('heading', { name: 'Pros near you (9)' })).toBeVisible();

    await page.getByRole('button', { name: 'Plumbers (3)' }).click();
    await expect(page.getByRole('heading', { name: 'Pros near you (3)' })).toBeVisible();
    await expect(page.getByText(/Inner Sunset, San Francisco/)).toBeVisible();
    await expect(page.getByText(/Castro, San Francisco/)).toBeVisible();
    await expect(page.getByText(/North Beach, San Francisco/)).toBeVisible();
    await expect(page.getByText(/1340 Irving St/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Cheapest' }).click();
    const firstPlumberCard = page.locator('.ss-pro-card').first();
    await expect(firstPlumberCard).toContainText('North Beach Pipe & Gas');
    await expect(firstPlumberCard).toContainText('$79');
    await expect(firstPlumberCard.getByRole('button', { name: 'Call Leo' })).toBeVisible();
    await expect(firstPlumberCard.getByRole('button', { name: 'AI receptionist' })).toBeVisible();
    await expect(page.getByText(/\+1 415/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Electricians (3)' }).click();
    await page.getByRole('button', { name: 'Top rated' }).click();
    await expect(page.locator('.ss-pro-card').first()).toContainText('SoMa Spark Electrical');

    await page.getByRole('button', { name: 'All (9)' }).click();
    await page.getByLabel('Search pros').fill('2415 Valencia St');
    await expect(page.getByRole('heading', { name: 'Pros near you (1)' })).toBeVisible();
    await expect(page.locator('.ss-pro-card').first()).toContainText('Elena Morales');

    expect(pageErrors).toEqual([]);
  });
});
