import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { TENANT_SCOPED } from './http-context';

/**
 * Porte la societe active du selecteur SUPER_ADMIN vers l'API.
 *
 * Equivalent cote client de l'extension Prisma cote serveur : la regle de
 * portee vit a UN seul endroit. Seules les requetes marquees `TENANT_SCOPED`
 * (voir `tenantScoped()`) sont concernees, et seulement si une societe est
 * selectionnee — ce qui n'arrive que pour un SUPER_ADMIN, les autres roles
 * etant deja scopes par le serveur.
 */
export const tenantInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.context.get(TENANT_SCOPED)) return next(request);

  const companyId = inject(Store).selectSignal(selectActiveCompanyId)();
  if (!companyId) return next(request);

  return next(request.clone({ setParams: { companyId } }));
};
