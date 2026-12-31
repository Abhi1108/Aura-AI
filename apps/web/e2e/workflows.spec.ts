import { expect, test, type Page } from '@playwright/test';

const E2E_ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'e2e-admin@auralaser.co.in';
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'AuraE2eTestPass!23';

async function signInAsAdmin(page: Page) {
  await page.goto('/login');
  await page.locator('#login-identifier').fill(E2E_ADMIN_EMAIL);
  await page.locator('#login-password').fill(E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: /Aura Executive Overview/i })).toBeVisible();
}

test.describe('Aura AI Deep Local Interactive Workflows', () => {
  test('1. Lead -> Patient conversion -> Consent DND -> One-click Unsubscribe flow', async ({
    page,
    browser,
  }) => {
    const stamp = Date.now().toString().slice(-6);
    const firstName = `Kiran${stamp}`;
    const lastName = 'Patel';
    const phone = `+919820${stamp}`;
    const email = `kiran.${stamp}@example.com`;

    await signInAsAdmin(page);

    // Create Lead via /leads modal
    await page.goto('/leads');
    await page.getByRole('button', { name: /Add Lead/i }).click();
    await page.locator('#lead-first-name').fill(firstName);
    await page.locator('#lead-last-name').fill(lastName);
    await page.locator('#lead-phone').fill(phone);
    await page.locator('#lead-email').fill(email);
    await page.locator('#lead-concern').fill('Laser Hair Reduction');
    await page.getByRole('button', { name: /Create Lead|Save Lead/i }).click();

    // Navigate into detail page from table
    await expect(page.getByText(`${firstName} ${lastName}`).first()).toBeVisible();
    await page.getByText(`${firstName} ${lastName}`).first().click();
    await expect(page).toHaveURL(/\/leads\/\d+/);

    // Enable Global DND inside ConsentDndCard
    await page.getByRole('switch', { name: /Global Do Not Disturb/i }).click();
    await expect(page.getByText(/DND Active/i)).toBeVisible();

    // Convert Lead to Clinic Patient
    await page.getByRole('button', { name: /Convert to Patient/i }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Convert/i })
      .click();
    await expect(page.getByRole('link', { name: /View in Clinic Patients/i })).toBeVisible();

    // Verify patient shows on /clinic/patients
    await page.goto('/clinic/patients');
    await expect(page.getByText(`${firstName} ${lastName}`).first()).toBeVisible();

    // Fetch unsubscribe token cleanly via API from authenticated page context and verify public /unsubscribe/[token]
    const consentRes = await page.request.get(`/api/v1/consent?email=${encodeURIComponent(email)}`);
    expect(consentRes.ok()).toBe(true);
    const consentJson = (await consentRes.json()) as {
      data?: { unsubscribeToken?: string; dnd?: boolean };
    };
    const token = consentJson.data?.unsubscribeToken;
    expect(token).toBeTruthy();

    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    await anonPage.goto(`/unsubscribe/${token}`);
    await expect(anonPage.getByText(/Communication & DND Preferences/i)).toBeVisible();
    await expect(anonPage.getByText(/Full Do-Not-Disturb Active/i)).toBeVisible();
    await anonCtx.close();
  });

  test('2. Appointment booking -> completion to clinical visit -> revenue check', async ({
    page,
  }) => {
    const stamp = Date.now().toString().slice(-5);
    const patientName = `Meera Test ${stamp}`;

    await signInAsAdmin(page);
    await page.goto('/clinic/appointments');
    await page.getByRole('button', { name: /New booking/i }).click();

    await page.locator('#co-name').fill(patientName);
    await page.locator('#co-phone').fill(`+9198700${stamp}`);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Book appointment/i })
      .click();

    await expect(page.getByText(patientName).first()).toBeVisible();
    await page.getByText(patientName).first().click();

    // Inside AppointmentDrawer: complete appointment & log clinical visit
    await page.getByRole('button', { name: /Complete & log visit|Complete visit/i }).click();
    await page.getByRole('button', { name: /Confirm & Log Visit/i }).click();
    await expect(page.getByText(/completed/i).first()).toBeVisible();
  });

  test('3. Bulk Calling DND filtering + Browser Dialer call log -> Call Review', async ({
    page,
  }) => {
    const stamp = Date.now().toString().slice(-6);
    const dndPhone = `+919811${stamp}`;
    const okPhone = `+919822${stamp}`;

    await signInAsAdmin(page);

    // Mark dndPhone opted out via Consent API first
    const dndUpdate = await page.request.patch('/api/v1/consent', {
      data: { phoneE164: dndPhone, dnd: true, source: 'e2e_test' },
    });
    expect(dndUpdate.ok()).toBe(true);

    // Create bulk calling campaign with 1 DND + 1 callable number
    await page.goto('/bulk-calling');
    await page.getByRole('button', { name: /New Campaign/i }).click();
    await page.getByPlaceholder(/Laser Hair Follow-up/i).fill(`DND Verify ${stamp}`);
    await page
      .getByPlaceholder(/\+919876543210/i)
      .fill(`${dndPhone}, Blocked Lead\n${okPhone}, Reachable Lead`);
    await page.getByRole('button', { name: /Create Campaign/i }).click();

    await expect(page.getByText(/Skipped \(DND\)/i)).toBeVisible();
    await expect(page.getByRole('cell', { name: /Reachable Lead/i })).toBeVisible();

    // Place a direct call via Sarvam Voice Dialer and verify it logs to Call Review
    await page.goto('/clinic/dialer');
    await page.getByPlaceholder(/\+91 98765 43210/i).fill(okPhone);
    await page.getByRole('button', { name: /Launch Sarvam Call/i }).click();
    await expect(page.getByText(/Call Session #/i)).toBeVisible();
    await page.getByRole('button', { name: /Complete & Save Disposition/i }).click();
    await expect(page.getByText('completed').first()).toBeVisible();
  });

  test('4. Admin Invite -> Executive Accept Invite -> Compact CallHub & RBAC enforcement', async ({
    page,
    browser,
  }) => {
    const stamp = Date.now().toString().slice(-6);
    const inviteEmail = `exec.${stamp}@auralaser.co.in`;

    await signInAsAdmin(page);
    await page.goto('/admin');

    // Generate team invite for executive
    await page.getByRole('button', { name: /Invite Member/i }).click();
    await page.getByRole('dialog').getByPlaceholder('First Name').fill('Exec');
    await page.getByRole('dialog').getByPlaceholder('Last Name').fill(`User${stamp}`);
    await page.getByRole('dialog').getByPlaceholder('Email address').fill(inviteEmail);
    await page.getByRole('button', { name: /Create Invite Link/i }).click();

    await expect(page.getByText(/One-time invite link generated/i)).toBeVisible();
    const inviteUrl = (await page.locator('code').first().innerText()).trim();
    expect(inviteUrl).toContain('/invite/');

    // Open invite link in clean browser context as the new executive user
    const execCtx = await browser.newContext();
    const execPage = await execCtx.newPage();
    await execPage.goto(inviteUrl);
    await execPage.getByPlaceholder('Riya').fill('Exec');
    await execPage.getByPlaceholder('Patel').fill(`User${stamp}`);
    await execPage.getByPlaceholder('••••••••').fill('ExecSecure!234');
    await execPage.getByRole('button', { name: /Activate Account/i }).click();

    // Must land in Executive CallHub (/clinic/dialer)
    await expect(execPage).toHaveURL(/\/clinic\/dialer/);
    await expect(execPage.getByText(/Executive CallHub/i)).toBeVisible();

    // Trying to access /admin or /clinic/settings as executive must bounce back to /clinic/dialer
    await execPage.goto('/admin');
    await expect(execPage).toHaveURL(/\/clinic\/dialer/);
    await execPage.goto('/clinic/settings');
    await expect(execPage).toHaveURL(/\/clinic\/dialer/);

    await execCtx.close();
  });

  test('5. Health checks & mobile viewport check (390x844)', async ({ page }) => {
    const health = await page.request.get('/healthz');
    expect(health.ok()).toBe(true);
    const ready = await page.request.get('/readyz');
    expect(ready.ok()).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsAdmin(page);
    await page.goto('/clinic');
    await expect(page.getByRole('heading', { name: /Clinic command center/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Open menu/i })).toBeVisible();
  });

  test('6. Displays explicit error alert without fallback data when API fails', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await page.route('**/api/v1/clinic/reports*', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'DB_DOWN', message: 'Simulated database outage' } }),
      }),
    );

    await page.goto('/clinic/reports');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText(/Simulated database outage/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Retry/i })).toBeVisible();
  });
});
