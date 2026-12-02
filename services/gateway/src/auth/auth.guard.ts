import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from './public.decorator';
import { REQUIRE_PERMISSION_KEY } from './require-permission.decorator';
import { REQUIRE_DEVICE_SESSION_KEY } from './require-device-session.decorator';
import { JwtVerifierService } from './jwt-verifier.service';
import { DeviceVerificationService } from './device-verification.service';
import { MembershipVerificationService } from './membership-verification.service';
import { PlatformService } from '../features/platform.service';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly jwtVerifier: JwtVerifierService,
    private readonly deviceVerifier: DeviceVerificationService,
    private readonly membershipVerifier: MembershipVerificationService,
    private readonly platformService: PlatformService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const path: string = req.path ?? req.url ?? '';

    // Only apply auth checks to routes under /v1
    if (!path.startsWith('/v1')) {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );

    const isDeviceSession = this.reflector.getAllAndOverride<boolean | undefined>(
      REQUIRE_DEVICE_SESSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const requiredPermission = this.reflector.getAllAndOverride<string | undefined>(
      REQUIRE_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Rule 5: Every /v1 route MUST declare either @Public(), @RequireDeviceSession(), or @RequirePermission('<key>')
    if (!isPublic && !isDeviceSession && !requiredPermission) {
      this.logger.error(`Undeclared permission on v1 endpoint: ${req.method} ${path}`);
      throw new ForbiddenException({
        error: 'PERMISSION_UNDECLARED',
        message: `Endpoint '${path}' does not declare a required permission, device session, or @Public()`,
      });
    }

    // Public route passes auth check
    if (isPublic) {
      return true;
    }

    // Non-public route requires Bearer token
    const authHeader = req.headers['authorization'];
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        error: 'UNAUTHENTICATED',
        message: 'Missing or invalid Authorization header',
      });
    }

    const token = authHeader.substring(7).trim();
    let payload;
    try {
      payload = await this.jwtVerifier.verify(token);
    } catch {
      throw new UnauthorizedException({
        error: 'UNAUTHENTICATED',
        message: 'Invalid or expired token',
      });
    }

    // TASK-006: Check if route requires Device Session
    if (isDeviceSession) {
      if (!payload.tid || !payload.did || !payload.amr?.includes('device')) {
        throw new ForbiddenException({
          error: 'DEVICE_SESSION_REQUIRED',
          message: 'Endpoint requires a valid device session token (amr: ["device"])',
        });
      }
    } else {
      // Normal tenant endpoints require tenant token with both tid and mid (rejects device-session tokens!)
      if (!payload.tid || !payload.mid) {
        throw new ForbiddenException({
          error: 'PLATFORM_TOKEN_NOT_ALLOWED',
          message: 'Platform tokens or device tokens without member context are not permitted on tenant endpoints',
        });
      }
    }

    // Tenant mismatch check
    const headerTenant = req.headers['x-tenant'];
    if (headerTenant && headerTenant !== payload.tid) {
      throw new ForbiddenException({
        error: 'TENANT_MISMATCH',
        message: `X-Tenant header '${headerTenant}' does not match token tenant '${payload.tid}'`,
      });
    }

    // TASK-008: Check active membership status for user tokens (cached 30s + NATS eviction)
    if (!isDeviceSession && payload.mid) {
      const membership = await this.membershipVerifier.verifyMembershipActive(payload.mid);
      const tenant = await this.platformService.getActiveTenant(payload.tid!);
      if (membership.tenantId !== tenant.id) {
        throw new ForbiddenException({
          error: 'TENANT_MISMATCH',
          message: 'Membership does not belong to token tenant',
        });
      }
    }

    // TASK-008: Block all /v1 routes except /v1/me, PUT /v1/me/password, and logout when password change is required
    if (payload.must_change_password) {
      const normalizedPath = path.split('?')[0];
      const method = (req.method || 'GET').toUpperCase();
      const allowed =
        (method === 'GET' && normalizedPath === '/v1/me') ||
        (method === 'PUT' && normalizedPath === '/v1/me/password') ||
        (method === 'POST' && normalizedPath === '/v1/auth/logout');
      if (!allowed) {
        throw new ForbiddenException({
          error: 'PASSWORD_CHANGE_REQUIRED',
          message: 'You must change your temporary password before accessing this endpoint',
        });
      }
    }

    // TASK-005: If token has did (device ID), verify device is still active in pos_devices
    if (payload.did) {
      const device = await this.deviceVerifier.verifyDeviceActive(payload.did);

      // TASK-005 Round 2 (Point 5): Verify device belongs to token tenant
      const tenant = await this.platformService.getActiveTenant(payload.tid);
      if (device.tenantId !== tenant.id) {
        throw new ForbiddenException({
          error: 'TENANT_MISMATCH',
          message: 'Device does not belong to token tenant',
        });
      }

      // If token also has bid (branch ID), verify it matches device's branch
      if (payload.bid && device.branchId !== payload.bid) {
        throw new ForbiddenException({
          error: 'BRANCH_MISMATCH',
          message: 'Token branch does not match device branch',
        });
      }
    }

    // Permission check: strictly check permission against payload.perms (no wildcard bypass)
    const userPerms: string[] = Array.isArray(payload.perms) ? payload.perms : [];
    if (requiredPermission && !userPerms.includes(requiredPermission)) {
      throw new ForbiddenException({
        error: 'PERMISSION_DENIED',
        permission: requiredPermission,
      });
    }

    // Attach to request
    req.user = payload;
    req.tenantCode = payload.tid;

    return true;
  }
}
