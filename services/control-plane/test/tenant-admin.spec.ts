import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TenantAdminService } from '../src/control-plane/tenant-admin.service';
import { AccessTokenPayload } from '../src/auth/token.service';
import type { NatsService } from '../src/nats/nats.service';
import type { OdooProvisioningService } from '../src/control-plane/odoo-provisioning.service';

interface MockDb {
  query: {
    tenants: { findFirst: (...args: unknown[]) => Promise<unknown> };
    memberships: { findFirst: (...args: unknown[]) => Promise<unknown> };
    roles: {
      findFirst: (...args: unknown[]) => Promise<unknown>;
      findMany: (...args: unknown[]) => Promise<unknown[]>;
    };
    branches: { findFirst: (...args: unknown[]) => Promise<unknown> };
    permissions: { findMany: (...args: unknown[]) => Promise<unknown[]> };
    accounts: { findFirst: (...args: unknown[]) => Promise<unknown> };
  };
  select: (...args: unknown[]) => unknown;
  transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
}

describe('TASK-008: TenantAdminService 7 Safety Rules', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const ownerMid = '22222222-2222-2222-2222-222222222222';
  const managerMid = '33333333-3333-3333-3333-333333333333';
  const staffMid = '44444444-4444-4444-4444-444444444444';
  const ownerRoleId = '55555555-5555-5555-5555-555555555555';
  const cashierRoleId = '66666666-6666-6666-6666-666666666666';

  const ownerToken: AccessTokenPayload = {
    sub: 'acc-owner',
    tid: 'demo_fnb',
    mid: ownerMid,
    roles: ['Chủ'],
    perms: ['staff.view', 'staff.manage', 'branch.manage', 'settings.roles.manage', 'pos.order.create'],
  };

  const managerToken: AccessTokenPayload = {
    sub: 'acc-manager',
    tid: 'demo_fnb',
    mid: managerMid,
    roles: ['Quản lý'],
    perms: ['staff.view', 'staff.manage', 'branch.manage'],
  };

  function createServiceWithMocks() {
    const natsMock = { publish: jest.fn().mockResolvedValue(undefined) } as unknown as NatsService;
    const provMock = { syncMembership: jest.fn().mockResolvedValue({ status: 'active' }) } as unknown as OdooProvisioningService;
    const service = new TenantAdminService(natsMock, provMock);

    const dbMock = (service as unknown as { db: MockDb }).db;
    jest.spyOn(dbMock.query.tenants, 'findFirst').mockResolvedValue({
      id: tenantId,
      code: 'demo_fnb',
      status: 'active',
    });

    return { service, dbMock, natsMock, provMock };
  }

  function spyPrivate<T extends object>(obj: T, method: string) {
    return jest.spyOn(obj as Record<string, (...args: unknown[]) => Promise<unknown>>, method);
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Rule 1: Returns 404 when membership/role/branch id belongs to another tenant (not 403)', async () => {
    const { service, dbMock } = createServiceWithMocks();
    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: ownerMid, tenantId },
      callerPerms: new Set(ownerToken.perms),
      callerIsOwner: true,
    });
    jest.spyOn(dbMock.query.memberships, 'findFirst').mockResolvedValue(undefined);
    jest.spyOn(dbMock.query.roles, 'findFirst').mockResolvedValue(undefined);
    jest.spyOn(dbMock.query.branches, 'findFirst').mockResolvedValue(undefined);

    await expect(service.updateStaff(ownerToken, staffMid, { status: 'disabled' })).rejects.toThrow(NotFoundException);
    await expect(service.updateRole(ownerToken, ownerRoleId, { name: 'Hacked' })).rejects.toThrow(NotFoundException);
    await expect(service.updateBranch(ownerToken, '77777777-7777-7777-7777-777777777777', { name: 'X' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('Rule 2: Manager cannot assign Owner role or create role with permissions they do not have', async () => {
    const { service, dbMock } = createServiceWithMocks();
    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: managerMid, tenantId },
      callerPerms: new Set(['staff.view', 'staff.manage', 'settings.roles.manage']),
      callerIsOwner: false,
    });

    jest.spyOn(dbMock.query.roles, 'findMany').mockResolvedValue([
      { id: ownerRoleId, tenantId, name: 'Chủ', isOwner: true, isTemplate: true },
    ]);
    jest.spyOn(dbMock, 'select').mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue([{ roleId: ownerRoleId, permissionKey: 'staff.manage' }]),
      }),
    });

    await expect(
      service.createStaff(managerToken, {
        display_name: 'Escalated User',
        email: 'esc@demo.local',
        role_ids: [ownerRoleId],
        branch_codes: [],
      }),
    ).rejects.toThrow(ForbiddenException);

    jest.spyOn(dbMock.query.permissions, 'findMany').mockResolvedValue([
      { key: 'accounting.view', group: 'accounting', description: 'Kế toán' },
    ]);

    await expect(
      service.createRole(managerToken, {
        name: 'Fake Accounting',
        permission_keys: ['accounting.view'],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('Rule 2 / Clarification A4: Non-owner cannot modify Owner membership', async () => {
    const { service, dbMock } = createServiceWithMocks();
    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: managerMid, tenantId },
      callerPerms: new Set(['staff.view', 'staff.manage']),
      callerIsOwner: false,
    });
    jest.spyOn(dbMock.query.memberships, 'findFirst').mockResolvedValue({
      id: ownerMid,
      tenantId,
      status: 'active',
    });
    spyPrivate(service, 'getMembershipRolesInfo').mockResolvedValue({
      roles: [{ id: ownerRoleId, name: 'Chủ', isOwner: true }],
      perms: ownerToken.perms,
      isOwner: true,
    });

    await expect(service.resetStaffPassword(managerToken, ownerMid)).rejects.toThrow(ForbiddenException);
  });

  it('Rule 3: Cannot disable or demote the last active Owner (409 LAST_OWNER_REQUIRED)', async () => {
    const { service, dbMock } = createServiceWithMocks();
    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: managerMid, tenantId },
      callerPerms: new Set(ownerToken.perms),
      callerIsOwner: true,
    });
    jest.spyOn(dbMock.query.memberships, 'findFirst').mockResolvedValue({
      id: ownerMid,
      tenantId,
      status: 'active',
      branchScope: [],
      displayName: 'Chủ Demo',
    });
    spyPrivate(service, 'getMembershipRolesInfo').mockResolvedValue({
      roles: [{ id: ownerRoleId, name: 'Chủ', isOwner: true }],
      perms: ownerToken.perms,
      isOwner: true,
    });
    spyPrivate(service, 'countActiveOwners').mockResolvedValue(0);

    await expect(
      service.updateStaff(ownerToken, ownerMid, { status: 'disabled' }),
    ).rejects.toThrow(ConflictException);
  });

  it('Rule 4: Cannot disable self (409 CANNOT_DISABLE_SELF)', async () => {
    const { service, dbMock } = createServiceWithMocks();
    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: ownerMid, tenantId },
      callerPerms: new Set(ownerToken.perms),
      callerIsOwner: true,
    });
    jest.spyOn(dbMock.query.memberships, 'findFirst').mockResolvedValue({
      id: ownerMid,
      tenantId,
      status: 'active',
    });

    await expect(
      service.updateStaff(ownerToken, ownerMid, { status: 'disabled' }),
    ).rejects.toThrow(ConflictException);
  });

  it('Rule 5: Control-plane rejects caller missing required permission in DB even if JWT had it', async () => {
    const { service, dbMock } = createServiceWithMocks();
    jest.spyOn(dbMock.query.memberships, 'findFirst').mockResolvedValue({
      id: staffMid,
      tenantId,
      status: 'active',
    });
    spyPrivate(service, 'getMembershipRolesInfo').mockResolvedValue({
      roles: [{ id: cashierRoleId, name: 'Thu ngân', isOwner: false }],
      perms: ['pos.order.create'],
      isOwner: false,
    });

    await expect(service.listStaff(ownerToken)).rejects.toThrow(ForbiddenException);
  });

  it('Rule 6 & 7: Audit log records before/after with tenant_id and never contains temporary_password', async () => {
    const { service, dbMock } = createServiceWithMocks();
    const auditPayloads: Array<Record<string, unknown>> = [];
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    spyPrivate(service, 'resolveCallerContext').mockResolvedValue({
      tenant: { id: tenantId, code: 'demo_fnb' },
      callerMembership: { id: ownerMid, tenantId },
      callerPerms: new Set(ownerToken.perms),
      callerIsOwner: true,
    });
    spyPrivate(service, 'validateRolesForAssignment').mockResolvedValue([
      { id: cashierRoleId, name: 'Thu ngân', isOwner: false },
    ]);
    spyPrivate(service, 'validateBranchCodes').mockResolvedValue(['main']);
    jest.spyOn(dbMock.query.accounts, 'findFirst').mockResolvedValue(undefined);
    jest.spyOn(dbMock, 'transaction').mockImplementation(async (fn) => {
      const tx = {
        insert: jest.fn(() => ({
          values: jest.fn((vals: Record<string, unknown>) => {
            if (vals && vals.action === 'tenant.staff.create') {
              auditPayloads.push(vals);
            }
            return {
              returning: jest.fn().mockResolvedValue([{ id: 'new-id-1' }]),
            };
          }),
        })),
      };
      return fn(tx);
    });

    const result = await service.createStaff(ownerToken, {
      display_name: 'Thu ngân Test',
      email: 'tntest@demo.local',
      role_ids: [cashierRoleId],
      branch_codes: ['main'],
    });

    expect(result.temporary_password).toBeDefined();
    expect(result.temporary_password!.length).toBe(12);
    expect(auditPayloads.length).toBe(1);
    expect(auditPayloads[0].tenantId).toBe(tenantId);
    expect(auditPayloads[0].actor).toBe(ownerToken.sub);
    expect(JSON.stringify(auditPayloads[0])).not.toContain(result.temporary_password);
    expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining(result.temporary_password!));
  });
});
