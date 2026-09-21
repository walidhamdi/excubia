import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

/**
 * Collections que le serveur sait filtrer par `?companyId=`.
 *
 * Liste explicite plutot que regle implicite : ajouter le parametre a un
 * endpoint qui ne le comprend pas serait silencieusement ignore, et l'ajouter
 * a un endpoint qui le refuse produirait un 403 difficile a relier a sa cause.
 */
const COMPANY_SCOPED_PATHS: readonly string[] = ['/machines', '/zones', '/users'];

const isScoped = (url: string): boolean =>
  COMPANY_SCOPED_PATHS.some((path) => {
    const [pathname] = url.split('?');
    return pathname === path;
  });

/**
 * Porte la societe active du selecteur SUPER_ADMIN vers l'API.
 *
 * Equivalent cote client de l'extension Prisma cote serveur : la regle de
 * portee vit a UN seul endroit, aucune feature ne la reimplemente. Le
 * parametre n'est ajoute que si une societe est effectivement selectionnee —
 * ce qui n'arrive que pour un SUPER_ADMIN, les autres roles etant deja scopes
 * par le serveur (et recevant 403 s'ils tentaient de le forcer).
 */
export const tenantInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.method !== 'GET' || !isScoped(request.url)) return next(request);

  const companyId = inject(Store).selectSignal(selectActiveCompanyId)();
  if (!companyId) return next(request);

  return next(request.clone({ setParams: { companyId } }));
};
