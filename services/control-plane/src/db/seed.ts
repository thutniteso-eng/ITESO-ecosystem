import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as argon2 from 'argon2';
import * as schema from './schema';
import { validatePinComplexity } from '../auth/crypto.util';

export async function seedDatabase(pgPool: Pool): Promise<void> {
  const db = drizzle(pgPool, { schema });

  // 1. Seed demo tenants demo_fnb and demo_fnb2
  const tenantsList = [
    {
      code: 'demo_fnb',
      dbName: 't_demo_fnb',
      displayName: 'Nhà hàng Demo F&B',
      status: 'active' as const,
      industries: ['fnb'],
    },
    {
      code: 'demo_fnb2',
      dbName: 't_demo_fnb2',
      displayName: 'Nhà hàng Demo F&B 2',
      status: 'active' as const,
      industries: ['fnb'],
    },
  ];

  const tenantRecords: Record<string, string> = {}; // code -> id

  for (const t of tenantsList) {
    const [inserted] = await db
      .insert(schema.tenants)
      .values(t)
      .onConflictDoUpdate({
        target: schema.tenants.code,
        set: {
          dbName: t.dbName,
          displayName: t.displayName,
          status: t.status,
          industries: t.industries,
          updatedAt: new Date(),
        },
      })
      .returning({ id: schema.tenants.id, code: schema.tenants.code });
    tenantRecords[inserted.code] = inserted.id;
  }

  // 2. Seed feature definitions
  const features = [
    // ADR-004 not_implemented features
    { key: 'fnb.pos', group: 'fnb', description: 'Bán hàng tại quầy', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: true },
    { key: 'fnb.qr_order', group: 'fnb', description: 'Khách gọi món qua QR', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: true },
    { key: 'fnb.kds', group: 'fnb', description: 'Màn hình bếp', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: true },
    { key: 'fnb.reservation', group: 'fnb', description: 'Đặt bàn', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: true },
    { key: 'einvoice.viettel', group: 'einvoice', description: 'Hóa đơn điện tử qua Viettel SInvoice', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'inventory.recipe', group: 'inventory', description: 'Định lượng nguyên liệu', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'hotel.pms', group: 'hotel', description: 'Gói lưu trú', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'platform.tenant_create', group: 'platform', description: 'Tạo tenant cho doanh nghiệp khác', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'platform.self_signup', group: 'platform', description: 'Tự đăng ký', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'platform.billing', group: 'platform', description: 'Gói cước, thu phí', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    { key: 'ai.assistant', group: 'ai', description: 'Trợ lý AI', implementationStatus: 'not_implemented' as const, platformEnabled: false, defaultEnabled: false },
    // TASK-002 available features
    { key: 'system.odoo_version', group: 'system', description: 'Xem phiên bản Odoo qua gateway', implementationStatus: 'available' as const, platformEnabled: true, defaultEnabled: true },
    { key: 'system.features', group: 'system', description: 'Tra cứu danh sách tính năng đang bật', implementationStatus: 'available' as const, platformEnabled: true, defaultEnabled: true },
    // TASK-003 available features
    { key: 'system.auth', group: 'system', description: 'Đăng nhập và phân quyền hệ thống', implementationStatus: 'available' as const, platformEnabled: true, defaultEnabled: true },
    // TASK-005 available features
    { key: 'pos.devices', group: 'pos', description: 'Quản lý máy POS và phiên PIN', implementationStatus: 'available' as const, platformEnabled: true, defaultEnabled: true },
    // TASK-006 available features
    { key: 'sync.offline', group: 'sync', description: 'Đồng bộ ngoại tuyến', implementationStatus: 'available' as const, platformEnabled: true, defaultEnabled: true },
  ];

  for (const feat of features) {
    await db
      .insert(schema.featureDefinitions)
      .values(feat)
      .onConflictDoUpdate({
        target: schema.featureDefinitions.key,
        set: {
          group: feat.group,
          description: feat.description,
          implementationStatus: feat.implementationStatus,
        },
      });
  }

  // 3. Seed permissions (ADR-005 & TASK-003)
  const permissionList = [
    { key: 'system.diagnostics.view', group: 'system', description: 'Xem thông tin chẩn đoán hệ thống' },
    { key: 'settings.manage', group: 'settings', description: 'Quản lý cài đặt hệ thống' },
    { key: 'settings.roles.manage', group: 'settings', description: 'Quản lý vai trò và phân quyền' },
    { key: 'pos.order.create', group: 'pos', description: 'Tạo đơn hàng POS' },
    { key: 'pos.order.void', group: 'pos', description: 'Hủy đơn hàng POS' },
    { key: 'pos.discount.apply', group: 'pos', description: 'Áp dụng giảm giá đơn hàng POS' },
    { key: 'report.revenue.view', group: 'report', description: 'Xem báo cáo doanh thu' },
    { key: 'inventory.manage', group: 'inventory', description: 'Quản lý kho hàng' },
    { key: 'accounting.view', group: 'accounting', description: 'Xem dữ liệu kế toán' },
    // Common permission for every tenant member (needed for GET /v1/features)
    { key: 'system.features.read', group: 'system', description: 'Xem danh sách tính năng được bật của tenant' },
    // TASK-005 permissions
    { key: 'pos.device.manage', group: 'pos', description: 'Ghép, xem, thu hồi máy POS' },
    { key: 'pos.session.open', group: 'pos', description: 'Đăng nhập POS bằng PIN' },
    { key: 'staff.pin.reset', group: 'pos', description: 'Xóa PIN của nhân viên' },
    // TASK-008 permissions
    { key: 'staff.view', group: 'staff', description: 'Xem danh sách nhân viên, vai trò và chi nhánh' },
    { key: 'staff.manage', group: 'staff', description: 'Thêm, sửa, tắt nhân viên và đặt lại mật khẩu' },
    { key: 'branch.manage', group: 'branch', description: 'Tạo, đổi tên và tắt chi nhánh' },
  ];

  for (const p of permissionList) {
    await db
      .insert(schema.permissions)
      .values(p)
      .onConflictDoUpdate({
        target: schema.permissions.key,
        set: {
          group: p.group,
          description: p.description,
        },
      });
  }

  // 4. Seed 6 standard roles for each tenant
  // Chủ: all perms
  // Quản lý: all perms except settings.roles.manage
  // Thu ngân: pos.order.create, pos.discount.apply, system.features.read
  // Phục vụ: pos.order.create, system.features.read
  // Bếp: system.features.read
  // Kế toán: report.revenue.view, accounting.view, system.features.read
  const allPermKeys = permissionList.map((p) => p.key);

  const roleConfigs = [
    { name: 'Chủ', isOwner: true, perms: allPermKeys },
    { name: 'Quản lý', isOwner: false, perms: allPermKeys.filter((k) => k !== 'settings.roles.manage') },
    { name: 'Thu ngân', isOwner: false, perms: ['pos.order.create', 'pos.discount.apply', 'system.features.read', 'pos.session.open'] },
    { name: 'Phục vụ', isOwner: false, perms: ['pos.order.create', 'system.features.read', 'pos.session.open'] },
    { name: 'Bếp', isOwner: false, perms: ['system.features.read', 'pos.session.open'] },
    { name: 'Kế toán', isOwner: false, perms: ['report.revenue.view', 'accounting.view', 'system.features.read'] },
  ];

  // Map: `${tenantCode}:${roleName}` -> roleId
  const roleMap: Record<string, string> = {};

  for (const tenantCode of ['demo_fnb', 'demo_fnb2']) {
    const tenantId = tenantRecords[tenantCode];
    for (const r of roleConfigs) {
      const [roleRow] = await db
        .insert(schema.roles)
        .values({
          tenantId,
          name: r.name,
          isOwner: r.isOwner,
          isTemplate: true,
        })
        .onConflictDoUpdate({
          target: [schema.roles.tenantId, schema.roles.name],
          set: {
            isOwner: r.isOwner,
            isTemplate: true,
          },
        })
        .returning({ id: schema.roles.id });

      roleMap[`${tenantCode}:${r.name}`] = roleRow.id;

      // Seed role_permissions
      for (const pKey of r.perms) {
        await db
          .insert(schema.rolePermissions)
          .values({
            roleId: roleRow.id,
            permissionKey: pKey,
          })
          .onConflictDoNothing();
      }
    }
  }

  // 5. Seed demo accounts (read password from DEMO_ACCOUNTS_PASSWORD, never hardcode; do not overwrite changed passwords)
  const demoPassword = process.env.DEMO_ACCOUNTS_PASSWORD?.trim();
  if (!demoPassword) {
    throw new Error('DEMO_ACCOUNTS_PASSWORD environment variable is required for seeding demo accounts.');
  }
  const passwordHash = await argon2.hash(demoPassword, {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB
    timeCost: 2,       // t = 2
    parallelism: 1,    // p = 1
  });

  const demoAccounts = [
    { email: 'owner@demo.local', phone: '+84900000001' },
    { email: 'quanly@demo.local', phone: '+84900000004' },
    { email: 'cashier@demo.local', phone: '+84900000002' },
    { email: 'phucvu@demo.local', phone: '+84900000005' },
    { email: 'bep@demo.local', phone: '+84900000006' },
    { email: 'ketoan@demo.local', phone: '+84900000007' },
    { email: 'multi@demo.local', phone: '+84900000003' },
  ];

  const accountMap: Record<string, { id: string; phone: string }> = {}; // email -> { id, phone }

  for (const acc of demoAccounts) {
    await db
      .insert(schema.accounts)
      .values({
        email: acc.email,
        phone: acc.phone,
        passwordHash,
        mustChangePassword: false,
        status: 'active',
        isPlatformAdmin: false,
        totpEnabled: false,
        failedAttempts: 0,
        lockedUntil: null,
      })
      .onConflictDoNothing({ target: schema.accounts.email });

    const existing = await db.query.accounts.findFirst({
      where: eq(schema.accounts.email, acc.email),
    });
    if (existing) {
      accountMap[acc.email] = { id: existing.id, phone: existing.phone || acc.phone };
    }
  }

  // 6. Seed memberships, membership_roles, and optional DEMO_STAFF_PIN
  const membershipConfigs = [
    {
      email: 'owner@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Chủ',
      displayName: 'Chủ Demo',
      branchScope: [] as string[],
    },
    {
      email: 'quanly@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Quản lý',
      displayName: 'Quản lý Demo',
      branchScope: [] as string[],
    },
    {
      email: 'cashier@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Thu ngân',
      displayName: 'Thu ngân Demo',
      branchScope: ['main'],
    },
    {
      email: 'phucvu@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Phục vụ',
      displayName: 'Phục vụ Demo',
      branchScope: ['main'],
    },
    {
      email: 'bep@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Bếp',
      displayName: 'Bếp Demo',
      branchScope: ['main'],
    },
    {
      email: 'ketoan@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Kế toán',
      displayName: 'Kế toán Demo',
      branchScope: [] as string[],
    },
    {
      email: 'multi@demo.local',
      tenantCode: 'demo_fnb',
      roleName: 'Thu ngân',
      displayName: 'Nhân viên 2 nơi',
      branchScope: ['main'],
    },
    {
      email: 'multi@demo.local',
      tenantCode: 'demo_fnb2',
      roleName: 'Phục vụ',
      displayName: 'Nhân viên 2 nơi',
      branchScope: ['main'],
    },
  ];

  const demoPin = process.env.DEMO_STAFF_PIN?.trim() || '';
  let demoPinHash: string | null = null;
  if (demoPin) {
    const check = validatePinComplexity(demoPin);
    if (!check.valid) {
      throw new Error(`Invalid DEMO_STAFF_PIN: ${check.reason}`);
    }
    demoPinHash = await argon2.hash(demoPin, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  for (const m of membershipConfigs) {
    const accInfo = accountMap[m.email];
    const tenantId = tenantRecords[m.tenantCode];
    const roleId = roleMap[`${m.tenantCode}:${m.roleName}`];

    if (!accInfo || !tenantId || !roleId) continue;

    const [memRow] = await db
      .insert(schema.memberships)
      .values({
        accountId: accInfo.id,
        tenantId,
        displayName: m.displayName,
        status: 'active',
        branchScope: m.branchScope,
      })
      .onConflictDoUpdate({
        target: [schema.memberships.accountId, schema.memberships.tenantId],
        set: {
          displayName: sql`COALESCE(NULLIF(${schema.memberships.displayName}, ''), EXCLUDED.display_name)`,
        },
      })
      .returning({ id: schema.memberships.id });

    // Link role
    await db
      .insert(schema.membershipRoles)
      .values({
        membershipId: memRow.id,
        roleId,
      })
      .onConflictDoNothing();

    // Seed initial membership_odoo_users row as pending if not exists
    await db
      .insert(schema.membershipOdooUsers)
      .values({
        membershipId: memRow.id,
        tenantId,
        status: 'pending',
        syncedAt: new Date(),
      })
      .onConflictDoNothing();

    // Seed DEMO_STAFF_PIN for roles having pos.session.open if provided
    if (demoPinHash && demoPin) {
      const roleCfg = roleConfigs.find((rc) => rc.name === m.roleName);
      if (roleCfg?.perms.includes('pos.session.open')) {
        const phoneCheck = validatePinComplexity(demoPin, accInfo.phone);
        if (phoneCheck.valid) {
          await db
            .insert(schema.membershipPins)
            .values({
              membershipId: memRow.id,
              pinHash: demoPinHash,
              failedAttempts: 0,
              lockedUntil: null,
            })
            .onConflictDoNothing();
        }
      }
    }
  }

  // 7. Seed branches for demo_fnb (main, cn2) and demo_fnb2 (main)
  const branchConfigs = [
    { tenantCode: 'demo_fnb', code: 'main', name: 'Chi nhánh chính' },
    { tenantCode: 'demo_fnb', code: 'cn2', name: 'Chi nhánh 2' },
    { tenantCode: 'demo_fnb2', code: 'main', name: 'Chi nhánh chính' },
  ];

  for (const b of branchConfigs) {
    const tenantId = tenantRecords[b.tenantCode];
    if (!tenantId) continue;
    await db
      .insert(schema.branches)
      .values({
        tenantId,
        code: b.code,
        name: b.name,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: [schema.branches.tenantId, schema.branches.code],
        set: {
          name: b.name,
          status: 'active',
        },
      });
  }

  // 8. Ensure iteso_gateway permissions: only permitted tables/columns
  await pgPool.query(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'iteso_gateway') THEN
        GRANT USAGE ON SCHEMA public TO iteso_gateway;
        GRANT SELECT ON TABLE "tenants", "feature_definitions", "tenant_features", "pos_roster_issues" TO iteso_gateway;
        GRANT SELECT (membership_id, tenant_id, odoo_uid, api_key_enc, key_expires_at, status) ON TABLE "membership_odoo_users" TO iteso_gateway;
        GRANT SELECT (id, tenant_id, branch_id, status) ON TABLE "pos_devices" TO iteso_gateway;
        GRANT SELECT (id, tenant_id, status) ON TABLE "memberships" TO iteso_gateway;
        REVOKE ALL ON TABLE "admin_audit_log", "accounts", "permissions", "roles", "role_permissions", "membership_roles", "refresh_tokens", "tenant_odoo_system_keys", "branches", "pos_pairing_codes", "membership_pins", "device_number_blocks" FROM iteso_gateway;
      END IF;
    END $$;
  `);
}

if (require.main === module) {
  const pool = new Pool({
    host: process.env.POSTGRES_HOST ?? 'postgres',
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_CONTROL_PLANE_USER ?? 'iteso_control_plane',
    password: process.env.POSTGRES_CONTROL_PLANE_PASSWORD ?? '',
    database: process.env.PLATFORM_DB ?? 'platform',
  });

  (async () => {
    try {
      console.log('Seeding database...');
      await seedDatabase(pool);
      console.log('Seeding completed successfully.');
      await pool.end();
    } catch (err) {
      console.error('Seeding failed:', err);
      process.exit(1);
    }
  })();
}
