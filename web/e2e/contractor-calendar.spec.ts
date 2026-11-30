import { expect, test } from '@playwright/test';
import { signInDevContractor, signInLocalTestCustomer } from './authHelpers';

test.describe('Contractor In-App Calendar', () => {
  test('an AI receptionist call lands on the plumber calendar at the next free slot', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      timezoneId: 'America/Los_Angeles',
    });
    await ctx.clock.install({ time: new Date('2026-11-24T09:05:00-08:00') });
    const proPage = await ctx.newPage();
    const custPage = await ctx.newPage();
    const pageErrors: string[] = [];
    proPage.on('pageerror', (err) => pageErrors.push(err.message));
    custPage.on('pageerror', (err) => pageErrors.push(err.message));

    await proPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInDevContractor(proPage, 'leo');
    await expect(proPage.locator('.ss-topbar')).toContainText('Leo Gallagher');

    const tabs = proPage.getByRole('navigation', { name: 'Contractor tabs' });
    await expect(tabs.getByRole('button')).toHaveText(['Alerts', 'Chats', 'Calendar', 'Bills', 'Tech Help']);
    await tabs.getByRole('button', { name: 'Calendar' }).click();
    await expect(proPage.getByRole('heading', { name: 'November 2026' })).toBeVisible();
    await expect(proPage.getByTestId('cal-today-count')).toHaveText('0 clients');

    await custPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInLocalTestCustomer(custPage, 'alex');
    await custPage.getByRole('button', { name: 'Plumbers (3)' }).click();
    await custPage.locator('.ss-pro-card', { hasText: 'Leo Gallagher' }).getByRole('button', { name: 'AI receptionist' }).click();
    const callDialog = custPage.getByRole('dialog', { name: 'AI receptionist call' });
    await expect(callDialog).toBeVisible();
    await callDialog.getByLabel('Message the AI receptionist').fill('Kitchen drain backing up into the sink');
    await callDialog.getByRole('button', { name: 'Send' }).click();
    await expect(callDialog).toContainText('Kitchen drain backing up into the sink');
    await callDialog.getByRole('button', { name: 'End call' }).click();
    await expect(callDialog).toBeHidden();

    await proPage.getByRole('gridcell', { name: 'Tue, Nov 24: 1 client' }).click();
    await expect(proPage.getByTestId('cal-today-count')).toHaveText('1 client');
    const visit = proPage.locator('.mapp-cal-visit').first();
    await expect(visit).toContainText('10:00 AM – 12:00 PM');
    await expect(visit).toContainText('Alex Mercer');
    await expect(visit).toContainText('AI call request');
    await proPage.screenshot({ path: test.info().outputPath('contractor-calendar-today.png'), fullPage: true });

    await proPage.getByRole('button', { name: 'Next month' }).click();
    await expect(proPage.getByRole('heading', { name: 'December 2026' })).toBeVisible();
    await proPage.getByRole('button', { name: 'Jump to today' }).click();
    await expect(proPage.getByRole('heading', { name: 'November 2026' })).toBeVisible();

    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
