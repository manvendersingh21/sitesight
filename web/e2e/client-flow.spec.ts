import { expect, test } from '@playwright/test';
import { signInDevContractor, signInLocalTestCustomer } from './authHelpers';

test.describe('AI call to request, reschedule and bill', () => {
  test('AI call ends into a request, the contractor changes the time and sends a bill, the customer sees both', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      timezoneId: 'America/Los_Angeles',
      permissions: ['geolocation'],
      geolocation: { latitude: 37.7749, longitude: -122.4194, accuracy: 12 },
    });
    await ctx.clock.install({ time: new Date('2026-11-24T09:05:00-08:00') });
    const proPage = await ctx.newPage();
    const custPage = await ctx.newPage();
    const pageErrors: string[] = [];
    proPage.on('pageerror', (err) => pageErrors.push(err.message));
    custPage.on('pageerror', (err) => pageErrors.push(err.message));

    await proPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInDevContractor(proPage, 'devon');
    await expect(proPage.locator('.ss-topbar')).toContainText('Devon Brooks');
    const proTabs = proPage.getByRole('navigation', { name: 'Contractor tabs' });
    await expect(proPage.getByText('No alerts yet', { exact: false })).toBeVisible();

    await custPage.goto('/app', { waitUntil: 'domcontentloaded' });
    await signInLocalTestCustomer(custPage, 'alex');
    await custPage.getByRole('button', { name: 'Electricians (3)' }).click();
    await custPage.locator('.ss-pro-card', { hasText: 'Devon Brooks' }).locator('.ss-pro-meta').click();
    const profile = custPage.getByRole('dialog', { name: 'Devon Brooks profile' });
    await expect(profile.getByRole('heading', { name: 'Devon Brooks' })).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Call their AI' })).toBeVisible();
    await expect(profile.getByRole('region', { name: 'Work photos' })).toContainText('Example');
    await expect(profile).not.toContainText('@sitesight.app');
    await expect(profile).not.toContainText('+1 415');
    await profile.getByRole('button', { name: 'Back' }).click();
    await expect(profile).toBeHidden();
    await custPage.locator('.ss-pro-card', { hasText: 'Devon Brooks' }).getByRole('button', { name: 'AI receptionist' }).click();

    const call = custPage.getByRole('dialog', { name: 'AI receptionist call' });
    await expect(call.getByRole('status')).toHaveText('Ringing…');
    await expect(call.getByRole('status')).toHaveText(/AI receptionist for Devon/, { timeout: 15_000 });
    await expect(call.locator('.ss-turn.ai').first()).toContainText("Devon's AI receptionist");
    await expect(call.getByRole('button', { name: /^(Mute|Speak)$/ })).toBeVisible();

    await call.getByLabel('Message the AI receptionist').fill('Breaker keeps tripping when the dryer runs');
    await call.getByRole('button', { name: 'Send' }).click();
    await expect(call.locator('.ss-turn.customer').first()).toContainText('Breaker keeps tripping');
    await call.getByRole('button', { name: 'Location' }).click();
    await expect(call).toContainText('Location shared.');
    await expect(call.locator('.ss-turn.customer').last()).toContainText('maps.google.com/?q=37.7749,-122.4194');
    await call.getByRole('button', { name: 'End call' }).click();
    await expect(call).toBeHidden();

    const custThread = custPage.getByRole('region', { name: 'Chat with Devon Brooks' });
    await expect(custThread).toBeVisible();
    const summary = custThread.locator('.ss-bubble.ai_assistant').first();
    await expect(summary).toContainText('Call summary for Alex');
    await expect(summary).toContainText('Electrical request');
    await expect(summary).not.toContainText('Breaker keeps tripping');
    await expect(summary).toContainText('Today 10:00 AM');
    await expect(summary.getByRole('link', { name: 'Open map' })).toHaveAttribute(
      'href',
      'https://maps.google.com/?q=37.7749,-122.4194',
    );

    await expect(proTabs.getByRole('button', { name: /Alerts/ })).toContainText('1');
    const alertItem = proPage.getByRole('button', { name: /New request: Alex/ });
    await expect(alertItem).toContainText('be there ASAP');
    await alertItem.click();
    const request = proPage.getByRole('region', { name: 'Request' });
    await expect(request).toContainText('Breaker keeps tripping');
    await expect(request.getByRole('link', { name: /37.7749, -122.4194/ })).toHaveAttribute(
      'href',
      'https://maps.google.com/?q=37.7749,-122.4194',
    );
    const booking = request.getByRole('article', { name: 'Booking' });
    await expect(booking).toContainText('Today 10:00 AM');
    await expect(booking).toContainText('Requested');
    await booking.getByRole('button', { name: 'Change time' }).click();
    await booking.getByRole('group', { name: 'New time' }).getByRole('button', { name: 'Tomorrow 2:00 PM' }).click();
    await expect(booking).toContainText('Tomorrow 2:00 PM');
    await expect(booking).toContainText('New time');

    await custPage.getByRole('navigation', { name: 'Customer tabs' }).getByRole('button', { name: /Visits/ }).click();
    const visits = custPage.getByRole('region', { name: 'Visits' });
    await expect(visits.getByRole('heading', { name: 'Tomorrow' })).toBeVisible();
    await expect(visits.locator('.ss-visit').first()).toContainText('2:00 PM – 4:00 PM');
    await expect(visits.locator('.ss-visit').first()).toContainText('New time');

    await request.getByRole('button', { name: 'Chat' }).click();
    const proThread = proPage.getByRole('region', { name: 'Chat with Alex Mercer' });
    await expect(proThread).toContainText('New visit time: Tomorrow 2:00 PM');
    await proThread.getByRole('button', { name: 'Bill' }).click();
    const editor = proPage.getByRole('region', { name: 'Bill editor' });
    await expect(editor.getByLabel('Client')).toHaveValue('alex@sitesight.app');
    await expect(editor.getByLabel('Hourly rate')).toHaveValue('125.00');
    await editor.getByRole('button', { name: 'From inventory' }).click();
    await editor.getByLabel('Search inventory').fill('afci');
    await editor.getByRole('button', { name: 'Add 20A AFCI/GFCI breaker' }).click();
    await editor.getByLabel('Custom item name').fill('Dryer outlet check');
    await editor.getByLabel('Custom item price').fill('20');
    await editor.getByRole('button', { name: 'Add custom item' }).click();
    await expect(editor.getByTestId('bill-total')).toHaveText('$209.00');
    await editor.getByRole('button', { name: 'Delete 20A AFCI/GFCI breaker' }).click();
    await expect(editor.getByTestId('bill-total')).toHaveText('$145.00');
    await expect(editor.getByLabel('Item 1 price')).toHaveValue('20.00');
    await editor.getByLabel('Item 1 price').fill('64');
    await expect(editor.getByTestId('bill-total')).toHaveText('$189.00');
    await editor.getByRole('button', { name: 'Send bill' }).click();
    await expect(editor).toBeHidden();
    await expect(proPage.getByRole('region', { name: 'Bills' })).toContainText('$189.00');

    await expect(visits.getByRole('article', { name: 'Bill $189.00' })).toContainText('Dryer outlet check');
    await expect(custPage.getByRole('button', { name: /pay/i })).toHaveCount(0);

    await custPage.getByRole('navigation', { name: 'Customer tabs' }).getByRole('button', { name: /Chats/ }).click();
    await custPage.getByRole('button', { name: /Devon Brooks/ }).click();
    await custPage.getByLabel('Message', { exact: true }).fill('Thanks, see you tomorrow');
    await custPage.getByRole('button', { name: 'Send message' }).click();
    await proTabs.getByRole('button', { name: /Alerts/ }).click();
    const messageAlert = proPage.getByRole('button', { name: /Message from Alex/ });
    await expect(messageAlert).toContainText('Thanks, see you tomorrow');
    await messageAlert.click();
    await expect(proPage.getByRole('region', { name: 'Chat with Alex Mercer' })).toContainText('Thanks, see you tomorrow');

    await proTabs.getByRole('button', { name: /Calendar/ }).click();
    await expect(proPage.getByLabel('Google Calendar')).toContainText('Link');
    await proPage.getByRole('button', { name: /^Add$/ }).click();
    const addSheet = proPage.getByRole('dialog', { name: 'Add to calendar' });
    await addSheet.getByLabel('Title').fill('Supply run');
    await addSheet.locator('input[type=time]').fill('15:05');
    await addSheet.getByRole('button', { name: '1.5 h' }).click();
    await addSheet.getByRole('button', { name: 'Add to calendar' }).click();
    await expect(addSheet).toBeHidden();
    const supply = proPage.getByRole('button', { name: /Edit Supply run/ });
    await expect(supply).toContainText('3:05 PM – 4:35 PM');
    await expect(supply).toContainText('Personal');
    await supply.click();
    const editSheet = proPage.getByRole('dialog', { name: 'Edit event' });
    await editSheet.locator('input[type=time]').fill('16:20');
    await editSheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(proPage.getByRole('button', { name: /Edit Supply run/ })).toContainText('4:20 PM – 5:50 PM');
    await proPage.getByRole('button', { name: /Edit Supply run/ }).click();
    await proPage.getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'Delete' }).click();
    await expect(proPage.getByRole('button', { name: /Edit Supply run/ })).toHaveCount(0);

    await proPage.getByRole('button', { name: 'Open my profile' }).click();
    await expect(proPage.getByRole('region', { name: 'AI usage' })).toContainText('Today');
    await expect(proPage.getByRole('region', { name: 'AI usage' })).toContainText('Voice calls are not included');

    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
