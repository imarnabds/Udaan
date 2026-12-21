import { expect, test, type Page } from '@playwright/test';

const INITIAL_ADMIN_PASSWORD = process.env.E2E_ADMIN_INITIAL_PASSWORD ?? 'ArnabE2EInit#2026!';
const NEW_ADMIN_PASSWORD = 'ArnabE2EStrong#2026!';
const USER_PASSWORD = 'UserE2EPass#2026!';

function attachConsoleGuards(page: Page, errors: string[]) {
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected 401/403/409 network console noise during negative/duplicate tests
      if (!text.includes('401') && !text.includes('403') && !text.includes('409')) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  page.on('response', (res) => {
    if (res.status() === 404) {
      errors.push(`404 response: ${res.url()}`);
    }
  });
}

async function loginThroughUi(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
}

async function navigateViaSidebar(page: Page, label: string) {
  const sidebar = page.locator('aside[aria-label="Sidebar Container"]');
  if ((await sidebar.getAttribute('data-expanded')) !== 'true') {
    await page.getByTestId('udaan-sidebar-toggle').click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
  }
  await sidebar.getByRole('link', { name: label, exact: true }).click();
}

test.describe('Udaan Investor Workspace End-to-End Flows', () => {
  test('complete two-stage IPO publish, user request, approval, X/Y/Z entry, 3-button status updates, read-only reveal, and real-time sync', async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    attachConsoleGuards(adminPage, consoleErrors);

    // 1. Invalid login rejected + seeded admin first login -> forced password change
    await loginThroughUi(adminPage, 'arnab', 'WrongPassword123!');
    await expect(adminPage.getByRole('alert')).toContainText('Invalid username or password');

    await loginThroughUi(adminPage, 'arnab', INITIAL_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/change-password$/);
    await expect(adminPage.getByText('Password Update Required')).toBeVisible();

    await adminPage.getByLabel('Current Password').fill(INITIAL_ADMIN_PASSWORD);
    await adminPage.getByLabel('New Password', { exact: true }).fill(NEW_ADMIN_PASSWORD);
    await adminPage.getByLabel('Confirm New Password').fill(NEW_ADMIN_PASSWORD);
    await adminPage.getByRole('button', { name: 'Update Password' }).click();
    await expect(adminPage).toHaveURL(/\/admin$/);

    // 2. Create Users: Ashutosh, Abhay, Raushan
    await navigateViaSidebar(adminPage, 'User Management');
    for (const u of [
      { name: 'Ashutosh', username: 'ashutosh', email: 'ashutosh@example.com' },
      { name: 'Abhay', username: 'abhay', email: 'abhay@example.com' },
      { name: 'Raushan', username: 'raushan', email: 'raushan@example.com' },
    ]) {
      await adminPage.getByRole('button', { name: 'Add User' }).first().click();
      await adminPage.getByLabel('Full Name').fill(u.name);
      await adminPage.getByLabel('Username').fill(u.username);
      await adminPage.getByLabel('Email (Optional)').fill(u.email);
      await adminPage.getByLabel('Initial Password').fill(USER_PASSWORD);
      await adminPage.getByLabel('Require password change on first login').uncheck();
      await adminPage.getByRole('dialog').getByRole('button', { name: 'Create User' }).click();
      await expect(adminPage.getByRole('cell', { name: `@${u.username}` })).toBeVisible();
    }

    // 3. Open User Contexts for Ashutosh and Abhay
    const ashutoshContext = await browser.newContext();
    const ashutoshPage = await ashutoshContext.newPage();
    attachConsoleGuards(ashutoshPage, consoleErrors);
    await loginThroughUi(ashutoshPage, 'ashutosh', USER_PASSWORD);
    await expect(ashutoshPage).toHaveURL(/\/dashboard$/);
    await expect(ashutoshPage.getByText('Live Sync')).toBeVisible();

    const abhayContext = await browser.newContext();
    const abhayPage = await abhayContext.newPage();
    attachConsoleGuards(abhayPage, consoleErrors);
    await loginThroughUi(abhayPage, 'abhay', USER_PASSWORD);
    await expect(abhayPage).toHaveURL(/\/dashboard$/);
    await expect(abhayPage.getByText('Live Sync')).toBeVisible();

    // Intercept Ashutosh's network responses to guarantee PAN is NEVER exposed over HTTP
    const userNetworkPayloads: string[] = [];
    ashutoshPage.on('response', async (res) => {
      if (res.url().includes('/api/user/')) {
        try {
          userNetworkPayloads.push(await res.text());
        } catch {
          /* ignore aborted bodies */
        }
      }
    });

    // Verify Abhay cannot navigate to /admin
    await abhayPage.goto('/admin');
    await expect(abhayPage).toHaveURL(/\/dashboard$/);

    // 4. Arnab creates Atomberg IPO with IPO Price ₹1,450 as Draft -> Ashutosh does NOT see it on Available IPOs
    await navigateViaSidebar(adminPage, 'IPO Management');
    await adminPage.getByRole('button', { name: 'Create IPO' }).first().click();
    await adminPage.getByLabel('IPO Name').fill('Atomberg IPO');
    await adminPage.getByLabel('Company Name').fill('Atomberg Technologies');
    await adminPage.getByLabel('IPO Price').fill('1450');
    await adminPage.getByLabel('Opening Date').fill('2026-12-10');
    await adminPage.getByLabel('Closing Date').fill('2026-12-12');
    await adminPage.getByRole('dialog').getByLabel('IPO Status').click();
    await adminPage.getByRole('option', { name: 'Open' }).click();
    await adminPage.getByRole('dialog').getByRole('button', { name: 'Create IPO' }).click();
    await expect(adminPage.getByRole('cell', { name: 'Atomberg IPO' })).toBeVisible();
    await expect(adminPage.getByRole('cell', { name: '₹1,450' })).toBeVisible();
    await expect(adminPage.getByRole('cell', { name: 'Draft' })).toBeVisible();

    await navigateViaSidebar(ashutoshPage, 'Available IPOs');
    await expect(ashutoshPage.getByText('No published IPOs available')).toBeVisible();

    // 5. Arnab publishes Atomberg IPO -> Ashutosh's Available IPOs updates in real time with ₹1,450!
    await adminPage.getByRole('button', { name: 'Publish' }).click();
    await expect(adminPage.getByRole('cell', { name: 'Published' })).toBeVisible();
    await expect(ashutoshPage.getByRole('cell', { name: 'Atomberg IPO' })).toBeVisible();
    await expect(ashutoshPage.getByRole('cell', { name: '₹1,450' })).toBeVisible();

    // Open IPO Details modal on Ashutosh's Available IPOs and check IPO Price
    await ashutoshPage.getByRole('button', { name: 'Details' }).click();
    await expect(ashutoshPage.getByRole('dialog').getByText('₹1,450')).toBeVisible();
    await ashutoshPage.keyboard.press('Escape');

    // 6. Ashutosh clicks Request to Apply -> confirms -> Arnab reviews and approves
    await ashutoshPage.getByRole('button', { name: 'Request to Apply' }).click();
    await ashutoshPage.getByRole('button', { name: 'Confirm Request' }).click();
    await expect(ashutoshPage.getByRole('button', { name: 'Pending Approval' })).toBeVisible();

    // Ashutosh checks My IPO Requests
    await navigateViaSidebar(ashutoshPage, 'My IPO Requests');
    await expect(ashutoshPage.getByRole('heading', { name: 'My IPO Requests' })).toBeVisible();
    await expect(ashutoshPage.getByRole('cell', { name: 'PENDING', exact: true })).toBeVisible();

    // Arnab navigates to IPO Requests -> approves Ashutosh's request
    await navigateViaSidebar(adminPage, 'IPO Requests');
    await expect(adminPage.getByRole('cell', { name: 'Atomberg IPO' })).toBeVisible();
    await adminPage.getByRole('button', { name: 'Review' }).click();
    await adminPage.getByRole('dialog').getByRole('button', { name: 'Approve Request' }).click();
    await expect(adminPage.getByRole('cell', { name: 'APPROVED' })).toBeVisible();

    // Ashutosh's My IPO Requests updates live without page reload!
    await expect(ashutoshPage.getByRole('cell', { name: 'APPROVED' })).toBeVisible();

    // Navigate Ashutosh to My Applications via the approved request's table link
    await ashutoshPage.locator('tbody').getByRole('link', { name: /My Applications/ }).click();
    await expect(ashutoshPage).toHaveURL(/\/my-applications\?ipoId=/);

    // 7. Arnab goes to Applicant Management -> selects Ashutosh -> selects Atomberg IPO -> enters X, Y, Z
    await navigateViaSidebar(adminPage, 'Applicant Management');
    await expect(adminPage).toHaveURL(/\/admin\/applications$/);

    await adminPage.getByRole('combobox', { name: 'Step 1 Select User' }).click();
    await adminPage
      .locator('[data-radix-popper-content-wrapper]')
      .getByRole('button', { name: /Ashutosh/ })
      .click();

    await adminPage.getByRole('combobox', { name: 'Step 2 Select IPO' }).click();
    await adminPage
      .locator('[data-radix-popper-content-wrapper]')
      .getByRole('button', { name: /Atomberg IPO/ })
      .click();

    const applicants = [
      { name: 'X', upi: 'x@okaxis', pan: 'ABCDE1234F', statusLabel: 'Applied' },
      { name: 'Y', upi: 'y@okhdfcbank', pan: 'FGHIJ5678K', statusLabel: 'Allotted' },
      { name: 'Z', upi: 'z@oksbi', pan: 'LMNOP1234Q', statusLabel: 'Not Allotted' },
    ];

    for (const a of applicants) {
      await adminPage.getByRole('button', { name: 'Add Applicant' }).first().click();
      const dialog = adminPage.getByRole('dialog');
      await dialog.getByLabel('Applicant Full Name').fill(a.name);
      await dialog.getByLabel('UPI ID').fill(a.upi);
      await dialog.getByLabel('PAN Number').fill(a.pan);
      await dialog.getByLabel('Application Status').click();
      await adminPage.getByRole('option', { name: a.statusLabel, exact: true }).click();
      await dialog.getByRole('button', { name: 'Save Applicant' }).click();
      await expect(adminPage.locator('tbody').getByRole('cell', { name: a.name, exact: true })).toBeVisible();
    }

    // Verify 3 status buttons exist beside X and Admin can reveal & view full PAN
    const rowX = adminPage.locator('tbody tr').filter({
      has: adminPage.getByRole('cell', { name: 'X', exact: true }),
    });
    await expect(rowX.getByRole('button', { name: 'Applied', exact: true })).toBeVisible();
    await expect(rowX.getByRole('button', { name: 'Allotted', exact: true })).toBeVisible();
    await expect(rowX.getByRole('button', { name: 'Not Allotted', exact: true })).toBeVisible();
    await rowX.getByRole('button', { name: 'Reveal' }).click();
    await expect(adminPage.getByRole('cell', { name: 'ABCDE1234F' })).toBeVisible();

    // Admin opens Edit on X and views complete PAN inside dialog
    await rowX.getByRole('button', { name: 'Edit' }).click();
    await expect(adminPage.getByRole('dialog').getByText('ABCDE1234F')).toBeVisible();
    await adminPage.keyboard.press('Escape');

    // 8. Ashutosh's My Applications receives X, Y, Z in real time with NO PAN column/data, read-only UPI reveal!
    await expect(ashutoshPage.locator('tbody').getByRole('cell', { name: 'X', exact: true })).toBeVisible();
    await expect(ashutoshPage.locator('tbody').getByRole('cell', { name: 'Y', exact: true })).toBeVisible();
    await expect(ashutoshPage.locator('tbody').getByRole('cell', { name: 'Z', exact: true })).toBeVisible();
    await expect(ashutoshPage.getByRole('columnheader', { name: /PAN/i })).toHaveCount(0);
    await expect(ashutoshPage.getByText('ABCDE****F')).toHaveCount(0);
    await expect(ashutoshPage.getByText('ABCDE1234F')).toHaveCount(0);
    await expect(ashutoshPage.getByRole('cell', { name: 'x***@okaxis' })).toBeVisible();

    // Ensure Ashutosh has NO Add/Edit/Delete controls
    await expect(ashutoshPage.getByRole('button', { name: 'Add Applicant' })).toHaveCount(0);
    await expect(ashutoshPage.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(ashutoshPage.getByRole('button', { name: 'Delete' })).toHaveCount(0);

    // Reveal X's UPI ID read-only in Ashutosh's view (PAN still omitted!)
    const ashRowX = ashutoshPage.locator('tbody tr').filter({ hasText: 'x***@okaxis' });
    await ashRowX.getByRole('button', { name: 'Reveal' }).click();
    await expect(ashutoshPage.getByRole('cell', { name: 'x@okaxis' })).toBeVisible();
    await expect(ashutoshPage.getByText('ABCDE1234F')).toHaveCount(0);

    // Verify all intercepted HTTP payloads sent to Ashutosh NEVER included PAN
    const joinedPayloads = userNetworkPayloads.join('\n');
    expect(joinedPayloads).not.toContain('panMasked');
    expect(joinedPayloads).not.toContain('ABCDE1234F');
    expect(joinedPayloads).not.toContain('ABCDE****F');

    // Abhay sees ZERO records
    await navigateViaSidebar(abhayPage, 'My Applications');
    await expect(abhayPage.getByText('No applicant records found')).toBeVisible();

    // 9. Arnab clicks the inline "Allotted" button beside X -> Ashutosh's UI updates live
    await rowX.getByRole('button', { name: 'Allotted', exact: true }).click();
    await expect(
      ashutoshPage
        .locator('tbody tr')
        .filter({ hasText: 'x@okaxis' })
        .getByText('Allotted', { exact: true }),
    ).toBeVisible();

    // 10. Arnab soft-deletes Z -> disappears from Ashutosh's active view
    const rowZ = adminPage.locator('tbody tr').filter({ hasText: 'z***@oksbi' });
    await rowZ.getByRole('button', { name: 'Delete' }).click();
    await adminPage.getByRole('button', { name: 'Confirm Soft Delete' }).click();
    await expect(ashutoshPage.locator('tbody').getByRole('cell', { name: 'Z', exact: true })).toHaveCount(0);

    // 11. Audit logs retain history without unmasked PAN/UPI
    await navigateViaSidebar(adminPage, 'Activity Logs');
    await expect(adminPage.locator('tbody').getByText('APPROVE_IPO_REQUEST').first()).toBeVisible();
    await expect(adminPage.locator('tbody').getByText('SOFT_DELETE_APPLICATION').first()).toBeVisible();
    const auditContent = await adminPage.content();
    expect(auditContent).not.toContain('ABCDE1234F');
    expect(auditContent).not.toContain('x@okaxis');

    await adminContext.close();
    await ashutoshContext.close();
    await abhayContext.close();

    expect(consoleErrors).toEqual([]);
  });

  test('verifies Udaan branding, bird-checkmark logo, intelligent pointer sidebar, main resize, mobile logo toggle, Light/Dark themes, and accessibility across all pages', async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];

    // 1. Browser title, Udaan branding & OS dark mode first visit without FOUC
    const osDarkContext = await browser.newContext({ colorScheme: 'dark' });
    const osDarkPage = await osDarkContext.newPage();
    attachConsoleGuards(osDarkPage, consoleErrors);
    await osDarkPage.goto('/login');
    await expect(osDarkPage).toHaveTitle('Udaan | Investor Workspace');
    await expect(osDarkPage.getByText('Udaan').first()).toBeVisible();
    await expect(osDarkPage.getByText('Investor Workspace').first()).toBeVisible();
    await expect(osDarkPage.locator('html')).toHaveClass(/dark/);
    const loginSvgCount = await osDarkPage.locator('svg path').count();
    expect(loginSvgCount).toBeGreaterThanOrEqual(3);
    await osDarkContext.close();

    // 2. Light Mode session for Admin + Intelligent Desktop Sidebar Verification (1280x720)
    const adminContext = await browser.newContext({
      colorScheme: 'light',
      viewport: { width: 1280, height: 720 },
    });
    const adminPage = await adminContext.newPage();
    attachConsoleGuards(adminPage, consoleErrors);
    await loginThroughUi(adminPage, 'arnab', NEW_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/admin$/);
    await expect(adminPage.locator('html')).not.toHaveClass(/dark/);

    // Verify no stale IPO Portal branding remains visible
    const bodyText = await adminPage.locator('body').innerText();
    expect(bodyText).not.toContain('IPO Management Portal');
    expect(bodyText).not.toContain('IPO Portal');

    // Verify completely hidden initial sidebar state (only Udaan bird logo button visible)
    const sidebar = adminPage.locator('aside[aria-label="Sidebar Container"]');
    const birdToggle = adminPage.getByTestId('udaan-sidebar-toggle');
    const mainEl = adminPage.locator('main');

    await expect(birdToggle).toBeVisible();
    await expect(birdToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');

    const initialLayout = await adminPage.evaluate(() => {
      const aside = document.querySelector('aside[aria-label="Sidebar Container"]')!;
      const asideStyle = window.getComputedStyle(aside);
      const main = document.querySelector('main')!;
      return {
        bodyBg: window.getComputedStyle(document.body).backgroundColor,
        sidebarBg: asideStyle.backgroundColor,
        sidebarBorderRightWidth: asideStyle.borderRightWidth,
        sidebarWidth: aside.getBoundingClientRect().width,
        mainWidth: main.getBoundingClientRect().width,
      };
    });
    expect(initialLayout.bodyBg).toBe('rgb(245, 241, 232)'); // #F5F1E8
    expect(initialLayout.sidebarBg).toBe('rgb(20, 37, 31)'); // #14251F
    expect(initialLayout.sidebarWidth).toBe(0); // Completely hidden rail (0px)
    expect(initialLayout.sidebarBorderRightWidth).toBe('0px'); // No visible border strip when hidden

    // Hover directly over Udaan bird logo button -> opens full sidebar + resizes main workspace
    await birdToggle.hover();
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await adminPage.waitForTimeout(330);
    const expandedLayout = await adminPage.evaluate(() => ({
      sidebarWidth: document
        .querySelector('aside[aria-label="Sidebar Container"]')!
        .getBoundingClientRect().width,
      mainWidth: document.querySelector('main')!.getBoundingClientRect().width,
      hasHorizontalOverflow:
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    expect(expandedLayout.sidebarWidth).toBeGreaterThanOrEqual(258);
    expect(expandedLayout.mainWidth).toBeLessThan(initialLayout.mainWidth - 200);
    expect(expandedLayout.hasHorizontalOverflow).toBe(false);

    // Move smoothly across navigation items inside sidebar -> must stay expanded without flicker
    await adminPage.mouse.move(100, 140);
    await adminPage.waitForTimeout(80);
    await adminPage.mouse.move(100, 260);
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await expect(sidebar.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(sidebar.getByRole('button', { name: 'Logout', exact: true })).toBeVisible();

    // Leave sidebar onto main workspace -> collapses completely after delay & restores full main width
    await adminPage.mouse.move(640, 300);
    await adminPage.waitForTimeout(600);
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');
    const collapsedLayout = await adminPage.evaluate(() => ({
      sidebarWidth: document
        .querySelector('aside[aria-label="Sidebar Container"]')!
        .getBoundingClientRect().width,
      mainWidth: document.querySelector('main')!.getBoundingClientRect().width,
    }));
    expect(collapsedLayout.sidebarWidth).toBe(0);
    expect(collapsedLayout.mainWidth).toBeGreaterThan(expandedLayout.mainWidth + 200);
    expect(await mainEl.isVisible()).toBe(true);

    // Test left-edge activation zone (x=6px) -> auto-opens, then move out to collapse
    await adminPage.mouse.move(6, 200);
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await adminPage.mouse.move(640, 300);
    await adminPage.waitForTimeout(600);
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');

    // Test clicking bird logo on desktop: click opens and pins even after moving mouse away; click again closes on demand
    await birdToggle.click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await adminPage.mouse.move(640, 300);
    await adminPage.waitForTimeout(350);
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await birdToggle.click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');

    const adminRoutes = [
      { label: 'Dashboard', heading: 'Administrative Overview' },
      { label: 'User Management', heading: 'User Management' },
      { label: 'IPO Management', heading: 'IPO Management' },
      { label: 'IPO Requests', heading: 'IPO Requests' },
      { label: 'Applicant Management', heading: 'Applicant Management' },
      { label: 'Allotment Verification', heading: 'Allotment Verification' },
      { label: 'Activity Logs', heading: 'Activity & Audit Logs' },
      { label: 'Settings', heading: 'Account Settings' },
    ];

    for (const r of adminRoutes) {
      await navigateViaSidebar(adminPage, r.label);
      await expect(adminPage.getByRole('heading', { name: r.heading })).toBeVisible();
    }

    // Verify Appearance & Display Mode section is completely removed on Admin Settings without layout gap
    await expect(adminPage).toHaveURL(/\/admin\/settings$/);
    await expect(adminPage.getByText('Appearance & Display Mode')).toHaveCount(0);
    await expect(adminPage.getByText('Persisted locally')).toHaveCount(0);
    await expect(
      adminPage.getByRole('radio', { name: /Light Mode|Dark Mode|System Default/i }),
    ).toHaveCount(0);
    await expect(
      adminPage.getByRole('heading', { name: 'Verified Identity', exact: true }),
    ).toBeVisible();
    await expect(
      adminPage.getByRole('heading', { name: 'Password & Session Security', exact: true }),
    ).toBeVisible();
    const adminSettingsGap = await adminPage.evaluate(() => {
      const header = document.querySelector('h1')!.getBoundingClientRect();
      const identityHeading = Array.from(document.querySelectorAll('h3'))
        .find((el) => el.textContent?.trim() === 'Verified Identity')!
        .closest('[class*="rounded"]')!
        .getBoundingClientRect();
      return identityHeading.top - header.bottom;
    });
    expect(adminSettingsGap).toBeLessThan(120);

    // 3. Test browser back/forward navigation
    await adminPage.goBack();
    await expect(adminPage).toHaveURL(/\/admin\/audit-logs$/);
    await expect(adminPage.getByRole('heading', { name: 'Activity & Audit Logs' })).toBeVisible();
    await adminPage.goForward();
    await expect(adminPage).toHaveURL(/\/admin\/settings$/);

    // 4. Test Tablet (900x768) tap toggle via the SAME Udaan bird logo button
    await adminPage.setViewportSize({ width: 900, height: 768 });
    await expect(birdToggle).toBeVisible();
    await birdToggle.click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await birdToggle.click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');
    await adminPage.setViewportSize({ width: 1280, height: 720 });

    // 5. Switch to Dark Mode via header toggle & verify all Admin pages + persistence across reload and logout/login
    await adminPage.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(adminPage.locator('html')).toHaveClass(/dark/);
    await expect(adminPage.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();

    await adminPage.waitForTimeout(320);
    const darkColors = await adminPage.evaluate(() => ({
      bodyBg: window.getComputedStyle(document.body).backgroundColor,
      sidebarBg: window.getComputedStyle(
        document.querySelector('aside[aria-label="Sidebar Container"]')!,
      ).backgroundColor,
    }));
    expect(darkColors.bodyBg).toBe('rgb(17, 26, 23)'); // #111A17
    expect(darkColors.sidebarBg).toBe('rgb(13, 21, 18)'); // #0D1512

    for (const r of adminRoutes) {
      await navigateViaSidebar(adminPage, r.label);
      await expect(adminPage.getByRole('heading', { name: r.heading })).toBeVisible();
    }
    await expect(adminPage.getByText('Appearance & Display Mode')).toHaveCount(0);

    // Test Notifications popover & distribution chart presence on Dashboard
    await navigateViaSidebar(adminPage, 'Dashboard');
    await expect(adminPage.getByText('Applicant Allotment Distribution')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Notifications' }).click();
    await expect(adminPage.getByText('Notifications').first()).toBeVisible();
    await adminPage.keyboard.press('Escape');

    // Persistence across reload & logout/login
    await adminPage.reload();
    await expect(adminPage.locator('html')).toHaveClass(/dark/);
    await expect(sidebar).toHaveAttribute('data-expanded', 'false');

    await birdToggle.click();
    await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    await sidebar.getByRole('button', { name: 'Logout' }).click();
    await expect(adminPage).toHaveURL(/\/login$/);
    await expect(adminPage.locator('html')).toHaveClass(/dark/);

    await loginThroughUi(adminPage, 'arnab', NEW_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/admin$/);
    await expect(adminPage.locator('html')).toHaveClass(/dark/);
    await adminContext.close();

    // 6. User Pages in Light & Dark Mode + Mobile Udaan Bird Logo Toggle + Reduced Motion
    const userContext = await browser.newContext({ colorScheme: 'light' });
    const userPage = await userContext.newPage();
    attachConsoleGuards(userPage, consoleErrors);
    await loginThroughUi(userPage, 'ashutosh', USER_PASSWORD);
    await expect(userPage).toHaveURL(/\/dashboard$/);

    const userRoutes = [
      { label: 'Dashboard', heading: "Ashutosh's IPO Dashboard" },
      { label: 'Available IPOs', heading: 'Available IPOs' },
      { label: 'My IPO Requests', heading: 'My IPO Requests' },
      { label: 'My Applications', heading: 'My Applications' },
      { label: 'Notifications', heading: 'Notifications' },
      { label: 'Profile', heading: 'My Profile & Preferences' },
    ];

    // Light Mode pass
    for (const r of userRoutes) {
      await navigateViaSidebar(userPage, r.label);
      await expect(userPage.getByRole('heading', { name: r.heading })).toBeVisible();
    }

    // Verify Appearance & Display Mode section is also absent on User Profile & switch via header toggle
    await expect(userPage.getByText('Appearance & Display Mode')).toHaveCount(0);
    await expect(userPage.getByText('Persisted locally')).toHaveCount(0);
    await expect(userPage.getByRole('radio', { name: /Light Mode|Dark Mode|System Default/i })).toHaveCount(0);
    await userPage.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(userPage.locator('html')).toHaveClass(/dark/);
    await userPage.reload();
    await expect(userPage.locator('html')).toHaveClass(/dark/);

    // Dark Mode pass
    for (const r of userRoutes) {
      await navigateViaSidebar(userPage, r.label);
      await expect(userPage.getByRole('heading', { name: r.heading })).toBeVisible();
    }

    // Mobile responsiveness check + Udaan bird logo toggle (1st tap opens, 2nd tap closes, Escape closes, backdrop closes, nav click closes)
    await userPage.setViewportSize({ width: 390, height: 844 });
    const mobileLogoToggle = userPage.getByTestId('udaan-sidebar-toggle');
    await expect(mobileLogoToggle).toHaveAttribute('aria-controls', 'udaan-mobile-drawer');
    await expect(mobileLogoToggle).toHaveAttribute('aria-expanded', 'false');

    // First tap opens drawer + locks body scroll
    await mobileLogoToggle.click();
    await expect(mobileLogoToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(userPage.getByTestId('mobile-drawer-panel')).toBeVisible();
    expect(await userPage.evaluate(() => document.body.style.overflow)).toBe('hidden');

    // Second tap on SAME bird-logo button closes drawer + unlocks body scroll
    await mobileLogoToggle.click();
    await expect(mobileLogoToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(userPage.getByTestId('mobile-drawer-panel')).toHaveCount(0);
    expect(await userPage.evaluate(() => document.body.style.overflow)).toBe('');

    // Open again -> close via Escape key
    await mobileLogoToggle.click();
    await expect(userPage.getByTestId('mobile-drawer-panel')).toBeVisible();
    await userPage.keyboard.press('Escape');
    await expect(userPage.getByTestId('mobile-drawer-panel')).toHaveCount(0);

    // Open again -> close via backdrop tap
    await mobileLogoToggle.click();
    await expect(userPage.getByTestId('mobile-drawer-backdrop')).toBeVisible();
    await userPage.getByTestId('mobile-drawer-backdrop').click({ position: { x: 350, y: 200 } });
    await expect(userPage.getByTestId('mobile-drawer-panel')).toHaveCount(0);

    // Zero horizontal overflow on mobile
    const hasOverflow = await userPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflow).toBe(false);

    // Reduced motion check + nav click auto-closes drawer
    await userPage.emulateMedia({ reducedMotion: 'reduce' });
    await mobileLogoToggle.click();
    await userPage
      .getByTestId('mobile-drawer-panel')
      .getByRole('link', { name: 'Available IPOs', exact: true })
      .click();
    await expect(userPage.getByRole('heading', { name: 'Available IPOs' })).toBeVisible();
    await expect(userPage.getByTestId('mobile-drawer-panel')).toHaveCount(0);

    await userContext.close();
    expect(consoleErrors).toEqual([]);
  });

  test('automated allotment dual-gate consent, provider feasibility, CSV import, mock verification sweep, and user Socket.IO update without PAN leaks', async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];
    const userNetworkPayloads: string[] = [];

    const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await adminContext.newPage();
    attachConsoleGuards(adminPage, consoleErrors);
    await loginThroughUi(adminPage, 'arnab', NEW_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/admin$/);

    const userContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const userPage = await userContext.newPage();
    attachConsoleGuards(userPage, consoleErrors);
    userPage.on('response', async (res) => {
      if (res.url().includes('/api/user/')) {
        try {
          userNetworkPayloads.push(await res.text());
        } catch {
          /* ignore */
        }
      }
    });
    await loginThroughUi(userPage, 'ashutosh', USER_PASSWORD);
    await expect(userPage).toHaveURL(/\/dashboard$/);

    // 1. Admin creates and publishes Mock Auto IPO as Open -> Ashutosh requests -> Admin approves
    await navigateViaSidebar(adminPage, 'IPO Management');
    await adminPage.getByRole('button', { name: 'Create IPO' }).first().click();
    await adminPage.getByLabel('IPO Name').fill('Mock Auto IPO');
    await adminPage.getByLabel('Company Name').fill('Mock Systems Ltd');
    await adminPage.getByLabel('IPO Price').fill('550');
    await adminPage.getByLabel('Opening Date').fill('2026-12-10');
    await adminPage.getByLabel('Closing Date').fill('2026-12-12');
    await adminPage.getByRole('dialog').getByLabel('IPO Status').click();
    await adminPage.getByRole('option', { name: 'Open' }).click();
    await adminPage.getByRole('dialog').getByLabel('Publication Status').click();
    await adminPage.getByRole('option', { name: 'Published' }).click();
    await adminPage.getByRole('dialog').getByRole('button', { name: 'Create IPO' }).click();
    await expect(adminPage.getByRole('cell', { name: 'Mock Auto IPO' })).toBeVisible();

    await navigateViaSidebar(userPage, 'Available IPOs');
    const mockRow = userPage.getByRole('row', { name: /Mock Auto IPO/i });
    await mockRow.getByRole('button', { name: 'Request to Apply' }).click();
    await userPage.getByRole('button', { name: 'Confirm Request' }).click();

    await navigateViaSidebar(adminPage, 'IPO Requests');
    const pendingMockReqRow = adminPage.getByRole('row', { name: /Mock Auto IPO/i });
    await pendingMockReqRow.getByRole('button', { name: 'Review' }).click();
    await adminPage.getByRole('dialog').getByRole('button', { name: 'Approve Request' }).click();
    await expect(pendingMockReqRow.getByText('APPROVED')).toBeVisible();

    // 2. Admin adds two synthetic Applied applicants for Ashutosh under Mock Auto IPO
    await navigateViaSidebar(adminPage, 'Applicant Management');
    await adminPage.getByRole('combobox', { name: 'Step 1 Select User' }).click();
    await adminPage
      .locator('[data-radix-popper-content-wrapper]')
      .getByRole('button', { name: /Ashutosh/i })
      .click();
    await adminPage.getByRole('combobox', { name: 'Step 2 Select IPO' }).click();
    await adminPage
      .locator('[data-radix-popper-content-wrapper]')
      .getByRole('button', { name: /Mock Auto IPO/i })
      .click();

    for (const applicant of [
      { name: 'Synthetic Alpha', upi: 'alpha@okaxis', pan: 'MOCKA7777A' },
      { name: 'Synthetic Pending', upi: 'pend@okaxis', pan: 'MOCKP8888B' },
    ]) {
      await adminPage.getByRole('button', { name: 'Add Applicant' }).first().click();
      const dialog = adminPage.getByRole('dialog');
      await dialog.getByLabel('Applicant Full Name').fill(applicant.name);
      await dialog.getByLabel('UPI ID').fill(applicant.upi);
      await dialog.getByLabel('PAN Number').fill(applicant.pan);
      await dialog.getByLabel('Application Status').click();
      await adminPage.getByRole('option', { name: 'Applied', exact: true }).click();
      await dialog.getByRole('button', { name: 'Save Applicant' }).click();
      await expect(
        adminPage.locator('tbody').getByRole('cell', { name: applicant.name, exact: true }),
      ).toBeVisible();
    }

    // 3. Close Mock Auto IPO so allotment verification becomes eligible
    await navigateViaSidebar(adminPage, 'IPO Management');
    const ipoRow = adminPage.getByRole('row', { name: /Mock Auto IPO/i });
    await ipoRow.getByRole('button', { name: 'Edit' }).click();
    await adminPage.getByRole('dialog').getByLabel('IPO Status').click();
    await adminPage.getByRole('option', { name: 'Closed' }).click();
    await adminPage.getByRole('dialog').getByRole('button', { name: 'Save Changes' }).click();
    await expect(ipoRow.getByText('Closed')).toBeVisible();

    // 4. Open Allotment Verification: check KFintech feasibility blocker first, then switch to Mock Registrar
    await navigateViaSidebar(adminPage, 'Allotment Verification');
    await expect(adminPage.getByRole('heading', { name: 'Allotment Verification' })).toBeVisible();
    await adminPage.getByLabel('Workspace IPO Scope').click();
    await adminPage.getByRole('option', { name: /Mock Auto IPO/i }).click();

    await adminPage.getByLabel('Registrar Provider').click();
    await adminPage.getByRole('option', { name: 'KFin Technologies (KFintech)' }).click();
    await adminPage.getByRole('checkbox').check();
    await adminPage.getByRole('button', { name: 'Save Provider Config' }).click();
    await expect(adminPage.getByText('CAPTCHA_PROTECTED_PORTAL:')).toBeVisible();
    await expect(adminPage.getByText('EXTERNAL_API_NOT_AUTHORIZED:')).toBeVisible();

    await adminPage.getByLabel('Registrar Provider').click();
    await adminPage.getByRole('option', { name: /Udaan Local Mock Registrar/i }).click();
    await adminPage.getByRole('button', { name: 'Save Provider Config' }).click();
    await expect(adminPage.getByText('Automated Check Ready')).toBeVisible();

    // 5. Dual-Gate Consent: Ashutosh authorizes Gate 1 for Synthetic Alpha on My Applications
    await navigateViaSidebar(userPage, 'My Applications');
    await userPage.getByLabel('Select IPO').click();
    await userPage.getByRole('option', { name: /Mock Auto IPO/i }).click();
    const alphaUserRow = userPage.getByRole('row', { name: /Synthetic Alpha/i });
    await alphaUserRow.getByRole('button', { name: 'Authorize' }).click();
    await expect(alphaUserRow.getByText(/Your Auth: Granted/i)).toBeVisible();

    // Admin verifies Gate 2 for Synthetic Alpha on Dual-Gate Consents tab
    await adminPage.getByRole('button', { name: 'Dual-Gate Consents' }).click();
    const alphaAdminRow = adminPage.getByRole('row', { name: /Synthetic Alpha/i });
    await alphaAdminRow.getByRole('button', { name: 'Verify' }).click();
    await adminPage.getByLabel('Proof / Document Reference').fill('Signed-Auth-Alpha-E2E');
    await adminPage.getByRole('button', { name: 'Confirm Verification' }).click();
    await expect(alphaAdminRow.getByText('Ready')).toBeVisible();

    // 6. Admin runs guarded provider sweep -> Synthetic Alpha auto-updates to Allotted; Synthetic Pending stays Applied
    await adminPage.getByRole('button', { name: 'Registrar & Feasibility' }).click();
    await adminPage.getByRole('button', { name: 'Run Provider Check Now' }).click();
    await expect(alphaUserRow.getByText('Allotted')).toBeVisible();
    await expect(alphaUserRow.getByText('Dual Consent Active')).toBeVisible();

    const pendingUserRow = userPage.getByRole('row', { name: /Synthetic Pending/i });
    await expect(pendingUserRow.getByText('Applied')).toBeVisible();

    // 7. Admin imports official CSV report to resolve Synthetic Pending to Not Allotted
    await adminPage.getByRole('button', { name: 'Official CSV/XLSX Import' }).click();
    await adminPage.getByLabel('Processing Mode').click();
    await adminPage.getByRole('option', { name: 'Auto-Apply Exact PAN Matches' }).click();
    const csvPayload = [
      'PAN Number,Applicant Name,Allotment Status,Allotted Shares',
      'MOCKP8888B,Synthetic Pending,Not Allotted,0',
    ].join('\n');
    await adminPage.locator('#allotment-report-file').setInputFiles({
      name: 'mock_auto_official.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvPayload, 'utf8'),
    });
    await adminPage.getByRole('button', { name: 'Upload & Match Report' }).click();
    await expect(pendingUserRow.getByText('Not Allotted')).toBeVisible();

    // 8. Verify strict PAN exclusion across all user DOM and user network traffic
    const userDomText = await userPage.locator('body').innerText();
    const allUserNetworkText = userNetworkPayloads.join('\n');
    for (const secretPan of ['MOCKA7777A', 'MOCKP8888B', 'MOCKA****A', 'MOCKP****B']) {
      expect(userDomText).not.toContain(secretPan);
      expect(allUserNetworkText).not.toContain(secretPan);
    }

    await adminContext.close();
    await userContext.close();
    expect(consoleErrors).toEqual([]);
  });

  test('new user first-login password change survives reloads, multiple tabs, CSRF rotation recovery, and existing user login', async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];
    const TEMP_PASS = 'RaushanInit#2026!';
    const NEXT_PASS = 'RaushanUpdated#2026!';

    // 1. Admin resets Raushan requiring password change on next login
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    attachConsoleGuards(adminPage, consoleErrors);
    await loginThroughUi(adminPage, 'arnab', NEW_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/admin$/);

    await navigateViaSidebar(adminPage, 'User Management');
    const raushanRow = adminPage.getByRole('row', { name: /@raushan/i });
    await raushanRow.getByRole('button', { name: 'Reset', exact: true }).click();
    const resetDialog = adminPage.getByRole('dialog');
    await resetDialog.getByLabel('New Password').fill(TEMP_PASS);
    await resetDialog.getByLabel('Require password change on next login').check();
    await resetDialog.getByRole('button', { name: 'Reset Password' }).click();
    await expect(resetDialog).toHaveCount(0);
    await adminContext.close();

    // 2. Raushan logs in with initial password -> forced to /change-password -> multi-tab /api/auth/me + reload
    const userContext = await browser.newContext();
    const tabA = await userContext.newPage();
    attachConsoleGuards(tabA, consoleErrors);
    await loginThroughUi(tabA, 'raushan', TEMP_PASS);
    await expect(tabA).toHaveURL(/\/change-password$/);

    const tabB = await userContext.newPage();
    attachConsoleGuards(tabB, consoleErrors);
    await tabB.goto('/change-password');
    await expect(tabB.getByText('Password Update Required')).toBeVisible();
    await tabB.close();

    await tabA.reload();
    await expect(tabA.getByText('Password Update Required')).toBeVisible();

    await tabA.getByLabel('Current Password').fill(TEMP_PASS);
    await tabA.getByLabel('New Password', { exact: true }).fill(NEXT_PASS);
    await tabA.getByLabel('Confirm New Password').fill(NEXT_PASS);
    await tabA.getByRole('button', { name: 'Update Password' }).click();
    await expect(tabA).toHaveURL(/\/dashboard$/);

    // 3. Simulate cross-tab CSRF rotation via ?rotate=true and verify CSRF-protected logout recovers cleanly
    await tabA.evaluate(async () => {
      await fetch('/api/auth/csrf-token?rotate=true', { credentials: 'include' });
    });
    const sidebar = tabA.locator('aside[aria-label="Sidebar Container"]');
    if ((await sidebar.getAttribute('data-expanded')) !== 'true') {
      await tabA.getByTestId('udaan-sidebar-toggle').click();
      await expect(sidebar).toHaveAttribute('data-expanded', 'true');
    }
    const logoutResponsePromise = tabA.waitForResponse(
      (res) => res.url().includes('/api/auth/logout') && res.request().method() === 'POST',
    );
    await sidebar.getByRole('button', { name: 'Logout', exact: true }).click();
    expect((await logoutResponsePromise).status()).toBe(200);
    await expect(tabA).toHaveURL(/\/login$/);

    // 4. Old password rejected; existing user logs in with new password
    await loginThroughUi(tabA, 'raushan', TEMP_PASS);
    await expect(tabA.getByRole('alert')).toContainText('Invalid username or password');

    await loginThroughUi(tabA, 'raushan', NEXT_PASS);
    await expect(tabA).toHaveURL(/\/dashboard$/);

    await userContext.close();
    expect(consoleErrors).toEqual([]);
  });
  test('second browser tab live WebSocket disconnects immediately on logout/password-reset and auth GETs enforce no-store caching', async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];

    // 1. Verify Cache-Control, Pragma, and Vary on GET /api/auth/csrf-token, /me, /socket-token in Tab 1
    const userContext = await browser.newContext();
    const tab1 = await userContext.newPage();
    attachConsoleGuards(tab1, consoleErrors);

    await loginThroughUi(tab1, 'ashutosh', USER_PASSWORD);
    await expect(tab1).toHaveURL(/\/dashboard$/);
    await expect(tab1.getByText('Live Sync')).toBeVisible();

    const headerProbe = await tab1.evaluate(async () => {
      const endpoints = ['/api/auth/csrf-token', '/api/auth/me', '/api/auth/socket-token'];
      const results: Record<string, { cacheControl: string | null; pragma: string | null; vary: string | null }> = {};
      for (const ep of endpoints) {
        const res = await fetch(ep, { credentials: 'include' });
        results[ep] = {
          cacheControl: res.headers.get('cache-control'),
          pragma: res.headers.get('pragma'),
          vary: res.headers.get('vary'),
        };
      }
      return results;
    });

    for (const ep of ['/api/auth/csrf-token', '/api/auth/me', '/api/auth/socket-token']) {
      expect(headerProbe[ep]?.cacheControl).toBe('private, no-store, max-age=0');
      expect(headerProbe[ep]?.pragma).toBe('no-cache');
      const varyTokens = (headerProbe[ep]?.vary ?? '')
        .toLowerCase()
        .split(',')
        .map((v) => v.trim());
      expect(varyTokens).toContain('cookie');
      expect(varyTokens).toContain('origin');
    }

    // 2. Open Tab 2 sharing the same browser session -> capture all /socket.io WebSockets (StrictMode dev remounts once)
    const tab2 = await userContext.newPage();
    attachConsoleGuards(tab2, consoleErrors);
    const tab2Sockets: Array<import('@playwright/test').WebSocket> = [];
    tab2.on('websocket', (ws) => {
      if (ws.url().includes('/socket.io')) {
        tab2Sockets.push(ws);
      }
    });

    await tab2.goto('/dashboard');
    await expect(tab2.getByText('Live Sync')).toBeVisible();
    await expect
      .poll(() => tab2Sockets.some((ws) => !ws.isClosed()))
      .toBe(true);
    const activeTab2Ws = tab2Sockets.find((ws) => !ws.isClosed())!;
    const activeTab2WsClosed = new Promise<void>((resolve) => {
      if (activeTab2Ws.isClosed()) {
        resolve();
        return;
      }
      activeTab2Ws.once('close', () => resolve());
    });

    // 3. Log out from Tab 1 -> Tab 2's active WebSocket disconnects immediately server-side and redirects out
    const tab1Sidebar = tab1.locator('aside[aria-label="Sidebar Container"]');
    if ((await tab1Sidebar.getAttribute('data-expanded')) !== 'true') {
      await tab1.getByTestId('udaan-sidebar-toggle').click();
      await expect(tab1Sidebar).toHaveAttribute('data-expanded', 'true');
    }
    await tab1Sidebar.getByRole('button', { name: 'Logout', exact: true }).click();
    await expect(tab1).toHaveURL(/\/login$/);

    await activeTab2WsClosed;
    expect(activeTab2Ws.isClosed()).toBe(true);
    await expect(tab2).toHaveURL(/\/login$/);

    await userContext.close();

    // 4. Separate browser context (independent session for same user) loses live WebSocket immediately on admin password reset
    const ashCtxB = await browser.newContext();
    const ashPageB = await ashCtxB.newPage();
    attachConsoleGuards(ashPageB, consoleErrors);
    const ctxBSockets: Array<import('@playwright/test').WebSocket> = [];
    ashPageB.on('websocket', (ws) => {
      if (ws.url().includes('/socket.io')) {
        ctxBSockets.push(ws);
      }
    });
    await loginThroughUi(ashPageB, 'ashutosh', USER_PASSWORD);
    await expect(ashPageB).toHaveURL(/\/dashboard$/);
    await expect(ashPageB.getByText('Live Sync')).toBeVisible();
    await expect
      .poll(() => ctxBSockets.some((ws) => !ws.isClosed()))
      .toBe(true);
    const activeCtxBWs = ctxBSockets.find((ws) => !ws.isClosed())!;
    const activeCtxBWsClosed = new Promise<void>((resolve) => {
      if (activeCtxBWs.isClosed()) {
        resolve();
        return;
      }
      activeCtxBWs.once('close', () => resolve());
    });

    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    attachConsoleGuards(adminPage, consoleErrors);
    await loginThroughUi(adminPage, 'arnab', NEW_ADMIN_PASSWORD);
    await expect(adminPage).toHaveURL(/\/admin$/);
    await navigateViaSidebar(adminPage, 'User Management');
    const ashRow = adminPage.getByRole('row', { name: /@ashutosh/i });
    await ashRow.getByRole('button', { name: 'Reset', exact: true }).click();
    const resetDialog = adminPage.getByRole('dialog');
    await resetDialog.getByLabel('New Password').fill('AshutoshNextE2E#2026!');
    await resetDialog.getByLabel('Require password change on next login').uncheck();
    await resetDialog.getByRole('button', { name: 'Reset Password' }).click();
    await expect(resetDialog).toHaveCount(0);

    await activeCtxBWsClosed;
    expect(activeCtxBWs.isClosed()).toBe(true);
    await expect(ashPageB).toHaveURL(/\/login$/);

    await adminCtx.close();
    await ashCtxB.close();
    expect(consoleErrors).toEqual([]);
  });
});
