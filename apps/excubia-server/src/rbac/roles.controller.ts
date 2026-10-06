import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import * as Joi from 'joi';
import { RolesService, type RoleInput } from './roles.service';
import { NoPermissionRequired, RequirePermission } from './permissions.guard';
import { ValidatedBody } from '../common/validation.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';

const permissionList = Joi.array().items(Joi.string().trim().max(64)).max(200);
const scopeKind = Joi.string().valid('COMPANY', 'ASSIGNED_ONLY');

const createRoleSchema = Joi.object({
  name: Joi.string().trim().min(1).max(64).required(),
  description: Joi.string().trim().max(500).allow('', null).optional(),
  permissions: permissionList.required(),
  // `PLATFORM` est ABSENT du schema : un role personnalise ne peut pas
  // s'octroyer la portee qui traverse les societes. Le service le refuse aussi
  // — deux barrieres, parce que celle-ci donne un message clair et celle-la
  // tient si le schema change.
  scopeKind: scopeKind.optional(),
  companyId: Joi.string().trim().max(128).optional(),
});

const updateRoleSchema = Joi.object({
  name: Joi.string().trim().min(1).max(64).optional(),
  description: Joi.string().trim().max(500).allow('', null).optional(),
  permissions: permissionList.optional(),
  scopeKind: scopeKind.optional(),
}).min(1);

const assignSchema = Joi.object({ roleId: Joi.string().trim().max(128).required() });

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /**
   * Le catalogue, pour alimenter la matrice de l'interface.
   *
   * Sans permission : c'est la liste des droits POSSIBLES, pas des droits
   * detenus. La masquer n'aurait protege aucune donnee client et empecherait
   * d'afficher un message d'erreur lisible (« il vous manque X »).
   */
  @NoPermissionRequired("catalogue public des droits possibles, aucune donnee client")
  @Get('catalogue')
  catalogue() {
    return this.roles.catalogue();
  }

  @RequirePermission('role:read')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.roles.findAll(user, companyId);
  }

  @RequirePermission('auditlog:read')
  @Get('audit')
  audit(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.roles.auditLog(user, companyId);
  }

  @RequirePermission('role:manage')
  @Post()
  create(@ValidatedBody(createRoleSchema) data: RoleInput, @CurrentUser() user: AuthUser) {
    return this.roles.create(data, user);
  }

  @RequirePermission('role:manage')
  @Put(':id')
  update(
    @Param('id') id: string,
    @ValidatedBody(updateRoleSchema) data: RoleInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.roles.update(id, data, user);
  }

  @RequirePermission('role:manage')
  @Post(':id/reset')
  reset(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.roles.resetSystemRole(id, user);
  }

  @RequirePermission('role:manage')
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.roles.remove(id, user);
  }

  /**
   * Attribution — permission DISTINCTE de `user:update`.
   *
   * Modifier un numero de telephone et accorder des pouvoirs ne sont pas le
   * meme geste : les separer permet un profil « RH » qui tient a jour les
   * fiches sans pouvoir distribuer de droits.
   */
  @RequirePermission('role:assign')
  @Post('assign/:userId')
  assign(
    @Param('userId') userId: string,
    @ValidatedBody(assignSchema) data: { roleId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.roles.assign(userId, data.roleId, user);
  }
}
