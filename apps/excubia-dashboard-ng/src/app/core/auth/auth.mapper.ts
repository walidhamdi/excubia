import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import type { AuthenticatedUserDto } from './auth.dto';

/**
 * DTO -> domaine.
 *
 * L'API expose `companyId` ET `company`, redondance heritee de la
 * retrocompatibilite. Le domaine n'en garde qu'une seule representation : un
 * objet ou null. Impossible, ensuite, d'ecrire un composant qui teste l'un en
 * ayant oublie l'autre.
 */
export const toAuthenticatedUser = (dto: AuthenticatedUserDto): AuthenticatedUser => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  role: dto.role,
  company: dto.company ?? null,
  roleId: dto.roleId ?? null,
  roleName: dto.roleName ?? null,
  permissions: dto.permissions ?? [],
});
