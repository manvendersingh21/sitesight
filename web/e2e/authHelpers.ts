import { expect, type Page } from '@playwright/test';

export const DEV_PIN = '0000';

export async function signInDevContractor(page: Page, handle: string): Promise<void> {
  await page.getByRole('button', { name: /I am a contractor/i }).click();
  const form = page.getByRole('form', { name: 'Developer login' });
  await form.getByLabel('Username').fill(handle);
  await form.getByLabel('PIN').fill(DEV_PIN);
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function signInLocalTestCustomer(page: Page, handle: string): Promise<void> {
  await page.getByRole('button', { name: /I need a contractor/i }).click();
  await expect(page.getByRole('button', { name: /Continue with Google/i })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.locator('[aria-label="Local test customers"]').getByRole('button', { name: new RegExp(`^${handle}\\b`) }).click();
}
