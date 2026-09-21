import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { TokenStore } from '@core/tokens/token-store';

/** Chemins joignables sans session — le serveur les expose en @Public(). */
const ANONYMOUS_PATHS: readonly string[] = ['/auth/login'];

/**
 * Attache le jeton d'acces.
 *
 * L'API est fail-closed : toute route hors login et health check exige un
 * `Authorization: Bearer`. Centraliser ici garantit qu'un service API nouveau
 * est authentifie sans que son auteur ait a y penser.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (ANONYMOUS_PATHS.some((path) => request.url.includes(path))) return next(request);

  const token = inject(TokenStore).read();
  if (!token) return next(request);

  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
