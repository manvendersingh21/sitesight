import { expect, test } from '@playwright/test';
import { signInDevContractor, signInLocalTestCustomer } from './authHelpers';

test.describe('Two-phone in-app direct call', () => {
  test('customer calls the contractor in the app, the contractor answers, both connect, the customer hangs up', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
    const proPage = await ctx.newPage();
    const custPage = await ctx.newPage();
    const pageErrors: string[] = [];
    proPage.on('pageerror', (err) => pageErrors.push(err.message));
    custPage.on('pageerror', (err) => pageErrors.push(err.message));

    await proPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInDevContractor(proPage, 'leo');
    await expect(proPage.locator('.ss-topbar')).toContainText('Leo Gallagher');

    await custPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInLocalTestCustomer(custPage, 'alex');
    await custPage.getByRole('button', { name: 'Plumbers (3)' }).click();
    await custPage.locator('.ss-pro-card', { hasText: 'Leo Gallagher' }).getByRole('button', { name: 'Call Leo' }).click();

    const callerDialog = custPage.getByRole('dialog', { name: 'In-app call' });
    await expect(callerDialog).toBeVisible();
    await expect(callerDialog.getByRole('status')).toHaveText('Calling…');

    const incoming = proPage.getByRole('dialog', { name: 'Incoming call' });
    await expect(incoming).toContainText('Alex Mercer');
    await incoming.getByRole('button', { name: 'Answer' }).click();
    await expect(incoming).toBeHidden();

    const proDialog = proPage.getByRole('dialog', { name: 'In-app call' });
    await expect(proDialog.getByRole('status')).toHaveText(/^00:\d\d$/, { timeout: 20_000 });
    await expect(callerDialog.getByRole('status')).toHaveText(/^00:\d\d$/, { timeout: 20_000 });

    await callerDialog.getByRole('button', { name: 'Mute' }).click();
    await expect(callerDialog.getByRole('button', { name: 'Unmute' })).toHaveAttribute('aria-pressed', 'true');

    await callerDialog.getByRole('button', { name: 'End call' }).click();
    await expect(callerDialog.getByRole('status')).toHaveText('Call ended');
    await expect(proDialog.getByRole('status')).toHaveText('Call ended');
    await callerDialog.getByRole('button', { name: 'Close' }).click();
    await proDialog.getByRole('button', { name: 'Close' }).click();
    await expect(proDialog).toBeHidden();

    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
