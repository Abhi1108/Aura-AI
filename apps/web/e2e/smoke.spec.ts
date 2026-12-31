import { expect, test } from '@playwright/test';

const E2E_ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'e2e-admin@auralaser.co.in';
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'AuraE2eTestPass!23';

test.describe('Aura AI Production Smoke Suite', () => {
  test('renders public SEO pages without legacy ORBIT/Mysa copy or runtime errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    for (const path of ['/book', '/chatbot-preview', '/form-quest']) {
      await page.goto(path);
      const body = await page.locator('body').innerText();
      expect(body.length).toBeGreaterThan(20);
      expect(body).not.toMatch(/\bORBIT\b|\bMysa\b/i);
    }

    const robotsRes = await page.request.get('/robots.txt');
    expect(robotsRes.ok()).toBe(true);
    const sitemapRes = await page.request.get('/sitemap.xml');
    expect(sitemapRes.ok()).toBe(true);

    expect(errors).toEqual([]);
  });

  test('signs in as seeded admin and navigates across Aura Clinic OS & Admin workspaces', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in to Aura AI' })).toBeVisible();

    const pwBox = await page.locator('#login-password').boundingBox();
    const eyeBox = await page.locator('button[aria-label*="password"]').boundingBox();
    expect(pwBox).not.toBeNull();
    expect(eyeBox).not.toBeNull();
    expect(eyeBox!.x).toBeGreaterThan(pwBox!.x + pwBox!.width - 60);
    expect(eyeBox!.y).toBeGreaterThanOrEqual(pwBox!.y);
    expect(eyeBox!.y + eyeBox!.height).toBeLessThanOrEqual(pwBox!.y + pwBox!.height);

    await page.locator('#login-identifier').fill(E2E_ADMIN_EMAIL);
    await page.locator('#login-password').fill(E2E_ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByRole('heading', { name: /Aura Executive Overview/i })).toBeVisible();

    const routesToVerify: Array<{ path: string; heading: RegExp }> = [
      { path: '/clinic', heading: /Clinic command center/i },
      { path: '/clinic/appointments', heading: /Appointments/i },
      { path: '/leads', heading: /Leads/i },
      { path: '/clinic/patients', heading: /Patients/i },
      { path: '/clinic/inbox', heading: /Omnichannel Inbox/i },
      { path: '/clinic/dialer', heading: /Sarvam Voice Dialer/i },
      { path: '/clinic/call-review', heading: /Call Review/i },
      { path: '/bulk-calling', heading: /Bulk AI Calling/i },
      { path: '/clinic/audit', heading: /Visibility/i },
      { path: '/clinic/reviews', heading: /Patient Reviews/i },
      { path: '/clinic/retention', heading: /Retention/i },
      { path: '/clinic/campaigns', heading: /Campaigns/i },
      { path: '/clinic/reports', heading: /Reports/i },
      { path: '/clinic/playbooks', heading: /Playbooks/i },
      { path: '/clinic/agents', heading: /Aura AI Agents/i },
      { path: '/icp', heading: /Profiles|ICPs/i },
      { path: '/outreach', heading: /Outreach/i },
      { path: '/proposals', heading: /Proposals/i },
      { path: '/sales-brain', heading: /Sales Brain/i },
      { path: '/agent-hub', heading: /Automation/i },
      { path: '/clinic/settings', heading: /Clinic Settings|Settings/i },
      { path: '/settings', heading: /Settings|Profile/i },
      { path: '/admin', heading: /Administration/i },
    ];

    for (const item of routesToVerify) {
      await page.goto(item.path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await expect(page.locator('main h1').first()).toContainText(item.heading);
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/\bORBIT\b|\bMysa\b/i);
    }

    // Verify Admin Panel AI Usage & Security Audit tabs render cleanly
    await page.goto('/admin');
    await page.getByRole('tab', { name: /AI Usage/i }).click();
    await expect(page.getByText(/AI Tokens/i).first()).toBeVisible();
    await page.getByRole('tab', { name: /Security Audit Logs/i }).click();
    await expect(page.getByText(/Immutable ledger/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
