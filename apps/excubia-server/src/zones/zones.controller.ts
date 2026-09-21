import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ZonesService } from './zones.service';
import { ValidatedBody } from '../common/validation.pipe';
import { createZoneSchema, updateZoneSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

@Controller('zones')
export class ZonesController {
  constructor(private readonly zonesService: ZonesService) {}

  // Reads are open to every authenticated user — TenantPrisma already limits
  // them to the caller's company, and technicians / supervisors need the list.
  // `companyId` is the SUPER_ADMIN company selector; other roles cannot use it
  // to look outside their own company (403).
  @RequirePermission('zone:read')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.zonesService.findAll(user, companyId);
  }

  @RequirePermission('zone:read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.zonesService.findOne(id);
  }

  // SUPER_ADMIN must name the target company in the body; a CLIENT_ADMIN's
  // zone always lands in its own company whatever the body says.
  @RequirePermission('zone:create')
  @Post()
  create(
    @ValidatedBody(createZoneSchema) data: { name: string; companyId?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.zonesService.create(data, user);
  }
  @RequirePermission('zone:update')
  @Put(':id')
  update(@Param('id') id: string, @ValidatedBody(updateZoneSchema) data: { name?: string }) {
    return this.zonesService.update(id, data);
  }
  @RequirePermission('zone:delete')
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.zonesService.remove(id);
  }
}
