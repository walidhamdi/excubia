import { Global, Module } from '@nestjs/common';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';

/**
 * `@Global()` : `RolesService` est resolu par `UsersService` (attribution du
 * role a la creation d'un compte) sans que celui-ci ait a importer le module.
 */
@Global()
@Module({
  controllers: [RolesController],
  providers: [RolesService],
  exports: [RolesService],
})
export class RbacModule {}
