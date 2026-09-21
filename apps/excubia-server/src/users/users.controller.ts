import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { createUserSchema, updateUserSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';
import type { Role } from '@prisma/client';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // Reads stay open to any authenticated user: the escalation config and the
  // repair-order assignment pickers need the roster. TenantPrisma limits the
  // result to the caller's own company.
  @RequirePermission('user:read')
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('companyId') companyId?: string,
  ) {
    return this.usersService.findAll(user, companyId);
  }

  @RequirePermission('user:read')
  @Get(':id')
  findOne(@Param('id') id: string) { return this.usersService.findOne(id); }
  @RequirePermission('user:create')
  @Post()
  create(
    @ValidatedBody(createUserSchema) data: {
      name: string; email: string; phone?: string; password: string;
      role?: Role; zone?: string; skills?: string[]; companyId?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.create(data, user);
  }
  @RequirePermission('user:update')
  @Put(':id')
  update(@Param('id') id: string, @ValidatedBody(updateUserSchema) data: any, @CurrentUser() user: AuthUser) {
    return this.usersService.update(id, data, user);
  }
  @RequirePermission('user:delete')
  @Delete(':id')
  delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.usersService.delete(id, user);
  }
}
