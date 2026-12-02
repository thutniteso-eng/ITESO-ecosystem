import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../db/schema';
import { AccessTokenPayload } from '../auth/token.service';
import { hashPassword } from '../auth/crypto.util';
import { NatsService } from '../nats/nats.service';
import { OdooProvisioningService } from './odoo-provisioning.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANCH_CODE_REGEX = /^[a-z0-9][a-z0-9_-]{1,30}$/;

function generateTemporaryPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  // Fisher-Yates shuffle with crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

@Injectable()
export class TenantAdminService implements OnModuleDestroy {
  private readonly pgPool: Pool;
  private readonly db: NodePgDatabase<typeof schema>;

  constructor(
    private readonly natsService: NatsService,
    private readonly provisioningService: OdooProvisioningService,
  ) {
    this.pgPool = new Pool({
      host: process.env.POSTGRES_HOST ?? 'postgres',
      port: Number(process.env.POSTGRES_PORT ?? 5432),
      user: process.env.POSTGRES_CONTROL_PLANE_USER ?? 'iteso_control_plane',
      password: process.env.POSTGRES_CONTROL_PLANE_PASSWORD ?? '',
      database: process.env.PLATFORM_DB ?? 'platform',
      connectionTimeoutMillis: 3000,
    });
    this.db = drizzle(this.pgPool, { schema });
  }

  async onModuleDestroy(): Promise<void> {
    await this.pgPool.end();
  }

  // ---------------------------------------------------------------------------
  // Security Helpers (Rules 1, 2, 3, 5)
  // ---------------------------------------------------------------------------

  private async resolveCallerContext(authPayload: AccessTokenPayload, requiredPermission: string) {
    if (!authPayload.tid || !authPayload.mid) {
      throw new ForbiddenException({
        error: 'TENANT_REQUIRED',
        message: 'Tenant membership context required',
      });
    }

    const tenant = await this.db.query.tenants.findFirst({
      where: eq(schema.tenants.code, authPayload.tid),
    });

    if (!tenant || tenant.status !== 'active') {
      throw new ForbiddenException({
        error: 'TENANT_DISABLED',
        message: 'Tenant not found or disabled',
      });
    }

    const callerMembership = await this.db.query.memberships.findFirst({
      where: and(
        eq(schema.memberships.id, authPayload.mid),
        eq(schema.memberships.tenantId, tenant.id),
      ),
    });

    if (!callerMembership || callerMembership.status !== 'active') {
      throw new ForbiddenException({
        error: 'MEMBERSHIP_DISABLED',
        message: 'Caller membership is not active',
      });
    }

    const { perms, isOwner } = await this.getMembershipRolesInfo(callerMembership.id);
    if (!perms.includes(requiredPermission)) {
      throw new ForbiddenException({
        error: 'PERMISSION_DENIED',
        permission: requiredPermission,
      });
    }

    return {
      tenant,
      callerMembership,
      callerPerms: new Set(perms),
      callerIsOwner: isOwner,
    };
  }

  private async getMembershipRolesInfo(membershipId: string) {
    const roleRows = await this.db
      .select({
        id: schema.roles.id,
        name: schema.roles.name,
        isOwner: schema.roles.isOwner,
      })
      .from(schema.membershipRoles)
      .innerJoin(schema.roles, eq(schema.membershipRoles.roleId, schema.roles.id))
      .where(eq(schema.membershipRoles.membershipId, membershipId));

    const roleIds = roleRows.map((r) => r.id);
    const isOwner = roleRows.some((r) => r.isOwner);

    if (roleIds.length === 0) {
      return { roles: [], perms: [] as string[], isOwner: false };
    }

    const permRows = await this.db
      .select({ permissionKey: schema.rolePermissions.permissionKey })
      .from(schema.rolePermissions)
      .where(inArray(schema.rolePermissions.roleId, roleIds));

    return {
      roles: roleRows,
      perms: Array.from(new Set(permRows.map((p) => p.permissionKey))),
      isOwner,
    };
  }

  private async validateRolesForAssignment(
    tenantId: string,
    roleIds: string[],
    callerPerms: Set<string>,
    callerIsOwner: boolean,
  ) {
    if (!Array.isArray(roleIds) || roleIds.length === 0) {
      throw new BadRequestException({
        error: 'BAD_REQUEST',
        message: 'Phải chọn ít nhất một vai trò',
      });
    }

    for (const rid of roleIds) {
      if (!UUID_REGEX.test(rid)) {
        throw new BadRequestException({
          error: 'INVALID_ROLES',
          message: 'Mã vai trò không hợp lệ',
        });
      }
    }

    const uniqueRoleIds = Array.from(new Set(roleIds));
    const roleRows = await this.db.query.roles.findMany({
      where: and(
        eq(schema.roles.tenantId, tenantId),
        inArray(schema.roles.id, uniqueRoleIds),
      ),
    });

    if (roleRows.length !== uniqueRoleIds.length) {
      throw new BadRequestException({
        error: 'INVALID_ROLES',
        message: 'Một hoặc nhiều vai trò không tồn tại trong doanh nghiệp này',
      });
    }

    const rolePermRows = await this.db
      .select({
        roleId: schema.rolePermissions.roleId,
        permissionKey: schema.rolePermissions.permissionKey,
      })
      .from(schema.rolePermissions)
      .where(inArray(schema.rolePermissions.roleId, uniqueRoleIds));

    // Rule 2: No privilege escalation
    for (const role of roleRows) {
      if (role.isOwner && !callerIsOwner) {
        throw new ForbiddenException({
          error: 'PRIVILEGE_ESCALATION',
          message: 'Chỉ Chủ doanh nghiệp mới có thể gán vai trò Chủ',
        });
      }
    }

    for (const rp of rolePermRows) {
      if (!callerPerms.has(rp.permissionKey)) {
        throw new ForbiddenException({
          error: 'PRIVILEGE_ESCALATION',
          message: `Không thể gán vai trò chứa quyền '${rp.permissionKey}' mà bạn không có`,
        });
      }
    }

    return roleRows;
  }

  private async validateBranchCodes(tenantId: string, branchCodes: string[]): Promise<string[]> {
    if (!Array.isArray(branchCodes)) {
      throw new BadRequestException({
        error: 'BAD_REQUEST',
        message: 'branch_codes phải là mảng',
      });
    }
    const clean = Array.from(new Set(branchCodes.map((b) => String(b).trim()).filter(Boolean)));
    if (clean.length === 0) {
      return [];
    }

    const found = await this.db.query.branches.findMany({
      where: and(
        eq(schema.branches.tenantId, tenantId),
        inArray(schema.branches.code, clean),
      ),
    });

    if (found.length !== clean.length) {
      throw new BadRequestException({
        error: 'INVALID_BRANCHES',
        message: 'Một hoặc nhiều chi nhánh không tồn tại trong doanh nghiệp',
      });
    }

    return clean;
  }

  private async countActiveOwners(tenantId: string, excludeMembershipId?: string): Promise<number> {
    const conditions = [
      eq(schema.memberships.tenantId, tenantId),
      eq(schema.memberships.status, 'active'),
      eq(schema.roles.isOwner, true),
    ];
    if (excludeMembershipId) {
      conditions.push(ne(schema.memberships.id, excludeMembershipId));
    }

    const res = await this.db
      .select({ count: sql<number>`count(DISTINCT ${schema.memberships.id})::int` })
      .from(schema.memberships)
      .innerJoin(schema.membershipRoles, eq(schema.membershipRoles.membershipId, schema.memberships.id))
      .innerJoin(schema.roles, eq(schema.roles.id, schema.membershipRoles.roleId))
      .where(and(...conditions));

    return res[0]?.count ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Staff Management
  // ---------------------------------------------------------------------------

  async listStaff(authPayload: AccessTokenPayload) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'staff.view');

    const mems = await this.db
      .select({
        id: schema.memberships.id,
        accountId: schema.memberships.accountId,
        displayName: schema.memberships.displayName,
        status: schema.memberships.status,
        branchScope: schema.memberships.branchScope,
        createdAt: schema.memberships.createdAt,
        email: schema.accounts.email,
        phone: schema.accounts.phone,
        mustChangePassword: schema.accounts.mustChangePassword,
        odooSyncStatus: schema.membershipOdooUsers.status,
        hasPin: sql<boolean>`(${schema.membershipPins.membershipId} IS NOT NULL)`,
      })
      .from(schema.memberships)
      .innerJoin(schema.accounts, eq(schema.memberships.accountId, schema.accounts.id))
      .leftJoin(schema.membershipOdooUsers, eq(schema.membershipOdooUsers.membershipId, schema.memberships.id))
      .leftJoin(schema.membershipPins, eq(schema.membershipPins.membershipId, schema.memberships.id))
      .where(eq(schema.memberships.tenantId, tenant.id))
      .orderBy(asc(schema.memberships.createdAt));

    const memIds = mems.map((m) => m.id);
    const roleLinks = memIds.length > 0
      ? await this.db
          .select({
            membershipId: schema.membershipRoles.membershipId,
            roleId: schema.roles.id,
            roleName: schema.roles.name,
            isOwner: schema.roles.isOwner,
          })
          .from(schema.membershipRoles)
          .innerJoin(schema.roles, eq(schema.membershipRoles.roleId, schema.roles.id))
          .where(inArray(schema.membershipRoles.membershipId, memIds))
      : [];

    const rolesByMem = new Map<string, Array<{ id: string; name: string; is_owner: boolean }>>();
    for (const rl of roleLinks) {
      const arr = rolesByMem.get(rl.membershipId) || [];
      arr.push({ id: rl.roleId, name: rl.roleName, is_owner: rl.isOwner });
      rolesByMem.set(rl.membershipId, arr);
    }

    return mems.map((m) => ({
      id: m.id,
      account_id: m.accountId,
      display_name: m.displayName || m.email || m.phone || `Nhân viên ${m.id.slice(0, 8)}`,
      email: m.email,
      phone: m.phone,
      status: m.status,
      branch_scope: m.branchScope,
      roles: rolesByMem.get(m.id) || [],
      has_pin: Boolean(m.hasPin),
      must_change_password: Boolean(m.mustChangePassword),
      odoo_sync_status: m.odooSyncStatus || 'pending',
      created_at: m.createdAt.toISOString(),
    }));
  }

  async createStaff(
    authPayload: AccessTokenPayload,
    body: {
      display_name?: string;
      email?: string;
      phone?: string;
      role_ids?: string[];
      branch_codes?: string[];
    },
  ) {
    const { tenant, callerPerms, callerIsOwner } = await this.resolveCallerContext(authPayload, 'staff.manage');

    const displayName = body.display_name?.trim();
    if (!displayName) {
      throw new BadRequestException({
        error: 'BAD_REQUEST',
        message: 'Tên hiển thị là bắt buộc',
      });
    }

    const cleanEmail = body.email?.trim().toLowerCase() || undefined;
    const cleanPhone = body.phone?.trim() || undefined;
    if (!cleanEmail && !cleanPhone) {
      throw new BadRequestException({
        error: 'BAD_REQUEST',
        message: 'Cần nhập ít nhất email hoặc số điện thoại',
      });
    }

    const roleRows = await this.validateRolesForAssignment(
      tenant.id,
      body.role_ids || [],
      callerPerms,
      callerIsOwner,
    );
    const branchScope = await this.validateBranchCodes(tenant.id, body.branch_codes || []);

    // Check if account already exists by email or phone
    let existingAccount: typeof schema.accounts.$inferSelect | undefined;
    if (cleanEmail) {
      existingAccount = await this.db.query.accounts.findFirst({
        where: eq(schema.accounts.email, cleanEmail),
      });
    }
    if (!existingAccount && cleanPhone) {
      existingAccount = await this.db.query.accounts.findFirst({
        where: eq(schema.accounts.phone, cleanPhone),
      });
    }

    let temporaryPassword: string | undefined;
    let passwordHash: string | undefined;
    if (!existingAccount) {
      temporaryPassword = generateTemporaryPassword(12);
      passwordHash = await hashPassword(temporaryPassword);
    } else {
      const existingMembership = await this.db.query.memberships.findFirst({
        where: and(
          eq(schema.memberships.accountId, existingAccount.id),
          eq(schema.memberships.tenantId, tenant.id),
        ),
      });
      if (existingMembership) {
        throw new ConflictException({
          error: 'MEMBERSHIP_EXISTS',
          message: 'Tài khoản này đã là nhân viên trong doanh nghiệp',
        });
      }
    }

    let membershipId!: string;
    let accountId!: string;

    await this.db.transaction(async (tx) => {
      if (existingAccount) {
        accountId = existingAccount.id;
      } else {
        const [newAcc] = await tx
          .insert(schema.accounts)
          .values({
            email: cleanEmail ?? null,
            phone: cleanPhone ?? null,
            passwordHash: passwordHash!,
            mustChangePassword: true,
            status: 'active',
            isPlatformAdmin: false,
          })
          .returning();
        accountId = newAcc.id;
      }

      const [newMem] = await tx
        .insert(schema.memberships)
        .values({
          accountId,
          tenantId: tenant.id,
          displayName,
          status: 'active',
          branchScope,
        })
        .returning();
      membershipId = newMem.id;

      for (const r of roleRows) {
        await tx.insert(schema.membershipRoles).values({
          membershipId,
          roleId: r.id,
        });
      }

      await tx.insert(schema.membershipOdooUsers).values({
        membershipId,
        tenantId: tenant.id,
        status: 'pending',
        syncedAt: new Date(),
      });

      // Rule 6 & 7: Audit log without temporary password
      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.staff.create',
        targetType: 'membership',
        targetId: membershipId,
        before: null,
        after: {
          tenant_id: tenant.id,
          account_id: accountId,
          display_name: displayName,
          email: cleanEmail ?? null,
          phone: cleanPhone ?? null,
          role_ids: roleRows.map((r) => r.id),
          branch_scope: branchScope,
          account_created: !existingAccount,
        },
      });
    });

    let odooSyncStatus = 'pending';
    try {
      const prov = await this.provisioningService.syncMembership(membershipId);
      odooSyncStatus = prov.status;
    } catch {
      odooSyncStatus = 'error';
    }

    return {
      id: membershipId,
      account_id: accountId,
      display_name: displayName,
      email: existingAccount ? existingAccount.email : cleanEmail ?? null,
      phone: existingAccount ? existingAccount.phone : cleanPhone ?? null,
      status: 'active',
      branch_scope: branchScope,
      roles: roleRows.map((r) => ({ id: r.id, name: r.name, is_owner: r.isOwner })),
      has_pin: false,
      odoo_sync_status: odooSyncStatus,
      account_created: !existingAccount,
      ...(temporaryPassword ? { temporary_password: temporaryPassword } : {}),
    };
  }

  async updateStaff(
    authPayload: AccessTokenPayload,
    membershipId: string,
    body: {
      display_name?: string;
      role_ids?: string[];
      branch_codes?: string[];
      status?: 'active' | 'disabled';
    },
  ) {
    const { tenant, callerPerms, callerIsOwner } = await this.resolveCallerContext(authPayload, 'staff.manage');

    if (!UUID_REGEX.test(membershipId)) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    // Rule 1: Must belong to caller's tenant -> 404
    const target = await this.db.query.memberships.findFirst({
      where: and(
        eq(schema.memberships.id, membershipId),
        eq(schema.memberships.tenantId, tenant.id),
      ),
    });

    if (!target) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    // Rule 4: Cannot disable self
    if (membershipId === authPayload.mid && body.status === 'disabled') {
      throw new ConflictException({
        error: 'CANNOT_DISABLE_SELF',
        message: 'Không thể tự tắt tài khoản của chính mình',
      });
    }

    const currentInfo = await this.getMembershipRolesInfo(target.id);

    // Clarification A4: Non-owner cannot modify an Owner membership
    if (currentInfo.isOwner && !callerIsOwner) {
      throw new ForbiddenException({
        error: 'OWNER_PROTECTED',
        message: 'Chỉ Chủ doanh nghiệp mới được phép thao tác trên tài khoản Chủ',
      });
    }

    let nextRoles = currentInfo.roles;
    if (body.role_ids !== undefined) {
      const validatedRoles = await this.validateRolesForAssignment(
        tenant.id,
        body.role_ids,
        callerPerms,
        callerIsOwner,
      );
      nextRoles = validatedRoles.map((r) => ({ id: r.id, name: r.name, isOwner: r.isOwner }));

      // Rule 2: Only owner can remove owner role
      const willBeOwner = nextRoles.some((r) => r.isOwner);
      if (currentInfo.isOwner && !willBeOwner && !callerIsOwner) {
        throw new ForbiddenException({
          error: 'PRIVILEGE_ESCALATION',
          message: 'Chỉ Chủ doanh nghiệp mới có thể gỡ vai trò Chủ',
        });
      }
    }

    const nextStatus = body.status ?? target.status;
    const willHaveOwnerRole = nextRoles.some((r) => r.isOwner);

    // Rule 3: Always keep at least one active Owner
    if (currentInfo.isOwner && target.status === 'active' && (nextStatus === 'disabled' || !willHaveOwnerRole)) {
      const otherOwners = await this.countActiveOwners(tenant.id, target.id);
      if (otherOwners === 0) {
        throw new ConflictException({
          error: 'LAST_OWNER_REQUIRED',
          message: 'Doanh nghiệp phải luôn có ít nhất một Chủ đang hoạt động',
        });
      }
    }

    const nextBranchScope = body.branch_codes !== undefined
      ? await this.validateBranchCodes(tenant.id, body.branch_codes)
      : target.branchScope;

    const nextDisplayName = body.display_name !== undefined
      ? body.display_name.trim()
      : target.displayName;

    if (body.display_name !== undefined && !nextDisplayName) {
      throw new BadRequestException({
        error: 'BAD_REQUEST',
        message: 'Tên hiển thị không được để trống',
      });
    }

    const now = new Date();
    const beforeState = {
      display_name: target.displayName,
      status: target.status,
      branch_scope: target.branchScope,
      role_ids: currentInfo.roles.map((r) => r.id),
    };

    await this.db.transaction(async (tx) => {
      await tx
        .update(schema.memberships)
        .set({
          displayName: nextDisplayName,
          status: nextStatus,
          branchScope: nextBranchScope,
        })
        .where(eq(schema.memberships.id, target.id));

      if (body.role_ids !== undefined) {
        await tx
          .delete(schema.membershipRoles)
          .where(eq(schema.membershipRoles.membershipId, target.id));

        for (const r of nextRoles) {
          await tx.insert(schema.membershipRoles).values({
            membershipId: target.id,
            roleId: r.id,
          });
        }
      }

      if (nextStatus === 'disabled') {
        await tx
          .update(schema.refreshTokens)
          .set({ revokedAt: now })
          .where(
            and(
              eq(schema.refreshTokens.membershipId, target.id),
              sql`${schema.refreshTokens.revokedAt} IS NULL`,
            ),
          );
      }

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.staff.update',
        targetType: 'membership',
        targetId: target.id,
        before: beforeState,
        after: {
          tenant_id: tenant.id,
          display_name: nextDisplayName,
          status: nextStatus,
          branch_scope: nextBranchScope,
          role_ids: nextRoles.map((r) => r.id),
        },
      });
    });

    // Notify gateway immediately about membership status change
    if (nextStatus !== target.status) {
      await this.natsService.publish('platform.memberships.changed', {
        membership_id: target.id,
        tenant_id: tenant.id,
        status: nextStatus,
      });
    }

    let odooSyncStatus = 'pending';
    try {
      const prov = await this.provisioningService.syncMembership(target.id);
      odooSyncStatus = prov.status;
    } catch {
      odooSyncStatus = 'error';
    }

    return {
      id: target.id,
      display_name: nextDisplayName,
      status: nextStatus,
      branch_scope: nextBranchScope,
      roles: nextRoles.map((r) => ({ id: r.id, name: r.name, is_owner: r.isOwner })),
      odoo_sync_status: odooSyncStatus,
    };
  }

  async resetStaffPassword(authPayload: AccessTokenPayload, membershipId: string) {
    const { tenant, callerIsOwner } = await this.resolveCallerContext(authPayload, 'staff.manage');

    if (!UUID_REGEX.test(membershipId)) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    const target = await this.db.query.memberships.findFirst({
      where: and(
        eq(schema.memberships.id, membershipId),
        eq(schema.memberships.tenantId, tenant.id),
      ),
    });

    if (!target) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    const targetInfo = await this.getMembershipRolesInfo(target.id);
    if (targetInfo.isOwner && !callerIsOwner) {
      throw new ForbiddenException({
        error: 'OWNER_PROTECTED',
        message: 'Chỉ Chủ doanh nghiệp mới được đặt lại mật khẩu của Chủ',
      });
    }

    const tempPassword = generateTemporaryPassword(12);
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();

    await this.db.transaction(async (tx) => {
      await tx
        .update(schema.accounts)
        .set({
          passwordHash,
          mustChangePassword: true,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: now,
        })
        .where(eq(schema.accounts.id, target.accountId));

      await tx
        .update(schema.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.refreshTokens.accountId, target.accountId),
            sql`${schema.refreshTokens.revokedAt} IS NULL`,
          ),
        );

      // Rule 6 & 7: Never store or log temporary_password
      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.staff.reset_password',
        targetType: 'membership',
        targetId: target.id,
        before: null,
        after: {
          tenant_id: tenant.id,
          account_id: target.accountId,
          must_change_password: true,
        },
      });
    });

    return {
      membership_id: target.id,
      temporary_password: tempPassword,
    };
  }

  async resetStaffPin(authPayload: AccessTokenPayload, membershipId: string) {
    const { tenant, callerIsOwner } = await this.resolveCallerContext(authPayload, 'staff.pin.reset');

    if (!UUID_REGEX.test(membershipId)) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    const target = await this.db.query.memberships.findFirst({
      where: and(
        eq(schema.memberships.id, membershipId),
        eq(schema.memberships.tenantId, tenant.id),
      ),
    });

    if (!target) {
      throw new NotFoundException({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Không tìm thấy nhân viên' });
    }

    const targetInfo = await this.getMembershipRolesInfo(target.id);
    if (targetInfo.isOwner && !callerIsOwner) {
      throw new ForbiddenException({
        error: 'OWNER_PROTECTED',
        message: 'Chỉ Chủ doanh nghiệp mới được xóa PIN của Chủ',
      });
    }

    await this.db.transaction(async (tx) => {
      await tx
        .delete(schema.membershipPins)
        .where(eq(schema.membershipPins.membershipId, target.id));

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.staff.reset_pin',
        targetType: 'membership',
        targetId: target.id,
        before: null,
        after: { tenant_id: tenant.id, pin_cleared: true },
      });
    });

    return { reset: true, membership_id: target.id };
  }

  // ---------------------------------------------------------------------------
  // Roles & Permissions
  // ---------------------------------------------------------------------------

  async listPermissions(authPayload: AccessTokenPayload) {
    await this.resolveCallerContext(authPayload, 'settings.roles.manage');
    return this.db
      .select()
      .from(schema.permissions)
      .orderBy(asc(schema.permissions.group), asc(schema.permissions.key));
  }

  async listRoles(authPayload: AccessTokenPayload) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'staff.view');

    const roleRows = await this.db
      .select()
      .from(schema.roles)
      .where(eq(schema.roles.tenantId, tenant.id))
      .orderBy(asc(schema.roles.createdAt));

    const roleIds = roleRows.map((r) => r.id);
    const permRows = roleIds.length > 0
      ? await this.db
          .select()
          .from(schema.rolePermissions)
          .where(inArray(schema.rolePermissions.roleId, roleIds))
      : [];

    const memberCounts = roleIds.length > 0
      ? await this.db
          .select({
            roleId: schema.membershipRoles.roleId,
            count: sql<number>`count(*)::int`,
          })
          .from(schema.membershipRoles)
          .where(inArray(schema.membershipRoles.roleId, roleIds))
          .groupBy(schema.membershipRoles.roleId)
      : [];

    const permsByRole = new Map<string, string[]>();
    for (const p of permRows) {
      const arr = permsByRole.get(p.roleId) || [];
      arr.push(p.permissionKey);
      permsByRole.set(p.roleId, arr);
    }

    const countByRole = new Map(memberCounts.map((c) => [c.roleId, c.count]));

    return roleRows.map((r) => ({
      id: r.id,
      name: r.name,
      is_owner: r.isOwner,
      is_template: r.isTemplate,
      permissions: permsByRole.get(r.id) || [],
      member_count: countByRole.get(r.id) ?? 0,
      created_at: r.createdAt.toISOString(),
    }));
  }

  async createRole(
    authPayload: AccessTokenPayload,
    body: { name?: string; permission_keys?: string[] },
  ) {
    const { tenant, callerPerms } = await this.resolveCallerContext(authPayload, 'settings.roles.manage');

    const name = body.name?.trim();
    if (!name) {
      throw new BadRequestException({ error: 'BAD_REQUEST', message: 'Tên vai trò là bắt buộc' });
    }

    const permissionKeys = Array.from(new Set((body.permission_keys || []).map((k) => k.trim()).filter(Boolean)));
    if (permissionKeys.length > 0) {
      const validPerms = await this.db.query.permissions.findMany({
        where: inArray(schema.permissions.key, permissionKeys),
      });
      if (validPerms.length !== permissionKeys.length) {
        throw new BadRequestException({ error: 'INVALID_PERMISSIONS', message: 'Có quyền không hợp lệ' });
      }
      for (const pk of permissionKeys) {
        if (!callerPerms.has(pk)) {
          throw new ForbiddenException({
            error: 'PRIVILEGE_ESCALATION',
            message: `Bạn không có quyền '${pk}' nên không thể cấp cho vai trò mới`,
          });
        }
      }
    }

    const existing = await this.db.query.roles.findFirst({
      where: and(eq(schema.roles.tenantId, tenant.id), eq(schema.roles.name, name)),
    });
    if (existing) {
      throw new ConflictException({ error: 'ROLE_NAME_EXISTS', message: 'Tên vai trò đã tồn tại' });
    }

    let createdRole!: typeof schema.roles.$inferSelect;
    await this.db.transaction(async (tx) => {
      const [r] = await tx
        .insert(schema.roles)
        .values({
          tenantId: tenant.id,
          name,
          isOwner: false,
          isTemplate: false,
        })
        .returning();
      createdRole = r;

      for (const pk of permissionKeys) {
        await tx.insert(schema.rolePermissions).values({
          roleId: r.id,
          permissionKey: pk,
        });
      }

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.role.create',
        targetType: 'role',
        targetId: r.id,
        before: null,
        after: { tenant_id: tenant.id, name, permissions: permissionKeys },
      });
    });

    return {
      id: createdRole.id,
      name: createdRole.name,
      is_owner: false,
      is_template: false,
      permissions: permissionKeys,
      member_count: 0,
    };
  }

  async updateRole(
    authPayload: AccessTokenPayload,
    roleId: string,
    body: { name?: string; permission_keys?: string[] },
  ) {
    const { tenant, callerPerms } = await this.resolveCallerContext(authPayload, 'settings.roles.manage');

    if (!UUID_REGEX.test(roleId)) {
      throw new NotFoundException({ error: 'ROLE_NOT_FOUND', message: 'Không tìm thấy vai trò' });
    }

    const role = await this.db.query.roles.findFirst({
      where: and(eq(schema.roles.id, roleId), eq(schema.roles.tenantId, tenant.id)),
    });
    if (!role) {
      throw new NotFoundException({ error: 'ROLE_NOT_FOUND', message: 'Không tìm thấy vai trò' });
    }

    if (role.isTemplate || role.isOwner) {
      throw new ForbiddenException({
        error: 'TEMPLATE_ROLE_IMMUTABLE',
        message: 'Không thể sửa vai trò mẫu. Hãy nhân bản để tạo vai trò riêng.',
      });
    }

    const oldPerms = (
      await this.db.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, role.id))
    ).map((p) => p.permissionKey);

    const nextName = body.name !== undefined ? body.name.trim() : role.name;
    if (!nextName) {
      throw new BadRequestException({ error: 'BAD_REQUEST', message: 'Tên vai trò không được để trống' });
    }

    if (nextName !== role.name) {
      const dup = await this.db.query.roles.findFirst({
        where: and(eq(schema.roles.tenantId, tenant.id), eq(schema.roles.name, nextName)),
      });
      if (dup) {
        throw new ConflictException({ error: 'ROLE_NAME_EXISTS', message: 'Tên vai trò đã tồn tại' });
      }
    }

    let nextPerms = oldPerms;
    if (body.permission_keys !== undefined) {
      nextPerms = Array.from(new Set(body.permission_keys.map((k) => k.trim()).filter(Boolean)));
      if (nextPerms.length > 0) {
        const validPerms = await this.db.query.permissions.findMany({
          where: inArray(schema.permissions.key, nextPerms),
        });
        if (validPerms.length !== nextPerms.length) {
          throw new BadRequestException({ error: 'INVALID_PERMISSIONS', message: 'Có quyền không hợp lệ' });
        }
        for (const pk of nextPerms) {
          if (!callerPerms.has(pk)) {
            throw new ForbiddenException({
              error: 'PRIVILEGE_ESCALATION',
              message: `Bạn không có quyền '${pk}' nên không thể cấp cho vai trò này`,
            });
          }
        }
      }
    }

    await this.db.transaction(async (tx) => {
      if (nextName !== role.name) {
        await tx.update(schema.roles).set({ name: nextName }).where(eq(schema.roles.id, role.id));
      }

      if (body.permission_keys !== undefined) {
        await tx.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, role.id));
        for (const pk of nextPerms) {
          await tx.insert(schema.rolePermissions).values({
            roleId: role.id,
            permissionKey: pk,
          });
        }
      }

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.role.update',
        targetType: 'role',
        targetId: role.id,
        before: { name: role.name, permissions: oldPerms },
        after: { tenant_id: tenant.id, name: nextName, permissions: nextPerms },
      });
    });

    return {
      id: role.id,
      name: nextName,
      is_owner: false,
      is_template: false,
      permissions: nextPerms,
    };
  }

  async deleteRole(authPayload: AccessTokenPayload, roleId: string) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'settings.roles.manage');

    if (!UUID_REGEX.test(roleId)) {
      throw new NotFoundException({ error: 'ROLE_NOT_FOUND', message: 'Không tìm thấy vai trò' });
    }

    const role = await this.db.query.roles.findFirst({
      where: and(eq(schema.roles.id, roleId), eq(schema.roles.tenantId, tenant.id)),
    });
    if (!role) {
      throw new NotFoundException({ error: 'ROLE_NOT_FOUND', message: 'Không tìm thấy vai trò' });
    }

    if (role.isTemplate || role.isOwner) {
      throw new ForbiddenException({
        error: 'TEMPLATE_ROLE_IMMUTABLE',
        message: 'Không thể xóa vai trò mẫu',
      });
    }

    const usage = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.membershipRoles)
      .where(eq(schema.membershipRoles.roleId, role.id));

    if ((usage[0]?.count ?? 0) > 0) {
      throw new ConflictException({
        error: 'ROLE_IN_USE',
        message: 'Không thể xóa vai trò đang có nhân viên sử dụng',
      });
    }

    await this.db.transaction(async (tx) => {
      await tx.delete(schema.roles).where(eq(schema.roles.id, role.id));
      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.role.delete',
        targetType: 'role',
        targetId: role.id,
        before: { name: role.name },
        after: null,
      });
    });

    return { deleted: true, id: role.id };
  }

  // ---------------------------------------------------------------------------
  // Branches
  // ---------------------------------------------------------------------------

  async listBranches(authPayload: AccessTokenPayload) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'staff.view');

    const rows = await this.db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.tenantId, tenant.id))
      .orderBy(asc(schema.branches.createdAt));

    return rows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      status: b.status,
      created_at: b.createdAt.toISOString(),
    }));
  }

  async createBranch(
    authPayload: AccessTokenPayload,
    body: { code?: string; name?: string },
  ) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'branch.manage');

    const code = body.code?.trim().toLowerCase() || '';
    const name = body.name?.trim() || '';

    if (!BRANCH_CODE_REGEX.test(code)) {
      throw new BadRequestException({
        error: 'INVALID_BRANCH_CODE',
        message: 'Mã chi nhánh chỉ gồm chữ thường, số, gạch ngang/dưới (2-31 ký tự)',
      });
    }
    if (!name) {
      throw new BadRequestException({ error: 'BAD_REQUEST', message: 'Tên chi nhánh là bắt buộc' });
    }

    const existing = await this.db.query.branches.findFirst({
      where: and(eq(schema.branches.tenantId, tenant.id), eq(schema.branches.code, code)),
    });
    if (existing) {
      throw new ConflictException({
        error: 'BRANCH_CODE_EXISTS',
        message: `Mã chi nhánh '${code}' đã tồn tại`,
      });
    }

    let created!: typeof schema.branches.$inferSelect;
    await this.db.transaction(async (tx) => {
      const [b] = await tx
        .insert(schema.branches)
        .values({
          tenantId: tenant.id,
          code,
          name,
          status: 'active',
        })
        .returning();
      created = b;

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.branch.create',
        targetType: 'branch',
        targetId: b.id,
        before: null,
        after: { tenant_id: tenant.id, code, name, status: 'active' },
      });
    });

    return {
      id: created.id,
      code: created.code,
      name: created.name,
      status: created.status,
      created_at: created.createdAt.toISOString(),
    };
  }

  async updateBranch(
    authPayload: AccessTokenPayload,
    branchId: string,
    body: { name?: string; status?: 'active' | 'disabled' },
  ) {
    const { tenant } = await this.resolveCallerContext(authPayload, 'branch.manage');

    if (!UUID_REGEX.test(branchId)) {
      throw new NotFoundException({ error: 'BRANCH_NOT_FOUND', message: 'Không tìm thấy chi nhánh' });
    }

    const branch = await this.db.query.branches.findFirst({
      where: and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, tenant.id)),
    });
    if (!branch) {
      throw new NotFoundException({ error: 'BRANCH_NOT_FOUND', message: 'Không tìm thấy chi nhánh' });
    }

    const nextName = body.name !== undefined ? body.name.trim() : branch.name;
    if (!nextName) {
      throw new BadRequestException({ error: 'BAD_REQUEST', message: 'Tên chi nhánh không được để trống' });
    }
    const nextStatus = body.status ?? branch.status;

    await this.db.transaction(async (tx) => {
      await tx
        .update(schema.branches)
        .set({ name: nextName, status: nextStatus })
        .where(eq(schema.branches.id, branch.id));

      await tx.insert(schema.adminAuditLog).values({
        tenantId: tenant.id,
        actor: authPayload.sub,
        action: 'tenant.branch.update',
        targetType: 'branch',
        targetId: branch.id,
        before: { name: branch.name, status: branch.status },
        after: { tenant_id: tenant.id, name: nextName, status: nextStatus },
      });
    });

    return {
      id: branch.id,
      code: branch.code,
      name: nextName,
      status: nextStatus,
      created_at: branch.createdAt.toISOString(),
    };
  }
}
