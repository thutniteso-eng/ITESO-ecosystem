import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { RequireFeature } from '../features/require-feature.decorator';
import { RequirePermission } from './require-permission.decorator';

@ApiTags('TenantAdminProxy')
@ApiBearerAuth()
@Controller('v1/tenant')
export class TenantProxyController {
  private readonly controlPlaneUrl: string =
    process.env.CONTROL_PLANE_URL || 'http://control-plane:3100';

  private async forward(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body: unknown,
    req: Request,
    res: Response,
  ) {
    try {
      const clientIp = req.socket.remoteAddress || '';
      const userAgent = (req.headers['user-agent'] as string) || '';

      const fetchOptions: RequestInit = {
        method,
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': clientIp,
          'user-agent': userAgent,
          ...(req.headers['authorization']
            ? { authorization: String(req.headers['authorization']) }
            : {}),
        },
      };

      if (method !== 'GET' && method !== 'DELETE') {
        fetchOptions.body = JSON.stringify(body ?? {});
      }

      const response = await fetch(`${this.controlPlaneUrl}${path}`, fetchOptions);
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Control Plane unavailable';
      return res.status(HttpStatus.BAD_GATEWAY).json({
        error: 'BAD_GATEWAY',
        message: `Error connecting to control plane: ${message}`,
      });
    }
  }

  @Get('staff')
  @RequireFeature('system.auth')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'List staff memberships in tenant' })
  async listStaff(@Req() req: Request, @Res() res: Response) {
    return this.forward('GET', '/v1/tenant/staff', null, req, res);
  }

  @Post('staff')
  @HttpCode(HttpStatus.CREATED)
  @RequireFeature('system.auth')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Create staff member in tenant' })
  async createStaff(@Body() body: unknown, @Req() req: Request, @Res() res: Response) {
    return this.forward('POST', '/v1/tenant/staff', body, req, res);
  }

  @Patch('staff/:id')
  @RequireFeature('system.auth')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Update staff member in tenant' })
  async updateStaff(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.forward('PATCH', `/v1/tenant/staff/${id}`, body, req, res);
  }

  @Post('staff/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @RequireFeature('system.auth')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Reset staff password with temporary one-time password' })
  async resetStaffPassword(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    return this.forward('POST', `/v1/tenant/staff/${id}/reset-password`, {}, req, res);
  }

  @Delete('staff/:id/pin')
  @RequireFeature('pos.devices')
  @RequirePermission('staff.pin.reset')
  @ApiOperation({ summary: 'Reset staff POS PIN' })
  async resetStaffPin(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    return this.forward('DELETE', `/v1/tenant/staff/${id}/pin`, null, req, res);
  }

  @Get('roles')
  @RequireFeature('system.auth')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'List roles in tenant' })
  async listRoles(@Req() req: Request, @Res() res: Response) {
    return this.forward('GET', '/v1/tenant/roles', null, req, res);
  }

  @Post('roles')
  @HttpCode(HttpStatus.CREATED)
  @RequireFeature('system.auth')
  @RequirePermission('settings.roles.manage')
  @ApiOperation({ summary: 'Create custom role in tenant' })
  async createRole(@Body() body: unknown, @Req() req: Request, @Res() res: Response) {
    return this.forward('POST', '/v1/tenant/roles', body, req, res);
  }

  @Patch('roles/:id')
  @RequireFeature('system.auth')
  @RequirePermission('settings.roles.manage')
  @ApiOperation({ summary: 'Update custom role in tenant' })
  async updateRole(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.forward('PATCH', `/v1/tenant/roles/${id}`, body, req, res);
  }

  @Delete('roles/:id')
  @RequireFeature('system.auth')
  @RequirePermission('settings.roles.manage')
  @ApiOperation({ summary: 'Delete unused custom role in tenant' })
  async deleteRole(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    return this.forward('DELETE', `/v1/tenant/roles/${id}`, null, req, res);
  }

  @Get('permissions')
  @RequireFeature('system.auth')
  @RequirePermission('settings.roles.manage')
  @ApiOperation({ summary: 'List permission catalog' })
  async listPermissions(@Req() req: Request, @Res() res: Response) {
    return this.forward('GET', '/v1/tenant/permissions', null, req, res);
  }

  @Get('branches')
  @RequireFeature('system.auth')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'List branches in tenant' })
  async listBranches(@Req() req: Request, @Res() res: Response) {
    return this.forward('GET', '/v1/tenant/branches', null, req, res);
  }

  @Post('branches')
  @HttpCode(HttpStatus.CREATED)
  @RequireFeature('system.auth')
  @RequirePermission('branch.manage')
  @ApiOperation({ summary: 'Create branch in tenant' })
  async createBranch(@Body() body: unknown, @Req() req: Request, @Res() res: Response) {
    return this.forward('POST', '/v1/tenant/branches', body, req, res);
  }

  @Patch('branches/:id')
  @RequireFeature('system.auth')
  @RequirePermission('branch.manage')
  @ApiOperation({ summary: 'Update branch in tenant' })
  async updateBranch(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.forward('PATCH', `/v1/tenant/branches/${id}`, body, req, res);
  }
}
