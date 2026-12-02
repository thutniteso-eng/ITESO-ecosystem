import { test, expect, Page } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';

const BASE_URL = process.env.ADMIN_WEB_URL || 'http://127.0.0.1:3001';
const GATEWAY_URL = process.env.GATEWAY_URL || 'http://127.0.0.1:3000';
const DEMO_PASSWORD = process.env.DEMO_ACCOUNTS_PASSWORD;
if (!DEMO_PASSWORD) {
  throw new Error('DEMO_ACCOUNTS_PASSWORD env var is required for Playwright E2E tests');
}

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'artifacts/admin-web-screenshots');

async function captureScreenshots(page: Page, baseName: string) {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${baseName}-desktop.png`),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${baseName}-mobile.png`),
    fullPage: true,
  });

  await page.setViewportSize({ width: 1280, height: 800 });
}

async function loginAs(page: Page, identifier: string, password: string) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByTestId('identifier-input').fill(identifier);
  await page.getByTestId('password-input').fill(password);
  await page.getByTestId('login-submit-button').click();
  await expect(page).toHaveURL(/\/t\//);
}

test.describe.serial('TASK-008 Tenant Admin E2E Scenarios', () => {
  const runId = Date.now().toString(36).slice(-5);
  const staffEmail = `thungana.${runId}@demo.local`;
  const staffNewPassword = `NewCashier@${runId}99`;
  const staffPin = '246813';
  let issuedTempPassword = '';
  let createdStaffMembershipId = '';

  test('Kịch bản 1: Owner thêm nhân viên "Thu ngân A" ở chi nhánh main và sao chép mật khẩu tạm', async ({ page }) => {
    await loginAs(page, 'owner@demo.local', DEMO_PASSWORD);
    await expect(page).toHaveURL(/\/t\/demo_fnb/);

    await page.goto(`${BASE_URL}/t/demo_fnb/staff`);
    await expect(page.getByRole('heading', { name: 'Nhân viên' })).toBeVisible();

    await page.getByTestId('add-staff-btn').click();
    await page.getByTestId('staff-display-name-input').fill('Thu ngân A');
    await page.getByTestId('staff-email-input').fill(staffEmail);
    await page.getByTestId('create-role-option-Thu ngân').locator('input').check();
    await page.getByTestId('create-branch-option-main').locator('input').check();
    await page.getByTestId('submit-create-staff-btn').click();

    await expect(page.getByTestId('temp-password-box')).toBeVisible();
    issuedTempPassword = (await page.getByTestId('temp-password-value').innerText()).trim();
    expect(issuedTempPassword.length).toBeGreaterThanOrEqual(10);

    // Confirm staff appears in list
    const createdRow = page.locator('tr', { hasText: staffEmail });
    await expect(createdRow).toBeVisible();
    const detailHref = await createdRow.getByTestId('staff-detail-link-Thu ngân A').getAttribute('href');
    expect(detailHref).toBeTruthy();
    createdStaffMembershipId = detailHref!.split('/').pop()!;

    await captureScreenshots(page, 'task008-scenario-1-staff-create');
  });

  test('Kịch bản 2: Thu ngân A đăng nhập bằng mật khẩu tạm, bị buộc đổi mật khẩu rồi đặt PIN 6 số', async ({ page }) => {
    expect(issuedTempPassword).toBeTruthy();
    await loginAs(page, staffEmail, issuedTempPassword);
    await expect(page).toHaveURL(/\/t\/demo_fnb\/change-password/);

    // Trying to navigate directly to /profile must stay blocked on /change-password
    await page.goto(`${BASE_URL}/t/demo_fnb/profile`);
    await expect(page).toHaveURL(/\/t\/demo_fnb\/change-password/);

    await page.getByTestId('current-password-input').fill(issuedTempPassword);
    await page.getByTestId('new-password-input').fill(staffNewPassword);
    await page.getByTestId('confirm-password-input').fill(staffNewPassword);
    await page.getByTestId('change-password-submit').click();

    await expect(page).toHaveURL(/\/t\/demo_fnb$/);

    await page.goto(`${BASE_URL}/t/demo_fnb/profile`);
    await page.getByTestId('pin-input').fill(staffPin);
    await page.getByTestId('pin-password-input').fill(staffNewPassword);
    await page.getByTestId('pin-submit').click();

    await expect(page.getByTestId('pin-alert')).toContainText('thành công');
    await captureScreenshots(page, 'task008-scenario-2-profile-pin');
  });

  test('Kịch bản 3: Owner tạo "Chi nhánh 3", tạo mã ghép máy, máy ghép thành công, kiểm tra roster và thu hồi máy', async ({ page }) => {
    const branchCode = `cn3-${runId}`;
    const deviceName = `POS Quầy ${runId}`;

    await loginAs(page, 'owner@demo.local', DEMO_PASSWORD);
    await expect(page).toHaveURL(/\/t\/demo_fnb/);

    // Create branch
    await page.goto(`${BASE_URL}/t/demo_fnb/branches`);
    await page.getByTestId('add-branch-btn').click();
    await page.getByTestId('branch-code-input').fill(branchCode);
    await page.getByTestId('branch-name-input').fill('Chi nhánh 3');
    await page.getByTestId('submit-create-branch-btn').click();
    await expect(page.getByTestId(`branch-card-${branchCode}`)).toBeVisible();

    // Create pairing code on /pos
    await page.goto(`${BASE_URL}/t/demo_fnb/pos`);
    await page.getByTestId('pair-device-btn').click();
    await page.getByTestId('pair-branch-select').selectOption(branchCode);
    await page.getByTestId('pair-device-name-input').fill(deviceName);
    await page.getByTestId('submit-pair-code-btn').click();

    await expect(page.getByTestId('pairing-code-box')).toBeVisible();
    const pairingCode = (await page.getByTestId('pairing-code-value').innerText()).trim();
    expect(pairingCode.length).toBe(8);

    // Pair device via real Gateway API
    const pairRes = await fetch(`${GATEWAY_URL}/v1/pos/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairing_code: pairingCode }),
    });
    expect(pairRes.status).toBe(200);
    const pairData = await pairRes.json();
    expect(pairData.device_token).toBeTruthy();

    // Verify device appears in list
    await page.reload();
    await expect(page.getByText(deviceName).first()).toBeVisible();
    await captureScreenshots(page, 'task008-scenario-3-pos-devices');

    // Also verify POS roster on a main-branch device shows display_name (no email/phone)
    const ownerLoginRes = await fetch(`${GATEWAY_URL}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'owner@demo.local', password: DEMO_PASSWORD }),
    });
    const ownerLogin = await ownerLoginRes.json();
    const mainCodeRes = await fetch(`${GATEWAY_URL}/v1/pos/pairing-codes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.access_token}`,
      },
      body: JSON.stringify({ branch_code: 'main', device_name: `POS Main ${runId}` }),
    });
    const mainCodeData = await mainCodeRes.json();
    const mainPairRes = await fetch(`${GATEWAY_URL}/v1/pos/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairing_code: mainCodeData.pairing_code }),
    });
    const mainPairData = await mainPairRes.json();
    const rosterRes = await fetch(`${GATEWAY_URL}/v1/pos/roster`, {
      headers: { Authorization: `Device ${mainPairData.device_token}` },
    });
    expect(rosterRes.status).toBe(200);
    const rosterJson = await rosterRes.json();
    const payloadJson = JSON.parse(Buffer.from(rosterJson.roster.split('.')[1], 'base64url').toString('utf8'));
    const thuNganEntry = payloadJson.staff.find((s: { membership_id: string }) => s.membership_id === createdStaffMembershipId);
    expect(thuNganEntry).toBeTruthy();
    expect(thuNganEntry.display_name).toBe('Thu ngân A');
    expect(thuNganEntry.display_name).not.toContain('@');

    // Revoke the CN3 device via UI
    await page.getByTestId(`revoke-device-btn-${deviceName}`).click();
    await page.getByTestId('confirm-ok-btn').click();
    await expect(page.getByText(`Đã thu hồi máy "${deviceName}"`)).toBeVisible();

    // Verify revoked device is rejected by Gateway
    const revokedRosterRes = await fetch(`${GATEWAY_URL}/v1/pos/roster`, {
      headers: { Authorization: `Device ${pairData.device_token}` },
    });
    expect(revokedRosterRes.status).toBe(401);
  });

  test('Kịch bản 4: Owner nhân bản vai trò "Phục vụ" thành "Phục vụ ca tối" và bỏ bớt một quyền', async ({ page }) => {
    const customRoleName = `Phục vụ ca tối ${runId}`;
    await loginAs(page, 'owner@demo.local', DEMO_PASSWORD);
    await page.goto(`${BASE_URL}/t/demo_fnb/roles`);

    await page.getByTestId('clone-role-btn-Phục vụ').click();
    await page.getByTestId('role-name-input').fill(customRoleName);
    await page.getByTestId('perm-checkbox-pos.order.create').uncheck();
    await page.getByTestId('save-role-btn').click();

    await expect(page.getByTestId(`role-card-${customRoleName}`)).toBeVisible();
    await captureScreenshots(page, 'task008-scenario-4-roles');
  });

  test('Kịch bản 5: Quản lý thấy nhân viên và máy POS nhưng không gán được vai trò Chủ', async ({ page }) => {
    await loginAs(page, 'quanly@demo.local', DEMO_PASSWORD);
    await expect(page).toHaveURL(/\/t\/demo_fnb/);

    // Sees Staff & POS in nav, does not see Roles
    await expect(page.locator('aside nav').getByText('Nhân viên')).toBeVisible();
    await expect(page.locator('aside nav').getByText('Máy POS')).toBeVisible();

    await page.goto(`${BASE_URL}/t/demo_fnb/staff`);
    await page.getByTestId('add-staff-btn').click();

    // Owner role checkbox is disabled in UI
    const ownerCheckbox = page.getByTestId('create-role-option-Chủ').locator('input');
    await expect(ownerCheckbox).toBeDisabled();
    await captureScreenshots(page, 'task008-scenario-5-manager-restriction');

    // Direct API call to Gateway trying to assign Chủ role -> 403
    const mgrLoginRes = await fetch(`${GATEWAY_URL}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'quanly@demo.local', password: DEMO_PASSWORD }),
    });
    const mgrLogin = await mgrLoginRes.json();
    const rolesRes = await fetch(`${GATEWAY_URL}/v1/tenant/roles`, {
      headers: { Authorization: `Bearer ${mgrLogin.access_token}` },
    });
    const rolesList = await rolesRes.json();
    const ownerRole = rolesList.find((r: { is_owner: boolean }) => r.is_owner);
    expect(ownerRole).toBeTruthy();

    const escRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgrLogin.access_token}`,
      },
      body: JSON.stringify({
        display_name: 'Hacked Owner',
        email: `hack.${runId}@demo.local`,
        role_ids: [ownerRole.id],
        branch_codes: ['main'],
      }),
    });
    expect(escRes.status).toBe(403);
  });

  test('Kịch bản 6: Owner tắt Thu ngân A -> phiên web hết hiệu lực và PIN không còn dùng được trên POS', async ({ browser }) => {
    test.setTimeout(60000);
    // Context 1: Thu ngân A logs in and keeps an active session
    const staffCtx = await browser.newContext();
    const staffPage = await staffCtx.newPage();
    await loginAs(staffPage, staffEmail, staffNewPassword);
    await expect(staffPage).toHaveURL(/\/t\/demo_fnb/);

    // Pair a main device to test PIN before & after
    const ownerLoginRes = await fetch(`${GATEWAY_URL}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'owner@demo.local', password: DEMO_PASSWORD }),
    });
    const ownerLogin = await ownerLoginRes.json();
    const pairCodeRes = await fetch(`${GATEWAY_URL}/v1/pos/pairing-codes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.access_token}`,
      },
      body: JSON.stringify({ branch_code: 'main', device_name: `POS Disable Test ${runId}` }),
    });
    const pairCode = await pairCodeRes.json();
    const pairRes = await fetch(`${GATEWAY_URL}/v1/pos/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairing_code: pairCode.pairing_code }),
    });
    const pairedDevice = await pairRes.json();

    // Verify PIN works before disabling
    const pinOkRes = await fetch(`${GATEWAY_URL}/v1/pos/auth/pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Device ${pairedDevice.device_token}`,
      },
      body: JSON.stringify({ membership_id: createdStaffMembershipId, pin: staffPin }),
    });
    expect(pinOkRes.status).toBe(200);

    // Context 2: Owner disables Thu ngân A
    const ownerCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    await loginAs(ownerPage, 'owner@demo.local', DEMO_PASSWORD);
    await ownerPage.goto(`${BASE_URL}/t/demo_fnb/staff/${createdStaffMembershipId}`);
    await ownerPage.getByTestId('disable-staff-btn').click();
    await ownerPage.getByTestId('confirm-ok-btn').click();
    await expect(ownerPage.getByTestId('staff-detail-alert')).toContainText('Đã tắt nhân viên');
    await captureScreenshots(ownerPage, 'task008-scenario-6-staff-disabled');

    // Context 1: Thu ngân A's active web session is immediately invalidated
    await staffPage.goto(`${BASE_URL}/t/demo_fnb/profile`);
    await expect(staffPage).toHaveURL(/\/login/);

    // POS PIN login is rejected
    const pinRejectedRes = await fetch(`${GATEWAY_URL}/v1/pos/auth/pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Device ${pairedDevice.device_token}`,
      },
      body: JSON.stringify({ membership_id: createdStaffMembershipId, pin: staffPin }),
    });
    expect(pinRejectedRes.status).toBe(401);

    await staffCtx.close();
    await ownerCtx.close();
  });
});
