#!/usr/bin/env node
/**
 * Integration Verification for TASK-008:
 * - Verifies all 7 Safety Rules against live Gateway, Control Plane, and PostgreSQL
 * - Verifies all 7 demo accounts can log in with DEMO_ACCOUNTS_PASSWORD
 * - Verifies temporary password never appears in admin_audit_log or control-plane logs
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://127.0.0.1:3000';
const CONTROL_PLANE_URL = process.env.CONTROL_PLANE_URL || 'http://127.0.0.1:3100';

function getDemoPassword() {
  if (process.env.DEMO_ACCOUNTS_PASSWORD) return process.env.DEMO_ACCOUNTS_PASSWORD;
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    const m = content.match(/^DEMO_ACCOUNTS_PASSWORD=(.+)$/m);
    if (m) return m[1].trim();
  }
  throw new Error('DEMO_ACCOUNTS_PASSWORD is required in env or .env');
}

const DEMO_PASSWORD = getDemoPassword();

function assert(cond, msg) {
  if (!cond) {
    console.error(`ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
}

async function login(identifier, password = DEMO_PASSWORD, tenantCode = 'demo_fnb') {
  const res = await fetch(`${GATEWAY_URL}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  const data = await res.json();
  if (data.next === 'select_tenant') {
    const selRes = await fetch(`${GATEWAY_URL}/v1/auth/select-tenant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selection_token: data.selection_token, tenant_code: tenantCode }),
    });
    return { status: selRes.status, data: await selRes.json() };
  }
  return { status: res.status, data };
}

async function main() {
  console.log('=================================================================');
  console.log('STARTING TASK-008 ACCEPTANCE CRITERIA VERIFICATION');
  console.log('=================================================================');

  // 1. All 7 demo accounts can log in
  console.log('--- 1. Verifying all 7 demo accounts login ---');
  const demoEmails = [
    'owner@demo.local',
    'quanly@demo.local',
    'cashier@demo.local',
    'phucvu@demo.local',
    'bep@demo.local',
    'ketoan@demo.local',
    'multi@demo.local',
  ];
  const tokens = {};
  for (const email of demoEmails) {
    const res = await login(email);
    assert(res.status === 200 && res.data.access_token, `Demo login failed for ${email}: status=${res.status}`);
    tokens[email] = res.data.access_token;
  }
  console.log('✓ All 7 demo accounts logged in successfully.');

  const ownerPayload = JSON.parse(Buffer.from(tokens['owner@demo.local'].split('.')[1], 'base64').toString());

  // 2. Rule 1: Cross-tenant ID returns 404 (not 403)
  console.log('--- 2. Verifying Rule 1 (Cross-tenant ID -> 404) ---');
  const multiDemo2 = await login('multi@demo.local', DEMO_PASSWORD, 'demo_fnb2');
  const multiDemo2Payload = JSON.parse(Buffer.from(multiDemo2.data.access_token.split('.')[1], 'base64').toString());
  const crossTenantRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff/${multiDemo2Payload.mid}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['owner@demo.local']}`,
    },
    body: JSON.stringify({ display_name: 'Hacked Cross Tenant' }),
  });
  assert(crossTenantRes.status === 404, `Cross-tenant staff PATCH expected 404, got ${crossTenantRes.status}`);
  console.log('✓ Rule 1 PASS: Cross-tenant ID returned 404.');

  // 3. Rule 2: Privilege escalation -> 403
  console.log('--- 3. Verifying Rule 2 (No privilege escalation -> 403) ---');
  const rolesRes = await fetch(`${GATEWAY_URL}/v1/tenant/roles`, {
    headers: { Authorization: `Bearer ${tokens['owner@demo.local']}` },
  });
  const roles = await rolesRes.json();
  const ownerRole = roles.find((r) => r.is_owner);
  const cashierRole = roles.find((r) => r.name === 'Thu ngân');

  const escStaffRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['quanly@demo.local']}`,
    },
    body: JSON.stringify({
      display_name: 'Esc Test',
      email: `esc.${Date.now()}@demo.local`,
      role_ids: [ownerRole.id],
      branch_codes: ['main'],
    }),
  });
  assert(escStaffRes.status === 403, `Manager assigning Owner role expected 403, got ${escStaffRes.status}`);

  // Control-plane direct check (Rule 5) & role permission escalation
  const mgrDirectRoleRes = await fetch(`${CONTROL_PLANE_URL}/v1/tenant/roles`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['quanly@demo.local']}`,
    },
    body: JSON.stringify({ name: 'Direct Bypass', permission_keys: ['settings.roles.manage'] }),
  });
  assert(mgrDirectRoleRes.status === 403, `Control-plane direct role create by manager expected 403, got ${mgrDirectRoleRes.status}`);
  console.log('✓ Rule 2 & Rule 5 PASS: Privilege escalation and two-layer checks enforced (403).');

  // 4. Rule 3 & Rule 4: Last owner 409 & self-disable 409
  console.log('--- 4. Verifying Rule 3 (Last Owner -> 409) & Rule 4 (Self disable -> 409) ---');
  const selfDisableRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff/${ownerPayload.mid}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['owner@demo.local']}`,
    },
    body: JSON.stringify({ status: 'disabled' }),
  });
  assert(selfDisableRes.status === 409, `Self disable expected 409, got ${selfDisableRes.status}`);

  const demoteLastOwnerRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff/${ownerPayload.mid}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['owner@demo.local']}`,
    },
    body: JSON.stringify({ role_ids: [cashierRole.id] }),
  });
  assert(demoteLastOwnerRes.status === 409, `Demoting last owner expected 409, got ${demoteLastOwnerRes.status}`);
  console.log('✓ Rule 3 & Rule 4 PASS.');

  // 5. Rule 6 & Rule 7: Temp password once, not in audit log or container logs; PASSWORD_CHANGE_REQUIRED 403
  console.log('--- 5. Verifying Rule 6, Rule 7, and PASSWORD_CHANGE_REQUIRED ---');
  const tempEmail = `rule7.${Date.now()}@demo.local`;
  const createStaffRes = await fetch(`${GATEWAY_URL}/v1/tenant/staff`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens['owner@demo.local']}`,
    },
    body: JSON.stringify({
      display_name: 'Nhân viên Rule 7',
      email: tempEmail,
      role_ids: [cashierRole.id],
      branch_codes: ['main'],
    }),
  });
  assert(createStaffRes.status === 201, `Create staff expected 201, got ${createStaffRes.status}`);
  const createdStaff = await createStaffRes.json();
  const tempPwd = createdStaff.temporary_password;
  assert(tempPwd && tempPwd.length === 12, 'Temporary password should be 12 chars');

  // Check audit log has tenant_id and does NOT contain tempPwd
  const auditCheck = execSync(
    `docker compose --env-file .env -f infra/docker-compose.yml exec -T postgres psql -U iteso_control_plane -d platform -tAc "SELECT count(*) FROM admin_audit_log WHERE action = 'tenant.staff.create' AND target_id = '${createdStaff.id}' AND tenant_id IS NOT NULL;"`,
    { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' },
  ).trim();
  assert(Number(auditCheck) >= 1, 'admin_audit_log entry with tenant_id not found');

  const auditPwdLeak = execSync(
    `docker compose --env-file .env -f infra/docker-compose.yml exec -T postgres psql -U iteso_control_plane -d platform -tAc "SELECT count(*) FROM admin_audit_log WHERE after::text LIKE '%${tempPwd.replace(/'/g, "''")}%';"`,
    { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' },
  ).trim();
  assert(Number(auditPwdLeak) === 0, 'Temporary password leaked into admin_audit_log!');

  const cpLogs = execSync(
    'docker compose --env-file .env -f infra/docker-compose.yml logs --tail=200 control-plane',
    { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' },
  );
  assert(!cpLogs.includes(tempPwd), 'Temporary password leaked into control-plane container logs!');

  // Login with tempPwd -> password_change_required = true -> calling /v1/features returns 403 PASSWORD_CHANGE_REQUIRED
  const tempLogin = await login(tempEmail, tempPwd);
  assert(tempLogin.data.password_change_required === true, 'password_change_required should be true');
  const blockedRes = await fetch(`${GATEWAY_URL}/v1/features`, {
    headers: { Authorization: `Bearer ${tempLogin.data.access_token}` },
  });
  assert(blockedRes.status === 403, `Expected 403 PASSWORD_CHANGE_REQUIRED, got ${blockedRes.status}`);
  const blockedBody = await blockedRes.json();
  assert(blockedBody.error === 'PASSWORD_CHANGE_REQUIRED', `Expected PASSWORD_CHANGE_REQUIRED, got ${blockedBody.error}`);

  console.log('✓ Rule 6, Rule 7, and PASSWORD_CHANGE_REQUIRED PASS.');
  console.log('\n=================================================================');
  console.log('ALL TASK-008 ACCEPTANCE CRITERIA PASSED SUCCESSFULLY!');
  console.log('=================================================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
