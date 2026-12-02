import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TokenService } from '../auth/token.service';
import { TenantAdminService } from './tenant-admin.service';

@ApiTags('TenantAdmin')
@ApiBearerAuth()
@Controller('v1/tenant')
export class TenantAdminController {
  constructor(
    private readonly tenantAdminService: TenantAdminService,
    private readonly tokenService: TokenService,
  ) {}

  private async getAuthPayload(authHeader?: string) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        error: 'UNAUTHENTICATED',
        message: 'Missing or invalid Authorization header',
      });
    }
    const token = authHeader.substring(7).trim();
    try {
      return await this.tokenService.verifyAccessToken(token);
    } catch {
      throw new UnauthorizedException({
        error: 'UNAUTHENTICATED',
        message: 'Invalid or expired token',
      });
    }
  }

  @Get('staff')
  @ApiOperation({ summary: 'List staff memberships in current tenant' })
  @ApiResponse({ status: 200, description: 'Staff list' })
  async listStaff(@Headers('authorization') authHeader?: string) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.listStaff(payload);
  }

  @Post('staff')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create staff membership (and account with one-time temporary password if new)' })
  @ApiResponse({ status: 201, description: 'Staff created' })
  async createStaff(
    @Headers('authorization') authHeader: string | undefined,
    @Body()
    body: {
      display_name?: string;
      email?: string;
      phone?: string;
      role_ids?: string[];
      branch_codes?: string[];
    },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.createStaff(payload, body || {});
  }

  @Patch('staff/:id')
  @ApiOperation({ summary: 'Update staff display name, roles, branch scope, or status' })
  @ApiParam({ name: 'id', description: 'Membership ID' })
  @ApiResponse({ status: 200, description: 'Staff updated' })
  async updateStaff(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
    @Body()
    body: {
      display_name?: string;
      role_ids?: string[];
      branch_codes?: string[];
      status?: 'active' | 'disabled';
    },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.updateStaff(payload, id, body || {});
  }

  @Post('staff/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate new one-time temporary password and revoke sessions' })
  @ApiParam({ name: 'id', description: 'Membership ID' })
  @ApiResponse({ status: 200, description: 'Temporary password issued once' })
  async resetStaffPassword(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.resetStaffPassword(payload, id);
  }

  @Delete('staff/:id/pin')
  @ApiOperation({ summary: 'Clear staff POS PIN' })
  @ApiParam({ name: 'id', description: 'Membership ID' })
  @ApiResponse({ status: 200, description: 'PIN cleared' })
  async resetStaffPin(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.resetStaffPin(payload, id);
  }

  @Get('roles')
  @ApiOperation({ summary: 'List roles in current tenant' })
  @ApiResponse({ status: 200, description: 'Roles list' })
  async listRoles(@Headers('authorization') authHeader?: string) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.listRoles(payload);
  }

  @Post('roles')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create custom role in current tenant' })
  @ApiResponse({ status: 201, description: 'Role created' })
  async createRole(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { name?: string; permission_keys?: string[] },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.createRole(payload, body || {});
  }

  @Patch('roles/:id')
  @ApiOperation({ summary: 'Update custom role in current tenant' })
  @ApiParam({ name: 'id', description: 'Role ID' })
  @ApiResponse({ status: 200, description: 'Role updated' })
  async updateRole(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
    @Body() body: { name?: string; permission_keys?: string[] },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.updateRole(payload, id, body || {});
  }

  @Delete('roles/:id')
  @ApiOperation({ summary: 'Delete unused custom role in current tenant' })
  @ApiParam({ name: 'id', description: 'Role ID' })
  @ApiResponse({ status: 200, description: 'Role deleted' })
  async deleteRole(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.deleteRole(payload, id);
  }

  @Get('permissions')
  @ApiOperation({ summary: 'List all available permission definitions' })
  @ApiResponse({ status: 200, description: 'Permissions catalog' })
  async listPermissions(@Headers('authorization') authHeader?: string) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.listPermissions(payload);
  }

  @Get('branches')
  @ApiOperation({ summary: 'List branches in current tenant' })
  @ApiResponse({ status: 200, description: 'Branches list' })
  async listBranches(@Headers('authorization') authHeader?: string) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.listBranches(payload);
  }

  @Post('branches')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create branch in current tenant' })
  @ApiResponse({ status: 201, description: 'Branch created' })
  async createBranch(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { code?: string; name?: string },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.createBranch(payload, body || {});
  }

  @Patch('branches/:id')
  @ApiOperation({ summary: 'Update branch name or status in current tenant' })
  @ApiParam({ name: 'id', description: 'Branch ID' })
  @ApiResponse({ status: 200, description: 'Branch updated' })
  async updateBranch(
    @Headers('authorization') authHeader: string | undefined,
    @Param('id') id: string,
    @Body() body: { name?: string; status?: 'active' | 'disabled' },
  ) {
    const payload = await this.getAuthPayload(authHeader);
    return this.tenantAdminService.updateBranch(payload, id, body || {});
  }
}
